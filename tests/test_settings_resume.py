"""Settings navigation and paused-input regression test with installed Edge."""
from pathlib import Path
import re
from playwright.sync_api import sync_playwright
from browser_support import launch_browser
root = Path(__file__).resolve().parents[1]
with sync_playwright() as p:
    browser = launch_browser(p, headless=True)
    page = browser.new_page()
    html = re.sub(r'<script.*?</script>', '', (root / 'index.html').read_text(encoding='utf-8'), flags=re.S)
    html = re.sub(r'<link[^>]+>', '', html)
    page.set_content(html)
    page.add_style_tag(content=(root / 'css/style.css').read_text(encoding='utf-8'))
    page.evaluate("""() => {
      window.frames = 0; window.draws = 0;
      window.requestAnimationFrame = () => ++frames;
      window.cancelAnimationFrame = () => {};
      window.Audio = new Proxy({}, {get: () => () => Promise.resolve()});
      window.Renderer = new Proxy({}, {get: (_, key) => () => {
        if (key === 'draw') draws++;
        return key === 'getDangerY' ? 10000 : 0;
      }});
      window.WordLoader = {setGiphyKey() {}};
      window.Records = {loadCustomPacks: () => [], saveSettings() {}};
    }""")
    page.add_script_tag(content=(root / 'js/ui.js').read_text(encoding='utf-8'))
    source = (root / 'js/game.js').read_text(encoding='utf-8')
    source = source.replace("window.addEventListener('DOMContentLoaded', () => Game.boot());", '')
    source = source.replace('return { boot,', """return { test: {
      setup() {
        settings = {speed:'gentle',ttsEnabled:true,ttsSpeed:0.85,volume:0.8,theme:'dark'};
        sessionFinished = false; running = true;
        fallingItems = [{word:{word:'cat'},y:0,speed:19.2,errorCount:0}];
        _switchActive(fallingItems[0]);
        UI.init(settings, () => {}, _onSettingsChanged);
      },
      key: _onKey,
      running: () => running,
      typed: () => typingState.typed,
      y: () => fallingItems[0].y,
      tick() { lastTimestamp = 0; _loop(100); },
    }, boot,""")
    page.add_script_tag(content=source)
    page.evaluate("Game.test.setup(); UI.showScreen('game'); Game.pause();")
    page.locator('#btn-pause-settings').click()
    page.evaluate("Game.test.key('c')")
    assert page.evaluate('Game.test.typed()') == ''
    assert not page.evaluate('Game.test.running()')
    page.locator('#btn-settings-close').click()
    assert not page.evaluate('Game.test.running()')
    page.locator('#btn-resume').click()
    assert page.evaluate('Game.test.running()')
    assert page.locator('#overlay-settings').evaluate("el => el.classList.contains('hidden')")
    assert page.evaluate('frames') == 1
    page.evaluate('Game.test.tick()')
    assert page.evaluate('Game.test.y()') > 0
    assert page.evaluate('draws') > 0
    page.evaluate("Game.test.key('c')")
    assert page.evaluate('Game.test.typed()') == 'c'
    # Repeat the path and ensure only Keep playing resumes the loop.
    page.evaluate('Game.pause()')
    page.locator('#btn-pause-settings').click()
    count = page.evaluate('frames')
    page.locator('#btn-settings-close').click()
    page.locator('#btn-resume').click()
    assert page.evaluate('frames') == count + 1
    # Home settings must never resume the paused game underneath.
    page.evaluate("Game.pause(); UI.hideOverlay('pause'); UI.showScreen('start');")
    page.locator('#adult-home summary').click()
    page.locator('#btn-open-settings').click()
    page.locator('#btn-settings-close').click()
    assert not page.evaluate('Game.test.running()')
    browser.close()
print('Settings returns to Pause and Keep playing resumes once; paused keys are ignored; Home Settings stays on Home.')
