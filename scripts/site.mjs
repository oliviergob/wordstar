/* Assemble and serve a public-only static release; never publish the repository root. */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import yaml from 'js-yaml';

export const ROOT = fileURLToPath(new URL('../', import.meta.url));
const GENERATED = path.join(ROOT, 'generated');
const GAME_DIR = path.join(ROOT, 'games/polished-arcade-shooter');
/* Written into every assembled output so a later build may safely replace it. */
const MARKER = '.worddrop-build';

const sha256 = data => createHash('sha256').update(data).digest('hex');
const isInside = (child, parent) => {
  const relative = path.relative(parent, child);
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
};
const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8'));

function listFiles(dir, base = dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? listFiles(full, base) : [path.relative(base, full).split(path.sep).join('/')];
  }).sort();
}

/* Every word and sentence in each pack needs exactly one current, unaltered recording. */
export function validateRecordings(output) {
  const catalogue = readJson(path.join(output, 'words/manifest.json'));
  for (const pack of catalogue.packs) {
    const relative = pack.path.replace(/^words\//, '').replace(/\.ya?ml$/i, '');
    const audio = path.join(output, 'words/audio', relative);
    const manifestPath = path.join(audio, 'manifest.json');
    if (!fs.existsSync(manifestPath)) throw new Error(`Missing recording manifest for ${pack.path}`);
    const assets = readJson(manifestPath).assets || {};
    const words = yaml.load(fs.readFileSync(path.join(output, pack.path), 'utf8')).words;
    words.forEach((word, index) => {
      for (const [kind, text] of [['word', word.word], ['sentence', word.sentence ?? null]]) {
        const matches = Object.entries(assets).filter(([, asset]) => asset.index === index &&
          asset.kind === kind && asset.word === word.word && (asset.text ?? null) === text);
        if (matches.length !== 1) throw new Error(`Missing or stale ${kind} recording: ${pack.path}, word ${index + 1}`);
        const [name, asset] = matches[0];
        const clip = path.resolve(audio, name);
        if (path.dirname(clip) !== path.resolve(audio) || !fs.statSync(clip, { throwIfNoEntry: false })?.isFile()) {
          throw new Error(`Missing or invalid audio file for ${pack.path}, word ${index + 1}`);
        }
        if (sha256(fs.readFileSync(clip)) !== asset.sha256) throw new Error(`Audio checksum mismatch: ${pack.path}, word ${index + 1}`);
      }
    });
  }
}

/* Minimal ZIP reader (stored and deflated entries) for the recordings archive.
   Only words/audio/ paths are accepted. */
export function extractAudioZip(buffer, output) {
  const fail = message => { throw new Error(`Audio archive: ${message}`); };
  let end = -1;
  for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 22 - 0xffff); i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) { end = i; break; }
  }
  if (end < 0) fail('not a ZIP file.');
  const count = buffer.readUInt16LE(end + 10);
  let offset = buffer.readUInt32LE(end + 16);
  if (count === 0xffff || offset === 0xffffffff) fail('ZIP64 archives are not supported.');
  const audioRoot = path.resolve(output, 'words/audio');
  for (let n = 0; n < count; n++) {
    if (buffer.readUInt32LE(offset) !== 0x02014b50) fail('damaged central directory.');
    const flags = buffer.readUInt16LE(offset + 8);
    const method = buffer.readUInt16LE(offset + 10);
    const crc = buffer.readUInt32LE(offset + 16);
    const compressedSize = buffer.readUInt32LE(offset + 20);
    const size = buffer.readUInt32LE(offset + 24);
    const nameLength = buffer.readUInt16LE(offset + 28);
    const next = offset + 46 + nameLength + buffer.readUInt16LE(offset + 30) + buffer.readUInt16LE(offset + 32);
    const local = buffer.readUInt32LE(offset + 42);
    const name = buffer.toString('utf8', offset + 46, offset + 46 + nameLength);
    offset = next;
    if (flags & 1) fail(`${name} is encrypted.`);
    const target = path.resolve(output, name);
    const isDir = name.endsWith('/');
    if (name.includes('\\') || !(isInside(target, audioRoot) || (isDir && target === audioRoot))) {
      fail('it may contain only words/audio/ files.');
    }
    if (isDir) { fs.mkdirSync(target, { recursive: true }); continue; }
    if (buffer.readUInt32LE(local) !== 0x04034b50) fail(`damaged entry ${name}.`);
    const start = local + 30 + buffer.readUInt16LE(local + 26) + buffer.readUInt16LE(local + 28);
    const raw = buffer.subarray(start, start + compressedSize);
    const data = method === 0 ? raw : method === 8 ? zlib.inflateRawSync(raw) : fail(`${name} uses unsupported compression.`);
    if (data.length !== size || (zlib.crc32 && zlib.crc32(data) !== crc)) fail(`${name} is corrupt.`);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, data);
  }
}

/* Resolve and prepare the output directory. A previous build (with the marker)
   is replaced; anything else is left alone. */
function prepareOutput(output) {
  output = path.resolve(output);
  if (!isInside(output, GENERATED)) throw new Error('Output must be a child directory of generated/.');
  if (fs.existsSync(output)) {
    if (!fs.existsSync(path.join(output, MARKER))) {
      throw new Error(`Output already exists and was not made by this build: ${output}. Choose another directory.`);
    }
    fs.rmSync(output, { recursive: true, force: true });
  }
  fs.mkdirSync(output, { recursive: true });
  fs.writeFileSync(path.join(output, MARKER), 'Assembled by scripts/build.mjs; safe to replace.\n');
  return output;
}

export async function assemble({ output, allowMissingAudio = false, log = console.log }) {
  const gameBuild = path.join(GAME_DIR, 'dist');
  if (!fs.existsSync(path.join(gameBuild, 'index.html'))) throw new Error('Build the shooter with npm run build:embedded first.');
  output = prepareOutput(output);

  for (const name of ['index.html', 'pwa-manifest.json', '_routes.json']) fs.copyFileSync(path.join(ROOT, name), path.join(output, name));
  // service-worker.js remains unregistered; games are never a mandatory precache.
  const publicOnly = source => !/\.py$/.test(source) && path.basename(source) !== '__pycache__';
  for (const name of ['css', 'js', 'words']) fs.cpSync(path.join(ROOT, name), path.join(output, name), { recursive: true, filter: publicOnly });
  fs.mkdirSync(path.join(output, 'users'));
  fs.copyFileSync(path.join(ROOT, 'users/profiles.example.yaml'), path.join(output, 'users/profiles.example.yaml'));

  const archiveUrl = process.env.WORDDROP_AUDIO_ARCHIVE_URL;
  if (archiveUrl) {
    if (!archiveUrl.startsWith('https://')) throw new Error('Audio archive URL must use HTTPS.');
    log('Downloading recordings archive…');
    const response = await fetch(archiveUrl, { signal: AbortSignal.timeout(60_000) });
    if (!response.ok) throw new Error(`Audio archive download failed: HTTP ${response.status}`);
    extractAudioZip(Buffer.from(await response.arrayBuffer()), output);
  }

  const audioDir = path.join(output, 'words/audio');
  const hasRecordings = fs.existsSync(audioDir) && listFiles(audioDir).some(file => file.endsWith('.mp3'));
  if (!hasRecordings) {
    if (!allowMissingAudio) {
      throw new Error('No recordings. Restore words/audio or set WORDDROP_AUDIO_ARCHIVE_URL; ' +
        'use --allow-missing-audio only for a silent development build.');
    }
    log('WARNING: development build has no spelling recordings.');
  } else if (!allowMissingAudio) {
    validateRecordings(output);
  }

  const digest = createHash('sha256');
  for (const file of listFiles(gameBuild)) {
    digest.update(file);
    digest.update(fs.readFileSync(path.join(gameBuild, file)));
  }
  const release = digest.digest('hex').slice(0, 16);
  const gameDest = path.join(output, 'games/space-shooter', release);
  fs.cpSync(gameBuild, gameDest, { recursive: true });
  fs.copyFileSync(path.join(GAME_DIR, 'LICENSE'), path.join(gameDest, 'LICENSE'));
  const catalogue = readJson(path.join(ROOT, 'game-catalogue.json'));
  for (const game of catalogue.games) {
    if (game.id !== 'space-shooter') throw new Error(`No build configured for ${game.id}`);
    game.entry = `games/space-shooter/${release}/index.html`;
    if (!fs.existsSync(path.join(output, game.entry))) throw new Error('Catalogue references a missing game.');
  }
  fs.writeFileSync(path.join(output, 'game-catalogue.json'), JSON.stringify(catalogue, null, 2) + '\n');
  log(`Public release assembled at ${output}`);
  return output;
}

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.yaml': 'text/yaml; charset=utf-8',
  '.yml': 'text/yaml; charset=utf-8', '.mp3': 'audio/mpeg', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.woff2': 'font/woff2',
  '.woff': 'font/woff', '.wasm': 'application/wasm', '.txt': 'text/plain; charset=utf-8', '.webmanifest': 'application/manifest+json',
};

/* Static server for the assembled output. Missing files return 404 (never index.html),
   matching what production hosting must do for MP3 and JSON requests. */
export function serve(dir, { port = 8000, host = '127.0.0.1' } = {}) {
  const root = path.resolve(dir);
  const server = http.createServer((request, response) => {
    let pathname;
    try { pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname); }
    catch { response.writeHead(400).end('Bad request'); return; }
    let file = path.resolve(root, '.' + pathname);
    if (file !== root && !isInside(file, root)) { response.writeHead(403).end('Forbidden'); return; }
    let stat = fs.statSync(file, { throwIfNoEntry: false });
    if (stat?.isDirectory()) { file = path.join(file, 'index.html'); stat = fs.statSync(file, { throwIfNoEntry: false }); }
    if (!stat?.isFile() || path.basename(file) === MARKER) { response.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found'); return; }
    const headers = { 'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-store', 'Accept-Ranges': 'bytes' };
    const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.range || '');
    if (range && (range[1] || range[2])) {
      const start = range[1] ? Number(range[1]) : Math.max(0, stat.size - Number(range[2]));
      const end = range[1] && range[2] ? Math.min(Number(range[2]), stat.size - 1) : stat.size - 1;
      if (start >= stat.size || start > end) {
        response.writeHead(416, { 'Content-Range': `bytes */${stat.size}` }).end(); return;
      }
      response.writeHead(206, { ...headers, 'Content-Range': `bytes ${start}-${end}/${stat.size}`, 'Content-Length': end - start + 1 });
      if (request.method === 'HEAD') { response.end(); return; }
      fs.createReadStream(file, { start, end }).pipe(response);
      return;
    }
    response.writeHead(200, { ...headers, 'Content-Length': stat.size });
    if (request.method === 'HEAD') { response.end(); return; }
    fs.createReadStream(file).pipe(response);
  });
  return new Promise((resolve, reject) => {
    server.once('error', error => reject(error.code === 'EADDRINUSE'
      ? new Error(`Port ${port} is already in use. Stop the other server or pass --port <number>.`) : error));
    server.listen(port, host, () => resolve(server));
  });
}
