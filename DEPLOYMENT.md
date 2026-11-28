# Deploying WordDrop

WordDrop is a static site with no frontend build or runtime AWS dependency. Deploy
HTML, CSS, JavaScript, YAML packs and generated MP3s together. Hosting must serve
these files at their requested paths rather than returning `index.html` for
missing MP3 or JSON files.

## Prepare a publish directory

First fill missing sentences and generate audio using the
[Polly pipeline](pipelines/sentences/README.md). `words/audio/` is ignored by Git,
so Git-based deployment alone does not contain the recordings. Include the MP3s
and each pack's `manifest.json` in the published output.

Use a fresh staging directory containing only public files. The following
PowerShell example uses a unique directory under the ignored `generated/` tree:

```powershell
$publishDir = Join-Path 'generated' ('site-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $publishDir | Out-Null
$publicFiles = @('index.html', 'pwa-manifest.json', 'service-worker.js', 'css', 'js', 'words')
foreach ($item in $publicFiles) {
  Copy-Item -LiteralPath $item -Destination $publishDir -Recurse
}
if (Test-Path -LiteralPath 'assets') {
  Copy-Item -LiteralPath 'assets' -Destination $publishDir -Recurse
}
python -m http.server 8000 --directory $publishDir
```

Verify the staged site at <http://localhost:8000>, then stop the server before
publishing. Do not upload `.env`, `.venv`, `.git`, pipeline scripts, tests or other
private tooling directories. Do not publish the working directory wholesale:
Git ignore rules do not control which files a direct upload includes.

## Cloudflare Pages

For a direct upload with Node.js and Wrangler available:

```powershell
npx wrangler login
npx wrangler pages deploy $publishDir --project-name worddrop
```

Use your actual Pages project name. Follow Cloudflare's
[Direct Upload guide](https://developers.cloudflare.com/pages/get-started/direct-upload/)
for project creation and authentication. The public staging directory is the
upload input; Polly credentials are not part of it.

### Existing GitHub workflow

`.github/workflows/deploy.yml` currently deploys the repository root to the
Cloudflare Pages project `worddrop` on pushes to `main`. It expects GitHub secrets
`CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.

That workflow does **not** generate or restore ignored audio, and does not use the
staging process above. A clean checkout therefore deploys without recordings.
Before relying on it for releases with audio, update it to restore recordings
from an artifact store or generate them with protected AWS credentials, then
publish a public-only staging directory. Workflow changes have not been made as
part of this documentation review.

The same limitation applies to Cloudflare's Git integration: the build output must
include audio supplied outside Git. See Cloudflare's
[CI deployment guide](https://developers.cloudflare.com/pages/how-to/use-direct-upload-with-continuous-integration/).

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
