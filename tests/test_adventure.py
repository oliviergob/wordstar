"""Real iframe integration against an assembled release; Edge locally, Chromium in CI."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import threading

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
SITE = (ROOT / os.environ.get('WORDDROP_TEST_ROOT', 'generated/site-test')).resolve()


class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


server = ThreadingHTTPServer(('127.0.0.1', 0), partial(Handler, directory=str(SITE)))
threading.Thread(target=server.serve_forever, daemon=True).start()
profiles = {'users': [{'id': 'test-one', 'display_name': 'Pilot One', 'year_group': 4},
                      {'id': 'test-two', 'display_name': 'Pilot Two', 'year_group': 4}]}
pack = {'meta': {'id': 'test-pack', 'name': 'Test pack'},
        'words': [{'word': 'cat', 'emoji': '🐈', 'sentence': 'The cat is asleep.'}]}
manifest = {'packs': [{'id': 'test-pack', 'name': 'Test pack', 'type': 'year-4', 'path': 'words/test.yaml'}]}

try:
    with sync_playwright() as p:
        channel = os.environ.get('WORDDROP_BROWSER_CHANNEL', 'msedge')
        browser = p.chromium.launch(**({} if channel == 'chromium' else {'channel': channel}), headless=True)
        context = browser.new_context(viewport={'width': 390, 'height': 844})
        context.route('https://cdnjs.cloudflare.com/**/js-yaml.min.js', lambda r: r.fulfill(
            body='window.jsyaml = {load: JSON.parse};', content_type='application/javascript'))
        context.route('https://cdnjs.cloudflare.com/**/howler.min.js', lambda r: r.fulfill(
            body='', content_type='application/javascript'))
        context.route('**/users/profiles*.yaml', lambda r: r.fulfill(body=json.dumps(profiles)))
        context.route('**/words/manifest.json', lambda r: r.fulfill(json=manifest))
        context.route('**/words/test.yaml', lambda r: r.fulfill(body=json.dumps(pack)))
        # Observe spelling state through a test-only source transform, never a production hook.
        game_source = (SITE / 'js/game.js').read_text(encoding='utf-8').replace(
            'return { boot,', 'return { testState: () => ({word: activeItem?.word.word, '
            'y: activeItem?.y, typed: typingState?.typed, attempts: sessionResults.length, review: isSpelling, '
            'reviewPhase: spellCtx?.phase}), forceMiss: () => {activeItem.y = Renderer.getDangerY();}, boot,')
        context.route('**/js/game.js', lambda r: r.fulfill(body=game_source, content_type='application/javascript'))
        context.add_init_script('''if (window === top) {
          window.testOffset = 0;
          const clock = performance.now.bind(performance);
          performance.now = () => clock() + window.testOffset;
          const raf = window.requestAnimationFrame.bind(window);
          window.requestAnimationFrame = cb => raf(t => cb(t + window.testOffset));
        }''')
        page = context.new_page()
        errors, requests = [], []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.on('request', lambda request: requests.append(request.url))
        base = f'http://127.0.0.1:{server.server_port}'
        page.goto(base)
        page.get_by_role('button', name='Pilot One', exact=False).click()
        page.screenshot(path=str(ROOT / 'generated/adventure-menu-mobile.png'))
        assert not any('/games/' in url for url in requests)
        # Spelling-only start never fetches the game catalogue or a game.
        page.locator('#start-practice').click()
        page.locator('#btn-preview-all').click()
        page.wait_for_function('Game.testState().word === "cat"')
        assert page.locator('#game-canvas').is_visible()
        page.wait_for_function('(y) => Game.testState().y > y', arg=page.evaluate('Game.testState().y'))
        for width, height in [(320,568), (844,390), (1280,800), (390,844)]:
            page.set_viewport_size({'width':width,'height':height})
            assert page.locator('#screen-game').evaluate('el => el.scrollWidth <= el.clientWidth')
            assert page.locator('#game-pause').is_visible()
        page.locator('#game-pause').click()
        page.keyboard.press('Shift+Tab')
        assert page.locator('#btn-pause-settings').evaluate('el => el === document.activeElement')
        page.keyboard.press('Tab')
        assert page.locator('#btn-resume').evaluate('el => el === document.activeElement')
        page.keyboard.press('Enter')
        page.keyboard.type('cat')
        page.wait_for_function('Game.testState().attempts === 1')
        assert page.evaluate('Records.getStats().cleanAttempts') == 1
        assert not any('/games/' in url or 'game-catalogue' in url for url in requests)
        page.evaluate('Game.endSession()')
        page.locator('#btn-back-home').click()
        page.locator('#start-flight').click()
        # A returning player starts the known pack directly.

        def spell_block(first_attempt, miss_last=False):
            for count in range(first_attempt, first_attempt + 5):
                page.wait_for_function('(n) => Game.testState().attempts === n && Game.testState().word === "cat"', arg=count)
                if miss_last and count == first_attempt + 4:
                    page.evaluate('Game.forceMiss()')
                    page.wait_for_function('Game.testState().review')
                    assert page.evaluate('Adventure.phase') == 'spelling'
                    page.locator('#btn-adventure-pause').click()
                    page.wait_for_timeout(800)
                    assert page.evaluate('Game.testState().reviewPhase') == 'intro'
                    page.locator('#btn-resume').click()
                    page.wait_for_function('Game.testState().reviewPhase === "typing"')
                    page.keyboard.type('cat', delay=30)
                    page.wait_for_function('!Game.testState().review')
                else:
                    page.keyboard.type('cat', delay=30)
                page.wait_for_function('(n) => Game.testState().attempts === n', arg=count + 1)

        # The adventure opens with a free flight before any spelling.
        page.locator('#btn-adventure-launch').wait_for(state='visible')
        assert page.locator('#btn-adventure-launch').bounding_box()['height'] < 100
        assert page.locator('#arcade-status').inner_text() == 'Your ship is ready!'
        assert page.locator('iframe').count() == 1
        assert not any('standalone-' in url for url in requests)
        page.screenshot(path=str(ROOT / 'generated/adventure-charged-mobile.png'))
        page.locator('#btn-adventure-launch').click()
        page.wait_for_function('Adventure.phase === "playing"')
        iframe = page.locator('iframe').element_handle().content_frame()
        page.wait_for_timeout(200)
        page.screenshot(path=str(ROOT / 'generated/adventure-playing-mobile.png'))
        assert iframe.locator('canvas').count() == 1
        # Health death/respawn and world preservation are checked through the actual game boundary.
        src = page.locator('iframe').get_attribute('src')
        page.locator('#btn-adventure-pause').click()
        page.wait_for_function('Adventure.phase === "paused"')
        paused_time = page.evaluate('Adventure.snapshot().activeGameMs')
        page.evaluate('testOffset += 90000')
        page.wait_for_timeout(80)
        assert page.evaluate('Adventure.snapshot().activeGameMs') == paused_time
        page.locator('#btn-resume').click()
        page.locator('#btn-adventure-launch').click()
        page.wait_for_function('Adventure.phase === "playing"')
        page.evaluate('testOffset += 30001')
        page.wait_for_function('Adventure.phase === "spelling"')
        page.screenshot(path=str(ROOT / 'generated/adventure-spelling-mobile.png'))
        assert page.locator('iframe').get_attribute('src') == src
        assert page.locator('#screen-game').evaluate('el => el.classList.contains("active")')
        for first, miss_last in [(0, True), (5, False), (10, False)]:
            spell_block(first, miss_last=miss_last)
            page.locator('#btn-adventure-launch').wait_for(state='visible')
            page.locator('#btn-adventure-launch').click()
            page.wait_for_function('Adventure.phase === "playing"')
            page.evaluate('testOffset += 30001')
            if first < 10:
                page.wait_for_function('Adventure.phase === "spelling"')
                assert page.locator('iframe').get_attribute('src') == src
        page.wait_for_function('document.querySelector("#screen-summary").classList.contains("active")')
        assert page.locator('iframe').count() == 0
        sessions = page.evaluate('Records.loadSessions()')
        adventure = [s for s in sessions if s['type'] == 'adventure']
        assert len(adventure) == 1
        assert len(adventure[0]['attempts']) == 15
        assert adventure[0]['adventure']['intervalsCompleted'] == 4
        assert adventure[0]['adventure']['activeGameMs'] == 120000
        assert adventure[0]['endReason'] == 'completed'
        assert page.evaluate('Object.keys(localStorage).filter(k => k.startsWith("sky_blaster"))') == []
        assert page.locator('#sum-arcade').is_visible()
        page.screenshot(path=str(ROOT / 'generated/adventure-summary-mobile.png'))
        # Reload retains attempts once and never resurrects the game/energy.
        page.reload()
        page.get_by_role('button', name='Pilot One', exact=False).click()
        assert len([s for s in page.evaluate('Records.loadSessions()') if s['type'] == 'adventure']) == 1
        assert page.locator('iframe').count() == 0
        page.locator('#btn-switch-user').click()
        page.get_by_role('button', name='Pilot Two', exact=False).click()
        assert page.evaluate('Records.loadSessions()') == []
        assert not errors, errors
        browser.close()
finally:
    server.shutdown()
print('Real iframe: lazy loading, recharge/resume, pause clock, opening flight plus three recharges, profile isolation and reload passed.')
