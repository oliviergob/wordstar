const Records = (() => {
  const KEY_SESSIONS   = 'wordgame_sessions';
  const KEY_PROGRESS   = 'wordgame_progress';
  const KEY_SETTINGS   = 'wordgame_settings';
  const KEY_CUSTOM     = 'wordgame_custom_packs';
  const KEY_TURN       = 'wordgame_turn';
  let activeUser = null;
  function key(name) { return activeUser ? `wordstar:user:${activeUser.id}:${name}` : name; }
  function selectUser(profile) {
    if (typeof profile?.id !== 'string' || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(profile.id)) throw new Error('Invalid user ID.');
    activeUser = profile;
  }
  function getUser() { return activeUser; }
  function localDate(date = new Date()) {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
  }

  /* ── Settings ──────────────────────────────── */
  const DEFAULT_SETTINGS = {
    translationLang: 'off',
    showHints:       true,
    showKeyboard:    true,
    ttsEnabled:      true,
    accent:          'gb',     /* 'us' = American English, 'gb' = British English */
    spellOnMiss:     true,     /* spell word letter-by-letter when missed */
    ttsSpeed:        0.85,
    sfxEnabled:      true,
    bgmEnabled:      false,
    volume:          0.8,
    speed:           'gentle',
    theme:           'dark',
    giphyKey:        '',
  };

  function loadSettings() {
    const defaults = {...DEFAULT_SETTINGS};
    const configured = activeUser?.settings || {};
    if (['gentle','beginner','normal','fast','expert'].includes(configured.speed)) defaults.speed = configured.speed;
    if (typeof configured.playback_speed === 'number' && configured.playback_speed >= 0.5 && configured.playback_speed <= 1.5) defaults.ttsSpeed = configured.playback_speed;
    if (typeof configured.voice_enabled === 'boolean') defaults.ttsEnabled = configured.voice_enabled;
    try {
      const saved = localStorage.getItem(key(KEY_SETTINGS));
      if (!saved) return defaults;
      const preferences = JSON.parse(saved);
      delete preferences.playStyle; // Ignore the retired untimed presentation.
      return { ...defaults, ...preferences, translationLang:'off' };
    } catch { return { ...defaults }; }
  }

  function saveSettings(s) {
    localStorage.setItem(key(KEY_SETTINGS), JSON.stringify(s));
  }

  /* ── SM-2 Progress ─────────────────────────── */
  function loadProgress() {
    try {
      return JSON.parse(localStorage.getItem(key(KEY_PROGRESS)) || '{}');
    } catch { return {}; }
  }

  function saveProgress(p) {
    localStorage.setItem(key(KEY_PROGRESS), JSON.stringify(p));
  }

  function getRecord(progress, packId, wordId) {
    const key = `${packId}::${wordId}`;
    return progress[key] || {
      wordId, packId,
      attempts: 0, successes: 0, failures: 0, letterErrors: 0,
      firstSeen: 0, cleanAttempts: 0, cleanStreak: 0, latestResult: null,
      lastSeen: 0, interval: 1, easeFactor: 2.5, nextDue: 0
    };
  }

  function updateRecord(progress, rec, quality, currentTurn, outcome = null) {
    rec.attempts++;
    rec.lastSeen = Date.now();
    rec.firstSeen = rec.firstSeen || rec.lastSeen;
    const success = outcome?.success ?? quality >= 3;
    const errors = outcome?.errors ?? (quality === 5 ? 0 : null);
    const clean = success && !outcome?.assisted && errors === 0;
    rec.cleanAttempts = (rec.cleanAttempts || 0) + (clean ? 1 : 0);
    rec.cleanStreak = clean ? (rec.cleanStreak || 0) + 1 : 0;
    rec.latestResult = {success, assisted: !!outcome?.assisted, errors, at: rec.lastSeen};
    if (quality >= 3) {
      rec.successes++;
      rec.easeFactor = Math.max(1.3,
        rec.easeFactor + 0.1 - (5 - quality) * (0.08 + (5 - quality) * 0.02)
      );
      if (rec.successes === 1)      rec.interval = 2;
      else if (rec.successes === 2) rec.interval = 4;
      else rec.interval = Math.round(rec.interval * rec.easeFactor);
    } else {
      rec.failures++;
      rec.interval = 1;
    }
    rec.nextDue = currentTurn + rec.interval;
    const key = `${rec.packId}::${rec.wordId}`;
    progress[key] = rec;
    saveProgress(progress);
  }

  /* ── Sessions ──────────────────────────────── */
  function loadSessions() {
    try {
      return JSON.parse(localStorage.getItem(key(KEY_SESSIONS)) || '[]');
    } catch { return []; }
  }

  function saveSession(session) {
    const sessions = loadSessions();
    const existing = sessions.findIndex(item => item.id === session.id);
    if (existing >= 0) sessions[existing] = session;
    else sessions.unshift(session);
    localStorage.setItem(key(KEY_SESSIONS), JSON.stringify(sessions));
  }

  /* ── Turn counter ──────────────────────────── */
  function loadTurn()      { return parseInt(localStorage.getItem(key(KEY_TURN)) || '0', 10); }
  function incrementTurn() {
    const t = loadTurn() + 1;
    localStorage.setItem(key(KEY_TURN), String(t));
    return t;
  }

  /* ── Custom packs ──────────────────────────── */
  function loadCustomPacks() {
    try {
      return JSON.parse(localStorage.getItem(key(KEY_CUSTOM)) || '[]');
    } catch { return []; }
  }

  function saveCustomPack(pack) {
    const packs = loadCustomPacks();
    const idx = packs.findIndex(p => p.meta.id === pack.meta.id);
    if (idx >= 0) packs[idx] = pack; else packs.push(pack);
    localStorage.setItem(key(KEY_CUSTOM), JSON.stringify(packs));
  }

  function removeCustomPack(id) {
    const packs = loadCustomPacks().filter(p => p.meta.id !== id);
    localStorage.setItem(key(KEY_CUSTOM), JSON.stringify(packs));
  }

  /* ── Aggregate stats ───────────────────────── */
  function getStats() {
    const sessions = loadSessions();
    const progress = loadProgress();

    const today = localDate();
    const allDates = [...new Set(sessions.map(s => s.date))];
    const streak = _calcStreak(allDates, today);
    const totalWords = Object.values(progress).filter(r => r.successes > 0).length;

    const weakWords = Object.values(progress)
      .filter(r => r.letterErrors > 0)
      .sort((a, b) => b.letterErrors - a.letterErrors)
      .slice(0, 10);

    const entries = Object.values(progress);
    const cleanAttempts = entries.reduce((total, rec) => total + (rec.cleanAttempts || 0), 0);
    const attempts = entries.reduce((total, rec) => total + (rec.attempts || 0), 0);
    const consistentlyCorrect = entries.filter(rec => rec.cleanStreak >= 3).length;
    const improving = entries.filter(rec => rec.cleanStreak > 0 && rec.cleanStreak < 3).length;
    const recent = sessions.filter(session => Array.isArray(session.attempts)).slice(0, 5).flatMap(session => session.attempts);
    const recentAccuracy = recent.length ? Math.round(100 * recent.filter(attempt => attempt.success && !attempt.assisted && !attempt.errors).length / recent.length) : null;
    const previous = sessions.filter(session => Array.isArray(session.attempts)).slice(5, 10).flatMap(session => session.attempts);
    const previousAccuracy = previous.length ? Math.round(100 * previous.filter(attempt => attempt.success && !attempt.assisted && !attempt.errors).length / previous.length) : null;
    const recentChange = recentAccuracy !== null && previousAccuracy !== null ? recentAccuracy - previousAccuracy : null;
    const stillPractising = entries.filter(rec => !rec.cleanStreak).length;
    const byPack = {};
    entries.forEach(rec => {
      const pack = byPack[rec.packId] ||= {practised:0, consistentlyCorrect:0};
      pack.practised++;
      if (rec.cleanStreak >= 3) pack.consistentlyCorrect++;
    });
    return { streak, totalWords, sessions: sessions.length, allDates, weakWords,
      practised: entries.length, cleanAttempts, attempts, consistentlyCorrect, improving, recentAccuracy, recentChange, stillPractising, byPack };

  }

  function _calcStreak(sortedDates, today) {
    if (!sortedDates.includes(today)) return 0;
    const unique = [...new Set(sortedDates)].sort().reverse();
    let streak = 0;
    let cursor = new Date(today);
    for (const d of unique) {
      const expected = cursor.toISOString().slice(0, 10);
      if (d === expected) {
        streak++;
        cursor.setUTCDate(cursor.getUTCDate() - 1);
      } else break;
    }
    return streak;
  }

  /* ── Export ────────────────────────────────── */
  function backup() {
    return {schemaVersion: 1, exportedAt: new Date().toISOString(),
      user: activeUser ? {id:activeUser.id, display_name:activeUser.display_name, year_group:activeUser.year_group} : null,
      settings: loadSettings(), progress: loadProgress(), sessions: loadSessions(), turn: loadTurn(), customPacks: loadCustomPacks()};
  }

  function validateBackup(data) {
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Invalid backup.');
    if (data.schemaVersion != null && data.schemaVersion !== 1) throw new Error('Unsupported backup version.');
    if (data.user?.id && data.user.id !== activeUser?.id) throw new Error('Select the matching user before importing this backup.');
    for (const field of ['progress','settings']) {
      if (!data[field] || typeof data[field] !== 'object' || Array.isArray(data[field])) throw new Error(`Invalid ${field}.`);
    }
    if (!Array.isArray(data.sessions) || data.sessions.some(session => !session || typeof session !== 'object' || typeof session.date !== 'string')) throw new Error('Invalid sessions.');
    if (Object.values(data.progress).some(rec => !rec || typeof rec.wordId !== 'string' || typeof rec.packId !== 'string' || !Number.isInteger(rec.attempts) || rec.attempts < 0)) throw new Error('Invalid word progress.');
    for (const rec of Object.values(data.progress)) {
      for (const name of ['successes','failures','letterErrors','interval','easeFactor','nextDue']) {
        if (typeof rec[name] !== 'number' || !Number.isFinite(rec[name]) || rec[name] < 0) throw new Error('Invalid word scheduling data.');
      }
    }
    if (data.sessions.some(session => session.userId && session.userId !== activeUser?.id)) throw new Error('Session belongs to another user.');
    if (data.sessions.some(session => session.attempts && (!Array.isArray(session.attempts) || session.attempts.some(attempt =>
      !attempt || typeof attempt.word !== 'string' || typeof attempt.success !== 'boolean' || !Number.isInteger(attempt.errors) || attempt.errors < 0)))) throw new Error('Invalid session attempts.');
    if (data.settings.speed != null && !['gentle','beginner','normal','fast','expert'].includes(data.settings.speed)) throw new Error('Invalid speed setting.');
    for (const [name, minimum, maximum] of [['volume',0,1],['ttsSpeed',0.5,1.5]]) {
      if (data.settings[name] != null && (typeof data.settings[name] !== 'number' || !Number.isFinite(data.settings[name]) || data.settings[name] < minimum || data.settings[name] > maximum)) throw new Error('Invalid audio setting.');
    }
    if (data.turn != null && (!Number.isInteger(data.turn) || data.turn < 0)) throw new Error('Invalid turn.');
    if (data.customPacks != null && (!Array.isArray(data.customPacks) || data.customPacks.some(pack => !pack?.meta?.id || !Array.isArray(pack.words)))) throw new Error('Invalid custom packs.');
    if (data.user?.year_group != null && (!Number.isInteger(data.user.year_group) || data.user.year_group < 1 || data.user.year_group > 6)) throw new Error('Invalid year group.');
    return data;
  }

  function importAll(data) {
    if (!activeUser) throw new Error('Select a user first.');
    validateBackup(data);
    const writes = [[KEY_PROGRESS, data.progress], [KEY_SETTINGS, data.settings],
      [KEY_SESSIONS, data.sessions], [KEY_TURN, data.turn ?? 0], [KEY_CUSTOM, data.customPacks || []]];
    const previous = writes.map(([name]) => [key(name), localStorage.getItem(key(name))]);
    try {
      writes.forEach(([name, value]) => localStorage.setItem(key(name), JSON.stringify(value)));
    } catch (error) {
      previous.forEach(([name, value]) => value === null ? localStorage.removeItem(name) : localStorage.setItem(name, value));
      throw error;
    }
  }

  function hasLegacyData() { return [KEY_PROGRESS, KEY_SESSIONS].some(name => localStorage.getItem(name) !== null); }

  function exportLegacy() {
    const read = (name, fallback) => JSON.parse(localStorage.getItem(name) || JSON.stringify(fallback));
    const data = {schemaVersion:1, exportedAt:new Date().toISOString(), user:null,
      settings:read(KEY_SETTINGS, DEFAULT_SETTINGS), progress:read(KEY_PROGRESS, {}),
      sessions:read(KEY_SESSIONS, []), turn:Number(localStorage.getItem(KEY_TURN) || 0), customPacks:read(KEY_CUSTOM, [])};
    downloadBackup(data, 'legacy');
  }

  function exportAll() { downloadBackup(backup(), activeUser?.id || 'legacy'); }

  function downloadBackup(data, id) {
    const blob = new Blob([JSON.stringify(data, null, 2)], {type:'application/json'});
    const a = document.createElement('a');
    const url = URL.createObjectURL(blob);
    a.href = url;
    a.download = `wordstar-${id}-${localDate()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function resetAll() {
    [KEY_SESSIONS, KEY_PROGRESS, KEY_CUSTOM, KEY_TURN]
      .forEach(k => localStorage.removeItem(key(k)));
  }

  return {
    DEFAULT_SETTINGS, hasLegacyData, exportLegacy, selectUser, getUser, localDate, backup, validateBackup, importAll,
    loadSettings, saveSettings,
    loadProgress, saveProgress, getRecord, updateRecord,
    loadSessions, saveSession,
    loadTurn, incrementTurn,
    loadCustomPacks, saveCustomPack, removeCustomPack,
    getStats, exportAll, resetAll,
  };
})();
