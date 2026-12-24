# Tab Mixer

A Firefox extension that sets the volume, pan, mono and left/right flip of each tab separately. Open the popup from any tab to change a tab playing in the background. Each tab keeps its settings across reloads until it is closed.

[![Watch the 24-second video: a radio tab turned down from another tab, a boost to 28x, shortcuts with the popup closed, and a site remembered](store/promo-video-poster.jpg)](store/promo-video.mp4)

<p align="center"><em>Watch the 24-second video (click the image), or the <a href="store/demo-video.mp4">32-second walkthrough</a> recorded in Firefox.</em></p>

![The popup over a video tab, listing three tabs: one boosted to 2.5x, a radio stream panned left, and a podcast from another site that can only be turned down](store/screenshot-1-popup.png)

Gain goes from 0 to 5x by default; the Settings page (the Settings button in the popup, or about:addons) raises the ceiling up to 50x. Above 1x a limiter followed by a soft clipper keeps peaks under full scale unless "Prevent clipping" is off. Pan works as a balance: it turns the far channel down and never makes the tab louder. Pages are only routed through Web Audio once a setting differs from the default.

"Remember for <site>" on a row makes new tabs on that site start with the row's settings, and Settings has a default gain for sites with nothing remembered. A change made in a tab, from the popup or a shortcut, stays with that tab while it stays on the site. "Don't touch this site" excludes a site (and its subdomains) with an optional note: Tab Mixer leaves its pages alone until it is removed from the list in Settings. Private tabs are never remembered.

![Tab Mixer's settings in about:addons: max gain, Prevent clipping, default gain, three remembered sites and two sites left alone](store/screenshot-2-settings.png)

Cross-origin `<audio>` and `<video>` (media served from another domain without CORS) would go silent in Web Audio, media the page already plays through its own Web Audio graph can't be taken over, and DRM-protected video plays silent through Web Audio. Tab Mixer sets the element's own volume for those instead, so their volume can only go down: no boost, pan, mono or flip. YouTube gets every control.

Each row in the popup has one status line: Boosting, Adjusted, Default, No media found, "Excluded", "Protected video, can only go down", "Volume only, can only go down", or "Can't control this page" for Firefox's own pages and others add-ons can't reach.

Shortcuts act on the current tab, fullscreen video included: Alt+Shift+Up and Alt+Shift+Down step the gain by 1.25x (stopping at 1x and at the ceiling), Alt+Shift+M mutes and unmutes, Alt+Shift+0 resets. On macOS they use Control instead of Option (Control+Shift+Up and so on), since Option+Shift selects text and types characters. The toolbar icon shows the new gain for two seconds. Change them in `about:addons` > gear menu > Manage Extension Shortcuts.

A tab can still go silent if one of its media elements switches to a cross-origin source after Tab Mixer took it over. Press Reset and reload the tab to get the sound back.

## Run it

Load it for one session in `about:debugging` > This Firefox > Load Temporary Add-on, and pick `manifest.json`. Firefox 140 or later.

For a permanent install, sign it as an unlisted add-on with AMO API keys:

```
npx web-ext sign --channel unlisted --api-key "$WEB_EXT_API_KEY" --api-secret "$WEB_EXT_API_SECRET"
```

Bump `version` in `manifest.json` before each signing.

## Run the tests

`tests/run.sh` runs the suite in headless Firefox (Python 3; it sets up `tests/.venv` on the first run). Add `--youtube` for the online YouTube check, or `-k popup` to run one area. `npm test` runs the unit tests for the update note.

Changes are in `CHANGELOG.md`, the release steps in `CONTRIBUTING.md`, what the add-on stores and sends in `PRIVACY.md`, and how the store images and videos are made in `store/README.md`.

## Credit

Forked from [SoundFixer](https://github.com/valpackett/soundfixer) by Val Packett. Released under the Unlicense, like the original; see `UNLICENSE`.
