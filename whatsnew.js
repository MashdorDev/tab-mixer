'use strict'

// Release highlights: shown once in the popup after an update, and in full on the options page.
// CHANGELOG.md is the record for people reading the repo. These are for someone who opened the
// popup to change a tab: one or two lines per release, about what they will notice. A release
// with nothing a user would notice gets no entry, and the popup just says it updated.
// No dependencies and no side effects, so the tests can require it directly.

const WHATS_NEW_ENTRIES = [
	{
		version: '1.9.1',
		highlights: [
			'Video that gets DRM keys after it starts, like an ad before a protected film, no longer fails to play.',
			'An excluded site\'s row shows 1x, which is what its pages play at.',
		],
	},
	{
		version: '1.9.0',
		highlights: [
			'Settings moved to their own page: the Settings button at the bottom of this popup opens it.',
			'A new look that follows Firefox\'s own light and dark colours, and a new icon.',
		],
	},
	{
		version: '1.8.0',
		highlights: [
			'"Remember for" a site makes new tabs there start with the same settings, and "Don\'t touch this site" leaves a site alone.',
			'Keyboard shortcuts for the current tab: Alt+Shift+Up and Down, M to mute, 0 to reset (Control+Shift on macOS).',
		],
	},
	{
		version: '1.7.0',
		highlights: [
			'The gain can go up to 50x, and "Prevent clipping" can be turned off.',
		],
	},
	{
		version: '1.6.1',
		highlights: [
			'Click a tab\'s title in the list to go to it.',
		],
	},
	{
		version: '1.6.0',
		highlights: [
			'Each tab keeps its settings across reloads, and boosts above 1x no longer distort.',
			'Video from another site, which used to go silent, can now be turned down.',
		],
	},
]

// Unparseable segments count as 0 rather than throwing: a bad compare must not break the popup
function compareVersions (a, b) {
	const pa = String(a).split('.')
	const pb = String(b).split('.')
	for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
		const na = parseInt(pa[i], 10) || 0
		const nb = parseInt(pb[i], 10) || 0
		if (na !== nb) return na < nb ? -1 : 1
	}
	return 0
}

// Everything shipped by the running version, newest first. An entry is written before the
// manifest bump lands, so anything ahead of current is unreleased and left out.
function releasedUpTo (current, entries = WHATS_NEW_ENTRIES) {
	if (!current) return []
	return entries
		.filter(e => compareVersions(e.version, current) <= 0)
		.sort((a, b) => compareVersions(b.version, a.version))
}

// Releases after the last version seen, up to the running one. A fresh install has nothing to compare.
function highlightsSince (lastSeen, current, entries) {
	if (!lastSeen) return []
	return releasedUpTo(current, entries).filter(e => compareVersions(e.version, lastSeen) > 0)
}

const TABMX_WHATS_NEW = { ENTRIES: WHATS_NEW_ENTRIES, compareVersions, releasedUpTo, highlightsSince }

if (typeof module !== 'undefined' && module.exports) module.exports = TABMX_WHATS_NEW
