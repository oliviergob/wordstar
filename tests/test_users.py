"""Local-profile integration checks using Edge and an isolated browser context."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import runpy
import tempfile
import threading

from playwright.sync_api import sync_playwright
import yaml

ROOT = Path(__file__).resolve().parents[1]
class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *_): pass
server = ThreadingHTTPServer(('127.0.0.1', 0), partial(Handler, directory=str(ROOT)))
threading.Thread(target=server.serve_forever, daemon=True).start()
try:
    fixtures = {path.read_text(encoding='utf-8'): yaml.safe_load(path.read_text(encoding='utf-8'))
                for path in list(ROOT.glob('words/**/*.yaml')) + list(ROOT.glob('users/*.yaml'))}
    shim = 'window.jsyaml = {load: text => {const fixtures=' + json.dumps(fixtures) + r'; return structuredClone(fixtures[text.replace(/\r\n/g,"\n")]);}};'
    with sync_playwright() as p:
        browser = p.chromium.launch(channel='msedge', headless=True, args=['--autoplay-policy=no-user-gesture-required'])
        context = browser.new_context(viewport={'width':390,'height':844})
        context.route('https://cdnjs.cloudflare.com/**/js-yaml.min.js', lambda route: route.fulfill(body=shim, content_type='application/javascript'))
        context.route('https://cdnjs.cloudflare.com/**/howler.min.js', lambda route: route.fulfill(body='', content_type='application/javascript'))
        page = context.new_page()
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.goto(f'http://127.0.0.1:{server.server_port}/')
        page.get_by_role('button', name='Maurice', exact=False).wait_for()
        page.evaluate("""() => {
          for (const value of [{users:[{display_name:'Missing ID'}]}, {users:[{id:'x',display_name:'X',year_group:7}]},
            {users:[{id:'same',display_name:'A'},{id:'same',display_name:'B'}]}]) {
            let rejected = false;
            try { Profiles.validate(value); } catch { rejected = true; }
            if (!rejected) throw Error('Invalid profiles accepted');
          }
        }""")
        assert page.locator('#screen-users').evaluate("el => el.classList.contains('active')")
        page.screenshot(path=str(ROOT/'generated'/'users-mobile.png'))
        page.get_by_role('button', name='Maurice', exact=False).click()
        page.locator('#adult-home').evaluate('el => el.open = true')
        page.locator('#user-year').select_option('1')
        assert page.locator('#pack-list .pack-card').count() == 12
        assert page.locator('#start-practice').is_disabled()
        page.get_by_role('button', name='Week 2 - Adding the prefix in-', exact=True).click()
        # Home leads with the pattern and real words; the curriculum title sits underneath.
        page.wait_for_function("document.getElementById('activity-examples').textContent.includes('inactive')")
        assert page.locator('#activity-name').inner_text() == 'Prefix in-'
        assert 'Year 4 · Week 2 - Adding the prefix in-' in page.locator('#activity-curriculum').inner_text()
        page.locator('#start-practice').click()
        page.locator('#screen-preview.active').wait_for()
        assert page.locator('#preview-word').text_content() == 'inactive'
        assert page.locator('#preview-sentence').inner_text() == 'The robot stays inactive until we press this button.'
        page.locator('#btn-preview-all').click()
        page.locator('#game-canvas').wait_for()
        page.locator('#game-pause').click()
        page.locator('#btn-end-session').click()
        page.locator('#btn-back-home').click()
        page.locator('#user-year').select_option('4')
        assert page.locator('#pack-list .pack-card').count() == 6
        page.locator('#show-other-years').check()
        assert page.locator('#pack-list .pack-card').count() == 12
        page.locator('#show-other-years').uncheck()
        page.evaluate("""() => {
          localStorage.setItem('wordgame_progress', JSON.stringify({legacy:true}));
          const progress = Records.loadProgress();
          const rec = Records.getRecord(progress, 'year-4-week-1', 'caught');
          for (let turn=0;turn<3;turn++) Records.updateRecord(progress, rec, 5, turn, {success:true,errors:0});
          Records.incrementTurn();
          const settings = Records.loadSettings(); settings.volume = 0.3; Records.saveSettings(settings);
          if (Records.getStats().consistentlyCorrect !== 1) throw Error('Clean streak missing');
          window.saved = Records.backup();
        }""")
        page.locator('#btn-switch-user').click()
        page.get_by_role('button', name='Milosz', exact=False).click()
        assert page.evaluate('Object.keys(Records.loadProgress()).length') == 0
        assert page.evaluate('Records.loadTurn()') == 0
        assert page.evaluate('Records.loadSettings().volume') == 0.8
        page.locator('#adult-home').evaluate('el => el.open = true')
        page.locator('#user-year').select_option('6')
        assert page.locator('#pack-list .pack-card').count() == 6
        page.evaluate("""() => {
          try { Records.importAll(saved); throw Error('Cross-user import allowed'); }
          catch (error) { if (!error.message.includes('matching user')) throw error; }
          Records.resetAll();
        }""")
        page.locator('#btn-switch-user').click()
        page.get_by_role('button', name='Maurice', exact=False).click()
        assert page.locator('#user-year').input_value() == '4'
        assert page.evaluate('Records.getStats().cleanAttempts') == 3
        assert page.evaluate('Records.loadTurn()') == 1
        assert page.evaluate('Records.loadSettings().volume') == 0.3
        assert page.evaluate("JSON.parse(localStorage.getItem('wordgame_progress')).legacy")
        page.evaluate("""() => {
          Records.importAll(saved);
          const bad = structuredClone(saved); bad.sessions = 'wrong';
          const before = JSON.stringify(Records.backup().progress);
          try { Records.importAll(bad); throw Error('Invalid backup accepted'); }
          catch (error) { if (!error.message.includes('sessions')) throw error; }
          if (JSON.stringify(Records.loadProgress()) !== before) throw Error('Invalid import changed progress');
        }""")
        page.reload()
        page.get_by_role('button', name='Maurice', exact=False).click()
        assert page.locator('#user-year').input_value() == '4'
        assert page.evaluate('Records.getStats().consistentlyCorrect') == 1
        # Play a real attempt and inspect the saved session schema.
        page.evaluate('''() => {
          const draw = Renderer.draw;
          Renderer.draw = state => { window.currentWord = state.activeItem?.word.word; draw(state); };
        }''')
        page.locator('#start-practice').click()
        page.locator('#btn-preview-all').click()
        page.wait_for_function('window.currentWord')
        word = page.evaluate('currentWord')
        # The on-screen keyboard is made of real, full-size buttons at phone width.
        keyboard = page.locator('#onscreen-keyboard')
        keyboard.wait_for()
        assert keyboard.locator('.kb-key').count() == 26
        key_box = keyboard.locator('.kb-key[data-letter="q"]').bounding_box()
        assert key_box['height'] >= 44 and key_box['width'] >= 30, key_box
        assert page.locator('#game-canvas').bounding_box()['y'] + page.locator('#game-canvas').bounding_box()['height'] <= keyboard.bounding_box()['y'] + 1
        page.locator(f'.kb-key[data-letter="{word[0]}"]').click()
        page.keyboard.type(word[1:])
        page.wait_for_function('Object.values(Records.loadProgress()).reduce((n,r)=>n+r.attempts,0) >= 4')
        page.evaluate('Game.endSession()')
        session = page.evaluate('Records.loadSessions()[0]')
        assert session['userId'] == 'maurice'
        assert session['type'] == 'regular' and session['endReason'] == 'ended_early'
        assert session['startedAt'] and session['endedAt']
        assert session['activeDurationMs'] >= 0
        assert len(session['attempts']) == 1 and session['attempts'][0]['word'] == word
        assert session['settings']['speed'] == 'gentle'
        assert session['attempts'][0]['errors'] == 0
        assert page.evaluate('Records.getStats().cleanAttempts') == 4
        page.locator('#btn-back-home').click()
        page.locator('#adult-home').evaluate('el => el.open = true')
        page.locator('#btn-open-records').click()
        assert 'Maurice' in page.locator('#records-title').inner_text()
        page.screenshot(path=str(ROOT/'generated'/'user-progress-mobile.png'))
        with page.expect_download() as download:
            page.locator('#btn-export-data').click()
        assert 'maurice' in download.value.suggested_filename
        backup = page.evaluate('Records.backup()')
        page.locator('#import-user-data').set_input_files({'name':'backup.json','mimeType':'application/json','buffer':json.dumps(backup).encode()})
        page.locator('#app-dialog[open]').wait_for()
        assert 'Maurice' in page.locator('#app-dialog-title').inner_text()
        page.locator('#app-dialog-ok').click()
        page.wait_for_function('document.getElementById("import-user-data").value === ""')
        # Reset needs the player's name typed before it can be confirmed.
        page.locator('#btn-reset-data').click()
        assert page.locator('#app-dialog-ok').is_disabled()
        page.locator('#app-dialog-cancel').click()
        assert page.evaluate('Records.loadSessions().length') == 1
        assert page.evaluate('Records.loadSessions().length') == 1
        assert page.evaluate('Records.loadProgress()["year-4-week-1::caught"].cleanAttempts') >= 3
        assert not errors, errors
        context.route('**/users/profiles.yaml', lambda route: route.fulfill(status=404, body=''))
        page.reload()
        page.get_by_role('button', name='Learner 1', exact=False).wait_for()
        assert page.locator('#user-list .user-card').count() == 2
        browser.close()
    saver = runpy.run_path(str(ROOT/'scripts'/'save-user-backup.py'))
    with tempfile.TemporaryDirectory() as folder:
        target = saver['save_backup'](backup, Path(folder))
        assert target.name == 'maurice'
        assert (target/'progress.json').exists() and (target/'profile.yaml').exists()
        assert len(list((target/'sessions').glob('*.json'))) == 1
        malformed = dict(backup, user={'id':'../escape'})
        try: saver['save_backup'](malformed, Path(folder))
        except ValueError: pass
        else: raise AssertionError('Unsafe user path accepted')
    print('User picker, year filters, isolation, reload persistence, backups, session logging and folder export passed.')
finally:
    server.shutdown()
