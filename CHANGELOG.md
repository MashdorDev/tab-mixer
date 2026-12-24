# Changelog

Every change that reaches users, newest first. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

The short version users see in the extension (the popup after an update, and
Release notes on the options page) lives in `whatsnew.js`.

Entries from 1.4.1 to 1.8.0 were written afterwards from the git history.
1.4.1 and earlier are SoundFixer by Val Packett.

## [Unreleased]

### Fixed

- After a reload on a busy machine, a page's autoplaying media could keep playing without the tab's settings. Firefox can start media the page is still loading before it's in the page, so Tab Mixer never heard it start; it now looks again once the page has loaded.

## [1.9.1] - Unreleased

### Fixed

- An excluded site's row in the popup shows 1x, which is what its pages play at, instead of the tab's saved settings.
- A long "What's new" note no longer squeezes the tab list down to less than one row.
- Excluded sites get the page's own media functions from the start, instead of Tab Mixer's wrappers. Including such a site again before a reload only turns its volume down, and the popup says to reload.
- A site typed as `*.example.com` on the options page is saved as `example.com`, which covers its subdomains, and no longer stops the other excluded sites getting their own media functions back.
- Video that starts in the clear and gets DRM keys later, like an ad before a protected film, no longer fails to play. Pages that set up DRM keep all media on volume only, and a tab where keys came too late asks for a reload, after which it works.

## [1.9.0] - 2026-12-23

### Added
- **An options page.** Settings moved out of the popup to their own page in
  about:addons: max gain, Prevent clipping, default gain, the remembered and
  excluded sites, the shortcut list and error reports. The popup's footer has a
  Settings button that opens it.
- **What's new after an update.** The popup shows a few lines about the new
  version once, and the options page lists every release under Release notes.
- The popup's header shows the version.

### Changed
- **A new look shared with Dor Zairi's other extensions:** Firefox's own font
  and light or dark colours, with violet as Tab Mixer's one accent.
- **A new icon set:** PNG icons at 32 to 128 px for about:addons and the
  listing, and a toolbar icon that follows the light or dark theme.
- **Error reports leave out more.** They are sent without the add-on's
  per-install address in the request, stack frames from web pages are dropped
  instead of replaced with `<external>`, and at most 5 go out per session
  instead of 20.

### Fixed
- **Opening the popup no longer causes an error.** Firefox runs the content
  script in the blank page the popup loads first, and its request for settings
  had no tab to answer for.
- Media keeps being tracked while its site is excluded.
- The shortcut list names the macOS Control key instead of "MacCtrl".

## [1.8.0] - 2026-12-23

### Added
- **Remember for a site.** A row's "Remember for <site>" makes new tabs on that
  site start with its settings, and Settings has a default gain for sites with
  nothing remembered. Private tabs are never remembered.
- **Leave a site alone.** "Don't touch this site" excludes a site and its
  subdomains, with an optional note. Excluded sites are listed in Settings.
- **Keyboard shortcuts for the current tab:** Alt+Shift+Up and Alt+Shift+Down
  step the gain by 1.25x, Alt+Shift+M mutes and unmutes, Alt+Shift+0 resets.
  macOS uses Control+Shift. The toolbar icon shows the new gain for two seconds.
- **One status line on each row:** Boosting, Adjusted, Default, No media found,
  Excluded, "Protected video, can only go down", "Volume only, can only go
  down" or "Can't control this page".
- **DRM-protected video** gets volume only instead of going silent.

### Fixed
- **Pan works as a balance** and never raises the level.
- A mono source stays at full level when centred.
- The limiter's overshoot above full scale is soft-clipped.
- Media is routed again after a seek, and silent tabs on a remembered site are
  listed.
- Shortcuts leave excluded sites alone.

## [1.7.0] - 2026-12-23

### Added
- **The gain ceiling goes up to 50x** (presets 5x, 10x, 20x, 50x, or any value),
  and "Prevent clipping" can be turned off.

## [1.6.1] - 2026-12-23

### Added
- Click a row's title to go to that tab.

### Fixed
- A tab that can only go down keeps the full gain range for its other media.
- A tab's limits survive a pushState navigation.

## [1.6.0] - 2026-12-23

### Added
- **Settings stay with the tab** across reloads, discards, moves between
  windows and session restore, in the tab's session data.
- **Error reports**, off until the user grants technical and interaction data.
- Favicons on each row, with the current tab listed first and marked.
- The popup says when a tab's volume can only go down.

### Changed
- **Boosts above 1x go through a limiter** instead of clipping.
- Media is found from play events instead of a MutationObserver.

### Fixed
- Media from another site without CORS, which went silent through Web Audio,
  falls back to the element's own volume.
- Settings are read again when a page comes back from the back-forward cache.
- Pages the add-on can't run on are shown as unavailable, and rows no longer
  jump while the list updates.

## [1.5.2] - 2026-12-23

### Changed
- A fader icon and the link to the tab-mixer repository.

## [1.5.1] - 2026-12-23

### Changed
- Renamed the fork to Tab Mixer.

## [1.5.0] - 2026-12-22

### Added
- **Every audible tab in one popup.** The Web Audio graph moved into a content
  script and settings into the background, so any tab can be changed from the
  popup opened in another.

### Changed
- Own add-on id for signing, no data collection declared, Firefox 140 or later.
- Gain and pan show two decimals.

### Fixed
- Sliders no longer jump back to their defaults.
- The gain number field is capped at the slider's maximum of 5.

## [1.4.1] - 2023-12-06

### Added
- Mono and flip in the global settings (SoundFixer).
