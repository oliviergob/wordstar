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
        document.getElementById('preview-progress').textContent = `Word ${index + 1} of ${words.length}`;
        wordEl.classList.add('is-reading');
        Audio.prefetchWord(word);
        if (words[index + 1]) Audio.prefetchWord(words[index + 1]);
        let timer;
        let skipped = false;
        const skip = new Promise(resolve => {
          state.release = () => { skipped = true; clearTimeout(timer); resolve(); };
        });
        const started = performance.now();
        await Promise.race([Audio.speakWord(word), skip]);
        // Missing/muted clips still get a readable visual preview.
        if (!skipped && !state.cancelled && !state.skipAll) {
          await Promise.race([
            new Promise(resolve => { timer = setTimeout(resolve, Math.max(500, 1000 - (performance.now() - started))); }),
            skip,
          ]);
        }
        clearTimeout(timer);
        if (current === state) wordEl.classList.remove('is-reading');
        state.release = null;
      }
      return !state.cancelled;
    } finally {
      if (current === state) {
        current = null;
        next.onclick = null;
        all.onclick = null;
        wordEl.classList.remove('is-reading');
      }
    }
  }

  return { start, cancel };
})();
