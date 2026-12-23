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

On a push to `trunk` three more jobs run:

- **Detect version bump**: compares `manifest.json`'s version with the one trunk had before
  the push. Only a change lets the next two run.
- **Publish to Firefox (AMO)**: `web-ext sign --channel listed` with the CHANGELOG section as
  the version's release notes and `amo-metadata.json` as the listing. It submits and ends; AMO
  reviews the version afterwards. Without the `AMO_JWT_ISSUER` and `AMO_JWT_SECRET` secrets it
  logs a warning and publishes nothing; re-running that push's workflow once they are set
  submits it.
- **GitHub Release**: tags `v<version>` with the CHANGELOG section as notes, the build .zip and,
  if AMO already serves the version, the signed .xpi.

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

Merging it to `trunk` is the release: CI submits the version to AMO and creates the GitHub
release (see CI above). A merge that leaves the version alone publishes nothing, and AMO
refuses a version number it already has, so every release needs a new one.

`node tools/release-notes.mjs <version>` prints the version's notes for the GitHub release;
`--amo amo-metadata.json` prints the AMO metadata CI submits. A version uploaded by hand instead
gets its GitHub release from `tools/release.sh <version>` once AMO has approved it; its header says
what it needs and checks.

The icons are drawn in `docs/images/icon.svg` and rendered to `icons/icon-<size>.png` with
`rsvg-convert -w <size> -h <size>` at 32, 48, 64, 96 and 128.
