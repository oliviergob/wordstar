"""Discover and safely fill missing WordDrop example sentences."""
import argparse
import io
import json
from pathlib import Path
import re
import sys

from ruamel.yaml import YAML

ROOT = Path(__file__).resolve().parents[4]


def parser():
    yaml = YAML()
    yaml.preserve_quotes = True
    yaml.width = 4096
    yaml.indent(mapping=2, sequence=4, offset=2)
    return yaml


def missing(entry):
    value = entry.get('sentence')
    if value is not None and not isinstance(value, str):
        raise ValueError('sentence must be text or null')
    return value is None or not value.strip()


def load(source):
    packs = {}
    for path in sorted(source.rglob('*')):
        if path.suffix.lower() not in {'.yaml', '.yml'}:
            continue
        if not path.resolve().is_relative_to(source):
            raise ValueError(f'Pack outside source directory: {path}')
        text = path.read_text(encoding='utf-8-sig')
        data = parser().load(text)
        if not isinstance(data, dict) or 'words' not in data:
            continue
        if not isinstance(data['words'], list):
            raise ValueError(f'{path}: words must be a list')
        for entry in data['words']:
            if not isinstance(entry, dict) or not isinstance(entry.get('word'), str) or not entry['word'].strip():
                raise ValueError(f'{path}: invalid word entry')
            missing(entry)
        packs[path.relative_to(source).as_posix()] = (path, text, data)
    if not packs:
        raise ValueError(f'No word packs found in {source}')
    return packs


def scan(packs):
    return [dict(file=name, index=index, word=entry['word'],
                 pack=(data.get('meta') or {}).get('name', name))
            for name, (_, _, data) in packs.items()
            for index, entry in enumerate(data['words']) if missing(entry)]


def validate(sentence, word):
    if not isinstance(sentence, str) or sentence != sentence.strip():
        raise ValueError('Sentence must be trimmed text')
    if '\n' in sentence or '\r' in sentence or not 4 <= len(sentence.split()) <= 12:
        raise ValueError('Sentence must have 4–12 words on one line')
    if not re.search(r'(?<!\w)' + re.escape(word) + r'(?!\w)', sentence, re.I):
        raise ValueError(f'Sentence must contain exact word: {word}')
    if not re.fullmatch(r'[^.!?]+[.!?]', sentence):
        raise ValueError('Expected one sentence ending in punctuation')


def apply(packs, records):
    if not isinstance(records, list):
        raise ValueError('Responses must be a JSON array')
    touched, seen = set(), set()
    for record in records:
        name, index = record['file'], record['index']
        if name not in packs or type(index) is not int or index < 0:
            raise ValueError('Unknown file or invalid index')
        if (name, index) in seen:
            raise ValueError('Duplicate response for an entry')
        seen.add((name, index))
        entries = packs[name][2]['words']
        if index >= len(entries) or entries[index]['word'] != record['word']:
            raise ValueError('Stale word reference; rescan the packs')
        entry = entries[index]
        if not missing(entry):
            raise ValueError('Refusing to overwrite an existing sentence')
        validate(record['sentence'], entry['word'])
        entry['sentence'] = record['sentence']
        touched.add(name)
    rendered = []
    for name in sorted(touched):
        path, original, data = packs[name]
        stream = io.StringIO()
        parser().dump(data, stream)
        updated = stream.getvalue()
        # Verify semantic round-trip before writing any of the selected packs.
        if parser().load(updated) != data:
            raise ValueError(f'YAML round-trip changed data: {name}')
        if path.read_text(encoding='utf-8-sig') != original:
            raise ValueError(f'Pack changed during processing: {name}')
        raw = path.read_bytes()
        if b'\r\n' in raw:
            updated = updated.replace('\n', '\r\n')
        if raw.startswith(b'\xef\xbb\xbf'):
            updated = '\ufeff' + updated
        rendered.append((path, updated))
    for path, updated in rendered:
        temporary = path.with_suffix(path.suffix + '.tmp')
        temporary.write_bytes(updated.encode('utf-8'))
        temporary.replace(path)
    return len(records)


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('command', choices=['scan', 'apply'])
    cli.add_argument('responses', nargs='?', type=Path)
    cli.add_argument('--source', type=Path, default=ROOT / 'words')
    args = cli.parse_args()
    packs = load(args.source.resolve())
    if args.command == 'scan':
        print(json.dumps(scan(packs), ensure_ascii=False, indent=2))
    else:
        if not args.responses:
            cli.error('apply requires a JSON responses file')
        count = apply(packs, json.loads(args.responses.read_text(encoding='utf-8-sig')))
        print(f'Added {count} sentences; {len(scan(packs))} entries still missing.')


if __name__ == '__main__':
    try:
        main()
    except (ValueError, KeyError, TypeError, OSError) as exc:
        print(f'Error: {exc}', file=sys.stderr)
        sys.exit(1)
