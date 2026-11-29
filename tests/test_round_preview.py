"""Skippable preview browser tests using installed Edge; no network required."""
from pathlib import Path
import re
from playwright.sync_api import sync_playwright
from browser_support import launch_browser

root = Path(__file__).resolve().parents[1]
html = (root / 'index.html').read_text(encoding='utf-8')
html = re.sub(r'<script.*?</script>', '', html, flags=re.S)
html = re.sub(r'<link[^>]+>', '', html)
with sync_playwright() as p:
    browser = launch_browser(p, headless=True)
    page = browser.new_page(viewport={'width': 390, 'height': 844})
    page.set_content(html)
    page.add_style_tag(content=(root / 'css/style.css').read_text(encoding='utf-8'))
    page.evaluate("""() => {
      window.reads = [];
      window.releaseAudio = null;
      window.Audio = {
        prefetchWord() {}, stopBGM() {},
        speakWord(word) { reads.push(word.word); return new Promise(resolve => releaseAudio = resolve); },
        stopSpeech() { releaseAudio?.(); releaseAudio = null; },
      };
      window.UI = {showScreen(name) {
        document.querySelectorAll('.screen').forEach(screen => screen.classList.remove('active'));
        document.getElementById('screen-' + name).classList.add('active');
      }};
      window.words = [
        {word: 'caught', spellingCard: {pattern: 'augh|au'}},
        {word: 'naughty', spellingCard: {pattern: 'augh|au'}},
        {word: 'taught', spellingCard: {pattern: 'augh|au'}},
      ];
    }""")
    page.add_script_tag(content=(root / 'js/round-preview.js').read_text(encoding='utf-8'))
    page.evaluate("() => { window.finished = null; RoundPreview.start(words, 'Week 1').then(value => finished = value); }")
    assert page.locator('#preview-word').text_content() == 'caught'
    assert page.locator('.spelling-pattern').count() == 4
    assert page.locator('#preview-word').get_attribute('aria-label') == 'caught'
    assert page.evaluate('reads') == ['caught']
    page.screenshot(path=str(root / 'generated' / 'round-preview-mobile.png'))
    page.locator('#btn-preview-next').click()
    page.wait_for_function("document.getElementById('preview-word').textContent === 'naughty'")
    assert page.evaluate('reads') == ['caught', 'naughty']
    page.evaluate('Audio.stopSpeech()')
    # Skipping also works after playback, during the visual dwell.
    page.locator('#btn-preview-next').click()
    page.wait_for_function("document.getElementById('preview-word').textContent === 'taught'")
    page.locator('#btn-preview-all').click()
    page.wait_for_function('finished === true')
    page.evaluate("""() => {
      Audio.speakWord = async word => { reads.push(word.word); return false; };
      window.finished = null;
      RoundPreview.start(words.slice(0, 1), 'Muted').then(value => finished = value);
    }""")
    assert page.evaluate('finished') is None
    page.locator('#btn-preview-all').click()
    page.wait_for_function('finished === true')
    page.evaluate("""() => {
      Audio.speakWord = word => new Promise(resolve => releaseAudio = resolve);
      window.finished = null;
      RoundPreview.start(words, 'Cancelled').then(value => finished = value);
      RoundPreview.cancel();
    }""")
    page.wait_for_function('finished === false')
    # Verify selection waits for the preview, then starts gameplay exactly once.
    source = (root / 'js/game.js').read_text(encoding='utf-8')
    source = source.replace("window.addEventListener('DOMContentLoaded', () => Game.boot());", '')
    source = source.replace('return { boot,', 'return { selectForTest: _onPackSelected, boot,')
    source = source.replace('if (completed && selection === packSelectionVersion) _startSession();',
                            'if (completed && selection === packSelectionVersion) window.started++;')
    page.evaluate("""() => {
      window.started = 0;
      window.Records = {loadProgress: () => ({}), loadTurn: () => 0};
      window.WordEngine = {init() {}};
      window.WordLoader = {parsePack: () => words};
    }""")
    page.add_script_tag(content=source)
    page.evaluate("() => { Game.selectForTest({id: 'test', name: 'Test', _raw: {}}); }")
    assert page.evaluate('started') == 0
    page.locator('#btn-preview-all').click()
    page.wait_for_function('started === 1')
    browser.close()
print('Preview order, spelling highlighting, skip word, skip all, muted clips, cancellation and round-start gate passed.')
