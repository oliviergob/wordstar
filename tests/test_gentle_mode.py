"""Focused movement tests using installed Edge: python tests/test_gentle_mode.py."""
from pathlib import Path
from playwright.sync_api import sync_playwright
from browser_support import launch_browser

root = Path(__file__).resolve().parents[1]
source = (root / 'js/game.js').read_text(encoding='utf-8')
source = source.replace('return { boot,', """return { test: {
  setup(speed) {
    settings = {speed, ttsEnabled: true}; sessionFinished = false; running = true; lastTimestamp = 0;
    fallingItems = []; activeItem = null; nextPrefetched = null; nextWordDelay = 0; spawnTimer = 0;
  },
  spawn: _spawnWord, tick: _loop, wrong: _onWrongKey, finish: _onWordSuccess,
  count: () => fallingItems.length,
  configs: SPEED_CONFIGS,
  item: () => fallingItems[0],
  resetClock: () => { lastTimestamp = 0; },
}, boot,""")
source = source.replace("window.addEventListener('DOMContentLoaded', () => Game.boot());", '')
with sync_playwright() as p:
    browser = launch_browser(p, headless=True)
    page = browser.new_page()
    page.evaluate("""() => {
      window.requestAnimationFrame = () => 1;
      window.cancelAnimationFrame = () => {};
      window.Renderer = new Proxy({}, {get: (_, key) => () =>
        key === 'getDangerY' ? 10000 : key === 'getCanvasW' ? 600 : key === 'getSpawnY' ? 0 : undefined});
      window.UI = {showOverlay() {}, hideOverlay() {}};
      window.WordLoader = {resolveImage: async () => null, preloadImage: async () => null};
      window.WordEngine = {selectNext: () => ({word: 'caught'}), recordResult() {}};
      window.pending = [];
      window.replays = 0;
      window.Audio = {
        prefetchWord: async () => {},
        speakExample: () => new Promise(resolve => pending.push(resolve)),
        speakWord: () => { replays++; },
        stopSpeech: () => { pending.splice(0).forEach(resolve => resolve()); },
        stopBGM() {}, playSuccess() {},
      };
    }""")
    page.add_script_tag(content=source)
    page.evaluate("""async () => {
      const t = Game.test;
      if (Math.abs(t.configs.gentle.fallSpeed - t.configs.beginner.fallSpeed * 0.4) > 0.001) throw Error('Not 20% slower than previous Gentle speed');
      if (t.configs.gentle.maxItems !== 1) throw Error('More than one item');
      t.setup('gentle');
      await t.spawn();
      const item = t.item();
      t.tick(100);
      if (item.y !== 0 || !item.waitingForSpeech) throw Error('Fell during narration');
      t.wrong();
      if (item.freezeTimer < 500 || replays !== 0) throw Error('Mistake interrupted narration or failed to pause');
      Game.pause();
      await Promise.resolve();
      if (!item.waitingForSpeech) throw Error('Paused narration released the word');
      Game.resume();
      if (pending.length !== 1) throw Error('Intro was not restarted');
      pending.shift()();
      await Promise.resolve();
      if (item.waitingForSpeech) throw Error('Narration completion did not release word');
      t.resetClock();
      for (let time = 100; time <= 500; time += 100) t.tick(time);
      if (item.y !== 0) throw Error('Mistake pause ended early');
      t.tick(600);
      if (Math.abs(item.y - 1.92) > 0.001) throw Error('Wrong falling speed');
      t.wrong();
      if (replays !== 1 || item.freezeTimer < 500) throw Error('Falling mistake did not replay and pause');
      t.finish();
      t.resetClock();
      t.tick(100);
      if (t.count() !== 0) throw Error('Next card appeared before break');
      t.tick(199);
      if (t.count() !== 0) throw Error('Break shorter than 200ms');
      t.tick(200);
      await Promise.resolve();
      if (t.count() !== 1) throw Error('Next card not spawned after break');
      Audio.stopSpeech();
      await Promise.resolve();
      t.setup('beginner');
      await t.spawn();
      t.tick(100);
      if (Math.abs(t.item().y - 4.8) > 0.001) throw Error('Beginner behaviour changed');
      Audio.stopSpeech();
    }""")
    browser.close()
print('Gentle speed, narration wait, pause/resume, mistake delay and unchanged Beginner movement passed.')
