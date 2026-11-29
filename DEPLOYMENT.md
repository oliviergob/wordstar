# Deploying WordDrop

WordDrop deploys as one static site with independently built games and no runtime
AWS dependency. Deploy the assembled public output, including generated MP3s. Hosting must serve
these files at their requested paths rather than returning `index.html` for
missing MP3 or JSON files.

## Prepare a publish directory

The supported release path is now:

```powershell
npm run build                         # output: generated/site
npm start                             # same build, then serves it at http://localhost:8000
```

Only Node 22+ is required. The build installs pinned dependencies on a fresh
checkout, builds the shooter, validates audio text/file checksums, copies only
public files and writes a catalogue pointing at a content-versioned game URL.
It replaces a previous build in the same output directory; use
`--output generated/<name>` to keep several. It refuses to overwrite a directory
it did not create.
The output includes the game's MIT licence. Neither its source repo nor local
learner backups are published. The service worker remains unregistered.

Recordings can be present locally under `words/audio/`, or restored from an HTTPS
ZIP using the protected `WORDDROP_AUDIO_ARCHIVE_URL` environment variable (GitHub
Actions secret of the same name). The ZIP must contain only `words/audio/**`
paths, including each pack's manifest and MP3s. Packaging does not load `.env`.
Production builds fail on missing, incomplete or stale recordings. Pull requests
can build silently with `--allow-missing-audio`; this flag is for development.

For a local recording archive:

```powershell
python scripts/archive_audio.py generated/worddrop-audio.zip
```

Upload that archive to your protected artifact location and configure its HTTPS
download URL as the CI secret. Regenerate it whenever pack text or ordering changes.

Recordings themselves are generated with the [Polly pipeline](pipelines/sentences/README.md)
(Python, run only when pack text changes). `words/audio/` is ignored by Git, so
Git-based deployment alone does not contain the recordings.

Always upload the assembled output, never the working directory: Git ignore rules
do not control which files a direct upload includes, and the repository holds
`.env`, tooling and private learner backups.

## Cloudflare Pages

For a direct upload with Node.js and Wrangler available:

```powershell
npm run build
npx wrangler login
npx wrangler pages deploy generated/site --project-name worddrop
```

Use your actual Pages project name. Follow Cloudflare's
[Direct Upload guide](https://developers.cloudflare.com/pages/get-started/direct-upload/)
for project creation and authentication. The public staging directory is the
upload input; Polly credentials are not part of it.

### GitHub workflow

`.github/workflows/deploy.yml` checks game types, lint, engine tests, controller
tests and the assembled parent/iframe integration. It builds a public artifact and
deploys `generated/site` to the Cloudflare Pages project `worddrop` on pushes to
`main` (or manual dispatch on `main`). Pull requests check and build without deploying. It expects GitHub secrets
`CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.

Set `WORDDROP_AUDIO_ARCHIVE_URL` before a production run; otherwise a clean CI
checkout has no recordings and the release build fails. Keep the URL protected
if it includes access tokens. The pipeline does not generate billable Polly audio.
It retains the assembled release as a GitHub artifact for manual rollback.

The same limitation applies to Cloudflare's Git integration: the build output must
include audio supplied outside Git. See Cloudflare's
[CI deployment guide](https://developers.cloudflare.com/pages/how-to/use-direct-upload-with-continuous-integration/).

## Local profiles

The publish directory above includes only the generic profile example. Local
`users/profiles.yaml` and exported per-user data are ignored by Git and excluded
from that staging example. Never publish the entire `users/` directory: progress
backups are private. For a deliberately shared local setup, supply a chosen
`users/profiles.yaml` separately; its contents are readable by anyone who can
access the site. The user picker is not authentication. Each browser stores its
own learning data until a real sign-in/storage backend is added.

## Verify a deployment

- Open a built-in pack and hear both the word and its example sentence.
- Check a word MP3, sentence MP3 and `manifest.json` under `words/audio/` return
  the actual file with HTTP 200, not an HTML fallback.
- Test wrong-letter replay, miss review, playback speed, volume and mute.
- Preserve the relative directory layout if hosting under a path such as `/worddrop/`.
- Check the browser console for missing scripts, YAML, audio and CDN dependencies.
- Do not put AWS credentials in client-side settings; audio playback needs none.

## PWA and offline limitations

`pwa-manifest.json` is linked from the page and supplies installation metadata.
It is not needed for ordinary web play, and it does not activate offline caching.
The manifest currently references absent files `assets/icon-192.png` and
`assets/icon-512.png`. `service-worker.js` exists but the page does not register it.

Before advertising installation or offline play, provide the icons, register the
worker over HTTPS (or localhost for development), and test a fresh browser profile.
Ensure the shell, CDN dependencies, packs, audio manifests and MP3s are cached
before going offline. The worker is designed to cache audio as it is requested;
that does not make every unplayed recording available offline automatically.
Increment its cache version when publishing changed cached assets. Old worker
registrations can survive from earlier versions, so a previously used browser
can behave differently from a fresh one.

See [MDN's installability guidance](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable).
