"""Split an exported learner backup into the ignored users/<id>/ directory."""
import argparse
import json
from pathlib import Path
import re
import sys

import yaml

ROOT = Path(__file__).resolve().parents[1]


def save_backup(data, output):
    user = data.get('user') if isinstance(data, dict) else None
    if not isinstance(user, dict) or not re.fullmatch(r'[a-z0-9][a-z0-9-]{0,63}', user.get('id', '')):
        raise ValueError('Expected a per-user backup with a valid user ID.')
    if data.get('schemaVersion') != 1 or not isinstance(data.get('progress'), dict) or not isinstance(data.get('settings'), dict) or not isinstance(data.get('sessions'), list):
        raise ValueError('Invalid backup structure.')
    target = output.resolve() / user['id']
    if not target.resolve().is_relative_to(output.resolve()):
        raise ValueError('Output must stay within the users directory.')
    files = {'backup.json': data, 'progress.json': data['progress'], 'settings.json': data['settings']}
    seen = set()
    for session in data['sessions']:
        if not isinstance(session, dict):
            raise ValueError('Invalid session.')
        name = str(session.get('id', ''))
        if not re.fullmatch(r'[A-Za-z0-9_-]{1,128}', name) or name in seen:
            raise ValueError('Session IDs must be unique safe filenames.')
        seen.add(name)
        files[f'sessions/{name}.json'] = session
    # Validate and prepare all payloads before writing. Existing unrelated files remain.
    payloads = {name: json.dumps(value, ensure_ascii=False, indent=2) + '\n' for name, value in files.items()}
    payloads['profile.yaml'] = yaml.safe_dump(user, allow_unicode=True, sort_keys=False)
    for name, text in payloads.items():
        path = target / name
        if not path.resolve().is_relative_to(output.resolve()):
            raise ValueError('Unsafe output path.')
    for name, text in payloads.items():
        path = target / name
        path.parent.mkdir(parents=True, exist_ok=True)
        temporary = path.with_suffix(path.suffix + '.tmp')
        temporary.write_text(text, encoding='utf-8')
        temporary.replace(path)
    return target


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('backup', type=Path)
    cli.add_argument('--output', type=Path, default=ROOT / 'users')
    args = cli.parse_args()
    print(save_backup(json.loads(args.backup.read_text(encoding='utf-8-sig')), args.output))


if __name__ == '__main__':
    try:
        main()
    except (ValueError, OSError) as error:
        print(f'Error: {error}', file=sys.stderr)
        sys.exit(1)
