# Specifications

These documents describe the proposed spelling and arcade integration. They are
implementation specifications, not a description of features already shipped.

- [Gameplay and energy](gameplay-and-energy.md): child experience, learning rules,
  session flow and acceptance criteria.
- [Game integration](game-integration.md): ownership, lifecycle, iframe protocol,
  loading, persistence and failure handling.
- [Build and delivery](build-and-delivery.md): independent game builds, local
  development, packaging, CI/CD and rollout.

Initial scope: retain existing WordDrop practice and add one adventure mode using
the cloned Space Shooter. Defaults below are proposed product decisions and can
be adjusted after playing with the boys.

The first implementation now lives in `js/adventure.js`, the embedded shooter
entry and `scripts/build.mjs` (packaging in `scripts/site.mjs`). See the repository README for running it.
The iframe adapter currently supports Space Shooter; the catalogue and lifecycle
boundary are the extension points for more games. Independent artifact caching,
automatic retention of past game releases and optional offline downloads remain
future work. Existing open games keep their mounted instance across recharges;
reload does not restore the world.
