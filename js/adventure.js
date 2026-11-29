/* The shell owns energy and learning. Games only own their simulation. */
const Adventure = (() => {
  // openingFlight: the first flight is free, then each spelling block recharges the next one.
  const CONFIG = Object.freeze({ wordsPerBlock: 5, energyMs: 30000, intervals: 4, openingFlight: true });
  let active = false, phase = 'idle', previous = '', generation = 0;
  let sessionId, instanceId, game, frame, ready, readyResolve, readyReject, readyTimer;
  let remaining = 0, playedMs = 0, intervals = 0, last = 0, raf = 0, command = 0;
  let started = false, settings = {}, arcadeScore = 0, blocks = [], loadError = null;
  const pending = new Map();
  const el = id => document.getElementById(id);
  const envelope = (type, payload, commandId) => ({ protocol: 'worddrop-game', version: 1,
    sessionId, instanceId, commandId, type, payload });

  function init() {
    el('btn-adventure-pause').onclick = () => window.Game.pause();
    el('btn-adventure-exit').onclick = () => window.Game.endSession();
    el('btn-adventure-launch').onclick = () => launch().catch(fail);
    el('btn-adventure-retry').onclick = () => {
      if (remaining <= 0 && started) {
        intervals++;
        if (intervals >= CONFIG.intervals) { void end('completed'); return; }
        loadGame(); phase = 'spelling';
        window.Game.continueSpelling();
        return;
      }
      loadGame();
      phase = 'loading';
      showStage('Loading your ship…');
      ready.then(() => { if (active && phase === 'loading') offerLaunch(); }).catch(fail);
    };
    window.addEventListener('message', receive);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && active) window.Game.pause();
    });
    window.addEventListener('blur', () => {
      // Moving focus into our iframe also blurs the parent window.
      setTimeout(() => {
        if (active && document.activeElement !== frame) window.Game.pause();
      }, 0);
    });
  }

  function begin(id, value) {
    dispose();
    active = true; sessionId = id; settings = value;
    phase = 'spelling'; playedMs = intervals = arcadeScore = 0; blocks = [];
    remaining = 0; started = false;
    el('adventure-hud').hidden = false;
    el('adventure-player').textContent = `${Records.getUser().display_name} · Space Shooter`;
    loadGame();
    if (!CONFIG.openingFlight) { progress(0); return; }
    remaining = CONFIG.energyMs; phase = 'loading';
    const token = generation;
    showStage('Loading your ship…'); progress(0);
    ready.then(() => { if (active && token === generation && phase === 'loading') offerLaunch(); })
      .catch(error => { if (active && token === generation) fail(error); });
  }

  function loadGame() {
    teardown();
    const token = ++generation;
    instanceId = crypto.randomUUID(); started = false; loadError = null;
    ready = new Promise((resolve, reject) => { readyResolve = resolve; readyReject = reject; });
    ready.catch(error => { loadError = error; }); // Loading may finish during spelling.
    readyTimer = setTimeout(() => readyReject(new Error('The game did not become ready.')), 10000);
    fetch('game-catalogue.json', { cache: 'no-cache' }).then(response => {
      if (!response.ok) throw Error('Could not load the game catalogue.');
      return response.json();
    }).then(catalogue => {
      if (!active || token !== generation) return;
      game = catalogue.games.find(entry => entry.id === 'space-shooter');
      if (!game || game.protocolVersion !== 1) throw Error('This game version is incompatible.');
      const url = new URL(game.entry, location.href);
      if (url.origin !== location.origin) throw Error('Game must be hosted on this site.');
      url.searchParams.set('embedded', '1');
      url.searchParams.set('sessionId', sessionId);
      url.searchParams.set('instanceId', instanceId);
      frame = document.createElement('iframe');
      frame.title = game.title;
      frame.src = url.href;
      frame.allow = 'autoplay';
      el('arcade-container').replaceChildren(frame);
    }).catch(error => { if (token === generation) readyReject(error); });
  }

  function receive(event) {
    const message = event.data;
    if (!active || !frame || event.origin !== location.origin || event.source !== frame.contentWindow ||
        !message || message.protocol !== 'worddrop-game' || message.version !== 1 ||
        message.sessionId !== sessionId || message.instanceId !== instanceId) return;
    if (message.type === 'READY') {
      if (!readyResolve) return;
      const resolve = readyResolve; readyResolve = null;
      send('INIT', { settings }).then(() => { clearTimeout(readyTimer); resolve(); }).catch(readyReject);
    } else if (message.type === 'ACK' && typeof message.commandId === 'string') {
      const request = pending.get(message.commandId);
      if (request) {
        if (Number.isFinite(message.payload?.score) && message.payload.score >= 0) arcadeScore = message.payload.score;
        clearTimeout(request.timer); pending.delete(message.commandId); request.resolve();
      }
    } else if (message.type === 'ROUND_RESULT' && Number.isFinite(message.payload?.score) && message.payload.score >= 0) {
      arcadeScore = message.payload.score;
    } else if (message.type === 'PAUSE_REQUEST') {
      window.Game.pause();
    } else if (message.type === 'ERROR') fail(new Error('The game encountered an error.'));
  }

  function send(type, payload = {}) {
    if (!frame?.contentWindow) return Promise.reject(Error('Game unavailable.'));
    const commandId = String(++command);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { pending.delete(commandId); reject(Error('The game stopped responding.')); }, 2000);
      pending.set(commandId, { resolve, reject, timer });
      frame.contentWindow.postMessage(envelope(type, payload, commandId), location.origin);
    });
  }

  function progress(count) {
    if (!active) return;
    const spelling = phase === 'spelling';
    el('charge-steps').hidden = !spelling;
    el('adventure-energy').hidden = spelling;
    if (spelling) Array.from(el('charge-steps').children || []).forEach((step,index) => {
      step.className = index < count ? 'done' : index === count ? 'current' : '';
    });
    el('adventure-energy').value = phase === 'spelling' ? 0 : remaining / CONFIG.energyMs * 100;
    el('adventure-label').textContent = phase === 'spelling'
      ? `${intervals ? 'Recharge your ship' : 'Charge your ship'} · Word ${Math.min(count + 1, CONFIG.wordsPerBlock)} of ${CONFIG.wordsPerBlock}`
      : `Energy: ${Math.ceil(remaining / 1000)}s · Flight ${Math.min(intervals + 1, CONFIG.intervals)} of ${CONFIG.intervals}`;
  }

  async function blockComplete(attemptCount) {
    if (!active || phase !== 'spelling') return;
    blocks.push({ attemptCount, completedAt: new Date().toISOString() });
    remaining = CONFIG.energyMs; phase = 'loading';
    window.Game.checkpoint?.();
    const token = generation;
    showStage('Loading your ship…'); progress(0);
    try {
      if (loadError) throw loadError;
      await ready;
      if (active && token === generation && phase === 'loading') offerLaunch();
    } catch (error) { if (active && token === generation) fail(error); }
  }

  function showStage(text) {
    UI.showScreen('arcade');
    el('arcade-message').hidden = false;
    el('btn-adventure-exit').hidden = true;
    el('arcade-status').textContent = text;
    el('btn-adventure-launch').hidden = true;
    el('btn-adventure-retry').hidden = true;
  }

  function offerLaunch() {
    phase = 'ready';
    showStage(started ? 'Your ship is recharged!' : blocks.length ? 'Your ship is charged!' : 'Your ship is ready!');
    el('btn-adventure-launch').hidden = false;
  }

  async function launch() {
    if (!active || phase !== 'ready') return;
    const token = generation;
    phase = 'countdown';
    el('btn-adventure-launch').hidden = true;
    for (let n = 3; n > 0; n--) {
      el('arcade-status').textContent = `Launch in ${n}…`;
      await new Promise(resolve => setTimeout(resolve, 1000));
      if (!active || token !== generation || phase !== 'countdown') return;
    }
    await send('SET_SETTINGS', { settings });
    if (!active || token !== generation || phase !== 'countdown') return;
    await send(started ? 'RESUME' : 'START');
    if (!active || token !== generation || phase !== 'countdown') return;
    started = true; phase = 'playing'; last = performance.now();
    el('arcade-message').hidden = true;
    frame.focus();
    raf = requestAnimationFrame(tick);
  }

  function account(now) {
    const elapsed = Math.min(remaining, Math.max(0, now - last));
    remaining -= elapsed; playedMs += elapsed; last = now;
  }

  function tick(now) {
    if (!active || phase !== 'playing') return;
    account(now); progress(0);
    if (remaining <= 0) { deplete().catch(fail); return; }
    raf = requestAnimationFrame(tick);
  }

  async function deplete() {
    phase = 'recharging';
    const token = generation;
    await send('PAUSE', { reason: 'recharge' });
    if (!active || token !== generation || phase !== 'recharging') return;
    intervals++;
    if (intervals >= CONFIG.intervals) { await end('completed'); return; }
    phase = 'spelling'; progress(0);
    window.Game.continueSpelling();
  }

  async function pause() {
    if (!active || ['paused', 'ending', 'error', 'spelling'].includes(phase)) return false;
    previous = phase;
    if (phase === 'playing') account(performance.now());
    phase = 'paused'; cancelAnimationFrame(raf);
    UI.showOverlay('pause');
    try { if (started) await send('PAUSE', { reason: 'user' }); }
    catch (error) { if (active) fail(error); }
    return true;
  }

  function resume() {
    if (!active || phase !== 'paused') return false;
    UI.hideOverlay('pause');
    if (previous === 'loading') {
      phase = 'loading'; showStage('Loading your ship…');
      ready.then(() => { if (active && phase === 'loading') offerLaunch(); }).catch(fail);
    } else if (previous === 'recharging' || remaining <= 0) {
      phase = 'recharging'; deplete().catch(fail);
    } else offerLaunch();
    return true;
  }

  async function end(reason = 'ended_early') {
    if (!active || phase === 'ending') return;
    if (phase === 'playing') account(performance.now());
    phase = 'ending'; cancelAnimationFrame(raf);
    const token = generation;
    try { if (started) await send('STOP', { reason }); } catch { /* Saved learning remains valid. */ }
    if (!active || token !== generation) return;
    const result = snapshot();
    dispose();
    window.Game.finishAdventure(reason, result);
  }

  function snapshot() {
    return { gameId: 'space-shooter', config: { ...CONFIG }, blocks: blocks.slice(),
      intervalsCompleted: intervals, activeGameMs: Math.round(playedMs), arcadeScore };
  }

  function fail(error) {
    if (!active || phase === 'ending') return;
    if (phase === 'spelling') {
      loadError = error; teardown();
      return; // Finish the learning block before offering game recovery.
    }
    cancelAnimationFrame(raf); phase = 'error'; teardown();
    UI.hideOverlay('pause');
    showStage('Your spelling is saved. Your ship could not load. Try again to start a new ship.');
    el('btn-adventure-exit').hidden = false;
    el('btn-adventure-retry').hidden = false;
    window.Game.checkpoint?.();
  }

  function teardown() {
    clearTimeout(readyTimer);
    readyResolve = null;
    if (readyReject) readyReject(Error('Game closed.'));
    readyReject = null;
    for (const request of pending.values()) { clearTimeout(request.timer); request.reject(Error('Game closed.')); }
    pending.clear(); frame?.remove(); frame = null;
  }

  function dispose() {
    active = false; generation++; cancelAnimationFrame(raf); teardown();
    el('adventure-hud').hidden = true;
  }

  function updateSettings(value) { settings = value; }

  return { CONFIG, init, begin, blockComplete, progress, pause, resume, end, snapshot, dispose, updateSettings,
    get active() { return active; }, get phase() { return phase; } };
})();
