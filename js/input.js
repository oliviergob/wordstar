const Input = (() => {
  let onKey = null;

  let acceptsKeys;
  function init(keyHandler, active) {
    onKey = keyHandler;
    acceptsKeys = active;
    window.addEventListener('keydown', _onPhysicalKey);
  }

  function destroy() {
    window.removeEventListener('keydown', _onPhysicalKey);
    onKey = null;
  }

  function _onPhysicalKey(e) {
    if (!onKey || !acceptsKeys?.()) return;
    if (e.key !== 'Escape' && e.target?.matches?.('input, textarea, select, [contenteditable=true]')) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Escape') { onKey('ESCAPE'); return; }
    if (e.key.length === 1 && /[a-zA-Z]/.test(e.key)) {
      e.preventDefault();
      onKey(e.key.toLowerCase());
    }
  }

  /* Called by virtual keyboard button clicks */
  function virtualKey(letter) {
    if (onKey) onKey(letter.toLowerCase());
  }

  return { init, destroy, virtualKey };
})();
