# Gravity Graph monorepo

Gravity UI Graph draws blocks, anchors and built-in connections in one scene using Canvas 2D or WebGL2.
React applications can render visible blocks as HTML at the detailed zoom level.
See the [scene guide](packages/graph/docs/system/scene.md) and the
[connection geometry and styling guide](packages/graph/docs/connections/webgl-connections.md).

## Packages

- [`@gravity-ui/graph`](packages/graph) — the framework-independent graph editor, layouts, and plugins.
- [`@gravity-ui/graph-react`](packages/graph-react) — React components, hooks, and their styles, depending on the core public API.
- [`@gravity-ui/graph-minimap`](packages/graph-minimap) — optional Canvas minimap with navigation, depending on the core public API.
- [`@gravity-ui/graph-devtools`](packages/graph-devtools) — optional rulers, cursor crosshair, and their styles, depending on the core public API.
- [`@gravity-ui/graph-duplicate-block`](packages/graph-duplicate-block) — optional Alt+drag block duplication layer, depending on the core public API.
- [`@gravity-ui/graph-layered`](packages/graph-layered) — optional layered (hierarchical) layout algorithm and its React hook, depending on core types only.
- [`@gravity-ui/graph-playwright`](packages/graph-playwright) — Playwright page objects for testing graph applications, using core types only.
- [`@gravity-ui/graph-elk`](packages/graph-elk) — optional ELK auto-layout converter and React hook; `elkjs` is a peer.
- [`@gravity-ui/graph-css-variables`](packages/graph-css-variables) — optional layer that applies CSS variables to graph colors, constants and camera wheel settings.
- [`@gravity-ui/graph-connection-editing`](packages/graph-connection-editing) — optional layer for creating connections by drag, depending on the core public API.
- [`@gravity-ui/graph-uikit`](packages/graph-uikit) — optional kit for building graphs inside `@gravity-ui/uikit` applications, depending on the core, React, and connection-editing public APIs.

Shared build tooling lives in `scripts/`. Each public package keeps its packed-package contract in `packages/<name>/contract`; `scripts/package-contract` installs the tarballs into an isolated consumer per package.

## Applications

- [`@gravity-ui/graph-storybook`](apps/storybook) — private Storybook consumer of the published package entrypoints.
- [`@gravity-ui/graph-e2e`](apps/e2e) — private Playwright suite and repository-only test fixtures.

## Development

Install dependencies from the repository root:

```sh
pnpm install --frozen-lockfile
```

The existing root commands remain the primary developer interface and delegate to the relevant workspace package:

```sh
pnpm run lint
pnpm run typecheck
pnpm run test
pnpm run build-storybook
pnpm run test:e2e
pnpm run test:package-contract
```

See the [v1 to v2 transition guide](packages/graph/docs/v1-v2-transition.md) for the temporary branch and release
setup.

Application upgrades are documented in the [v1 to v2 migration guide](packages/graph/docs/migration-guides/v1-to-v2.md).
