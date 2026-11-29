const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const source = fs.readFileSync('js/adventure.js', 'utf8');

function harness() {
  let now = 0, id = 0, messageHandler, responding = true;
  const nodes = new Map(), frames = new Map(), commands = [], summaries = [];
  const node = name => {
    if (!nodes.has(name)) nodes.set(name, { hidden: false, value: 0, textContent: '',
      replaceChildren(child) { this.child = child; }, focus() {}, remove() {} });
    return nodes.get(name);
  };
  let iframe;
  const context = vm.createContext({ console, crypto: { randomUUID: () => String(++id) },
    location: { origin: 'https://test.local', href: 'https://test.local/' }, URL,
    performance: { now: () => now },
    setTimeout(callback, ms) {
      if (ms === 1000) { queueMicrotask(callback); return 0; }
      const timer = setTimeout(callback, ms); timer.unref(); return timer;
    }, clearTimeout,
    requestAnimationFrame: callback => { frames.set(++id, callback); return id; },
    cancelAnimationFrame: key => frames.delete(key),
    document: { getElementById: node, addEventListener() {}, createElement() {
      iframe = { focus() {}, remove() {}, contentWindow: { postMessage(m) {
        commands.push(m);
        if (!responding) return;
        if (m.type === 'STOP') queueMicrotask(() => receive({ ...m, type: 'ROUND_RESULT', payload: { score: 42 } }));
        queueMicrotask(() => receive({ ...m, type: 'ACK' }));
      } } };
      Object.defineProperty(iframe, 'src', { set(url) {
        const p = new URL(url).searchParams;
        queueMicrotask(() => receive({ protocol: 'worddrop-game', version: 1,
          sessionId: p.get('sessionId'), instanceId: p.get('instanceId'), type: 'READY' }));
      } });
      return iframe;
    } },
    fetch: async () => ({ ok: true, json: async () => ({ games: [{ id: 'space-shooter', protocolVersion: 1, entry: 'game.html' }] }) }),
    Records: { getUser: () => ({ display_name: 'Player' }) },
    UI: { showScreen() {}, showOverlay() {}, hideOverlay() {} },
    window: { addEventListener(type, callback) { if (type === 'message') messageHandler = callback; },
      Game: { continueSpelling() {}, checkpoint() {}, finishAdventure(reason, result) { summaries.push({ reason, result }); } } },
  });
  function receive(data, origin = 'https://test.local', source = iframe.contentWindow) {
    messageHandler({ origin, source, data });
  }
  vm.runInContext(source + '\nglobalThis.api = Adventure;', context);
  context.api.init();
  return { api: context.api, commands, summaries, nodes, receive,
    silence() { responding = false; },
    async settle() { for (let n = 0; n < 30; n++) await Promise.resolve(); },
    advance(ms) {
      now += ms;
      const callbacks = [...frames.values()]; frames.clear();
      callbacks.forEach(callback => callback(now));
    },
  };
}

const launch = async h => { h.nodes.get('btn-adventure-launch').onclick(); await h.settle(); };
async function flyOpeningFlight(h) {
  h.api.begin('s', { volume: .8, sfxEnabled: true });
  await h.settle();
  await launch(h);
  h.advance(30000); await h.settle();
}

test('adventure opens with a free flight before the first spelling block', async () => {
  const h = harness();
  h.api.begin('s', { volume: .8, sfxEnabled: true });
  await h.settle();
  assert.equal(h.api.phase, 'ready');
  assert.equal(h.nodes.get('arcade-status').textContent, 'Your ship is ready!');
  await launch(h);
  assert.equal(h.api.phase, 'playing');
  h.advance(30000); await h.settle();
  assert.equal(h.api.phase, 'spelling');
  assert.equal(h.api.snapshot().blocks.length, 0);
  assert.equal(h.api.snapshot().intervalsCompleted, 1);
  h.api.dispose();
});

test('energy accounts only active play, preserves a run across recharge, and ends once', async () => {
  const h = harness();
  h.api.begin('s', { volume: .8, sfxEnabled: true });
  await h.settle();
  // The launch handler is intentionally a user action, also exercised by browser tests.
  await launch(h);
  assert.equal(h.api.phase, 'playing');
  h.advance(10000);
  await h.api.pause();
  h.advance(120000);
  assert.equal(h.api.snapshot().activeGameMs, 10000);
  h.api.resume();
  await launch(h);
  h.advance(20000); await h.settle();
  assert.equal(h.api.phase, 'spelling');
  assert.equal(h.api.snapshot().intervalsCompleted, 1);
  for (const attempts of [5, 10, 15]) {
    await h.api.blockComplete(attempts);
    await launch(h);
    h.advance(30000); await h.settle();
  }
  assert.equal(h.api.active, false);
  assert.equal(h.summaries.length, 1);
  assert.equal(h.summaries[0].result.intervalsCompleted, 4);
  assert.equal(h.summaries[0].result.blocks.length, 3);
  assert.equal(h.summaries[0].result.activeGameMs, 120000);
  assert.equal(h.summaries[0].result.arcadeScore, 42);
  assert.equal(h.commands.filter(m => m.type === 'START').length, 1);
  assert.equal(h.commands.filter(m => m.type === 'STOP').length, 1);
  await h.api.end();
  assert.equal(h.summaries.length, 1);
});

test('duplicate spelling completion and stale game messages cannot grant another interval', async () => {
  const h = harness(); await flyOpeningFlight(h);
  await h.api.blockComplete(5); await h.api.blockComplete(5);
  assert.equal(h.api.snapshot().blocks.length, 1);
  const old = h.commands[0];
  h.receive({ ...old, type: 'ROUND_RESULT', payload: { score: 999 } }, 'https://other.local');
  h.receive({ ...old, instanceId: 'stale', type: 'ROUND_RESULT', payload: { score: 999 } });
  assert.equal(h.api.snapshot().arcadeScore, 0);
  h.api.dispose();
});

test('disposal during countdown never starts the removed game', async () => {
  const h = harness(); h.api.begin('s', { volume: .8, sfxEnabled: true });
  await h.settle();
  h.nodes.get('btn-adventure-launch').onclick(); h.api.dispose(); await h.settle();
  assert.equal(h.commands.some(m => m.type === 'START'), false);
  assert.equal(h.summaries.length, 0);
});

test('an unresponsive game is removed and preserves learning and used energy', async () => {
  const h = harness(); await flyOpeningFlight(h);
  await h.api.blockComplete(5);
  await launch(h);
  h.advance(10000); h.silence();
  // Keep the test event loop alive while the adapter's acknowledgement timer expires.
  await Promise.all([h.api.pause(), new Promise(resolve => setTimeout(resolve, 2100))]);
  assert.equal(h.api.phase, 'error');
  assert.equal(h.api.snapshot().activeGameMs, 40000);
  assert.equal(h.api.snapshot().blocks.length, 1);
  assert.equal(h.nodes.get('btn-adventure-retry').hidden, false);
  h.api.dispose();
});
