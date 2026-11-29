/* ═══════════════════════════════════════════════════
   game.js — Main loop, state machine, orchestrator
═══════════════════════════════════════════════════ */
const Game = (() => {

  /* ── Speed config ──────────────────────────── */
  // Run at 60% of the original pace, including word spawn frequency.
  const SESSION_WORD_LIMIT = 10;
  const SPEED_CONFIGS = {
    gentle:   { spawnInterval: 50000 / 0.6, fallSpeed: 19.2, maxItems: 1 },
    beginner: { spawnInterval: 25000 / 0.6, fallSpeed:  48, maxItems: 1 },
    normal:   { spawnInterval: 15000 / 0.6, fallSpeed:  72, maxItems: 2 },
    fast:     { spawnInterval: 10000 / 0.6, fallSpeed: 108, maxItems: 3 },
    expert:   { spawnInterval:  6000 / 0.6, fallSpeed: 144, maxItems: 4 },
  };

  /* ── State ─────────────────────────────────── */
  let settings     = {};
  let wordList     = [];
  let practiceQueue = null;
  let currentPack  = null;
  let packSelectionVersion = 0;

  let fallingItems = [];   /* array of FallingItem */
  let activeItem   = null; /* item currently being typed */
  let typingState  = null;

  let score        = 0;
  let streak       = 0;       /* word-level streak (consecutive successful words) */
  let maxStreak    = 0;
  let letterCombo  = 0;       /* letter-level combo, persists across words */
  let maxCombo     = 0;
  let sessionResults = [];
  let sessionStartedAt = null;
  let sessionActiveMs = 0;
  let sessionSettings = {};
  let sessionSaved = false;
  let sessionEndReason = 'ended_early';
  let profiles = [];
  let packManifest = null;
  let sessionId = null;
  let adventureSession = false;
  let adventureResult = null;
  let selectedMode = 'spelling';
  const byId = id => document.getElementById(id);
  let blockStart = 0;
  let sessionFinished = true;
  let reviewPauseVersion = 0;
  const adventure = () => typeof Adventure !== 'undefined' ? Adventure : null;
  const wordLimit = () => adventureSession ? blockStart + Adventure.CONFIG.wordsPerBlock : SESSION_WORD_LIMIT;

  let lastTimestamp  = 0;
  let spawnTimer     = 0;
  let nextWordDelay  = 0;
  let running        = false;
  let rafId          = null;

  let flashOverlay   = null;
  let flashTimer     = 0;

  /* Review-after-miss state (whole-word playback + guided retype) */
  let isSpelling     = false;
  let spellCtx       = null;  /* see _reviewAfterMiss for shape */
  let spellSkip      = false;
  let _resolveTyping = null;  /* resolves the typing-phase Promise */

  /* Preload pipeline: keep the next word ready so spawn is instant */
  let nextPrefetched = null;   /* { word, img } or null */
  let _prefetching   = false;
  let _spawning      = false;

  /* ── Boot ──────────────────────────────────── */
  async function boot() {
    settings = {...Records.DEFAULT_SETTINGS};
    Audio.init(settings);
    WordLoader.setGiphyKey(settings.giphyKey || '');
    bindPracticeControls();

    packManifest = await WordLoader.loadManifest();
    profiles = await Profiles.load();

    Renderer.init(
      document.getElementById('game-canvas'),
      key => _onKey(key),               /* on-screen keyboard tap */
      document.getElementById('onscreen-keyboard')
    );
    UI.init(settings, _onPackSelected, _onSettingsChanged);
    UI.buildUserPicker(profiles, _selectUser);
    document.getElementById('btn-switch-user').onclick = _showUsers;
    Input.init(_onKey, () => running);
    adventure()?.init();
    document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });


    UI.showScreen('users');
  }

  /* ── Pack selected ─────────────────────────── */
  async function _selectUser(profile) {
    adventure()?.dispose();
    packSelectionVersion++;
    RoundPreview.cancel();
    Audio.stopSpeech();
    Audio.stopBGM();
    currentPack = null;
    wordList = [];
    practiceQueue = null;
    Records.selectUser(profile);
    settings = Records.loadSettings();
    Audio.init(settings);
    UI.setSettings(settings);
    WordLoader.setGiphyKey(settings.giphyKey || '');
    await UI.configureUser(profile, packManifest);
    UI.showScreen('start');
  }

  function _showUsers() {
    if (!sessionFinished) { sessionEndReason = 'interrupted'; _saveSession(); sessionFinished = true; }
    adventure()?.dispose();
    running = false;
    cancelAnimationFrame(rafId);
    packSelectionVersion++;
    RoundPreview.cancel();
    Audio.stopSpeech();
    Audio.stopBGM();
    UI.buildUserPicker(profiles, _selectUser);
    UI.showScreen('users');
  }

  async function _onPackSelected(packMeta, mode = 'spelling', names) {
    adventure()?.dispose();
    const selection = ++packSelectionVersion;
    RoundPreview.cancel();
    running = false;
    cancelAnimationFrame(rafId);
    Audio.stopSpeech();
    Audio.stopBGM();
    let raw;
    if (packMeta._raw) {
      raw = packMeta._raw;
    } else {
      raw = await WordLoader.loadPack(packMeta.path);
    }
    if (selection !== packSelectionVersion) return;
    practiceQueue = null;
    wordList    = WordLoader.parsePack(raw, packMeta.id);
    if (names) {
      wordList = wordList.filter(word => names.includes(word.word));
      practiceQueue = wordList.slice();
    }
    if (!wordList.length) throw Error('Empty pack');
    selectedMode = mode;
    currentPack = packMeta;


    const progress = Records.loadProgress();
    const turn     = Records.loadTurn();
    WordEngine.init(wordList, progress, turn);

    const returning = !names && Records.loadSessions?.().some(session => session.packId === packMeta.id);
    const completed = returning || await RoundPreview.start(wordList, packMeta.name);
    if (completed && selection === packSelectionVersion) _startSession();
  }

  /* ── Session ───────────────────────────────── */
  function _startSession() {
    sessionId = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    sessionFinished = false;
    adventureSession = !practiceQueue && selectedMode === 'adventure';
    byId('game-pause').hidden = adventureSession;
    adventureResult = null;
    blockStart = 0;
    if (adventureSession) Adventure.begin(sessionId, settings);
    Audio.stopSpeech();
    fallingItems   = [];
    activeItem     = null;
    typingState    = null;
    score          = 0;
    streak         = 0;
    maxStreak      = 0;
    letterCombo    = 0;
    maxCombo       = 0;
    sessionResults = [];
    sessionStartedAt = new Date().toISOString();
    sessionActiveMs = 0;
    sessionSettings = {...settings};
    sessionSaved = false;
    sessionEndReason = 'ended_early';
    spawnTimer     = 0;
    nextWordDelay  = 0;
    flashOverlay   = null;
    nextPrefetched = null;
    _prefetching   = false;
    _spawning      = false;

    Renderer.clearParticles();
    // Adventure opens with a flight; Adventure calls continueSpelling() when it ends.
    if (adventureSession) return;

    UI.showScreen('game');
    Renderer.setKeyboardVisible(settings.showKeyboard);
    Renderer.stripReset();
    Audio.startBGM();

    running = true;
    lastTimestamp = performance.now();
    _spawnWord();
    rafId = requestAnimationFrame(_loop);
  }

  function endSession(reason = 'ended_early') {
    if (adventure()?.active) {
      running = false;
      cancelAnimationFrame(rafId);
      Audio.stopSpeech(); Audio.stopBGM();
      _cancelReview();
      return Adventure.end(reason);
    }
    if (sessionFinished) return;
    sessionFinished = true;
    sessionEndReason = reason;
    packSelectionVersion++;
    RoundPreview.cancel();
    running = false;
    cancelAnimationFrame(rafId);
    Audio.stopBGM();
    Audio.stopSpeech();
    _cancelReview();
    Renderer.setKeyboardVisible(false);
    _saveSession();
    _showSummary();
  }

  function restart() {
    if (currentPack) _onPackSelected(currentPack, selectedMode);
  }

  async function practise(names) {
    const selected = wordList.filter(word => names.includes(word.word)).slice(0, 3);
    if (!selected.length) return;
    const selection = ++packSelectionVersion;
    running = false;
    cancelAnimationFrame(rafId);
    Audio.stopSpeech();
    WordEngine.init(selected, Records.loadProgress(), Records.loadTurn());
    practiceQueue = selected.slice();
    const completed = await RoundPreview.start(selected, 'A little extra practice');
    if (completed && selection === packSelectionVersion) _startSession();
  }

  function pause() {
    if (adventure()?.active && Adventure.phase !== 'spelling') { void Adventure.pause(); return; }
    if (!running) return;
    reviewPauseVersion++;
    running = false;
    cancelAnimationFrame(rafId);
    Audio.stopBGM();
    fallingItems.filter(item => item.waitingForSpeech).forEach(item => item.introVersion++);
    Audio.stopSpeech();
    UI.showOverlay('pause');
  }

  function resume() {
    if (adventure()?.resume()) return;
    if (sessionFinished) return;
    if (running) return;
    UI.hideOverlay('pause');
    if (settings.bgmEnabled) Audio.startBGM();
    running = true;
    fallingItems.filter(item => item.waitingForSpeech).forEach(_readIntro);
    lastTimestamp = performance.now();
    rafId = requestAnimationFrame(_loop);
  }

  /* ── Main loop ─────────────────────────────── */
  function _loop(ts) {
    if (!running) return;
    const elapsedMs = Math.max(0, ts - lastTimestamp);
    sessionActiveMs += elapsedMs;
    if (activeItem && !activeItem.missed) activeItem.activeMs = (activeItem.activeMs || 0) + elapsedMs;
    const dt = Math.min(elapsedMs / 1000, 0.1);
    lastTimestamp = ts;

    /* All game-logic updates (spawn, fall, miss-detect, active-switch) pause during spelling */
    if (!isSpelling) {
      if (!practiceQueue && sessionResults.length >= wordLimit()) {
        if (adventureSession) {
          running = false; Audio.stopSpeech(); Audio.stopBGM();
          Renderer.setKeyboardVisible(false);
          void Adventure.blockComplete(sessionResults.length);
          return;
        }
        endSession('completed');
        return;
      }
      const cfg = _speedCfg();

      /* Spawn: fire immediately when screen has no live item (tight pacing),
         otherwise wait for spawnInterval before adding the next concurrent item */
      spawnTimer += dt * 1000;
      nextWordDelay = Math.max(0, nextWordDelay - dt * 1000);
      const liveCount = fallingItems.filter(i => !i.missed).length;
      const screenEmpty     = liveCount === 0;
      if (screenEmpty && practiceQueue && practiceQueue.length === 0 && !_spawning) {
        endSession('completed');
        return;
      }
      const intervalElapsed = spawnTimer >= cfg.spawnInterval;
      if (nextWordDelay === 0 && (screenEmpty || intervalElapsed) && liveCount < cfg.maxItems && !_spawning) {
        spawnTimer = 0;
        _spawnWord();
      }

      const danger = Renderer.getDangerY();
      fallingItems.forEach(item => {
        if (item.waitingForSpeech) {
          // Gentle mode gives the recording its own untimed listening phase.
        } else if (item.freezeTimer > 0) {
          item.freezeTimer -= dt * 1000;
        } else {
          item.y += item.speed * dt;
        }
        if (item.shakeTimer > 0) {
          item.shakeTimer -= dt * 1000;
          item.shakeOffset = Math.sin(ts / 40) * 8;
        } else {
          item.shakeOffset = 0;
        }
      });

      fallingItems.forEach(item => {
        if (!item.missed && item.y + (item.word.imageSize || 200) >= danger) {
          item.missed = true;
          _onWordMiss(item);
        }
      });

      fallingItems = fallingItems.filter(item => {
        if (item.missed && item.y > danger + 200) return false;
        return true;
      });

      const live = fallingItems.filter(i => !i.missed);
      const newActive = live.sort((a, b) => b.y - a.y)[0] || null;
      if (newActive !== activeItem) _switchActive(newActive);
    }

    if (flashOverlay) {
      flashTimer -= dt;
      flashOverlay.alpha = Math.max(0, flashTimer / 0.3);
      if (flashTimer <= 0) flashOverlay = null;
    }

    if (typingState && typingState.wrongFlashTimer > 0) {
      typingState.wrongFlashTimer -= dt * 1000;
    }

    if (spellCtx && spellCtx.wrongFlashT > 0) {
      spellCtx.wrongFlashT -= dt * 1000;
    }

    Renderer.draw({
      gameState: isSpelling ? 'spelling' : 'playing',
      spellCtx,
      fallingItems,
      activeItem,
      typingState,
      score, streak, letterCombo,
      settings,
      flashOverlay,
    });

    rafId = requestAnimationFrame(_loop);
  }

  /* ── Spawn ─────────────────────────────────── */
  async function _spawnWord() {
    if (_spawning) return;
    // Reserve slots for cards already falling, including faster multi-card modes.
    if (!practiceQueue && sessionResults.length + fallingItems.filter(item => !item.missed).length >= wordLimit()) return;
    const selection = packSelectionVersion;
    _spawning = true;
    try {
      let word, img;
      if (nextPrefetched) {
        ({ word, img } = nextPrefetched);
        nextPrefetched = null;
      } else {
        /* Cold path: first spawn, or prefetch not yet ready — load inline */
        word = practiceQueue ? practiceQueue.shift() : WordEngine.selectNext();
        if (!word) return;
        const [url] = await Promise.all([
          WordLoader.resolveImage(word),
          Audio.prefetchWord(word),
        ]);
        img = await WordLoader.preloadImage(url);
      }

      if (selection !== packSelectionVersion || sessionFinished) return;
      if (!running) {
        if (practiceQueue) practiceQueue.unshift(word);
        else nextPrefetched = {word,img};
        return;
      }
      const cfg = _speedCfg();
      const item = {
        word,
        x: Renderer.getCanvasW() / 2,
        y: Renderer.getSpawnY(),
        speed:       cfg.fallSpeed,
        img,
        shakeOffset: 0,
        shakeTimer:  0,
        freezeTimer: 0,
        waitingForSpeech: adventureSession || settings.speed === 'gentle',
        introVersion: 0,
        missed:      false,
        errorCount:  0,
        activeMs: 0,
      };
      fallingItems.push(item);

      if (!activeItem) _switchActive(item);
      if (item.waitingForSpeech) _readIntro(item);
      else Audio.speakExample(word);
    } finally {
      _spawning = false;
    }

    /* Fire-and-forget: start loading the word AFTER this one */
    _prefetchNext();
  }

  async function _readIntro(item) {
    const version = ++item.introVersion;
    try {
      await Audio.speakExample(item.word);
    } finally {
      // A paused intro is replayed on resume; its cancelled promise cannot release it.
      if (item.introVersion === version) item.waitingForSpeech = false;
    }
  }

  async function _prefetchNext() {
    if (practiceQueue) return;
    if (nextPrefetched || _prefetching) return;
    _prefetching = true;
    const selection = packSelectionVersion;
    try {
      const word = WordEngine.selectNext();
      if (!word) return;
      const [url] = await Promise.all([
        WordLoader.resolveImage(word),
        Audio.prefetchWord(word),
      ]);
      const img = await WordLoader.preloadImage(url);
      if (selection === packSelectionVersion && !sessionFinished) nextPrefetched = { word, img };
    } finally {
      _prefetching = false;
    }
  }

  /* ── Switch active word ────────────────────── */
  function _switchActive(item) {
    activeItem = item;
    Renderer.resetAllKeys();
    if (item) {
      typingState = {
        target:          item.word.word,
        typed:           '',
        cursorIndex:     0,
        errorCount:      0,
        wrongFlashTimer: 0,
      };
      Renderer.stripPushActive(item.word.word);
    } else {
      typingState = null;
    }
  }

  function bindPracticeControls() {
    byId('game-pause').onclick = pause;
    byId('review-next').onclick = () => {
      spellSkip = true;
      Audio.stopSpeech();
      _resolveTyping?.();
    };
    byId('falling-replay').onclick = () => {
      const word = spellCtx?.wordObj || activeItem?.word;
      if (word) Audio.speakExample(word);
    };
  }

  /* ── Key handler ───────────────────────────── */
  function _onKey(key) {
    if (!running) return;
    if (key === 'ESCAPE') { pause(); return; }
    if (isSpelling) {
      if (spellCtx?.phase === 'typing') _reviewKey(key);
      /* In intro/done phases, keys are ignored — the Move on button skips */
      return;
    }

    if (!activeItem || !typingState || activeItem.missed) return;

    const expected = typingState.target[typingState.cursorIndex];
    if (key.toLowerCase() === expected.toLowerCase()) {
      _onCorrectKey(expected);
    } else {
      _onWrongKey();
    }
  }

  /* ── Review typing-phase key handler ────────── */
  function _reviewKey(key) {
    if (!spellCtx) return;
    const { word, typedIndex } = spellCtx;
    const expected = word[typedIndex];
    if (!expected) return;
    if (key.toLowerCase() === expected.toLowerCase()) {
      spellCtx.typedIndex++;
      Renderer.highlightKey(expected.toLowerCase(), 'correct');
      if (spellCtx.typedIndex >= word.length) {
        _resolveTyping?.();
      }
    } else {
      spellCtx.wrongFlashT = 400;
      Renderer.highlightKey(expected.toLowerCase(), 'wrong');
      Audio.stopSpeech();
      Audio.speakWord(spellCtx.wordObj);
    }
  }


  function _onCorrectKey(letter) {
    typingState.wrongFlashTimer = 0;
    typingState.typed += letter;
    typingState.cursorIndex++;
    Renderer.highlightKey(letter.toLowerCase(), 'correct');
    Renderer.stripUpdateTyped(typingState.typed);
    activeItem.freezeTimer = 1250;

    /* Per-letter scoring with tier multiplier */
    const oldTier = _comboTier(letterCombo);
    score += 10 * oldTier;
    letterCombo++;
    if (letterCombo > maxCombo) maxCombo = letterCombo;
    const newTier = _comboTier(letterCombo);
    if (newTier > oldTier) {
      score += (TIER_MILESTONE_BONUS[newTier] || 0);
      Renderer.triggerTierBanner(TIER_BANNERS[newTier], TIER_COLORS[newTier]);
      Renderer.triggerShake(4 + newTier, 200);
    }
    if (letterCombo === 100) {
      score += COMBO_100_BONUS;
      Renderer.triggerTierBanner('GODLIKE!', '#ffffff');
      Renderer.triggerShake(14, 400);
    }

    /* Juice: small particle burst on image + pentatonic blip tied to letter position */
    const size = activeItem.word.imageSize || 200;
    Renderer.emitBurst(activeItem.x, activeItem.y + size / 2, 'letterHit');
    Audio.playKeyBlip(typingState.cursorIndex - 1);

    if (typingState.cursorIndex >= typingState.target.length) {
      _onWordSuccess();
    }
  }

  function _onWrongKey() {
    typingState.errorCount++;
    activeItem.errorCount++;
    typingState.wrongFlashTimer = 500;
    activeItem.shakeTimer = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 400;
    Renderer.stripWrongFlash();
    Renderer.highlightKey(
      typingState.target[typingState.cursorIndex].toLowerCase(),
      'wrong'
    );
    _setFlash('rgba(244,67,54,0.3)', 0.3);
    if (adventureSession || settings.speed === 'gentle') {
      activeItem.freezeTimer = Math.max(activeItem.freezeTimer, 500);
    }
    // Keep the introductory sentence intact if a key is pressed while listening.
    if (!activeItem.waitingForSpeech) Audio.speakWord(activeItem.word);

    /* Tier demotion: drop combo to bottom of previous tier (one tier down) */
    if      (letterCombo >= 60) letterCombo = 30;
    else if (letterCombo >= 30) letterCombo = 15;
    else if (letterCombo >= 15) letterCombo = 5;
    else                        letterCombo = 0;
  }

  /* ── Word outcomes ─────────────────────────── */
  function _onWordSuccess() {
    const item = activeItem;
    streak++;
    if (streak > maxStreak) maxStreak = streak;

    /* Word-completion bonus: per-letter scoring already paid the bulk; this rewards
       finishing fast, never erring, and stringing words together (word-level streak). */
    const dangerY  = Renderer.getDangerY();
    const remaining = Math.max(0, 1 - item.y / dangerY);
    const diff     = item.word.difficulty || 1;
    const diffMult = [1.0, 1.0, 1.5, 2.5][diff] || 1.0;
    const pts = Math.round((
      remaining * 100 +
      (STREAK_BONUS[Math.min(streak, 7)] || 0) +
      (item.errorCount === 0 ? 50 : 0) -
      item.errorCount * 5
    ) * diffMult);
    score += Math.max(0, pts);

    sessionResults.push({ word: item.word.word, success: true, errors: item.errorCount, elapsedMs: Math.round(item.activeMs || 0), endedAt: new Date().toISOString() });
    WordEngine.recordResult(item.word, item.errorCount, true);
    checkpoint();
    Renderer.stripResolveActive('success');

    /* Juice: celebrate — confetti burst, plus combo-scaled shake */
    const size = item.word.imageSize || 200;
    Renderer.emitBurst(item.x, item.y + size / 2, 'wordSuccess');
    if (streak >= 3) Renderer.emitBurst(item.x, item.y + size / 2, 'comboPulse');
    if (streak >= 5)  Renderer.triggerShake(6,  180);
    if (streak >= 10) Renderer.triggerShake(10, 260);

    /* Remove from falling list */
    fallingItems = fallingItems.filter(i => i !== item);
    _setFlash('rgba(76,175,80,0.25)', 0.3);
    Audio.playSuccess();

    /* Gentle mode leaves a short breathing space before the next card. */
    nextWordDelay = adventureSession || settings.speed === 'gentle' ? 200 : 0;
    const live = fallingItems.filter(i => !i.missed);
    _switchActive(live.sort((a, b) => b.y - a.y)[0] || null);
    spawnTimer = 0;
  }

  async function _onWordMiss(item) {
    streak = 0;
    /* Letter combo drops two tiers (≈ two wrong keys) — meaningful but not catastrophic */
    const t = _comboTier(letterCombo);
    const target = Math.max(1, t - 2);
    letterCombo = TIER_THRESHOLDS[target - 1];

    sessionResults.push({ word: item.word.word, success: false, errors: item.errorCount, elapsedMs: Math.round(item.activeMs || 0), endedAt: new Date().toISOString() });
    WordEngine.recordResult(item.word, item.errorCount, false);
    checkpoint(true);
    if (!practiceQueue) WordEngine.requeueMissed(item.word);
    Renderer.stripResolveActive('miss');

    /* Juice: shatter the image + big screen shake */
    Renderer.emitShatter(item);
    Renderer.triggerShake(12, 320);

    Audio.playFail();

    if (settings.spellOnMiss !== false) {
      await _reviewAfterMiss(item);
    }

    if (adventureSession && !sessionFinished && Adventure.phase === 'spelling') Adventure.progress(sessionResults.length - blockStart);
    if (activeItem === item) {
      const live = fallingItems.filter(i => !i.missed && i !== item);
      _switchActive(live.sort((a, b) => b.y - a.y)[0] || null);
    }
  }

  /* Review after miss: listen to the whole word, then copy its visible letters. */
  async function _reviewAfterMiss(item) {
    const selection = packSelectionVersion;
    const cancelled = () => selection !== packSelectionVersion || sessionFinished;
    const waitForResume = async () => {
      while (!running && !cancelled()) await _sleep(50);
      return !cancelled();
    };
    const reviewSpeech = async example => {
      do {
        if (!await waitForResume()) return;
        const pauseVersion = reviewPauseVersion;
        await (example ? Audio.speakExample(item.word) : Audio.speakWord(item.word));
        if (pauseVersion === reviewPauseVersion) return;
      } while (!cancelled() && !spellSkip);
    };
    const word      = item.word.word;
    const syllables = [word];

    if (byId('review-next')) byId('review-next').hidden = false;
    isSpelling = true;
    spellSkip  = false;
    spellCtx   = {
      word,
      wordObj:      item.word,
      img:          item.img,
      emoji:        item.word.emoji,
      spellingCard: item.word.spellingCard,
      syllables,
      phase:        'intro',
      syllableIndex: -1,
      typedIndex:    0,
      wrongFlashT:   0,
    };

    /* Intro */
    await _sleep(300);
    if (!await waitForResume()) return;
    if (spellSkip) return _endSpell();
    await reviewSpeech(true);
    if (cancelled()) return;
    if (spellSkip) return _endSpell();
    await _sleep(250);
    if (!await waitForResume()) return;
    if (spellSkip) return _endSpell();

    /* Forced retype — wait until player has typed the whole word (or skipped) */
    spellCtx.phase      = 'typing';
    spellCtx.typedIndex = 0;
    Renderer.resetAllKeys();
    await new Promise(resolve => { _resolveTyping = resolve; });
    if (cancelled()) return;
    _resolveTyping = null;
    if (spellSkip) return _endSpell();

    /* Done */
    spellCtx.phase = 'done';
    await _sleep(120);
    if (!await waitForResume()) return;
    await reviewSpeech(false);
    if (cancelled()) return;
    if (spellSkip) return _endSpell();
    await _sleep(400);
    if (!await waitForResume()) return;

    _endSpell();
  }

  function _endSpell() {
    if (byId('review-next')) byId('review-next').hidden = true;
    isSpelling    = false;
    spellCtx      = null;
    _resolveTyping = null;
    lastTimestamp = performance.now();  /* avoid dt spike next frame */
  }

  function _sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

  function _cancelReview() {
    spellSkip = true;
    _resolveTyping?.();
    _endSpell();
  }

  function checkpoint(reviewPending = false) {
    if (!adventureSession || sessionFinished) return;
    sessionSaved = false;
    _saveSession('interrupted');
    Adventure.progress(sessionResults.length - blockStart - (isSpelling || reviewPending ? 1 : 0));
  }

  function continueSpelling() {
    if (!Adventure.active || sessionFinished) return;
    blockStart = sessionResults.length;
    fallingItems = []; activeItem = null; typingState = null;
    spawnTimer = nextWordDelay = 0;
    Renderer.stripReset();
    Renderer.setKeyboardVisible(settings.showKeyboard);
    UI.showScreen('game');
    running = true; lastTimestamp = performance.now();
    _spawnWord(); rafId = requestAnimationFrame(_loop);
    checkpoint();
    window.focus();
  }

  function finishAdventure(reason, result) {
    adventureResult = result;
    sessionSaved = false;
    UI.hideOverlay('pause');
    endSession(reason);
  }

  /* ── Flash helper ──────────────────────────── */
  function _setFlash(color, duration) {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    flashOverlay = { color, alpha: 1 };
    flashTimer = duration;
  }

  /* ── Speed config ──────────────────────────── */
  function _speedCfg() {
    if (adventureSession) return SPEED_CONFIGS.gentle;
    return SPEED_CONFIGS[settings.speed] || SPEED_CONFIGS.gentle;
  }

  /* ── Session save & summary ────────────────── */
  function _saveSession(checkpointReason) {
    if (sessionResults.length === 0 || sessionSaved) return;
    sessionSaved = true;
    const successes = sessionResults.filter(r => r.success).length;
    Records.saveSession({
      id:           sessionId,
      schemaVersion: adventureSession ? 2 : 1,
      userId: Records.getUser?.()?.id || null,
      startedAt: sessionStartedAt,
      endedAt: new Date().toISOString(),
      type: adventureSession ? 'adventure' : practiceQueue ? 'practice' : 'regular',
      endReason: checkpointReason || sessionEndReason,
      ...(adventureSession ? { adventure: adventureResult || Adventure.snapshot() } : {}),
      settings: sessionSettings,
      attempts: sessionResults.map((result, index) => ({...result, order:index + 1})),
      date:         Records.localDate ? Records.localDate() : new Date().toISOString().slice(0, 10),
      packId:       currentPack?.id || 'unknown',
      packName:     currentPack?.name || '',
      duration:     Math.round(sessionActiveMs / 1000),
      activeDurationMs: Math.round(sessionActiveMs),
      wordsStudied: sessionResults.length,
      newWords:     [],
      reviewedWords: [],
      results:      Object.fromEntries(sessionResults.map(r => [r.word, { success: r.success, errors: r.errors }])),
      score,
      accuracy:     Math.round(successes / sessionResults.length * 100),
    });
  }

  function _showSummary() {
    const successes = sessionResults.filter(r => r.success).length;
    UI.showSummary({
      score,
      wordsStudied: sessionResults.length,
      accuracy:     sessionResults.length
        ? Math.round(successes / sessionResults.length * 100) : 0,
      maxStreak,
      wordResults:  sessionResults,
      words: wordList,
      endReason: sessionEndReason,
      adventure: adventureResult,
    });
  }

  /* ── Settings changed ──────────────────────── */
  function _onSettingsChanged(s) {
    settings = s;
    adventure()?.updateSettings(s);
    Audio.init(settings);
    WordLoader.setGiphyKey(s.giphyKey || '');
    Audio.updateVolume(s.volume ?? 0.8);
    Renderer.setKeyboardVisible(s.showKeyboard);
    if (running && s.bgmEnabled) Audio.startBGM(); else Audio.stopBGM();
  }

  /* ── Scoring system ────────────────────────── */
  const STREAK_BONUS         = [0, 0, 10, 20, 30, 50, 75, 100];
  const TIER_THRESHOLDS      = [0, 5, 15, 30, 60];   /* index = tier-1, value = combo at start of tier */
  const TIER_MILESTONE_BONUS = { 2: 25, 3: 75, 4: 200, 5: 500 };
  const TIER_BANNERS         = { 2: 'Nice!', 3: 'Great!', 4: 'On Fire!', 5: 'Incredible!' };
  const COMBO_100_BONUS      = 1000;
  const TIER_COLORS          = { 1: '#b8c2ff', 2: '#7ed6ff', 3: '#ffd447', 4: '#ff8866', 5: '#d97aff' };

  function _comboTier(combo) {
    if (combo >= 60) return 5;
    if (combo >= 30) return 4;
    if (combo >= 15) return 3;
    if (combo >= 5)  return 2;
    return 1;
  }

  return { boot, endSession, restart, practise, pause, resume, continueSpelling, finishAdventure, checkpoint };
})();

/* ── Boot on load ──────────────────────────────── */
window.Game = Game;
window.addEventListener('DOMContentLoaded', () => Game.boot().catch(error => {
  const message = document.getElementById('user-load-error');
  message.textContent = `Could not start: ${error.message}`;
  const retry = document.getElementById('retry-start');
  retry.hidden = false;
  retry.onclick = () => location.reload();
  UI.showScreen('users');
}));
