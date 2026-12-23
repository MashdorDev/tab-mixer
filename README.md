# Tab Mixer

A Firefox extension that sets the volume, pan, mono and left/right flip of each tab separately. Open the popup from any tab to change a tab playing in the background. Each tab keeps its settings across reloads until it is closed.

Gain goes from 0 to 5x. Pages are only routed through Web Audio once a setting differs from the default.

Cross-origin `<audio>` and `<video>` (media served from another domain without CORS) goes silent when routed through Web Audio, so it can't be adjusted. Press Reset and reload the tab to get the sound back. YouTube works.

## Run it

Load it for one session in `about:debugging` > This Firefox > Load Temporary Add-on, and pick `manifest.json`. Firefox 140 or later.

For a permanent install, sign it as an unlisted add-on with AMO API keys:

```
npx web-ext sign --channel unlisted --api-key "$WEB_EXT_API_KEY" --api-secret "$WEB_EXT_API_SECRET"
```

Bump `version` in `manifest.json` before each signing.

## Credit

Forked from [SoundFixer](https://github.com/valpackett/soundfixer) by Val Packett. Released under the Unlicense, like the original; see `UNLICENSE`.
