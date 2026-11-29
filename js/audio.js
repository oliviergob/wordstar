const Audio = (() => {
  let settings = null;
  let successSound = null;
  let failSound = null;
  let bgm = null;
  let bgmPlaying = false;

  const audioCache = new Map();
  let currentPlayback = null;
  let playbackVersion = 0;

  function init(s) {
    settings = s;

    if (typeof Howl !== 'undefined' && !successSound) {
      successSound = new Howl({ src: ['assets/sounds/success.mp3'], volume: 0.7, onloaderror: () => {} });
      failSound    = new Howl({ src: ['assets/sounds/fail.mp3'],    volume: 0.5, onloaderror: () => {} });
      bgm = new Howl({ src: ['assets/sounds/bgm.mp3'], loop: true, volume: 0.25, onloaderror: () => { bgm = null; } });
    }
  }

  function _vol() { return settings?.volume ?? 0.8; }

  function _audio(url) {
    if (!url) return null;
    if (!audioCache.has(url)) {
      const audio = new window.Audio(url);
      audio.preload = 'auto';
      audioCache.set(url, audio);
    }
    return audioCache.get(url);
  }

  // Prefetch both clips without delaying gameplay or contacting speech services.
  function prefetchWord(word) {
    _audio(word?.wordAudio);
    _audio(word?.sentenceAudio);
    return Promise.resolve();
  }

  function stopSpeech() {
    playbackVersion++;
    if (currentPlayback) currentPlayback.finish(false);
  }

  function _play(url) {
    if (!settings?.ttsEnabled || !url) return Promise.resolve(false);
    const audio = _audio(url);
    return new Promise(resolve => {
      let done = false;
      let timer;
      const finish = ok => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        audio.removeEventListener('ended', ended);
        audio.removeEventListener('error', failed);
        audio.removeEventListener('playing', playing);
        audio.removeEventListener('waiting', waiting);
        audio.removeEventListener('stalled', waiting);
        audio.pause();
        if (currentPlayback?.audio === audio) currentPlayback = null;
        resolve(ok);
      };
      const ended = () => finish(true);
      const failed = () => finish(false);
      const playing = () => clearTimeout(timer);
      const waiting = () => {
        clearTimeout(timer);
        timer = setTimeout(failed, 15000);
      };
      currentPlayback = { audio, finish };
      audio.addEventListener('ended', ended);
      audio.addEventListener('error', failed);
      audio.addEventListener('playing', playing);
      audio.addEventListener('waiting', waiting);
      audio.addEventListener('stalled', waiting);
      waiting();
      try {
        audio.currentTime = 0;
        audio.volume = _vol();
        audio.playbackRate = settings?.ttsSpeed ?? 1;
        Promise.resolve(audio.play()).catch(failed);
      } catch { failed(); }
    });
  }

  function speakWord(word) {
    stopSpeech();
    return _play(word?.wordAudio);
  }

  function speakSentence(word) {
    stopSpeech();
    return _play(word?.sentenceAudio);
  }

  async function speakExample(word) {
    stopSpeech();
    const version = playbackVersion;
    await _play(word?.wordAudio);
    if (version === playbackVersion) await _play(word?.sentenceAudio);
  }

  /* Per-letter pentatonic blip (Web Audio). */
  let _audioCtx = null;
  const PENTATONIC = [523.25, 587.33, 659.25, 783.99, 880.00, 1046.50]; /* C5 D5 E5 G5 A5 C6 */

  function playKeyBlip(letterIndex = 0) {
    if (!settings?.sfxEnabled) return;
    try {
      if (!_audioCtx) _audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      const ctx  = _audioCtx;
      if (ctx.state === 'suspended') ctx.resume();
      const now  = ctx.currentTime;
      const freq = PENTATONIC[Math.min(PENTATONIC.length - 1, letterIndex)];
      const osc  = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now);
      const peak = Math.max(0.0001, _vol() * 0.18);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(peak,    now + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.16);
    } catch { /* no-op */ }
  }

  /* ── Sound effects ─────────────────────────── */
  function playSuccess() {
    if (!settings?.sfxEnabled) return;
    if (successSound) { successSound.volume(_vol() * 0.7); successSound.play(); }
  }

  function playFail() {
    if (!settings?.sfxEnabled) return;
    if (failSound) { failSound.volume(_vol() * 0.5); failSound.play(); }
  }

  /* ── BGM ───────────────────────────────────── */
  function startBGM() {
    if (!settings?.bgmEnabled || !bgm || bgmPlaying) return;
    bgm.volume(_vol() * 0.25);
    bgm.play();
    bgmPlaying = true;
  }

  function stopBGM() {
    if (!bgm || !bgmPlaying) return;
    bgm.stop();
    bgmPlaying = false;
  }

  function updateVolume(vol) {
    if (currentPlayback) currentPlayback.audio.volume = vol;
    if (bgm && bgmPlaying) bgm.volume(vol * 0.25);
    if (successSound) successSound.volume(vol * 0.7);
    if (failSound) failSound.volume(vol * 0.5);
  }

  return { init, speakWord, speakSentence, speakExample, stopSpeech, prefetchWord, playSuccess, playFail, playKeyBlip, startBGM, stopBGM, updateVolume };
})();
