"""Browser checks: pip install playwright; python tests/test_recorded_audio.py.
Uses installed Edge, fixture YAML parsing, and local generated audio. No TTS calls.
"""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import threading

from playwright.sync_api import sync_playwright
import yaml

ROOT = Path(__file__).resolve().parents[1]

class Handler(SimpleHTTPRequestHandler):
    def translate_path(self, path):
        if path.startswith('/worddrop/'):
            path = path[len('/worddrop'):]
        return super().translate_path(path)

    def do_GET(self):
        if self.path == '/worddrop/test.html':
            self.send_response(200)
            self.send_header('Content-Type', 'text/html')
            self.end_headers()
            self.wfile.write(b'<!doctype html><title>Audio tests</title>')
        else:
            super().do_GET()

    def log_message(self, *_):
        pass

server = ThreadingHTTPServer(('127.0.0.1', 0), partial(Handler, directory=str(ROOT)))
threading.Thread(target=server.serve_forever, daemon=True).start()
try:
    with sync_playwright() as p:
        browser = p.chromium.launch(channel='msedge', headless=True,
            args=['--autoplay-policy=no-user-gesture-required'])
        page = browser.new_page()
        page.goto(f'http://127.0.0.1:{server.server_port}/worddrop/test.html')
        fixtures = {path.read_text(encoding='utf-8'): yaml.safe_load(path.read_text(encoding='utf-8'))
                    for path in ROOT.glob('words/**/*.yaml')}
        page.evaluate('(fixtures) => { window.jsyaml = {load: text => structuredClone(fixtures[text])}; }', fixtures)
        for name in ('audio', 'word-loader', 'game', 'ui'):
            # Parse all modified app scripts without executing game boot.
            page.evaluate('(source) => { new Function(source); }', (ROOT / f'js/{name}.js').read_text(encoding='utf-8'))
        page.add_script_tag(content=(ROOT / 'js/word-loader.js').read_text(encoding='utf-8'))
        result = page.evaluate("""async () => {
          let count = 0;
          const manifest = await WordLoader.loadManifest();
          for (const pack of manifest.packs) {
            const raw = await WordLoader.loadPack(pack.path);
            const words = WordLoader.parsePack(raw, pack.id);
            for (const word of words) {
              if (!word.wordAudio || !word.sentenceAudio || !word.sentence) throw Error('Missing mapped audio');
              for (const url of [word.wordAudio, word.sentenceAudio]) {
                if (!url.includes('/worddrop/words/audio/')) throw Error('Wrong subdirectory URL');
                if (!(await fetch(url)).ok) throw Error('Missing MP3: ' + url);
                count++;
              }
            }
            raw.words[0].sentence = 'A changed example sentence.';
            if (WordLoader.parsePack(raw, pack.id)[0].sentenceAudio) throw Error('Stale sentence audio accepted');
          }
          const custom = WordLoader.parsePack({words: [{word: 'custom'}]}, 'custom')[0];
          if (custom.wordAudio || custom.sentenceAudio) throw Error('Custom pack mapped to unrelated audio');
          return count;
        }""")
        assert result == 240, result
        print('Validated 240 real MP3 mappings, subdirectory hosting, stale sentences and custom packs.')
        page.evaluate("""() => {
          window.createdAudio = [];
          window.Audio = class extends EventTarget {
            constructor(url) { super(); this.url = url; this.plays = 0; createdAudio.push(this); }
            play() { this.plays++; this.dispatchEvent(new Event('playing')); return Promise.resolve(); }
            pause() { this.paused = true; }
          };
        }""")
        page.add_script_tag(content=(ROOT / 'js/audio.js').read_text(encoding='utf-8'))
        page.evaluate("""async () => {
          Audio.init({ttsEnabled: true, volume: 0.6, ttsSpeed: 0.9});
          const word = {wordAudio: '/word.mp3', sentenceAudio: '/sentence.mp3'};
          Audio.prefetchWord(word);
          const wordClip = createdAudio[0], sentenceClip = createdAudio[1];
          const example = Audio.speakExample(word);
          if (wordClip.plays !== 1 || sentenceClip.plays !== 0) throw Error('Wrong initial order');
          wordClip.dispatchEvent(new Event('ended'));
          await Promise.resolve();
          if (sentenceClip.plays !== 1) throw Error('Sentence not played after word');
          if (sentenceClip.playbackRate !== 0.9 || sentenceClip.volume !== 0.6) throw Error('Settings ignored');
          sentenceClip.dispatchEvent(new Event('ended'));
          await example;
          const interrupted = Audio.speakExample(word);
          Audio.stopSpeech();
          await interrupted;
          if (sentenceClip.plays !== 1) throw Error('Cancelled sentence still played');
          const failed = Audio.speakWord(word);
          wordClip.dispatchEvent(new Event('error'));
          if (await failed !== false) throw Error('Error did not settle');
          Audio.init({ttsEnabled: false});
          if (await Audio.speakWord(word) !== false) throw Error('Muted playback');
          Audio.init({ttsEnabled: true});
          if (await Audio.speakWord({}) !== false) throw Error('Missing audio not handled');
        }""")
        print('Validated word/sentence sequencing, speed, volume, cancellation, errors, mute and missing files.')
        worker_source = (ROOT / 'service-worker.js').read_text(encoding='utf-8')
        page.evaluate("""async source => {
          const handlers = {}, stored = new Map();
          let networkCalls = 0;
          const scope = 'https://example.test/worddrop/';
          const self = {registration: {scope}, addEventListener: (name, fn) => handlers[name] = fn};
          const cache = {
            match: async key => stored.get(key)?.clone(),
            put: async (key, value) => stored.set(key, value.clone()),
          };
          const caches = {open: async () => cache};
          const fetch = async () => {
            networkCalls++;
            return new Response(new Uint8Array([1, 2, 3, 4, 5]), {headers: {'Content-Type': 'audio/mpeg'}});
          };
          new Function('self', 'caches', 'fetch', source)(self, caches, fetch);
          async function request(range) {
            let promise;
            handlers.fetch({request: new Request(scope + 'words/audio/test.mp3',
              {headers: range ? {range} : {}}), respondWith: value => promise = value});
            return await promise;
          }
          const partial = await request('bytes=1-3');
          if (partial.status !== 206 || partial.headers.get('Content-Range') !== 'bytes 1-3/5') throw Error('Bad range response');
          if (String(new Uint8Array(await partial.arrayBuffer())) !== '2,3,4') throw Error('Bad range bytes');
          const cached = await request();
          if (cached.status !== 200 || (await cached.arrayBuffer()).byteLength !== 5 || networkCalls !== 1) throw Error('Full clip not cached');
          if ((await request('bytes=9-')).status !== 416) throw Error('Invalid range accepted');
          const suffix = await request('bytes=-2');
          if (String(new Uint8Array(await suffix.arrayBuffer())) !== '4,5') throw Error('Bad suffix bytes');
        }""", worker_source)
        print('Validated service-worker full-file caching and byte-range replay without a second network request.')
        live = browser.new_page()
        live.goto(f'http://127.0.0.1:{server.server_port}/worddrop/test.html')
        duration = live.evaluate("""async () => {
          const audio = new Audio('words/audio/year-4/week-1/001-caught.sentence.mp3');
          audio.muted = true;
          await new Promise((resolve, reject) => {
            audio.onended = resolve;
            audio.onerror = () => reject(Error('MP3 decode failed'));
            audio.play().catch(reject);
          });
          return audio.duration;
        }""")
        assert duration > 0
        print(f'Real sentence MP3 decoded and played to completion in Edge ({duration:.2f}s).')
        browser.close()
finally:
    server.shutdown()
