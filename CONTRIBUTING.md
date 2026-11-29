# Contributing to WordDrop

## Word packs

Built-in packs live under `words/`, currently grouped by school year and week.
Add each new built-in pack to `words/manifest.json` with its `id`, `name`, `icon`,
`path` and `type`. Paths are relative to the site root, for example
`words/year-4/week-1.yaml`. Pack IDs must be unique. If offline precaching is later
activated, also maintain the YAML asset list in `service-worker.js`.

```yaml
meta:
  id: my-pack
  name: My Spelling Pack
  icon: "??"
  default_image_size: 200
  # Optional: a visual spelling card replaces the image.
  spelling_card:
    label: Sound spelling
    pattern: 'augh|au'
    icon: sound

words:
  - word: caught
    sentence: I caught the ball with both hands.
    difficulty: 2
```

Each entry needs a non-empty lowercase `word`. `sentence` is required for audio
generation: use one natural British English sentence of 4?12 words containing the
exact target word, without changing its form. Choose simple, age-appropriate
situations and review meaning, grammar and suitability before publication.
`difficulty` is a gameplay weight; existing packs use values from 1 to 3.

Optional word fields include `emoji`, `image`, `image_size`, `tags`, `translations`
and an explicit `syllables` array. Translation display is currently disabled.
Relative image filenames resolve under `words/images/`; root-relative and HTTP(S)
image URLs also work. Without a spelling card, the loader tries an image, then
Giphy if a key is configured, then an emoji fallback. Giphy is not automatic
without a configured key.

## Fill missing sentences with Codex

Use the checked-in
[generate-word-sentences skill](.agents/skills/generate-word-sentences/SKILL.md):

```text
Use $generate-word-sentences to fill missing sentences.
```

The skill's Python helper scans YAML programmatically for missing, null or blank
sentences. Codex writes the examples; the helper validates them and preserves
existing sentences, other fields and comments. No AWS or external model API is
used. To inspect the pending entries yourself:

```powershell
.\.venv\Scripts\python.exe -m pip install -r .agents/skills/generate-word-sentences/scripts/requirements.txt
.\.venv\Scripts\python.exe .agents/skills/generate-word-sentences/scripts/sentences.py scan
```

Create the virtual environment first as shown in [README.md](README.md).

## Generate audio

Follow the [Polly pipeline guide](pipelines/sentences/README.md). Each entry gets a
word MP3 and a sentence MP3. Include the per-pack `manifest.json` alongside the
recordings: the app uses it to match the word, sentence and entry index.

Keep YAML, source code and `.env.example` in Git. Keep credentials, recordings and
generated cache manifests out of Git. Regenerate audio after changing text or
reordering entries; otherwise stale clips can be rejected by the app. Packaging
must include `words/audio/` separately.

Users can upload YAML through Settings for local practice, but uploaded packs do
not currently resolve generated recordings. For recorded audio, add the pack as a
built-in pack and generate it through the pipeline.

## Checks

Start a local server, select the affected pack, and check correct-letter input,
wrong-letter replay, word/sentence playback, miss review, volume and playback speed.
Inspect YAML diffs to ensure unrelated content and existing sentences are preserved.

For changes to the audio pipeline:

```powershell
.\.venv\Scripts\python.exe -m unittest discover -s pipelines/sentences
```

The browser audio check uses Playwright, installed Microsoft Edge, and all local
recordings. It tests pack/audio mapping, stale-text rejection, playback control,
service-worker response logic and decoding a real MP3. It does not verify that a
service worker is registered by the app or that the whole app works offline.

```powershell
.\.venv\Scripts\python.exe -m pip install playwright
.\.venv\Scripts\python.exe tests/test_recorded_audio.py
```

Keep pull requests focused and describe changes and relevant checks. Existing
uncommitted user edits should not be replaced as part of unrelated work.

## Local profile storage

Use `users/profiles.example.yaml` as the checked-in schema for local profiles.
Personal `users/profiles.yaml` and `users/<id>/` backups must stay Git-ignored.
The app namespaces localStorage by stable user ID. Keep profile selection separate
from a future authentication provider: a Cognito identity can later map to this ID.
Never automatically assign the old shared browser records to a child.

To check selection, year filtering, storage isolation, backup round trips, folder
export and detailed session history in an isolated browser context:

```powershell
.\.venv\Scripts\python.exe tests/test_users.py
```

This test uses the local Maurice/Milosz profiles and requires the dependencies
from the audio pipeline plus Playwright and installed Microsoft Edge.
