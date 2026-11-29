/* Release checks must reject stale or altered recordings and unsafe archives. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, afterEach, describe, test } from 'node:test';
import zlib from 'node:zlib';
import { extractAudioZip, validateRecordings } from '../scripts/site.mjs';

let root, audio, assets;
const writeManifest = () => fs.writeFileSync(path.join(audio, 'manifest.json'), JSON.stringify({ assets }));

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'worddrop-build-'));
  audio = path.join(root, 'words/audio/test');
  fs.mkdirSync(audio, { recursive: true });
  fs.writeFileSync(path.join(root, 'words/manifest.json'), JSON.stringify({ packs: [{ path: 'words/test.yaml' }] }));
  fs.writeFileSync(path.join(root, 'words/test.yaml'), 'words:\n  - word: cat\n    sentence: The cat is asleep.\n');
  assets = {};
  for (const [kind, text] of [['word', 'cat'], ['sentence', 'The cat is asleep.']]) {
    const name = `001-cat.${kind}.mp3`;
    const data = Buffer.from(`audio-${kind}`);
    fs.writeFileSync(path.join(audio, name), data);
    assets[name] = { index: 0, word: 'cat', kind, text, sha256: createHash('sha256').update(data).digest('hex') };
  }
  writeManifest();
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('recording validation', () => {
  test('matching recordings pass', () => validateRecordings(root));

  test('a stale sentence is rejected', () => {
    assets['001-cat.sentence.mp3'].text = 'Old sentence.';
    writeManifest();
    assert.throws(() => validateRecordings(root), /stale sentence/);
  });

  test('an altered recording is rejected', () => {
    fs.writeFileSync(path.join(audio, '001-cat.word.mp3'), 'changed');
    assert.throws(() => validateRecordings(root), /checksum mismatch/);
  });
});

/* Build a small ZIP (deflated) in memory. */
function zip(entries) {
  const locals = [], centrals = [];
  let offset = 0;
  for (const [name, content] of entries) {
    const data = Buffer.from(content);
    const packed = zlib.deflateRawSync(data);
    const nameBytes = Buffer.from(name);
    const crc = zlib.crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(8, 8);
    local.writeUInt32LE(crc, 14); local.writeUInt32LE(packed.length, 18); local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6);
    central.writeUInt16LE(8, 10); central.writeUInt32LE(crc, 16); central.writeUInt32LE(packed.length, 20);
    central.writeUInt32LE(data.length, 24); central.writeUInt16LE(nameBytes.length, 28); central.writeUInt32LE(offset, 42);
    locals.push(local, nameBytes, packed);
    centrals.push(central, nameBytes);
    offset += local.length + nameBytes.length + packed.length;
  }
  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}

describe('audio archive', () => {
  test('words/audio files are extracted', () => {
    const output = path.join(root, 'out');
    extractAudioZip(zip([['words/audio/test/manifest.json', '{"assets":{}}'], ['words/audio/test/a.mp3', 'clip']]), output);
    assert.equal(fs.readFileSync(path.join(output, 'words/audio/test/a.mp3'), 'utf8'), 'clip');
  });

  test('paths outside words/audio are rejected', () => {
    const output = path.join(root, 'out');
    assert.throws(() => extractAudioZip(zip([['words/audio/../../escape.txt', 'x']]), output), /only words\/audio/);
    assert.throws(() => extractAudioZip(zip([['index.html', 'x']]), output), /only words\/audio/);
    assert.equal(fs.existsSync(path.join(root, 'escape.txt')), false);
  });

  test('corrupt data is rejected', () => {
    const archive = zip([['words/audio/test/a.mp3', 'clip']]);
    // Change the checksum recorded in the central directory.
    archive.writeUInt32LE(1, archive.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02])) + 16);
    assert.throws(() => extractAudioZip(archive, path.join(root, 'out')), /corrupt/);
  });
});
