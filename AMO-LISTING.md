# AMO listing

What to paste into the addons.mozilla.org submission form for Tab Mixer as a listed add-on. Drafted in [TABMX-18](https://plane.dorzairi.com/hameshek/browse/TABMX-18/); the working copy is on La Suite Docs (https://docs.dorzairi.com/docs/5608b1a0-f3a2-4e04-bf8a-f6b42bcd2681/). Keep the two in step.

## Name

`Tab Mixer`

AMO already has three add-ons with nearly this name: "Tab Mixer" by guigeek (3 users, slug `tab-mixer`, created June 2026), "TabMixer" by Emre Eren (23 users, slug `tabmixer`) and "Tab Sound Mixer". AMO allows duplicate names but not duplicate slugs, so `tab-mixer` is taken. Suggested slug: `tab-mixer-volume`.

## Summary (max 250 chars)

243 characters:

Set the volume, pan, mono and left/right flip of each tab from one list of every tab playing sound. Boost up to 50x with a limiter against clipping. Settings stay with the tab across reloads and can be remembered per site. Based on SoundFixer.

## Description

AMO stores this as Markdown. It renders bold, italics, lists and links, but not headings, so section titles are bold lines. The GitHub links only work once the repo is public (see the checklist). Paste this as is:

```markdown
**Tab Mixer** sets the volume, pan, mono and left/right flip of each tab on its own. The popup lists every tab that is playing sound, so you can turn down a video in a background tab without switching to it. Settings stay with the tab across reloads.

It is a fork of [SoundFixer](https://addons.mozilla.org/firefox/addon/soundfixer/) by Val Packett, with a list of all playing tabs, settings that survive a reload, per-site memory and keyboard shortcuts added.

**What it does**

- **Gain from 0 to 5x per tab.** Settings raises the ceiling to 10x, 20x or 50x, or any value up to 50. Above 1x a limiter and a soft clipper keep loud parts under full scale; "Prevent clipping" in Settings turns that off.
- **Pan works as a balance.** It turns the far channel down and never makes the tab louder.
- **Mono**, for audio that only plays in one ear, and **Flip L/R** for swapped channels.
- **One list of every playing tab**, the current tab first. Click a tab's title in the list to go to it.
- **Settings stay with the tab** across reloads, moving it to another window and restoring it after closing, until the tab is closed.
- **Remember for a site.** "Remember for youtube.com" makes new tabs on that site start with the same settings. Settings also has a default gain for sites with nothing remembered.
- **Leave a site alone.** "Don't touch this site" excludes a site and its subdomains, with an optional note. Tab Mixer leaves its pages untouched until you remove it from the list in Settings.
- **Keyboard shortcuts for the current tab**, fullscreen video included: Alt+Shift+Up and Alt+Shift+Down step the gain by 1.25x, Alt+Shift+M mutes and unmutes, Alt+Shift+0 resets. On macOS they use Control+Shift instead. The toolbar icon shows the new gain for two seconds. Change them in about:addons, gear menu, Manage Extension Shortcuts.
- **A status line on each tab**: Boosting, Adjusted, Default, No media found, Excluded, or why a tab can only go down.
- A tab you never change is not routed through Web Audio at all.

**What doesn't work**

- **Some media can only be turned down.** Audio or video loaded from another site without CORS, media the page already plays through its own Web Audio graph, and DRM-protected video (Netflix, Prime Video, Disney+ and the like) would go silent through Web Audio. Tab Mixer sets the element's own volume for those instead, so they get no boost, pan, mono or flip. The tab's row says "Volume only, can only go down" or "Protected video, can only go down". YouTube gets every control.
- **Pages that make their own sound** with Web Audio, such as browser games, synths and some music apps, are not controlled. Tab Mixer works on `<audio>` and `<video>` elements only.
- **Firefox's own pages**, addons.mozilla.org, reader view and the PDF viewer can't be reached by any add-on. Their rows say "Can't control this page".
- A tab can go silent if one of its videos switches to a source on another site after Tab Mixer took it over. Press Reset and reload the tab.
- Firefox 140 or later on desktop. Not available for Firefox for Android.

**Why it asks to access your data for all websites**

Tab Mixer changes a tab's sound without you opening the popup on that tab: from the list in another tab, from a keyboard shortcut, or when a new tab opens on a site you remembered. That needs its script on every page, inside embedded players too. The script only looks at `<audio>` and `<video>` elements and reads nothing else on the page. If you only ever adjust the tab in front of you, SoundFixer does that with fewer permissions.

**Privacy**

Your settings and the sites you remember or exclude stay in your browser. There are no analytics, no tracking and no ads. The one exception is error reports, which are off until you tick "Send error reports" and Firefox asks you to allow technical and interaction data. A report holds the error message and where in Tab Mixer's own code it happened, never a page address, a tab title or anything you play. Full policy: [privacy policy](PRIVACY_POLICY_URL).

**Source code and bug reports**

[github.com/MashdorDev/tab-mixer](https://github.com/MashdorDev/tab-mixer). Released under the Unlicense, like SoundFixer.
```

Before pasting, replace `PRIVACY_POLICY_URL` with the AMO privacy page (AMO serves the policy text pasted in its own field at `/addon/<slug>/privacy/`) or the La Suite page Dor picks. "Send error reports" is on the options page in 1.9.0, opened from the popup's Settings button.

## Categories and tags

* Categories: **Photos, Music & Videos** (primary), **Tabs** as the second. SoundFixer uses Photos, Music & Videos plus Other.
* Tags (AMO's fixed list; pick what it offers): `youtube`, `music`, `streaming`, `twitch`, `tabs`.

## URLs and license

* Homepage: https://github.com/MashdorDev/tab-mixer (only once public).
* Support site: https://github.com/MashdorDev/tab-mixer/issues
* Support email: the same developer address the Window Fullscreen for YouTube listing uses.
* License: AMO has no "Unlicense" entry. SoundFixer uses "Custom license" with the Unlicense text pasted in; do the same with `UNLICENSE`.

## Privacy policy

AMO requires one because of the optional data collection. Paste the body of `PRIVACY.md` (from "Tab Mixer is a free" to the end) into the Privacy Policy field on AMO's listing page.

## Notes to reviewer

Paste into "Notes to Reviewer" on the version upload:

```text
Tab Mixer is a fork of SoundFixer (soundfixer@unrelenting.technology, Unlicense) under its own id. It sets volume, pan, mono and left/right flip per tab through Web Audio, from a popup that lists every tab playing sound, and keeps each tab's settings across reloads.

No build step and no minified or generated code: every file in the package is the source, as written. No remote code and no third-party libraries. The error reporter is hand-written (reporter.js), not the Sentry SDK.

PERMISSIONS
- <all_urls> and a content script on <all_urls> with all_frames, match_about_blank and run_at document_start: the user changes a tab's sound from the popup opened in another tab, from keyboard shortcuts, or automatically when a new tab opens on a site they remembered, so the script must already be in every page. all_frames because players are often in iframes (YouTube embeds on other sites). document_start because the wrappers below must be in place before the page's own scripts run. The script only handles <audio> and <video> elements and does not read page content or send anything to the network; only the background page sends, and only error reports after consent.
- tabs: tab titles and favicons for the list of playing tabs, tab URLs to find the host for remembered and excluded sites, and tabs.sendMessage to each tab's frames.
- sessions: sessions.setTabValue/getTabValue keep each tab's settings in its session data, so they survive reloads, discards, moving between windows, undo close tab and session restore, and are dropped with private sessions. No other sessions API is used.
- storage: storage.local for the gain ceiling, limiter on/off, default gain, remembered sites and excluded sites with notes.
- data_collection_permissions: required none, optional technicalAndInteraction. A "Send error reports" checkbox on the options page calls permissions.request() on click; reporter.js checks permissions.contains() before every send. Reports go to a self-hosted GlitchTip at glitchtip.dorzairi.com as a no-cors request (Origin: null, no credentials, no referrer) and hold the error, Tab Mixer's own stack frames, add-on version, Firefox version and OS name. URLs in messages are replaced with "<external>" and frames from outside the add-on are dropped; at most 5 reports per session.

WHY content.js WRAPS PAGE FUNCTIONS
content.js uses exportFunction on window.wrappedJSObject to wrap three page-side functions. Each wrapper calls the original with the same arguments and returns its result unchanged; Tab Mixer's own work inside is in try/catch so it can't change what the page sees. Nothing from the extension API is exposed to the page.
- HTMLMediaElement.prototype.play: media that is not in the document (new Audio(), elements in shadow roots) never sends its play event to the window listener, so the wrapper adds that listener to the element when the page plays it.
- HTMLMediaElement.prototype.setMediaKeys: a MediaElementAudioSourceNode outputs silence for DRM media, and pages give media its keys before it loads. Seeing setMediaKeys lets Tab Mixer keep that element out of Web Audio and use element.volume instead, so protected video never goes silent.
- AudioContext.prototype.createMediaElementSource: Firefox lets a second context capture an element without throwing, so a page that routes its media through its own Web Audio graph would keep playing it at full volume next to Tab Mixer's. The wrapper notices the page's capture, disconnects Tab Mixer's source for that element and falls back to element.volume.
A tab whose settings are at their defaults is never routed through Web Audio; the wrappers only record state.

HOW TO TEST (about 3 minutes)
1. Open a YouTube video and play it. Open the Tab Mixer popup: the tab is listed with "Default".
2. Set Gain to 3: the status turns "Boosting" and the video is louder. Try Pan, Mono and Flip L/R.
3. Reload the tab: the gain stays at 3.
4. Open another tab and play a second video, then open the popup from there: both tabs are listed and the first one can be changed without switching to it.
5. With the YouTube tab in front, press Alt+Shift+Up (Control+Shift+Up on macOS): the gain steps up and the toolbar icon shows it for two seconds. Alt+Shift+0 resets.
6. "Remember for www.youtube.com" on the row, then open a new YouTube video: it starts at the remembered gain. "Don't touch this site": the row says "Excluded" and the page plays untouched.
7. Settings (button in the popup) raises the ceiling to 50x and lists remembered and excluded sites.
8. On the Settings page, tick "Send error reports": Firefox asks for technical and interaction data.

web-ext lint (web-ext 8, on 1.9.0): 0 errors, 0 notices, 0 warnings. Older linters warned KEY_FIREFOX_ANDROID_UNSUPPORTED_BY_MIN_VERSION (data_collection_permissions needs Firefox for Android 142). The add-on is submitted for desktop Firefox only: it relies on the sessions and commands APIs, which Firefox for Android doesn't have.

The repository also has a headless Firefox test suite (tests/, Python and Selenium); it is excluded from the package.
```

## Screenshots

Not taken yet: 1.9.0 changes the popup's look and moves Settings to an options page, so they wait for 1.9.0. Take 3 to 5 PNGs at 1280x800, the real toolbar popup over a browser window with real-looking tabs (the suite's `Popup` helper in `tests/helpers.py` opens it headless):

1. The popup with four tabs: a YouTube video at 2.5x "Boosting", a Twitch stream panned left "Adjusted", a news site "Volume only, can only go down", and a tab "Default". Light theme. Caption: "Every tab playing sound in one list, each with its own gain, pan, mono and flip".
2. The Settings page with three remembered sites and two excluded sites, one with a note. Light. Caption: "Remembered sites start new tabs with their settings; excluded sites are left alone".
3. A row at 30x with the ceiling at 50x, the toolbar badge showing the gain. Light. Caption: "Raise the ceiling up to 50x; a limiter keeps loud parts from clipping".
4. The same list as shot 1 in dark theme. Caption: "Follows Firefox's light or dark theme".
5. Optional: a row reading "Protected video, can only go down" next to an "Excluded: plays its own volume" row. Caption: "Each row says what Tab Mixer can do on that page".

Save them under /Users/dorzair/Command Deck/Tasks/task_8/amo-listing/.

## Blocking checklist

1. **The GitHub repo is private.** The popup's GitHub link, the listing's homepage and support URLs and the privacy policy's source link all 404 for users. AMO does not need source code (no build, no minification), so this does not block review, but it breaks the listing. Recommendation: make MashdorDev/tab-mixer public before the listed version goes live. History was checked: no secrets; the GlitchTip DSN in reporter.js is a public ingestion key.
2. **Version number.** AMO refuses a version number already used in either channel. v1.8.0 is tagged; if it was signed unlisted, 1.8.0 can't be listed. Recommendation: submit 1.9.0 as the first listed version, uploaded with "On this site" from the existing add-on's Developer Hub page (soundfixer@dorzairi.com already exists there, unlisted).
3. **Android lint warning** (data_collection_permissions needs Android 142, strict_min_version is 140). It is a warning and does not block. Tab Mixer doesn't work on Android anyway (no sessions or commands API there). Recommendation: tick only Firefox (desktop) under compatibility at upload and leave the manifest as is. Adding `gecko_android.strict_min_version: "142.0"` would silence it but suggests Android support.
4. **strict_min_version 140.0.** Correct: 140 is the first desktop release that reads data_collection_permissions, which AMO requires on new listed submissions. No change.
5. **sessions permission.** It adds "Access recently closed tabs" to the install prompt, which reads as more than it does. It does not trigger extra review by itself. The review risk is the combination of \<all_urls>, document_start in all frames and exportFunction on page prototypes, which can draw a manual review. Recommendation: keep it; the reviewer notes explain each piece and the description says why.
6. `<all_urls>` **listed under permissions.** The content script match already gives the same host access and the same prompt, and no API call needs it (reports are sent no-cors). Not a blocker. Recommendation: leave it for this submission; dropping it is a separate change that needs a full test run.
7. **IP scrubbing not yet seen working.** The tab-mixer GlitchTip project has scrubIPAddresses on, but the only stored event (issue 909, 23 Dec 17:26 UTC) has a truncated IP, 70.79.170.0, likely received before the setting changed. Recommendation: before submitting, send one test event and confirm it stores no IP, then delete issue 909 (Dor's call, it deletes data).
8. **Retention unknown.** The GlitchTip API doesn't expose event retention; the instance (6.2.6) default is 90 days via GLITCHTIP_MAX_EVENT_LIFE_DAYS. Recommendation: check that variable on the GlitchTip host and change the policy's "90 days" line if it differs.
9. **Name collision.** Slug `tab-mixer` belongs to another add-on. Recommendation: slug `tab-mixer-volume`, name unchanged.
10. **License.** Pick "Custom license" and paste UNLICENSE, as SoundFixer does.
11. **Screenshots** after 1.9.0, see above.

