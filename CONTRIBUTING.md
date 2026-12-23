# Contributing

## Workflow

1. Branch from `trunk`, named `<type>/<ticket-or-short-description>`.
2. Commit using [Conventional Commits](https://www.conventionalcommits.org/): `feat:`, `fix:`,
   `docs:`, `ci:` and so on. One logical change per commit.
3. Open a PR. **Lint extension**, **Headless Firefox suite** and **Build .zip** must pass.
4. Squash-merge.

## CI

GitHub Actions (`.github/workflows/ci.yml`) runs on every push to `trunk` and every PR:

- **Lint extension**: `npm test` (`node --test`), a check that `CHANGELOG.md` has a section
  for the manifest version, and `web-ext lint`.
- **Headless Firefox suite**: `tests/run.sh` against Mozilla's Firefox build.
- **Build .zip**: `web-ext build`, kept as a 14-day artifact. Needs both above.

Nothing in CI publishes or signs.

## Build locally

```sh
npm test               # node --test, no dependencies
tests/run.sh           # the headless Firefox suite (Python 3, sets up tests/.venv)
npx web-ext lint
npx web-ext build --overwrite-dest
```

File ignore patterns live in `web-ext-config.mjs`; `tests/`, `tools/`, `docs/` and the
repo's markdown stay out of the package.

## Releasing

A release PR does four things:

- bumps `version` in `manifest.json` (semver);
- renames `## [Unreleased]` in `CHANGELOG.md` to `## [<version>] - <date>`;
- adds a `whatsnew.js` entry if anything user-facing changed (that is what the popup shows
  once after the update);
- passes `web-ext lint` and the suite.

`node tools/release-notes.mjs <version>` prints the version's notes for the GitHub release;
`--amo` prints them as AMO metadata. Signing and uploading are done by hand, see README.md.
Once AMO has approved the version, `tools/release.sh <version>` downloads the signed XPI and
creates the GitHub release; its header says what it needs and checks.

The icons are drawn in `docs/images/icon.svg` and rendered to `icons/icon-<size>.png` with
`rsvg-convert -w <size> -h <size>` at 32, 48, 64, 96 and 128.
