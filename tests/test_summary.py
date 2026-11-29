"""Feedback and finite practice browser checks; run with installed Edge."""
from pathlib import Path
import re
from playwright.sync_api import sync_playwright
from browser_support import launch_browser
root = Path(__file__).resolve().parents[1]
with sync_playwright() as p:
    browser = launch_browser(p, headless=True)
    page = browser.new_page(viewport={'width': 390, 'height': 844})
    html = re.sub(r'<script.*?</script>', '', (root / 'index.html').read_text(encoding='utf-8'), flags=re.S)
    html = re.sub(r'<link[^>]+>', '', html)
    page.set_content(html)
    page.add_style_tag(content=(root / 'css/style.css').read_text(encoding='utf-8'))
    page.evaluate("""() => {
      window.Audio = {speakWord(word) { window.heard = word.word; }, stopSpeech() {}};
      window.Game = {practise(words) {window.chosen = words;}, restart() {window.restarts++;}};
      window.restarts = 0;
      window.Records = {loadCustomPacks: () => []};
    }""")
    page.add_script_tag(content=(root / 'js/ui.js').read_text(encoding='utf-8'))
    page.evaluate("""() => {
      UI.init({ttsEnabled: true}, () => {}, () => {});
      const attempts = [
        {word:'caught', success:false, errors:4},
        {word:'caught', success:true, errors:0},
        {word:'naughty', success:false, errors:1},
        {word:'taught', success:true, errors:2},
        {word:'autumn', success:true, errors:0},
        {word:'author', success:true, errors:1},
      ];
      const feedback = UI.buildFeedback(attempts);
      if (feedback.practice.map(x => x.word).join(',') !== 'naughty,taught,author') throw Error('Incorrect ranking');
      if (feedback.entries.length !== 5 || feedback.clean !== 2) throw Error('Repeated word not aggregated');
      const recovered = UI.buildFeedback(attempts.slice(0,2));
      if (!recovered.practice[0].cleanFinish || recovered.practice[0].priority !== 1) throw Error('Recovery not recognised');
      if (UI.buildFeedback([{word:'apple',success:true,errors:0}]).practice.length) throw Error('Invented weakness');
      window.result = {score:200,maxStreak:2,wordResults:attempts,
        words: attempts.map(x => ({word:x.word,wordAudio:'/word.mp3',spellingCard:{pattern:'augh|au'}}))};
      UI.showSummary(result);
    }""")
    page.locator('.summary-details summary').click()
    assert page.locator('#sum-accuracy').inner_text() == '4/5'
    assert page.locator('#sum-word-list .sum-word-item').count() == 5
    assert page.locator('#sum-practice-list .practice-word').count() == 1
    page.get_by_role('button', name='Hear naughty', exact=True).click()
    assert page.evaluate('heard') == 'naughty'
    page.locator('#btn-practise-words').click()
    assert page.evaluate('chosen') == ['naughty','taught','author']
    page.evaluate('UI.showSummary(result)')
    page.locator('#btn-play-again').click()
    assert page.evaluate('restarts') == 1
    page.evaluate('UI.showSummary(result)')
    assert page.locator('#screen-summary h2').bounding_box()['y'] >= 0
    page.screenshot(path=str(root / 'generated' / 'summary-mobile.png'), full_page=True)
    page.evaluate("UI.showSummary({score:0,maxStreak:0,wordResults:[]})")
    assert page.locator('#btn-practise-words').is_hidden()
    page.locator('.summary-details summary').click()
    assert page.locator('#sum-accuracy').inner_text() == '0/0'
    page.evaluate("UI.showSummary({score:1,maxStreak:1,wordResults:[{word:'apple',success:true,errors:0}]})")
    assert 'Great spelling' in page.locator('#sum-practice-title').inner_text()
    assert page.locator('#btn-practise-words').is_hidden()
    # Separate realm with stubbed renderer; exercise actual practice start/end flow.
    game = browser.new_page()
    game.set_content(html)
    game.evaluate("""() => {
      window.requestAnimationFrame = () => 1;
      window.cancelAnimationFrame = () => {};
      window.Renderer = new Proxy({}, {get: (_, key) => () => key === 'getDangerY' ? 10000 : 0});
      window.Audio = new Proxy({}, {get: () => async () => {}});
      window.UI = {showScreen() {}, showSummary(result) {window.summary = result;}};
      window.RoundPreview = {start: async () => true, cancel() {}};
      window.Records = {loadProgress: () => ({}), loadTurn: () => 0, saveSession() {}};
      window.WordEngine = {init(words) { window.practiceWords = words; }, recordResult() {}, selectNext() {throw Error('Practice used full pack');}};
      window.WordLoader = {resolveImage: async () => null, preloadImage: async () => null};
    }""")
    source = (root / 'js/game.js').read_text(encoding='utf-8')
    source = source.replace("window.addEventListener('DOMContentLoaded', () => Game.boot());", '')
    source = source.replace('return { boot,', """return { test: {
      setup() {settings = {speed:'gentle'}; currentPack = {id:'test'}; wordList = [{word:'apple'},{word:'caught'},{word:'taught'}];},
      limitSetup(count, live, reviewing) {
        sessionFinished = false; sessionSaved = false;
        practiceQueue = null; running = true; isSpelling = reviewing; _spawning = false;
        sessionResults = Array.from({length: count}, (_, i) => ({word:'apple',success:i % 2 === 0,errors:0}));
        fallingItems = Array.from({length: live}, () => ({word:{word:'apple'},missed:false,y:0,speed:0}));
      },
      endReview() { isSpelling = false; },
      spawn: _spawnWord,
      count: () => fallingItems.length,
      finish: _onWordSuccess,
      tick() {lastTimestamp = 0; _loop(100);},
      word: () => activeItem?.word.word,
      running: () => running,
    }, boot,""")
    game.add_script_tag(content=source)
    game.evaluate("""async () => {
      Game.test.setup();
      await Game.practise(['caught']);
      for (let i=0;i<10;i++) await Promise.resolve();
      if (Game.test.word() !== 'caught' || practiceWords.length !== 1) throw Error('Wrong practice selection');
      Game.test.finish();
      Game.test.tick();
      if (Game.test.running() || summary.wordResults.length !== 1) throw Error('Practice did not end automatically');
      Game.test.limitSetup(9, 1, false);
      await Game.test.spawn();
      if (Game.test.count() !== 1 || !Game.test.running()) throw Error('Eleventh card allowed or round ended early');
      Game.test.limitSetup(10, 0, true);
      Game.test.tick();
      if (!Game.test.running()) throw Error('Final review interrupted');
      Game.test.endReview();
      Game.test.tick();
      if (Game.test.running() || summary.wordResults.length !== 10) throw Error('Ten-word round did not end');
    }""")
    browser.close()
print('Ranking, recovery, unique groups, empty/all-correct summaries, playback, button reuse and finite practice passed.')
