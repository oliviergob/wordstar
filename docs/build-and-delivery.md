# Build and delivery specification

Status: proposed. Date: 28 November 2026.

## Build model

Games have independent build commands and dependency lockfiles. The initial release
uses one coordinating pipeline, one assembled static output and one deployment.
CI building every game does not cause the browser to download every game.

WordDrop currently needs no frontend compilation. The shooter needs its Vite build
to turn React/TypeScript into browser assets. Keep that build inside its game
directory initially. A lightweight TypeScript build for the shared controller may
be introduced without converting all legacy JavaScript at once.

## Output contract

```text
publish/
  index.html
  css/
  js/
  users/profiles.example.yaml
  words/                  # packs, manifests and restored/generated recordings
  game-catalogue.json
  games/
    space-shooter/
      <release-id>/       # built public assets only
        index.html
```

The catalogue points to the exact release directory included in this output.
Validate every entry URL and required asset before publishing. Configure the
shooter's Vite base for its embedded deployment path (or relative assets), rather
than its current standalone root/GitHub Pages assumptions. Preserve licence and
required third-party notices.

Never publish the working directory wholesale. Exclude `.env`, Git metadata,
credentials, virtual environments, source tooling and private user backups. Ship
generic profile data unless a deployment explicitly requires another public
profile configuration.

## Local development

Run a static server for WordDrop and the shooter's Vite development server in
parallel. A development catalogue points to the local shooter URL, and the bridge
uses explicitly configured development origins in both directions. Do not allow
arbitrary iframe origins through URL parameters.

For production-like checks, build the shooter, assemble the publish directory and
serve that directory with one static server. Verify the embedded URL, asset paths,
audio and bridge in this setup before release.

## CI/CD sequence

1. Check out the exact release source, including the game source. Verify how the
   cloned game's source is tracked: vendor it intentionally or pin it as a
   submodule and initialise it in CI. Do not depend on an untracked local clone.
2. Install pinned dependencies using lockfiles and a supported pinned Node version.
   Use `npm ci` for games with a committed package lock.
3. Run existing WordDrop checks and the relevant game tests, type checks and lint.
   Run integration checks against the assembled embedded application.
4. Build the shooter using its embedded build configuration. Build future games
   through their own declared commands. Fail the release if a required build fails.
5. Restore the matching recorded-audio artifact, or generate recordings in a
   protected job. Verify audio manifests match pack content. Credentials belong
   only in protected tooling, never generated browser code.
6. Assemble a clean public output, generate its catalogue and validate referenced
   paths and public-file exclusions.
7. Run production-output smoke checks, then upload an immutable release artifact.
8. Deploy that artifact to the existing static host. Verify the deployment and
   retain the previous complete artifact for rollback.

Update the existing workflow rather than adding an unrelated deployment path.
`DEPLOYMENT.md` currently describes a root-directory upload and missing audio
restoration; the implementation must replace that with the assembled output.
Keep tests/builds available on pull requests and restrict production deployment to
the repository's intended release trigger.

## Independent builds as the catalogue grows

Start by building all included games for reproducibility. Later, cache game
artifacts using a key covering source, lockfile, toolchain, build configuration and
shared protocol dependencies. Rebuild all affected games when shared inputs change.
Reuse only verified artifacts with provenance; a missing cached artifact triggers
a build rather than silently omitting a game.

Separate game pipelines or deployments are optional future optimisations. The
assembled release must always pin compatible shell, catalogue and game versions.
An old open tab must continue using its pinned game URL; retain old versioned game
assets for a defined compatibility window (initial proposal: seven days). Rollback
restores a complete known release, not just the shell HTML.

## Rollout

1. Extract the session controller and configurable spelling blocks while preserving
   existing spelling practice and profile records.
2. Add the shooter's embedded lifecycle bridge, easy solo preset and respawn rules.
3. Implement energy, recharge transitions and profile-scoped adventure records.
4. Add independent game build orchestration and public-output deployment.
5. Verify one full adventure session on keyboard and touch before adding more games.

## Release acceptance

- A clean checkout can produce the complete public artifact without a developer's
  untracked game files or local audio directory.
- A cold spelling-only visit makes no shooter requests; selecting Space Shooter
  requests only that game's build and needed shared resources.
- Production paths work under the real game subdirectory, with no Vite dev server.
- The parent and game agree on protocol version; an incompatible game fails clearly.
- The publish directory contains no credentials or private backups.
- Existing records survive an upgrade, and the previous complete release can be restored.
