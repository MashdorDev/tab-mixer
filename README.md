# Tab Mixer

A Firefox extension that sets the volume, pan, mono and left/right flip of each tab separately. Open the popup from any tab to change a tab playing in the background. Each tab keeps its settings across reloads until it is closed.

Gain goes from 0 to 5x by default; Settings in the popup raises the ceiling up to 50x. Above 1x a limiter holds peaks at full scale unless "Prevent clipping" is off. Pages are only routed through Web Audio once a setting differs from the default.

Cross-origin `<audio>` and `<video>` (media served from another domain without CORS) would go silent in Web Audio, and media the page already plays through its own Web Audio graph can't be taken over. Tab Mixer sets the element's own volume for those instead, so their volume can only go down: no boost, pan, mono or flip. The popup says so on that tab's row. YouTube gets every control.

Each row in the popup has one status line: Boosting, Adjusted, Default, No media found, "Volume only, can only go down", or "Can't control this page" for Firefox's own pages and others add-ons can't reach.

Shortcuts act on the current tab, fullscreen video included: Alt+Shift+Up and Alt+Shift+Down step the gain by 1.25x (stopping at 1x and at the ceiling), Alt+Shift+M mutes and unmutes, Alt+Shift+0 resets. Change them in `about:addons` > gear menu > Manage Extension Shortcuts.

A tab can still go silent if one of its media elements switches to a cross-origin source after Tab Mixer took it over. Press Reset and reload the tab to get the sound back.

## Run it

Load it for one session in `about:debugging` > This Firefox > Load Temporary Add-on, and pick `manifest.json`. Firefox 140 or later.

For a permanent install, sign it as an unlisted add-on with AMO API keys:

```
npx web-ext sign --channel unlisted --api-key "$WEB_EXT_API_KEY" --api-secret "$WEB_EXT_API_SECRET"
```

Bump `version` in `manifest.json` before each signing.

## Run the tests

`tests/run.sh` runs the suite in headless Firefox (Python 3; it sets up `tests/.venv` on the first run). Add `--youtube` for the online YouTube check, or `-k popup` to run one area.

## Credit

Forked from [SoundFixer](https://github.com/valpackett/soundfixer) by Val Packett. Released under the Unlicense, like the original; see `UNLICENSE`.
