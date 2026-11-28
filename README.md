# WordDrop

A browser game for primary-school spelling practice. Type each falling word before
it reaches the bottom, with recorded pronunciation and a short example sentence.
Built-in packs cover Year 4 and Year 6 spelling patterns.

Originally based on [hh-ricco/worddrop](https://github.com/hh-ricco/worddrop).

![WordDrop screenshot](01.png)

## Run locally

From the repository root:

```powershell
python -m http.server 8000
```

Open <http://localhost:8000>. No frontend build is required. Use HTTP rather than
opening `index.html` directly, because the app fetches YAML and audio manifests.
The page loads js-yaml and Howler from a CDN, so a fresh visit needs connectivity.

## Playing

1. Choose a spelling pack.
2. Preview each word and its highlighted spelling; skip one or skip all to play.
3. Listen to the word and its example sentence as the card appears.
4. Type the letters before the card reaches the bottom.
5. Correct letters earn points; mistakes replay the word.
6. Missed words can trigger a listen-and-retype review and return later.

The app uses an SM-2-style, turn-based repetition schedule. Progress, sessions,
settings and uploaded packs are stored in this browser's localStorage; they do
not sync between devices. The Records screen can export learning data.

Gentle mode runs at 40% of Beginner speed, waits for the word and sentence to finish
before falling, pauses at least half a second after a typing mistake, and leaves a
0.2-second gap between completing a word and the next card appearing.
With voice muted or recordings unavailable, the listening phase ends immediately.

Settings include game speed, an on-screen keyboard, voice playback, playback
speed, volume, sound effects and theme. Spelling-pattern packs use visual cards;
other packs can use images or emoji. Giphy lookup is optional and requires a key.
Translations remain supported as pack data but are disabled in the current UI.

## End-of-round feedback

Regular rounds end automatically after 10 word attempts (completed or missed).
Repeated words count as another attempt. A final miss review finishes before the
summary appears. Targeted practice rounds end after their selected words.

The summary highlights progress and suggests up to three words to practise.
Missed words and words with continuing typing mistakes take priority over words
corrected on later attempts. Each word appears once in the grouped full list.
Hear a suggested word or choose **Practise these words** for a short round with
one attempt per suggested word, followed by another summary. No suggestions are
invented after an error-free round. Words completed counts distinct words whose
latest attempt was completed; it is not a spelling-accuracy percentage.

## Sentences and audio

Sentence text lives in each word's YAML `sentence` field. To fill missing examples
with Codex, invoke the checked-in
[generate-word-sentences skill](.agents/skills/generate-word-sentences/SKILL.md):

```text
Use $generate-word-sentences to fill missing sentences.
```

The skill discovers missing entries programmatically and validates updates. It
preserves existing sentences. It does not call Bedrock or another model API.

Generate recordings separately with the [Polly pipeline](pipelines/sentences/README.md):

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r pipelines/sentences/requirements.txt
.\.venv\Scripts\python.exe pipelines/sentences/generate.py --dry-run
# Requires AWS credentials and Polly permissions; billed by AWS:
.\.venv\Scripts\python.exe pipelines/sentences/generate.py --limit 2
```

Remove `--limit 2` to process all remaining clips. Defaults are Amy, neural,
British English, London. The pipeline downloads MP3s directly; no S3 is required.

```text
words/year-4/week-1.yaml
words/audio/year-4/week-1/manifest.json
words/audio/year-4/week-1/001-caught.word.mp3
words/audio/year-4/week-1/001-caught.sentence.mp3
```

`words/audio/` and `.env` are Git-ignored. A clean checkout has no recordings:
copy or regenerate the audio before deploying. The app matches recordings through
each pack's audio manifest; missing or outdated clips stay silent. The browser
never calls Polly, Bedrock or a remote speech endpoint. Playback Speed adjusts the
MP3 rate; the generated voice determines the accent. Uploaded custom packs
currently have no recording mapping and are silent.

## PWA status

[pwa-manifest.json](pwa-manifest.json) supplies installation metadata such as the
app name, icons and standalone display mode. It is linked from `index.html`, but
is optional for ordinary browser play. It does not provide offline caching itself.
See [MDN's manifest guide](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Manifest).

PWA support is incomplete: the referenced 192px and 512px icons are missing, and
`index.html` does not register `service-worker.js`. The worker contains app-shell
and audio caching logic, but a fresh install does not activate it. Do not assume
installability or offline playback until registration, icons and offline tests are
completed.

## Development and deployment

- [Contributing](CONTRIBUTING.md): pack schema, sentence workflow and checks.
- [Deployment](DEPLOYMENT.md): publishable files, generated audio and Cloudflare setup.
- [Audio pipeline](pipelines/sentences/README.md): credentials, IAM policy and caching.

The app uses vanilla JavaScript, Canvas, js-yaml, Howler and localStorage. Python
is needed only for local serving and content/audio tooling. AWS credentials belong
only in local tooling or protected CI configuration, never in browser assets.

## License

MIT; see [LICENSE](LICENSE).
