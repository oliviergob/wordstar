# Game integration specification

Status: proposed. Date: 28 November 2026.

## Existing foundations

WordDrop is a static vanilla JavaScript/Canvas app. `js/word-engine.js`,
`js/records.js`, audio and pack loading provide reusable learning services.
`js/game.js` currently combines navigation, spelling gameplay and session control.
The shooter in `games/polished-arcade-shooter` uses React, TypeScript, Canvas and
Vite, with independent input, audio, menus and local progression.

Retain those engines. Introduce a shared session controller and a small typed
adapter boundary; do not require a React rewrite of WordDrop or a backend.

## Ownership

| Component | Responsibility |
| --- | --- |
| Shell | Profile, navigation, activity container, focus, shared settings, pause and exit UI |
| Learning services | Packs, audio, word selection, correction and learning records |
| Session controller | Block counters, phase transitions, energy, active-time accounting, session saving |
| Game adapter | Load, initialise, start, pause, resume, stop and dispose a game |
| Game | Simulation, rendering, controls, health and arcade score |

Only the controller can award recharge, change session phase or write learning
progress. A game reports results, never grants energy or selects spelling words.
Extract configurable spelling block completion from `js/game.js` while preserving
normal rounds and targeted practice.

## Controller states

`setup -> spelling -> loading -> countdown -> playing -> recharging -> spelling`

The initial spelling block and recharge blocks use the same learning component.
After the final play interval, transition to `summary`. Any active phase can enter
`paused`, `error` or `ending`; preserve its previous phase for valid recovery.
Loading can happen alongside spelling but never starts gameplay by itself.

Track energy as remaining milliseconds against a monotonic clock. Account elapsed
time only in `playing`; clamp to zero and issue one depletion transition. Pause
closes the current active-time segment. Resume opens a new segment after countdown.
Do not use an interval tick count or the iframe's reported score as a clock.

Use unique session, game-instance and command IDs. Guard async completions against
the active IDs. Serialise transitions so depletion, death, exit and pause cannot
each start a separate spelling block or save the same result twice.

## Adapter and catalogue

The lightweight catalogue contains only metadata: stable game ID, title,
description, small thumbnail, supported controls, adapter kind, entry URL and
protocol version. It must not import game engines or eagerly fetch their assets.

The common adapter exposes asynchronous `load`, `start`, `pause`, `resume`, `stop`
and `dispose`, plus readiness, result and error notifications. Start receives the
session/instance IDs, settings and round configuration. Pause must confirm that
simulation and input stopped. Dispose cancels timers, listeners, audio and pending
callbacks. Native Canvas adapters may implement the same boundary later.

## Initial iframe adapter

Build and host the shooter at a versioned path on the same site. Create its iframe
only after game selection, optionally during the first spelling block. Keep that
single iframe mounted while recharging so world state survives. Remove it on
session end, profile change or game change. Hiding an iframe is not pausing it.

The shooter needs an embedded entry mode that bypasses standalone menus, disables
multiplayer and independent restart/navigation, and adds lifecycle messages. Pause
must stop simulation, gameplay input, gamepad polling and audio. Resume must clear
stale input and reset loop timestamps/accumulators. Repeated commands are safe.

Use a versioned `postMessage` protocol. Example envelope:

```json
{
  "protocol": "worddrop-game",
  "version": 1,
  "sessionId": "session-id",
  "instanceId": "instance-id",
  "commandId": "command-id",
  "type": "PAUSE",
  "payload": { "reason": "recharge" }
}
```

| Direction | Messages |
| --- | --- |
| App to game | `INIT`, `START`, `PAUSE`, `RESUME`, `SET_SETTINGS`, `STOP` |
| Game to app | `READY`, `ACK`, `ROUND_RESULT`, `ERROR` |

The app waits for `READY`, sends `INIT` with profile-scoped arcade settings and
configuration, and waits for its acknowledgement before starting. `ACK` references
the command ID. `START` begins a fresh run; `RESUME` continues an existing world.
The parent handles energy depletion through `PAUSE`, not `STOP`. `STOP` finalises
the run; its `ROUND_RESULT` is consumed once. Energy intervals within one run do
not independently finalise that run.

Validate message origin, `event.source`, protocol version, payload shape and
active IDs on both sides. Send to the exact expected origin. Ignore stale and
duplicate messages. The same-origin iframe provides integration isolation, not a
security boundary for untrusted games; third-party untrusted content is out of scope.

Use a ten-second readiness timeout and a two-second command acknowledgement
timeout initially. On timeout, freeze the allowance and show retry/return options.
If a game cannot confirm pause, tear it down to stop activity and explain that the
run must restart. Do not claim the old world was preserved after that fallback.

## Loading and caching

- Load the shell and catalogue at startup; load only the selected game afterward.
- A selected game's loading indicator must not block spelling or consume energy.
- Do not create all game iframes and hide the unused ones.
- Retain at most one running game instance. Disposing stops execution; it does
  not promise immediate browser memory reclamation or remove HTTP cache entries.
- Keep game engines and large art/audio out of shell imports and mandatory precache.
- Version game URLs with the release or content hash so caches cannot mix contracts.
- Existing single-file shooter output can be deferred as a whole. If it later
  becomes a native module, use dynamic imports and remove single-file bundling for
  that build target.
- Offline support is a separate deliverable. The existing service worker is not
  registered; optional future offline downloads must be per game with cache limits.

## Persistence and audio

Preserve existing profile storage keys and backup compatibility. Extend session
records additively with a schema version and adventure metadata. Older sessions
must still render. Persist attempts as they complete and make finalisation
idempotent. Store a minimal active-session marker for interrupted-session recovery;
never serialise a live iframe or promise world restoration after reload.

The embedded shooter must not write to its existing shared progression keys.
Initially keep arcade unlocks disabled and save final arcade results through the
parent under the selected profile. No sibling's unlocks or scores should leak into
the other profile.

Propagate volume and sound preferences to both activities. Stop game audio before
spelling playback. Activate/resume browser audio from a user gesture when required;
if activation is blocked, offer a clear tap-to-continue action without energy loss.

## Verification

Use focused controller tests for clock accounting, phase transitions, duplicate
events and stale IDs. Exercise the real parent/iframe bridge in a browser for
pause acknowledgement, focus transfer, audio, input clearing, resize and teardown.
Verify network requests on a cold visit and after game selection. Cover loading
failure, missing audio, protocol mismatch, rapid exit/profile switch and reload.
Run existing spelling checks to establish that records and reviews still behave
correctly. No implementation is included in these specifications.
