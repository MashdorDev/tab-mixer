# Privacy Policy: Tab Mixer

Last updated: 2026-12-23

Tab Mixer is a free, open-source Firefox add-on that sets the volume, pan, mono and left/right flip of each tab. It sends nothing anywhere unless you turn on error reports, which are off by default. There are no analytics, no tracking and no ads, and nothing is sold or shared.

## What stays in your browser

- **Your preferences**, saved with Firefox's storage.local: the gain ceiling, whether "Prevent clipping" is on, the default gain, the sites you chose "Remember for" with their gain, pan, mono and flip, and the sites you excluded with the note you typed for each. storage.local is not synced to your other devices. It also holds the last version whose "What's new" the popup showed.
- **Each tab's settings** (gain, pan, mono, flip and the site they were set for), saved with Firefox's sessions API as part of that tab's session data. Firefox keeps them while the tab exists, including after a restart that restores the tab, and drops them when the tab is closed for good. A private tab's settings go with the private session.
- **Private tabs are never remembered**: their sites are never added to the remembered list.

The developer never receives any of this.

## Error reports (off by default)

If you tick "Send error reports" on the options page, Firefox asks you to allow "Technical and interaction data" for Tab Mixer. Until you allow it, Tab Mixer makes no network requests at all. With it allowed, an error in Tab Mixer's own code is sent to a GlitchTip server the developer runs at glitchtip.dorzairi.com. GlitchTip is open-source error tracking, self-hosted on the developer's own hardware. The server sits behind Cloudflare, which carries the traffic and so sees the report and your IP address on the way through. No other company receives it.

A report contains:

- the error's type and message, with any web address in it replaced by `<external>`;
- the stack trace inside Tab Mixer's own files: function names, file names and line numbers. Frames from web pages are left out;
- which part of Tab Mixer it came from (background, popup, options page or page script), whether the error was caught, and its severity;
- Tab Mixer's version, and whether it is a development copy;
- your Firefox version and operating system name (for example "win" or "mac");
- a random event id and the time.

A report does not contain the address or title of any tab, anything about what you play, your settings, the sites you remembered or excluded, your notes, or any identifier for you or your Firefox profile. Reports are sent without the add-on's per-install address (the request's origin is `null`), without cookies or other credentials and without a referrer, and the GlitchTip project discards your IP address on arrival.

Each different error is sent once, and at most 5 per browser session. Reports are only used to find and fix bugs, and are deleted on the server's retention schedule (GlitchTip's default is 90 days).

## Turning it off

Untick "Send error reports", or go to about:addons, Tab Mixer, Permissions and data, and turn off "Technical and interaction data". Either stops reports at once.

## Permissions

- **Access your data for all websites**: Tab Mixer's script runs on every page so it can change a tab's sound from the list, from a shortcut, or from a remembered site, without you opening the popup on that tab. It only looks at audio and video elements and never reads or sends page content.
- **Access browser tabs**: to list the tabs playing sound with their titles and icons, and to know which site a tab is on for remembered and excluded sites.
- **Access recently closed tabs** (sessions): to keep each tab's settings in its session data, so they survive reloads and restores.
- **Storage**: to save your preferences in your browser.
- **Technical and interaction data** (optional): only for error reports, as above.

## Contact

Questions: open an issue at https://github.com/MashdorDev/tab-mixer/issues
