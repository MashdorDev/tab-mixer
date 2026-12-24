# Store assets

Five screenshots at 1280x800 for the AMO listing, the 440x280 promo tile and the 1400x560 marquee (Chrome Web Store sizes, kept for GitHub and social posts), a 24-second promo video at 1920x1080 with sound, and a 32-second demo video at 1280x720 recorded in Firefox, each with its poster. The 128px icon is `icons/icon-128.png`.

All but the promo video is generated from the real extension: `tests/.venv/bin/python tools/capture.py` (run `tests/run.sh` once first to set up the venv; `--only=popup,video` redoes some). It installs the test build in headless Firefox as the suite does, opens the made-up sites in `src/site/` as `http://<name>.example/` through the suite's proxy file, and drives the real toolbar popup and about:addons. Each capture is Firefox's rendering of a 1136x696 browser window, with the open popup drawn on top where Firefox placed it (a panel isn't part of the window's own snapshot). `src/screenshot.html` frames it with one caption (`?img=...&caption=...`), `src/promo-tile.html` and `src/marquee.html` (`?img=` the popup capture) make the promo images, and all of them are rendered through the same Firefox at 1:1. `tools/video.py` records the demo video frame by frame with a drawn pointer, puts the `src/caption.html` band under it, ends on `src/video-end.html` and encodes with ffmpeg. The demo video is silent.

The promo video is a HyperFrames composition made with the brag skill. It draws the popup from the real `popup.css` and `ui.css` with the same made-up tabs, the toolbar icon and `src/site/night-drive.svg`, and its soundtrack is synthesized for it (a bed that swells with the boost and a bell line that drops when the radio row is turned down). The composition lives outside the repo; the poster is the 11.6-second frame, also baked in as the first frame.

| File | Shows |
|---|---|
| screenshot-1-popup.png | The popup over a video tab: Boosting at 2.5x, a radio stream panned left (Adjusted), a podcast from another host (Volume only) |
| screenshot-2-settings.png | Tab Mixer's preferences in about:addons: max gain 20x, Prevent clipping, three remembered sites and two left alone |
| screenshot-3-boost.png | Ceiling at 50x, the tab stepped to 28.42x by the shortcut, the toolbar badge reading 28x |
| screenshot-4-dark.png | Dark theme, with an untouched tab (Default) first |
| screenshot-5-limits.png | A Clear Key protected trailer (Protected video, can only go down) next to an excluded video call |
| promo-tile-440x280.png | Name, icon and one line |
| marquee-1400x560.png | Name and line beside the right half of the popup capture |
| promo-video.mp4 | Three tabs in one list; the radio turned down from the video tab; a boost to 28.42x with the peaks held under full scale; Alt+Shift+Up with the popup closed, the badge stepping to 50x; Remember for watch.example |
| demo-video.mp4 | Two tabs playing; the radio turned down from the other tab; a boost; Alt+Shift+Up with the badge; a row clicked to go to its tab; Settings |

The popup shows two and a half rows before its list scrolls, so no single capture has all four statuses: shot 1 has Boosting, Adjusted and Volume only, shot 4 adds Default. The shortcut steps along powers of 1.25, so the badge shot lands on 28x rather than 30x.

The sites, titles and artwork are made up for these captures (`src/site/`). The sound is the test suite's 440 Hz tone; the protected trailer is `tests/site/protected.mp4`.
