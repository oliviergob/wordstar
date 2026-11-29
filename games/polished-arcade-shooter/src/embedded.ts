import { createGameData, resetGame, update, render, CANVAS_W, CANVAS_H } from './game/engine';
import { createInputState } from './app/input';
import { createPlayer } from './game/player-factory';
import { setEmbeddedAudio, resumeAudio } from './game/audio';

// This entry never mounts standalone menus, network sessions or their input hooks.
const params = new URLSearchParams(location.search);
const sessionId = params.get('sessionId');
const instanceId = params.get('instanceId');
const origin = location.origin;
const game = createGameData();
game.state = 'playing'; // A quiet world behind the shell, never standalone menus.
const input = createInputState();
const canvas = document.createElement('canvas');
canvas.setAttribute('aria-label', 'Space Shooter. Move with arrow keys or drag.');
canvas.style.cssText = 'display:block;width:100%;height:100%;touch-action:none';
document.body.style.cssText = 'margin:0;background:black;overflow:hidden;width:100vw;height:100vh';
document.body.replaceChildren(canvas);
const ctx = canvas.getContext('2d')!;
let initialised = false,
  started = false,
  playing = false,
  stopped = false;
let frame = 0,
  last = 0,
  accumulator = 0;
let volume = 0.8,
  enabled = true;
const acknowledgements = new Set<string>();

function send(type: string, payload: unknown = {}, commandId?: string) {
  parent.postMessage(
    { protocol: 'worddrop-game', version: 1, sessionId, instanceId, type, payload, commandId },
    origin,
  );
}

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
function draw() {
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.max(1, canvas.clientWidth * dpr);
  canvas.height = Math.max(1, canvas.clientHeight * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  render(ctx, game, canvas.clientWidth, canvas.clientHeight, true, reducedMotion.matches);
}

function freeze() {
  playing = false;
  cancelAnimationFrame(frame);
  Object.assign(input, createInputState());
  accumulator = 0;
  setEmbeddedAudio(false, volume);
}

function tick(now: number) {
  if (!playing) return;
  accumulator += Math.min((now - last) / 1000, 0.1);
  last = now;
  while (accumulator >= 1 / 60) {
    update(game, input, 1 / 60);
    if (game.state === 'gameover') {
      // Immediate respawn keeps the remaining energy and current world/score.
      game.player = createPlayer();
      game.player.invincibleTimer = 3;
      game.state = 'playing';
    }
    accumulator -= 1 / 60;
  }
  draw();
  frame = requestAnimationFrame(tick);
}

window.addEventListener('message', (event) => {
  const m = event.data;
  if (
    event.source !== parent ||
    event.origin !== origin ||
    !m ||
    m.protocol !== 'worddrop-game' ||
    m.version !== 1 ||
    m.sessionId !== sessionId ||
    m.instanceId !== instanceId ||
    typeof m.commandId !== 'string'
  )
    return;
  if (acknowledgements.has(m.commandId)) {
    send('ACK', { score: game.score }, m.commandId);
    return;
  }
  if (m.type === 'INIT' || m.type === 'SET_SETTINGS') {
    const s = m.payload?.settings;
    if (
      !s ||
      typeof s.volume !== 'number' ||
      !Number.isFinite(s.volume) ||
      s.volume < 0 ||
      s.volume > 1 ||
      typeof s.sfxEnabled !== 'boolean'
    )
      return;
    volume = s.volume;
    enabled = s.sfxEnabled;
    setEmbeddedAudio(playing && enabled, volume);
    initialised = true;
  } else if (!initialised || stopped) return;
  else if (m.type === 'START' || m.type === 'RESUME') {
    if (!started) {
      game.difficulty = 'easy';
      game.gameMode = 'endless';
      resetGame(game);
      started = true;
    }
    freeze();
    game.state = 'playing';
    playing = true;
    setEmbeddedAudio(enabled, volume);
    last = performance.now();
    frame = requestAnimationFrame(tick);
  } else if (m.type === 'PAUSE') freeze();
  else if (m.type === 'STOP') {
    freeze();
    stopped = true;
    send('ROUND_RESULT', { score: game.score, wave: game.wave });
  } else return;
  acknowledgements.add(m.commandId);
  send('ACK', { score: game.score }, m.commandId);
});

const movement: Record<string, 'left' | 'right' | 'up' | 'down'> = {
  ArrowLeft: 'left',
  KeyA: 'left',
  ArrowRight: 'right',
  KeyD: 'right',
  ArrowUp: 'up',
  KeyW: 'up',
  ArrowDown: 'down',
  KeyS: 'down',
};
window.addEventListener('keydown', (event) => {
  if (!playing || event.ctrlKey || event.metaKey || event.altKey) return;
  if (event.code === 'Escape') {
    freeze();
    send('PAUSE_REQUEST');
    event.preventDefault();
    return;
  }
  const key = movement[event.code];
  if (key) {
    input[key] = true;
    event.preventDefault();
  }
  if (enabled) resumeAudio();
});
window.addEventListener('keyup', (event) => {
  const key = movement[event.code];
  if (key) input[key] = false;
});
function pointer(event: PointerEvent) {
  const rect = canvas.getBoundingClientRect();
  const scale = Math.min(rect.width / CANVAS_W, rect.height / CANVAS_H);
  input.touchX = (event.clientX - rect.left - (rect.width - CANVAS_W * scale) / 2) / scale;
  input.touchY = (event.clientY - rect.top - (rect.height - CANVAS_H * scale) / 2) / scale;
}
canvas.addEventListener('pointerdown', (event) => {
  if (!playing) return;
  canvas.setPointerCapture(event.pointerId);
  pointer(event);
  input.touchActive = true;
  if (enabled) resumeAudio();
});
canvas.addEventListener('pointermove', (event) => {
  if (playing && input.touchActive) pointer(event);
});
for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
  canvas.addEventListener(type, () => {
    input.touchActive = false;
    input.prevTouchX = input.prevTouchY = null;
  });
}
function requestPause() {
  if (playing) {
    freeze();
    send('PAUSE_REQUEST');
  }
}
window.addEventListener('blur', requestPause);
window.addEventListener('error', () => {
  freeze();
  send('ERROR');
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) requestPause();
});
window.addEventListener('resize', () => {
  if (!playing) draw();
});
setEmbeddedAudio(false, volume);
if (parent !== window && sessionId && instanceId) send('READY');
