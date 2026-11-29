const UI = (() => {
  let settings = {};
  let onPackSelected = null;
  let onSettingsChanged = null;

  /* ── Screens ───────────────────────────────── */
  function setSettings(value) { settings = value; _applyTheme(settings.theme); }

  const byId = id => document.getElementById(id);
  const pictures = ['🦊','🐸','🐼','🐙','🐯','🐨','🐧','🦁','🐢','🦉','🐳','🦄'];
  const avatars = new Map();
  let selectedPack, modalOpener;
  let available = [];
  let typeLabels = {};
  const packWords = new Map();

  /* Parsed words for a pack, loaded once per page. */
  function loadWords(pack) {
    if (!packWords.has(pack.id)) {
      const raw = pack._raw ? Promise.resolve(pack._raw) : WordLoader.loadPack(pack.path);
      const words = raw.then(data => ({meta: data.meta || {}, words: WordLoader.parsePack(data, pack.id)}));
      words.catch(() => packWords.delete(pack.id));
      packWords.set(pack.id, words);
    }
    return packWords.get(pack.id);
  }

  function yearLabel(type) {
    const year = type?.match(/^year-(\d+)$/)?.[1];
    return typeLabels[type] || (year ? 'Year ' + year : type === 'custom' ? 'My spelling lists' : type || '');
  }

  let pickVersion = 0;
  function pickPack(pack) {
    selectedPack = pack;
    const version = ++pickVersion;
    const year = pack?.type?.match(/^year-(\d+)$/)?.[1];
    byId('activity-name').textContent = pack ? pack.name : 'Choose your spelling list';
    byId('activity-examples').textContent = '';
    byId('activity-curriculum').textContent = pack && year ? 'Year ' + year : '';
    byId('start-practice').disabled = !pack;
    byId('start-flight').disabled = !pack || !navigator.onLine;
    byId('pack-error').textContent = '';
    if (!pack || typeof WordLoader === 'undefined') return;
    /* Lead with the spelling pattern and real words; keep the curriculum title underneath. */
    loadWords(pack).then(({meta, words}) => {
      if (version !== pickVersion) return;
      const label = meta.spelling_card?.label;
      if (label) {
        byId('activity-name').textContent = label;
        byId('activity-curriculum').textContent = (year ? 'Year ' + year + ' · ' : '') + pack.name;
      }
      byId('activity-examples').textContent = words.slice(0, 3).map(word => word.word).join(' · ');
    }).catch(() => { /* Keep the pack name; play() reports load errors. */ });
  }
  async function play(pack, mode, names) {
    const profile = Records.getUser();
    try { await onPackSelected(pack, mode, names); }
    catch { if (Records.getUser() === profile) byId('pack-error').textContent = 'These words could not load. Try again or choose other words.'; }
  }
  function renderMyWords() {
    const list = byId('my-word-list');
    list.replaceChildren();
    const entries = Object.values(Records.loadProgress()).sort((a,b) => b.lastSeen - a.lastSeen);
    for (const entry of entries.slice(0,8)) {
      const pack = available.find(p => p.id === entry.packId);
      if (!pack) continue;
      const button = document.createElement('button');
      button.className = 'btn btn-ghost';
      button.textContent = entry.wordId;
      button.onclick = () => play(pack,'spelling',[entry.wordId]);
      list.append(button);
    }
    if (!list.childElementCount) list.textContent = 'Words you practise will appear here.';
  }

  /* A profile keeps the same picture when other players are added:
     an explicit `avatar` wins, otherwise the picture comes from the profile ID. */
  function assignAvatars(profiles) {
    const hash = id => [...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
    const taken = new Set(profiles.map(profile => profile.avatar).filter(Boolean));
    for (const profile of profiles) if (profile.avatar) avatars.set(profile.id, profile.avatar);
    for (const profile of [...profiles].filter(p => !p.avatar).sort((a, b) => a.id.localeCompare(b.id))) {
      let index = hash(profile.id) % pictures.length;
      for (let step = 0; step < pictures.length && taken.has(pictures[index]); step++) index = (index + 1) % pictures.length;
      taken.add(pictures[index]);
      avatars.set(profile.id, pictures[index]);
    }
  }

  function buildUserPicker(profiles, onSelect) {
    const list = document.getElementById('user-list');
    list.replaceChildren();
    assignAvatars(profiles);
    profiles.forEach(profile => {
      const button = document.createElement('button');
      button.className = 'btn btn-ghost user-card';
      const picture = document.createElement('span');
      picture.className = 'user-avatar';
      picture.setAttribute('aria-hidden', 'true');
      picture.textContent = avatars.get(profile.id);
      const name = document.createElement('strong');
      name.textContent = profile.display_name;
      const year = document.createElement('small');
      year.textContent = profile.year_group ? `Year ${profile.year_group}` : '';
      button.append(picture, name, year);
      button.onclick = () => Promise.resolve(onSelect(profile)).catch(error => {
        byId('user-load-error').textContent = `Could not open ${profile.display_name}: ${error.message}`;
      });
      list.append(button);
    });
  }

  function configureUser(profile, manifest) {
    document.getElementById('current-user').textContent = `${avatars.get(profile.id)} ${profile.display_name}`;
    document.getElementById('user-year').value = profile.year_group ?? '';
    const others = document.getElementById('show-other-years');
    others.checked = false;
    selectedPack = null;
    for (const el of document.querySelectorAll('#screen-start details')) el.open = false;
    const latest = Records.loadSessions()[0];
    byId('return-note').hidden = latest?.endReason !== 'interrupted';
    byId('return-note').textContent = 'Your spelling was saved. You can start a new round.';
    byId('start-practice').onclick = () => play(selectedPack,'spelling');
    byId('start-flight').onclick = () => play(selectedPack,'adventure');
    byId('my-words').ontoggle = () => { if (byId('my-words').open) renderMyWords(); };
    const rebuild = () => buildPackList(manifest, Records.loadCustomPacks());
    document.getElementById('user-year').onchange = event => {
      Profiles.setYearGroup(profile, event.target.value ? Number(event.target.value) : null);
      rebuild();
    };
    others.onchange = rebuild;
    window.ononline = rebuild;
    window.onoffline = rebuild;
    return rebuild();
  }

  function showScreen(name) {
    document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
    const el = document.getElementById(`screen-${name}`);
    if (!el) return;
    el.classList.add('active');
    const heading = el.querySelector('h1,h2');
    const target = heading?.getClientRects().length && heading.textContent ? heading : el;
    target.tabIndex = -1;
    target.focus({preventScroll:true});
  }

  function showOverlay(name) {
    const overlay = byId('overlay-' + name);
    modalOpener = document.activeElement;
    overlay.classList.remove('hidden');
    overlay.setAttribute('role','dialog');
    overlay.setAttribute('aria-modal','true');
    overlay.setAttribute('aria-label',name === 'pause' ? 'Paused' : 'Settings');
    for (const el of document.querySelectorAll('.screen.active, #adventure-hud')) el.inert = true;
    overlay.querySelector('button').focus();
  }

  function hideOverlay(name) {
    document.getElementById(`overlay-${name}`)?.classList.add('hidden');
    for (const el of document.querySelectorAll('.screen.active, #adventure-hud')) el.inert = false;
    modalOpener?.focus();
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
    for (const overlay of document.querySelectorAll('.overlay')) {
      overlay.onkeydown = event => {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          overlay.querySelector('button').click();
        } else if (event.key === 'Tab') {
          const controls = [...overlay.querySelectorAll('input,select,button')].filter(el => !el.disabled && el.getClientRects().length);
          const first = controls[0], last = controls.at(-1);
          if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
          if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
        }
      };
    }
  }

  /* ── Word Pack List ────────────────────────── */
  async function buildPackList(manifest, customPacks) {
    const container = document.getElementById('pack-list');
    container.innerHTML = '';

    const builtInByType = {};
    typeLabels = manifest.type_labels || {};
    const byPack = Records.getStats?.().byPack || {};
    const lastPackId = Records.loadSessions()[0]?.packId;
    const profile = Records.getUser?.();
    const showOthers = document.getElementById('show-other-years')?.checked;
    const builtIns = manifest.packs || [];
    const matchingYear = builtIns.filter(pack => pack.type === 'year-' + profile?.year_group);
    const packsForYear = showOthers || !matchingYear.length ? builtIns : matchingYear;
    const custom = customPacks.map(raw => ({id:raw.meta.id, name:raw.meta.name || raw.meta.id, type:'custom', _raw:raw}));
    available = [...builtIns, ...custom];
    const choices = [...packsForYear, ...custom];
    const last = Records.loadSessions().find(session => choices.some(pack => pack.id === session.packId));
    const chosen = choices.find(pack => pack.id === selectedPack?.id) || choices.find(pack => pack.id === last?.packId);
    pickPack(chosen || matchingYear[0]);
    if (!selectedPack) byId('choose-pack').open = true;
    byId('start-flight').querySelector('small').textContent = navigator.onLine ? 'Fly, then spell to recharge' : 'Connect to fly';
    packsForYear.forEach(p => { (builtInByType[p.type] ??= []).push(p); });
    const status = pack => ({practised: byPack[pack.id]?.practised || 0, last: pack.id === lastPackId});

    for (const [type, packs] of Object.entries(builtInByType)) {
      _appendSectionTitle(container, yearLabel(type));
      packs.forEach(pack => _appendPackCard(container, pack, status(pack)));
    }

    if (custom.length > 0) {
      _appendSectionTitle(container, yearLabel('custom'));
      custom.forEach(pack => _appendPackCard(container, {...pack, icon: pack._raw.meta.icon || '⭐'}, status(pack)));
    }

  }

  function _appendSectionTitle(container, label) {
    const el = document.createElement('div');
    el.className = 'pack-section-title';
    el.textContent = label;
    container.appendChild(el);
  }

  let packCardCount = 0;
  function _appendPackCard(container, pack, status = {}) {
    const card = document.createElement('button');
    card.className = 'pack-card';
    /* The accessible name stays the list name; progress is its description. */
    card.setAttribute('aria-label', pack.name);
    const icon = document.createElement('span');
    icon.className = 'pack-icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = pack.icon || '📚';
    const info = document.createElement('span');
    info.className = 'pack-info';
    const name = document.createElement('span');
    name.className = 'pack-name';
    name.textContent = pack.name;
    const meta = document.createElement('span');
    meta.className = 'pack-meta';
    meta.id = `pack-meta-${++packCardCount}`;
    meta.textContent = status.practised
      ? `${status.practised} ${status.practised === 1 ? 'word' : 'words'} practised` : 'Not started yet';
    info.append(name, meta);
    card.append(icon, info);
    if (status.last) {
      const badge = document.createElement('span');
      badge.className = 'pack-badge';
      badge.textContent = 'Last played';
      badge.id = meta.id + '-last';
      card.append(badge);
      card.classList.add('is-last');
    }
    card.setAttribute('aria-describedby', status.last ? `${meta.id} ${meta.id}-last` : meta.id);
    card.onclick = () => {
      pickPack(pack);
      byId('choose-pack').open = false;
      byId('start-practice').focus();
    };
    container.appendChild(card);
  }

  /* ── In-app dialog (replaces alert/confirm) ── */
  function ask({title, message, ok = 'OK', cancel = 'Cancel', danger = false, confirmText = ''}) {
    const dialog = byId('app-dialog');
    const input = byId('app-dialog-input');
    const okButton = byId('app-dialog-ok');
    byId('app-dialog-title').textContent = title;
    byId('app-dialog-message').textContent = message;
    byId('app-dialog-confirm-label').hidden = !confirmText;
    byId('app-dialog-confirm-hint').textContent = confirmText ? `Type ${confirmText} to confirm.` : '';
    input.value = '';
    byId('app-dialog-cancel').hidden = !cancel;
    byId('app-dialog-cancel').textContent = cancel || '';
    okButton.textContent = ok;
    okButton.className = `btn ${danger ? 'btn-danger' : 'btn-primary'}`;
    const matches = () => !confirmText || input.value.trim().toLowerCase() === confirmText.toLowerCase();
    okButton.disabled = !matches();
    input.oninput = () => { okButton.disabled = !matches(); };
    const opener = document.activeElement;
    return new Promise(resolve => {
      dialog.onclose = () => {
        dialog.onclose = null;
        opener?.focus?.();
        resolve(dialog.returnValue === 'ok' && matches());
      };
      dialog.returnValue = '';
      dialog.showModal();
      (confirmText ? input : cancel ? byId('app-dialog-cancel') : okButton).focus();
    });
  }
  const notify = (title, message) => ask({title, message, cancel: null});

  /* ── Settings ──────────────────────────────── */
  function _bindSettings() {
    let resumeAfterSettings = false;
    document.getElementById('btn-open-settings')?.addEventListener('click', () => {
      resumeAfterSettings = false;
      byId('adult-settings').hidden = resumeAfterSettings;
      _populateSettings();
      showOverlay('settings');
    });
    document.getElementById('btn-pause-settings')?.addEventListener('click', () => {
      resumeAfterSettings = true;
      byId('adult-settings').hidden = resumeAfterSettings;
      _populateSettings();
      hideOverlay('pause');
      showOverlay('settings');
    });
    document.getElementById('btn-settings-close')?.addEventListener('click', () => {
      _readSettings();
      hideOverlay('settings');
      if (resumeAfterSettings) {
        resumeAfterSettings = false;
        showOverlay('pause');
      }
    });

    /* Custom pack upload */
    document.getElementById('set-upload-pack')?.addEventListener('change', async e => {
      const file = e.target.files[0];
      if (!file) return;
      const text = await file.text();
      const status = byId('upload-status');
      try {
        const pack = jsyaml.load(text);
        if (!pack?.meta?.id) throw new Error('Missing meta.id');
        Records.saveCustomPack(pack);
        packWords.delete(pack.meta.id);
        byId('user-year').dispatchEvent(new Event('change'));
        status.textContent = `Added "${pack.meta.name || pack.meta.id}".`;
        status.classList.remove('is-error');
        _renderCustomPackList();
        onSettingsChanged?.(settings);
      } catch (err) {
        status.textContent = `This file could not be added: ${err.message}`;
        status.classList.add('is-error');
      }
      e.target.value = '';
    });
  }

  function _populateSettings() {
    _set('set-keyboard',    settings.showKeyboard, 'check');
    _set('set-tts',         settings.ttsEnabled,   'check');
    _set('set-spell-on-miss', settings.spellOnMiss, 'check');
    _set('set-tts-speed',   settings.ttsSpeed);
    _set('set-sfx',         settings.sfxEnabled,   'check');
    _set('set-volume',      settings.volume);
    _set('set-speed',       settings.speed);
    _set('set-theme',       settings.theme);
    _set('set-giphy-key',   settings.giphyKey || '');
    byId('upload-status').textContent = '';
    _renderCustomPackList();
  }

  /* Accent and background music have no controls: recordings set the voice and
     no music file ships, so those stored values are left as they are. */
  function _readSettings() {
    settings.showKeyboard    = _get('set-keyboard', 'check');
    settings.ttsEnabled      = _get('set-tts',      'check');
    settings.spellOnMiss     = _get('set-spell-on-miss', 'check');
    settings.ttsSpeed        = parseFloat(_get('set-tts-speed'));
    settings.sfxEnabled      = _get('set-sfx',      'check');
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
    container.replaceChildren();
    for (const pack of packs) {
      const row = document.createElement('div');
      row.className = 'custom-pack-item';
      const label = document.createElement('span');
      label.textContent = pack.meta.name || pack.meta.id;
      const remove = document.createElement('button');
      remove.className = 'btn btn-ghost';
      remove.textContent = 'Remove';
      remove.setAttribute('aria-label', `Remove ${pack.meta.name || pack.meta.id}`);
      remove.onclick = async () => {
        if (!await ask({title: 'Remove this spelling list?', message: `"${pack.meta.name || pack.meta.id}" will no longer appear in the lists. Progress already saved is kept.`, ok: 'Remove', danger: true})) return;
        Records.removeCustomPack(pack.meta.id);
        packWords.delete(pack.meta.id);
        _renderCustomPackList();
        byId('user-year').dispatchEvent(new Event('change'));
      };
      row.append(label,remove);
      container.append(row);
    }
  }

  function refreshCustomList() { _renderCustomPackList(); }

  function _applyTheme(theme) {
    document.body.dataset.theme = theme || 'dark';
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'light' ? '#f6f4ec' : '#162338');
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
    document.getElementById('btn-export-legacy')?.addEventListener('click', () => Records.exportLegacy());
    document.getElementById('btn-export-data')?.addEventListener('click', () => {
      Records.exportAll();
    });
    document.getElementById('import-user-data')?.addEventListener('change', async event => {
      const file = event.target.files[0];
      if (!file) return;
      const user = Records.getUser();
      try {
        const data = JSON.parse(await file.text());
        if (Records.getUser()?.id !== user.id) throw new Error('The selected user changed. Try again.');
        Records.validateBackup(data);
        if (!await ask({title: `Restore ${user.display_name}'s backup?`,
          message: `This replaces the learning data for ${user.display_name} on this device with the backup file.`,
          ok: 'Restore backup'})) return;
        Records.importAll(data);
        if (data.user && 'year_group' in data.user) Profiles.setYearGroup(user, data.user.year_group);
        settings = Records.loadSettings();
        setSettings(settings);
        onSettingsChanged?.(settings);
        document.getElementById('user-year').value = user.year_group ?? '';
        document.getElementById('user-year').dispatchEvent(new Event('change'));
        _renderRecords();
      } catch (error) { await notify('Backup not restored', error.message); }
      finally { event.target.value = ''; }
    });
    document.getElementById('btn-reset-data')?.addEventListener('click', async () => {
      const name = Records.getUser?.()?.display_name || 'this player';
      if (await ask({title: `Reset ${name}'s progress?`,
        message: `All saved spelling progress for ${name} on this device will be deleted. This cannot be undone. Save a backup first if you may need it.`,
        ok: 'Reset progress', danger: true, confirmText: name})) {
        Records.resetAll();
        _renderRecords();
      }
    });
  }

  function _renderRecords() {
    const stats = Records.getStats();
    const legacy = document.getElementById('btn-export-legacy');
    if (legacy) legacy.hidden = !Records.hasLegacyData?.();
    const title = document.getElementById('records-title');
    if (title) title.textContent = Records.getUser?.() ? `${Records.getUser().display_name}'s progress` : 'Your progress';
    const metrics = document.getElementById('rec-progress-stats');
    if (metrics) {
      metrics.replaceChildren();
      for (const [label, value] of [['Words practised', stats.practised || 0], ['Clean spelling attempts', stats.cleanAttempts || 0],
        ['Consistently correct', stats.consistentlyCorrect || 0], ['Improving', stats.improving || 0],
        ['Still practising', stats.stillPractising || 0],
        ['Recent clean attempts', stats.recentAccuracy == null ? 'No rounds yet' : `${stats.recentAccuracy}%`],
        ['Recent change', stats.recentChange == null ? 'More rounds needed' : `${stats.recentChange >= 0 ? '+' : ''}${stats.recentChange} points`]]) {
        const item = document.createElement('div');
        item.className = 'metric' + (/^[+-]?\d/.test(String(value)) ? '' : ' is-text');
        const number = document.createElement('strong'); number.textContent = value;
        const caption = document.createElement('span'); caption.textContent = label;
        item.append(number, caption);
        metrics.append(item);
      }
    }
    const packs = document.getElementById('rec-pack-progress');
    if (packs) {
      packs.replaceChildren();
      Object.entries(stats.byPack || {}).forEach(([id, progress]) => {
        const pack = available.find(p => p.id === id);
        const item = document.createElement('div');
        item.className = 'rec-pack';
        const title = document.createElement('p');
        title.className = 'rec-pack-name';
        title.textContent = pack ? `${yearLabel(pack.type)} · ${pack.name}` : id;
        const bar = document.createElement('progress');
        bar.max = Math.max(1, progress.practised);
        bar.value = progress.consistentlyCorrect;
        bar.setAttribute('aria-label', `${pack?.name || id}: consistently correct`);
        const note = document.createElement('p');
        note.className = 'rec-pack-note';
        note.textContent = `${progress.consistentlyCorrect} of ${progress.practised} practised ${progress.practised === 1 ? 'word' : 'words'} consistently correct`;
        item.append(title, bar, note);
        packs.append(item);
      });
      if (!packs.childElementCount) packs.textContent = 'No spelling lists practised yet.';
    }
    document.getElementById('rec-streak').textContent  = stats.streak;
    document.getElementById('rec-total').textContent   = stats.totalWords;
    document.getElementById('rec-sessions').textContent = stats.sessions;

    /* Calendar: five Monday-to-Sunday weeks ending with this week */
    const cal = document.getElementById('rec-calendar');
    cal.replaceChildren();
    const today = new Date();
    today.setHours(12, 0, 0, 0);
    const start = new Date(today);
    start.setDate(start.getDate() - ((today.getDay() + 6) % 7) - 28);
    const dateText = new Intl.DateTimeFormat(undefined, {weekday: 'long', day: 'numeric', month: 'long'});
    for (let i = 0; i < 35; i++) {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      const div = document.createElement('div');
      div.setAttribute('role', 'listitem');
      if (d > today) { div.className = 'rec-day future'; div.setAttribute('aria-hidden', 'true'); cal.appendChild(div); continue; }
      const ds = Records.localDate ? Records.localDate(d) : d.toISOString().slice(0, 10);
      const practised = stats.allDates.includes(ds);
      const isToday = d.toDateString() === today.toDateString();
      div.className = 'rec-day' + (practised ? ' active' : '') + (isToday ? ' today' : '');
      div.textContent = d.getDate();
      div.setAttribute('aria-label', `${dateText.format(d)}${isToday ? ' (today)' : ''}: ${practised ? 'practised' : 'no practice'}`);
      cal.appendChild(div);
    }

    /* Words to revisit, each with a way to hear it and practise it */
    const ww = document.getElementById('rec-weak-words');
    ww.replaceChildren();
    stats.weakWords.forEach(record => {
      const item = document.createElement('div');
      item.className = 'rec-weak-item';
      const copy = document.createElement('span');
      copy.className = 'rec-weak-copy';
      const word = document.createElement('strong'); word.textContent = record.wordId;
      const errors = document.createElement('small'); errors.className = 'error-count';
      errors.textContent = `${record.letterErrors} typing ${record.letterErrors === 1 ? 'mistake' : 'mistakes'}`;
      copy.append(word, errors);
      item.append(copy);
      const pack = available.find(p => p.id === record.packId);
      if (pack) {
        const hear = document.createElement('button');
        hear.className = 'btn btn-ghost';
        hear.textContent = 'Hear';
        hear.setAttribute('aria-label', `Hear ${record.wordId}`);
        hear.disabled = !settings.ttsEnabled;
        hear.onclick = async () => {
          try {
            const found = (await loadWords(pack)).words.find(w => w.word === record.wordId);
            if (found) Audio.speakWord(found);
          } catch { /* Recording unavailable; the button simply does nothing. */ }
        };
        const practise = document.createElement('button');
        practise.className = 'btn btn-ghost';
        practise.textContent = 'Practise';
        practise.setAttribute('aria-label', `Practise ${record.wordId}`);
        practise.onclick = () => play(pack, 'spelling', [record.wordId]);
        item.append(hear, practise);
      }
      ww.append(item);
    });
    if (!stats.weakWords.length) ww.textContent = 'No words need extra attention yet.';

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
      entry.assisted ||= !!attempt.assisted;
      entry.errors += attempt.errors || 0;
      entry.misses += attempt.success ? 0 : 1;
      entry.latest = attempt;
      words.set(attempt.word, entry);
    });
    const entries = Array.from(words.values());
    entries.forEach(entry => {
      entry.cleanFinish = entry.latest.success && !entry.latest.errors && !entry.latest.assisted;
      entry.category = !entry.latest.success ? 'Still practising'
        : entry.assisted || entry.errors || entry.misses ? 'Needed a little help' : 'Spelled without mistakes';
      entry.priority = !entry.latest.success ? 3 : entry.latest.errors ? 2 : 1;
    });
    const practice = entries.filter(entry => entry.assisted || entry.errors || entry.misses)
      .sort((a, b) => b.priority - a.priority ||
        (b.latest.errors || 0) - (a.latest.errors || 0) ||
        b.misses / b.attempts - a.misses / a.attempts ||
        b.errors / b.attempts - a.errors / a.attempts || a.word.localeCompare(b.word))
      .slice(0, 3);
    return { entries, practice, clean: entries.filter(entry => entry.cleanFinish).length,
      completed: entries.filter(entry => entry.latest.success).length };
  }

  function showSummary(result) {
    byId('sum-title').textContent = result.endReason === 'ended_early' ? (result.wordResults?.length ? 'Practice saved' : 'See you soon') : 'Round complete';
    byId('screen-summary').querySelector('details').open = false;
    const arcade = document.getElementById('sum-arcade');
    arcade.hidden = !result.adventure;
    arcade.textContent = result.adventure
      ? `Space Shooter: ${result.adventure.arcadeScore} points · ${Math.round(result.adventure.activeGameMs / 1000)} seconds flying` : '';
    const feedback = buildFeedback(result.wordResults || []);
    const wordObjects = new Map((result.words || []).map(word => [word.word, word]));
    document.getElementById('sum-score').textContent = result.score;
    document.getElementById('sum-words').textContent = feedback.entries.length;
    document.getElementById('sum-accuracy').textContent = `${feedback.completed}/${feedback.entries.length}`;
    document.getElementById('sum-streak').textContent = result.maxStreak;
    const positive = document.getElementById('sum-positive');
    positive.textContent = !feedback.entries.length ? 'Ready when you are. Try a round to see your progress.'
      : feedback.clean ? `You finished ${feedback.clean} ${feedback.clean === 1 ? 'word' : 'words'} without mistakes!`
      : 'You practised ' + feedback.entries.length + (feedback.entries.length === 1 ? ' word.' : ' different words.');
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

    const featured = feedback.practice[0] || feedback.entries[0];
    if (featured) {
      const entry = featured;
      const card = document.createElement('div');
      card.className = 'practice-word';
      const copy = document.createElement('div');
      copy.append(spelling(entry.word));
      const reason = document.createElement('p');
      reason.textContent = entry.cleanFinish ? 'You got it right on your latest try.'
        : !entry.latest.success ? 'A little more practice will help.' : entry.assisted ? 'Try this word on your own.' : 'Try it again with fewer typing mistakes.';
      if (feedback.practice.length) copy.append(reason);
      const listen = document.createElement('button');
      listen.className = 'btn btn-ghost';
      listen.textContent = 'Hear word';
      listen.setAttribute('aria-label', `Hear ${entry.word}`);
      const word = wordObjects.get(entry.word);
      listen.disabled = !word?.wordAudio || !settings.ttsEnabled;
      listen.onclick = () => Audio.speakWord(word);
      card.append(copy, listen);
      focus.append(card);
    }

    const practise = document.getElementById('btn-practise-words');
    practise.hidden = feedback.practice.length === 0;
    /* One main action: targeted practice when there is some, otherwise another round. */
    byId('btn-play-again').className = `btn ${feedback.practice.length ? 'btn-ghost' : 'btn-primary'}`;
    practise.textContent = feedback.practice.length === 1 ? 'Practise this word' : 'Practise these ' + feedback.practice.length + ' words';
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
    document.getElementById('btn-back-home').onclick = () => {
      Audio.stopSpeech();
      byId('return-note').hidden = true;
      if (byId('my-words').open) renderMyWords();
      showScreen('start');
    };
    showScreen('summary');
    document.getElementById('screen-summary').scrollTop = 0;
  }

  return {
    init, setSettings, buildUserPicker, configureUser, showScreen, showOverlay, hideOverlay,
    buildPackList, showSummary, buildFeedback, refreshCustomList,
  };
})();
