/* Untimed, skippable introduction to every word in a pack. */
const RoundPreview = (() => {
  let current = null;

  function cancel() {
    if (!current) return;
    current.cancelled = true;
    current.release?.();
    Audio.stopSpeech();
  }

  function renderWord(container, word) {
    container.replaceChildren();
    const highlighted = new Set();
    const pattern = word.spellingCard?.pattern;
    if (pattern) {
      try {
        for (const match of word.word.matchAll(new RegExp(pattern, 'gi'))) {
          for (let i = match.index; i < match.index + match[0].length; i++) highlighted.add(i);
        }
      } catch { /* An invalid custom pattern still displays the complete spelling. */ }
    }
    Array.from(word.word).forEach((letter, index) => {
      const span = document.createElement('span');
      span.textContent = letter;
      span.className = highlighted.has(index) ? 'preview-letter spelling-pattern' : 'preview-letter';
      span.setAttribute('aria-hidden', 'true');
      container.append(span);
    });
    container.setAttribute('aria-label', word.word);
  }

  async function start(words, name) {
    cancel();
    const state = {cancelled: false, skipAll: false, release: null};
    current = state;
    const wordEl = document.getElementById('preview-word');
    const next = document.getElementById('btn-preview-next');
    const all = document.getElementById('btn-preview-all');
    document.getElementById('preview-pack').textContent = name || 'Your spelling words';
    next.onclick = () => { state.release?.(); Audio.stopSpeech(); };
    all.onclick = () => { state.skipAll = true; state.release?.(); Audio.stopSpeech(); };
    UI.showScreen('preview');
    try {
      for (let index = 0; index < words.length; index++) {
        if (state.cancelled || state.skipAll) break;
        const word = words[index];
        renderWord(wordEl, word);
        document.getElementById('preview-sentence').textContent = word.sentence || '';
        document.getElementById('preview-progress').textContent = `Word ${index + 1} of ${words.length}`;
        wordEl.classList.add('is-reading');
        Audio.prefetchWord(word);
        if (words[index + 1]) Audio.prefetchWord(words[index + 1]);
        const replay = document.getElementById('preview-replay');
        replay.onclick = () => { Audio.stopSpeech(); void Audio.speakWord(word); };
        replay.disabled = !word.wordAudio;
        next.hidden = index === words.length - 1;
        void Audio.speakWord(word);
        await new Promise(resolve => { state.release = resolve; });
        if (current === state) wordEl.classList.remove('is-reading');
        state.release = null;
      }
      return !state.cancelled;
    } finally {
      if (current === state) {
        current = null;
        next.onclick = null;
        all.onclick = null;
        document.getElementById('preview-replay').onclick = null;
        wordEl.classList.remove('is-reading');
      }
    }
  }

  return { start, cancel, renderWord };
})();
