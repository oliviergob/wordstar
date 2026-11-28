"""Generate Polly word and sentence MP3 assets from YAML word packs."""
import argparse
from contextlib import closing
import hashlib
import json
import os
from pathlib import Path
import re
import sys

import yaml
from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parents[2]


def digest(data):
    return hashlib.sha256(data).hexdigest()


def save_json(path, data):
    atomic_write(path, (json.dumps(data, ensure_ascii=False, indent=2) + "\n").encode("utf-8"))


def atomic_write(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(path.suffix + ".tmp")
    temporary.write_bytes(data)
    temporary.replace(path)


def load_jobs(source, output, config):
    """Validate every pack and construct deterministic paths before any API calls."""
    jobs, destinations = [], set()
    for path in sorted(source.rglob("*")):
        if path.suffix.lower() not in {".yaml", ".yml"}:
            continue
        if not path.resolve().is_relative_to(source):
            raise ValueError(f"Pack outside source: {path}")
        data = yaml.safe_load(path.read_text(encoding="utf-8-sig"))
        if not isinstance(data, dict) or "words" not in data:
            continue
        relative = path.relative_to(source)
        folder = output / relative.with_suffix("")
        if not folder.resolve().is_relative_to(output):
            raise ValueError(f"Output outside destination: {folder}")
        key = str(folder).casefold()
        if key in destinations:
            raise ValueError(f"Colliding output folders: {relative}")
        destinations.add(key)
        if not isinstance(data["words"], list):
            raise ValueError(f"{relative}: words must be a list")
        for index, entry in enumerate(data["words"]):
            if not isinstance(entry, dict):
                raise ValueError(f"{relative}: invalid entry {index}")
            word, sentence = entry.get("word"), entry.get("sentence")
            if not isinstance(word, str) or not word.strip():
                raise ValueError(f"{relative}: invalid word at {index}")
            if not isinstance(sentence, str) or not sentence.strip():
                raise ValueError(f"{relative}: missing sentence for {word!r}; use $generate-word-sentences first")
            slug = re.sub(r"[^a-z0-9]+", "-", word.lower()).strip("-")[:60] or "word"
            stem = f"{index + 1:03d}-{slug}"
            for kind, text in (("word", word), ("sentence", sentence)):
                if len(text) > 3000:
                    raise ValueError(f"{relative}: {kind} exceeds Polly's 3000-character limit")
                filename = f"{stem}.{kind}.mp3"
                asset = folder / filename
                if not asset.resolve().is_relative_to(output):
                    raise ValueError(f"Asset outside destination: {asset}")
                fingerprint = digest(json.dumps({"text": text, **config}, sort_keys=True).encode("utf-8"))
                jobs.append(dict(folder=folder, file=filename, source=relative.as_posix(),
                                 index=index, word=word, kind=kind, text=text, fingerprint=fingerprint))
    if not destinations:
        raise ValueError(f"No word packs found in {source}")
    return jobs


def cached(job, manifest):
    entry = manifest.get("assets", {}).get(job["file"], {})
    path = job["folder"] / job["file"]
    return (entry.get("fingerprint") == job["fingerprint"] and path.is_file()
            and path.stat().st_size > 0 and entry.get("sha256") == digest(path.read_bytes()))


def synthesise(client, text, config):
    response = client.synthesize_speech(
        Text=text, TextType="text", OutputFormat="mp3", SampleRate=config["sample_rate"],
        Engine=config["engine"], VoiceId=config["voice"], LanguageCode=config["language"],
    )
    with closing(response["AudioStream"]) as stream:
        audio = stream.read()
    if not audio:
        raise ValueError("Polly returned empty audio")
    return audio


def run(args, client_factory=None):
    source, output = args.source.resolve(), args.output.resolve()
    if source == output or output in source.parents:
        raise ValueError("Output must not be the source directory or its ancestor")
    config = dict(region=args.region, voice=args.voice, engine=args.engine,
                  language=args.language, sample_rate="24000", format="mp3")
    jobs = load_jobs(source, output, config)
    manifests = {}
    for job in jobs:
        folder = job["folder"]
        if folder not in manifests:
            path = folder / "manifest.json"
            manifest = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}
            if not isinstance(manifest, dict) or not isinstance(manifest.get("assets", {}), dict):
                raise ValueError(f"Invalid manifest: {path}")
            manifests[folder] = manifest
    client = None
    attempted = skipped = failed = 0
    for job in jobs:
        manifest = manifests[job["folder"]]
        if not args.force and cached(job, manifest):
            skipped += 1
            continue
        if args.limit is not None and attempted >= args.limit:
            continue
        attempted += 1
        print(f"{job['source']}: {job['word']} ({job['kind']})", flush=True)
        if args.dry_run:
            continue
        if client is None:
            if client_factory:
                client = client_factory()
            else:
                import boto3
                from botocore.config import Config
                client = boto3.Session(profile_name=args.profile, region_name=args.region).client(
                    "polly", config=Config(retries={"mode": "standard", "total_max_attempts": 5}))
        manifest.update(version=1, source=job["source"])
        assets = manifest.setdefault("assets", {})
        assets.pop(job["file"], None)
        try:
            audio = synthesise(client, job["text"], config)
            atomic_write(job["folder"] / job["file"], audio)
            assets[job["file"]] = dict(index=job["index"], word=job["word"], kind=job["kind"],
                text=job["text"], config=config, fingerprint=job["fingerprint"], sha256=digest(audio))
        except Exception as exc:
            failed += 1
            print(f"  FAILED: {exc}", file=sys.stderr)
        save_json(job["folder"] / "manifest.json", manifest)
    print(f"{'Planned' if args.dry_run else 'Attempted'}: {attempted}; cached: {skipped}; failed: {failed}")
    return 1 if failed else 0


def main(argv=None):
    load_dotenv(ROOT / ".env", override=False)
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--source", type=Path, default=ROOT / "words")
    cli.add_argument("--output", type=Path, default=ROOT / "words" / "audio")
    cli.add_argument("--region", default=os.getenv("AWS_REGION") or os.getenv("AWS_DEFAULT_REGION") or "eu-west-2")
    cli.add_argument("--profile", default=os.getenv("AWS_PROFILE"))
    cli.add_argument("--voice", default=os.getenv("POLLY_VOICE", "Amy"))
    cli.add_argument("--engine", choices=["standard", "neural", "generative", "long-form"], default=os.getenv("POLLY_ENGINE", "neural"))
    cli.add_argument("--language", default=os.getenv("POLLY_LANGUAGE", "en-GB"))
    cli.add_argument("--limit", type=int, help="Maximum audio files attempted (two per word)")
    cli.add_argument("--dry-run", action="store_true", help="No AWS calls or filesystem writes")
    cli.add_argument("--force", action="store_true", help="Regenerate cached audio")
    args = cli.parse_args(argv)
    if args.limit is not None and args.limit < 1:
        cli.error("--limit must be positive")
    return run(args)


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (ValueError, OSError, yaml.YAMLError) as exc:
        print(f"Error: {exc}", file=sys.stderr)
        sys.exit(1)
