# Word and sentence audio pipeline

This standalone Python 3.10+ job reads YAML packs and generates MP3 audio using
Amazon Polly. It never calls Bedrock or generates sentence text. Fill missing
`sentence` fields with the project's `$generate-word-sentences` skill first.
Source YAML and game code are unchanged by the audio job.

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r pipelines/sentences/requirements.txt
.\.venv\Scripts\python.exe pipelines/sentences/generate.py --dry-run
# Generate one word and its sentence as a small trial:
.\.venv\Scripts\python.exe pipelines/sentences/generate.py --limit 2
# Generate remaining assets, resuming from verified cache entries:
.\.venv\Scripts\python.exe pipelines/sentences/generate.py
```

The existing command location is retained for convenience. No sentence-generation
model is involved. The repository-root `.env` loads automatically, with defaults:

```dotenv
AWS_REGION=eu-west-2
POLLY_VOICE=Amy
POLLY_ENGINE=neural
POLLY_LANGUAGE=en-GB
```

CLI flags override shell variables, which override `.env`. Configure credentials
using the normal AWS credential chain, an optional `AWS_PROFILE`, or your ignored
`.env` access-key fields. Never commit credentials. The voice must support the
chosen engine, language and region. Amy neural is the default British voice;
`--engine generative` is available for auditioning supported voices.

Attach [iam-policy.json](iam-policy.json) to the pipeline user in place of the old
Bedrock policy. It allows only `polly:SynthesizeSpeech`, restricted to London.
`Resource: "*"` is required for synthesis without lexicons. No S3 permissions or
account-ID placeholders are needed. Change the policy condition if changing region.

## Asset layout

`words/year-4/week-1.yaml` produces:

```text
words/audio/year-4/week-1/
  001-caught.word.mp3
  001-caught.sentence.mp3
  002-naughty.word.mp3
  002-naughty.sentence.mp3
  ...
  manifest.json
```

The relative pack directory and YAML basename are mirrored under `words/audio/`.
Each filename uses the one-based entry number and a sanitised word, avoiding name
collisions and unsafe paths. The manifest records the original word, zero-based
entry index, sentence text, voice settings and checksums for each successful file.
The entire `words/audio/` directory, including cache manifests, is Git-ignored.
Keep the source YAML, pipeline code and configuration example in Git; regenerate
audio locally as needed. Include this directory separately when packaging or
publishing the game: a clean Git checkout does not contain the recordings.
The app reads these manifests and plays the matching word and sentence MP3s.
If a recording is missing or its manifest text differs from the YAML, that clip
is silent; the app never calls an external speech service.

All packs are validated before any calls. Missing sentences, invalid entries, and
colliding YAML basenames fail the run with an actionable error. Each word creates
two independent jobs. Successful files and manifest updates are written atomically
and checkpointed after each attempt. Cached files are reused only when text,
voice/engine/language/region settings and the file checksum match. Editing a
sentence regenerates its audio while retaining the unchanged word recording.
Deleted or reordered entries may leave orphaned MP3s; the script does not delete
files automatically. Do not run concurrent writers to the same output directory.

Options: `--source`, `--output`, `--region`, `--profile`, `--voice`, `--engine`,
`--language`, `--limit`, `--dry-run`, `--force`. Defaults resolve relative to the
repository. `--limit` counts audio-file attempts, not words or SDK retries.
Dry runs make no AWS calls or writes. Transient AWS failures use SDK backoff;
per-file errors are logged, the run continues, and any failure gives a nonzero exit.
Re-run to retry failed or missing assets. Review and listen to trial recordings
before generating all files. Polly synthesis is billed by AWS.

- [Polly neural voices and regions](https://docs.aws.amazon.com/polly/latest/dg/neural-voices.html)
- [SynthesizeSpeech API](https://docs.aws.amazon.com/polly/latest/APIReference/API_SynthesizeSpeech.html)
- [Polly permissions](https://docs.aws.amazon.com/polly/latest/dg/api-permissions-reference.html)
