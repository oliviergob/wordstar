const UI = (() => {
  let settings = {};
  let onPackSelected = null;
  let onSettingsChanged = null;

  /* ── Screens ───────────────────────────────── */
  function showScreen(name) {
    document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
    const el = document.getElementById(`screen-${name}`);
    if (el) el.classList.add('active');
  }

  function showOverlay(name) {
    document.getElementById(`overlay-${name}`)?.classList.remove('hidden');
  }

  function hideOverlay(name) {
    document.getElementById(`overlay-${name}`)?.classList.add('hidden');
  }

  /* ── Init ──────────────────────────────────── */
  function init(s, packSelectedCb, settingsChangedCb) {
    settings = s;
    onPackSelected = packSelectedCb;
    onSettingsChanged = settingsChangedCb;

    _applyTheme(settings.theme);
    _bindSettings();
    _bindRecords();
    _bindPause();
  }

  /* ── Word Pack List ────────────────────────── */
  async function buildPackList(manifest, customPacks) {
    const container = document.getElementById('pack-list');
    container.innerHTML = '';

    const builtInByType = {};
    (manifest.packs || []).forEach(p => {
      (builtInByType[p.type] ??= []).push(p);
    });

    const typeLabels = { 'year-4': 'Year 4', 'year-6': 'Year 6 – Term 1B (Autumn 2)', custom: 'My Packs' };

    for (const [type, packs] of Object.entries(builtInByType)) {
      _appendSectionTitle(container, typeLabels[type] || type);
      packs.forEach(pack => _appendPackCard(container, pack, false));
    }

    if (customPacks.length > 0) {
      _appendSectionTitle(container, 'My Custom Packs');
      customPacks.forEach(pack => {
        _appendPackCard(container, {
          id:   pack.meta.id,
          name: pack.meta.name,
          icon: pack.meta.icon || '⭐',
          type: 'custom',
          _raw: pack,
        }, true);
      });
    }

  }

  function _appendSectionTitle(container, label) {
    const el = document.createElement('div');
    el.className = 'pack-section-title';
    el.textContent = label;
    container.appendChild(el);
  }

  function _appendPackCard(container, pack, isCustom) {
    const card = document.createElement('button');
    card.className = 'pack-card';
    card.innerHTML = `
      <span class="pack-icon">${pack.icon || '📦'}</span>
      <div class="pack-info">
        <div class="pack-name">${pack.name}</div>
        <div class="pack-meta">${pack.type}</div>
      </div>
      ${isCustom ? '<span class="pack-badge custom">Custom</span>' : ''}
    `;
    card.addEventListener('click', () => onPackSelected?.(pack));
    container.appendChild(card);
  }

  /* ── Settings ──────────────────────────────── */
  function _bindSettings() {
    let resumeAfterSettings = false;
    document.getElementById('btn-open-settings')?.addEventListener('click', () => {
      resumeAfterSettings = false;
      _populateSettings();
      showOverlay('settings');
    });
    document.getElementById('btn-pause-settings')?.addEventListener('click', () => {
      resumeAfterSettings = true;
      _populateSettings();
      hideOverlay('pause');
      showOverlay('settings');
    });
    document.getElementById('btn-settings-close')?.addEventListener('click', () => {
      _readSettings();
      hideOverlay('settings');
      if (resumeAfterSettings) {
        resumeAfterSettings = false;
        window.Game?.resume();
      }
    });

    /* Custom pack upload */
    document.getElementById('set-upload-pack')?.addEventListener('change', async e => {
      const file = e.target.files[0];
      if (!file) return;
      const text = await file.text();
      try {
        const pack = jsyaml.load(text);
        if (!pack?.meta?.id) throw new Error('Missing meta.id');
        Records.saveCustomPack(pack);
        alert(`Pack "${pack.meta.name || pack.meta.id}" uploaded!`);
        _renderCustomPackList();
        onSettingsChanged?.(settings);
      } catch (err) {
        alert(`Invalid YAML: ${err.message}`);
      }
      e.target.value = '';
    });
  }

  function _populateSettings() {
    _set('set-keyboard',    settings.showKeyboard, 'check');
    _set('set-accent',      'gb');
    _set('set-tts',         settings.ttsEnabled,   'check');
    _set('set-spell-on-miss', settings.spellOnMiss, 'check');
    _set('set-tts-speed',   settings.ttsSpeed);
    _set('set-sfx',         settings.sfxEnabled,   'check');
    _set('set-bgm',         settings.bgmEnabled,   'check');
    _set('set-volume',      settings.volume);
    _set('set-speed',       settings.speed);
    _set('set-theme',       settings.theme);
    _set('set-giphy-key',   settings.giphyKey || '');
    _renderCustomPackList();
  }

  function _readSettings() {
    settings.showKeyboard    = _get('set-keyboard', 'check');
    settings.accent          = _get('set-accent');
    settings.ttsEnabled      = _get('set-tts',      'check');
    settings.spellOnMiss     = _get('set-spell-on-miss', 'check');
    settings.ttsSpeed        = parseFloat(_get('set-tts-speed'));
    settings.sfxEnabled      = _get('set-sfx',      'check');
    settings.bgmEnabled      = _get('set-bgm',      'check');
    settings.volume          = parseFloat(_get('set-volume'));
    settings.speed           = _get('set-speed');
    settings.theme           = _get('set-theme');
    settings.giphyKey        = _get('set-giphy-key').trim();
    _applyTheme(settings.theme);
    Records.saveSettings(settings);
    onSettingsChanged?.(settings);
  }

  function _renderCustomPackList() {
    const container = document.getElementById('custom-pack-list');
    if (!container) return;
    const packs = Records.loadCustomPacks();
    container.innerHTML = packs.map(p => `
      <div class="custom-pack-item">
        <span>${p.meta.icon || '⭐'} ${p.meta.name || p.meta.id}</span>
        <button onclick="Records.removeCustomPack('${p.meta.id}');UI.refreshCustomList();" style="background:none;border:none;color:#f44336;cursor:pointer;">✕</button>
      </div>
    `).join('');
  }

  function refreshCustomList() { _renderCustomPackList(); }

  function _applyTheme(theme) {
    document.body.dataset.theme = theme || 'dark';
  }

  function _set(id, val, type) {
    const el = document.getElementById(id);
    if (!el) return;
    if (type === 'check') el.checked = !!val;
    else el.value = val ?? '';
  }

  function _get(id, type) {
    const el = document.getElementById(id);
    if (!el) return type === 'check' ? false : '';
    return type === 'check' ? el.checked : el.value;
  }

  /* ── Records screen ────────────────────────── */
  function _bindRecords() {
    document.getElementById('btn-open-records')?.addEventListener('click', () => {
      _renderRecords();
      showScreen('records');
    });
    document.getElementById('btn-records-back')?.addEventListener('click', () => {
      showScreen('start');
    });
    document.getElementById('btn-export-data')?.addEventListener('click', () => {
      Records.exportAll();
    });
    document.getElementById('btn-reset-data')?.addEventListener('click', () => {
      if (confirm('Reset all progress? This cannot be undone.')) {
        Records.resetAll();
        _renderRecords();
      }
    });
  }

  function _renderRecords() {
    const stats = Records.getStats();
    document.getElementById('rec-streak').textContent  = stats.streak;
    document.getElementById('rec-total').textContent   = stats.totalWords;
    document.getElementById('rec-sessions').textContent = stats.sessions;

    /* Calendar (last 35 days) */
    const cal = document.getElementById('rec-calendar');
    cal.innerHTML = '';
    const today = new Date();
    for (let i = 34; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(d.getDate() - i);
      const ds = d.toISOString().slice(0, 10);
      const div = document.createElement('div');
      div.className = 'rec-day' +
        (stats.allDates.includes(ds) ? ' active' : '') +
        (i === 0 ? ' today' : '');
      div.title = ds;
      cal.appendChild(div);
    }

    /* Weak words */
    const ww = document.getElementById('rec-weak-words');
    ww.innerHTML = stats.weakWords.map(r => `
      <div class="rec-weak-item">
        <span>${r.wordId}</span>
        <span class="error-count">${r.letterErrors} errors</span>
      </div>
    `).join('') || '<div style="color:var(--text-dim);font-size:.85rem;">No errors yet — keep playing!</div>';
  }

  /* ── Pause overlay ─────────────────────────── */
  function _bindPause() {
    /* Pause button is now drawn on canvas — only bind the overlay controls */
    document.getElementById('btn-resume')?.addEventListener('click', () => window.Game?.resume());
    document.getElementById('btn-end-session')?.addEventListener('click', () => {
      hideOverlay('pause');
      window.Game?.endSession();
    });
  }

  /* ── Summary screen ────────────────────────── */
  function buildFeedback(attempts) {
    const words = new Map();
    attempts.forEach(attempt => {
      const entry = words.get(attempt.word) || { word: attempt.word, attempts: 0, errors: 0, misses: 0 };
      entry.attempts++;
      entry.errors += attempt.errors || 0;
      entry.misses += attempt.success ? 0 : 1;
      entry.latest = attempt;
      words.set(attempt.word, entry);
    });
    const entries = Array.from(words.values());
    entries.forEach(entry => {
      entry.cleanFinish = entry.latest.success && !entry.latest.errors;
      entry.category = !entry.latest.success ? 'Still practising'
        : entry.errors || entry.misses ? 'Needed a little help' : 'Spelled without mistakes';
      entry.priority = !entry.latest.success ? 3 : entry.latest.errors ? 2 : 1;
    });
    const practice = entries.filter(entry => entry.errors || entry.misses)
      .sort((a, b) => b.priority - a.priority ||
        (b.latest.errors || 0) - (a.latest.errors || 0) ||
        b.misses / b.attempts - a.misses / a.attempts ||
        b.errors / b.attempts - a.errors / a.attempts || a.word.localeCompare(b.word))
      .slice(0, 3);
    return { entries, practice, clean: entries.filter(entry => entry.cleanFinish).length,
      completed: entries.filter(entry => entry.latest.success).length };
  }

  function showSummary(result) {
    const feedback = buildFeedback(result.wordResults || []);
    const wordObjects = new Map((result.words || []).map(word => [word.word, word]));
    document.getElementById('sum-score').textContent = result.score;
    document.getElementById('sum-words').textContent = feedback.entries.length;
    document.getElementById('sum-accuracy').textContent = `${feedback.completed}/${feedback.entries.length}`;
    document.getElementById('sum-streak').textContent = result.maxStreak;
    const positive = document.getElementById('sum-positive');
    positive.textContent = !feedback.entries.length ? 'Ready when you are. Try a round to see your progress.'
      : feedback.clean ? `You finished ${feedback.clean} ${feedback.clean === 1 ? 'word' : 'words'} without mistakes!`
      : 'Good effort! Every try helps you practise your spellings.';
    document.getElementById('sum-completed-note').textContent = 'Based on your latest attempt at each word.';

    const focus = document.getElementById('sum-practice-list');
    focus.replaceChildren();
    document.getElementById('sum-practice-title').textContent = feedback.practice.length ? "Let's practise these" :
      feedback.entries.length ? 'Great spelling this round!' : 'Your next step';
    document.getElementById('sum-practice-note').textContent = feedback.practice.length
      ? 'A short round with just these words, one try each.'
      : feedback.entries.length ? 'You completed every word without mistakes. Try another pack when you are ready.'
      : 'Choose a pack and give it a go.';

    function spelling(word) {
      const label = document.createElement('span');
      label.className = 'summary-spelling';
      const pattern = wordObjects.get(word)?.spellingCard?.pattern;
      let regex;
      try { if (pattern) regex = new RegExp(pattern, 'gi'); } catch { /* Show plain spelling. */ }
      let cursor = 0;
      if (regex) for (const match of word.matchAll(regex)) {
        if (!match[0]) continue;
        label.append(document.createTextNode(word.slice(cursor, match.index)));
        const mark = document.createElement('mark');
        mark.textContent = match[0];
        label.append(mark);
        cursor = match.index + match[0].length;
      }
      label.append(document.createTextNode(word.slice(cursor)));
      return label;
    }

    feedback.practice.forEach(entry => {
      const card = document.createElement('div');
      card.className = 'practice-word';
      const copy = document.createElement('div');
      copy.append(spelling(entry.word));
      const reason = document.createElement('p');
      reason.textContent = entry.cleanFinish ? 'You got it right on your latest try.'
        : !entry.latest.success ? 'A little more practice will help.' : 'Try it again with fewer typing mistakes.';
      copy.append(reason);
      const listen = document.createElement('button');
      listen.className = 'btn btn-ghost';
      listen.textContent = 'Hear word';
      listen.setAttribute('aria-label', `Hear ${entry.word}`);
      const word = wordObjects.get(entry.word);
      listen.disabled = !word?.wordAudio || !settings.ttsEnabled;
      listen.onclick = () => Audio.speakWord(word);
      card.append(copy, listen);
      focus.append(card);
    });

    const practise = document.getElementById('btn-practise-words');
    practise.hidden = feedback.practice.length === 0;
    practise.onclick = () => window.Game?.practise(feedback.practice.map(entry => entry.word));
    const list = document.getElementById('sum-word-list');
    list.replaceChildren();
    for (const category of ['Spelled without mistakes', 'Needed a little help', 'Still practising']) {
      const entries = feedback.entries.filter(entry => entry.category === category);
      if (!entries.length) continue;
      const heading = document.createElement('h4');
      heading.textContent = category;
      list.append(heading);
      entries.forEach(entry => {
        const row = document.createElement('div');
        row.className = `sum-word-item ${category === 'Still practising' ? 'miss' : 'success'}`;
        row.append(spelling(entry.word));
        if (entry.cleanFinish && (entry.errors || entry.misses)) {
          const note = document.createElement('small');
          note.textContent = 'Finished without mistakes';
          row.append(note);
        }
        list.append(row);
      });
    }
    document.getElementById('btn-play-again').onclick = () => { Audio.stopSpeech(); window.Game?.restart(); };
    document.getElementById('btn-back-home').onclick = () => { Audio.stopSpeech(); showScreen('start'); };
    showScreen('summary');
    document.getElementById('screen-summary').scrollTop = 0;
  }

  return {
    init, showScreen, showOverlay, hideOverlay,
    buildPackList, showSummary, buildFeedback, refreshCustomList,
  };
})();
