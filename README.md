# WordDrop

A browser game for primary-school spelling practice. Listen to each word and type its letters before the card reaches the bottom.
Built-in packs cover Year 4 and Year 6 spelling patterns.

Originally based on [hh-ricco/worddrop](https://github.com/hh-ricco/worddrop).

![WordDrop screenshot](01.png)

## Run locally

Only Node 22+ (with npm) is needed. From the repository root:

```powershell
npm start
```

This installs dependencies on the first run, builds the shooter, assembles the
public site in `generated/site` (replacing the previous build) and serves it at
<http://localhost:8000>. Stop it with Ctrl+C.

| Command | What it does |
| --- | --- |
| `npm start` | Build and serve, checking every recording. |
| `npm run dev` | Build and serve without recordings (silent), for UI work. |
| `npm run build` | Build only, for deployment. |
| `npm start -- --port 8080` | Serve on another port. Other options: `--skip-game`, `--output generated/<name>`. |

A full build requires matching recordings under `words/audio/` or an HTTPS audio
ZIP configured through `WORDDROP_AUDIO_ARCHIVE_URL`. See [deployment](DEPLOYMENT.md)
for the archive format.

Choose **Fly my ship** on Home. The adventure opens with a free 30-second flight
of Space Shooter; after that, five word attempts recharge each further 30-second
flight, repeated three times (four flights, 15 words). Mistakes still count
towards charging after review. Pause and spelling time do not consume energy;
recharging preserves the ship's world. The selected game loads only after starting
an adventure. Arcade scores remain separate from spelling progress. Reloading
retains completed spelling attempts but starts a new game next time.

The integration specifications live in [docs/](docs/README.md).

The page itself needs no compilation: edit `index.html`, `css/` or `js/`, then run
`npm run dev` again (add `--skip-game` to reuse the existing shooter build). Use the
served URL rather than opening `index.html` directly, because the app fetches YAML
and audio manifests. The page loads js-yaml and Howler from a CDN, so a fresh visit
needs connectivity.

Python is not needed to build or run WordDrop. It is used only for the Playwright
browser tests in `tests/*.py` and the Polly audio-generation pipeline.

## Playing

1. Choose your picture and name, then **Practise my words** or **Fly my ship**. Use **Choose a spelling list** to select the exact year and week or an uploaded pack. If the player has no matching year, choose from the available lists.
2. On your first visit to a pack, explore its words and their original example sentences at your own pace and select **Start spelling**.
3. Spell the falling word with the on-screen keyboard or a physical keyboard. Use **Hear again** to replay it.
4. Choose **Pause** to take a break or finish. The summary lets you revisit difficult words or finish for today.
5. Under **Grown-ups**, choose a year, open Learning progress, or adjust the falling speed in Settings.

The app uses an SM-2-style, turn-based repetition schedule. Progress, sessions,
settings and uploaded packs are stored separately per user in this browser's
localStorage; they do not sync between devices. The Records screen can export learning data.

Gentle mode runs at 40% of Beginner speed, waits for the word and sentence to finish
before falling, pauses at least half a second after a typing mistake, and leaves a
0.2-second gap between completing a word and the next card appearing.
With voice muted or recordings unavailable, the listening phase ends immediately.

Settings include game speed, an on-screen keyboard, voice playback, playback
speed, volume, sound effects and theme. Spelling-pattern packs use visual cards;
other packs can use images or emoji. Giphy lookup is optional and requires a key.
Translations remain supported as pack data but are disabled in the current UI.

## Local users and learning records

Startup always asks who is playing. Local profiles are loaded from
`users/profiles.yaml`; copy [profiles.example.yaml](users/profiles.example.yaml)
for a new setup. If the local file is absent, the app uses the generic example
profiles. IDs must be unique lowercase letters/numbers/hyphens and should stay
stable when names or year groups change. Each player gets a picture derived from
their ID; set the optional `avatar` field (an emoji) to choose it explicitly. These are local profiles, not passwords
or access-controlled accounts. Cognito sign-in and cloud persistence are not yet
implemented.

Choose a year group on the pack menu. Only that year's packs appear by default;
**Other year groups** reveals the rest. A missing year is left unassigned, rather
than inferred. Changes made in the menu persist in browser storage and override
the YAML defaults in that browser. **Switch user** returns to the initial picker.

Each profile has separate settings, custom packs, repetition scheduling, word
progress and session history. Word records track attempts, completions, misses,
typing mistakes, first/last practice, latest result and consecutive clean attempts.
Saved sessions retain every attempt in order, active playing time (excluding
pauses), mode/settings, session type and completion reason. Progress shows words
practised, clean attempts, recent results and changes, practice-day streaks and
pack-level progress. Three consecutive clean attempts count as consistently
correct; one or two count as improving. This is a practice indicator, not a claim
of permanent mastery.

**Records ? Export Data** downloads the selected user's JSON backup, including
settings, year group, progress, session history, custom packs and review turn.
Importing a matching backup replaces only that user's learning data after
confirmation. A backup belonging to another user is rejected. Older shared data
is left untouched. When present, **Export previous shared data** in Records
downloads it without assigning it to either child; import that file into the
intended profile. Legacy backups without a user ID can be assigned to the
currently selected user via import. New clean-attempt metrics cannot be recovered
from legacy data that did not record them.

Browsers cannot silently write into project folders. To save an exported backup
under `users/<id>/` locally:

```powershell
.\.venv\Scripts\python.exe scripts/save-user-backup.py "PATH-TO-DOWNLOADED-BACKUP.json"
```

This writes `backup.json`, `profile.yaml`, `progress.json`, `settings.json` and
one JSON file per session under `sessions/`. Re-import `backup.json` in the app to
restore it. The split files are archival snapshots and are not loaded by the
browser. `users/profiles.yaml` and all personal data folders are Git-ignored;
only the generic example is checked in. Clearing browser storage loses progress that has not been exported, so export
regularly.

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

The app uses vanilla JavaScript, Canvas, js-yaml, Howler and localStorage. The
independently built shooter uses TypeScript, React and Vite, with a lightweight
embedded Canvas entry. Python handles local serving, packaging and content/audio tooling. AWS credentials belong
only in local tooling or protected CI configuration, never in browser assets.

## License

MIT; see [LICENSE](LICENSE).
