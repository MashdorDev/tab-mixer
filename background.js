'use strict'

reporter.init('background')

const defaults = { gain: 1, pan: 0, mono: false, flip: false, seq: 0 }
const controls = ['gain', 'pan', 'mono', 'flip']
// Settings live in the tab's session data, which Firefox keeps across reloads, discards and moves
// between windows, and carries over to the new tab id after undo close tab or a browser restart.
// Private tabs' session data is dropped with the private session.
// One promise per tab: every change mutates the same object synchronously, so concurrent sets
// for different controls can't lose each other's fields.
// Each state also holds the host it was set for, and own: whether the user changed it in this tab,
// rather than it coming from the host's remembered settings or the default gain.
const states = new Map()
// Why some media in a tab only gets volume down: 'cross-origin' or 'page-audio', per tab id.
// Only true for the page that reported it, so it stays out of the session data.
const limits = new Map()
// The frames of a tab that have had media, and whether some of each one's goes through Web Audio:
// tab id to a map of frame id to routed. Same lifetime as limits.
const media = new Map()
// Tabs whose page gave media keys after it went through Web Audio, which Firefox refuses: tab id to the host.
// The tab's next pages on that host keep all media off Web Audio. Kept across loads, unlike limits.
const lateKeys = new Map()
// Global preferences from the popup's settings section. sites maps a host to its remembered
// gain, pan, mono and flip; excluded maps a host to the user's note on why Tab Mixer leaves it alone.
const prefDefaults = { maxGain: 5, limiter: true, defaultGain: 1, sites: {}, excluded: {} }
const prefs = Object.assign({}, prefDefaults)
const prefsLoaded = browser.storage.local.get(prefDefaults)
	.then(saved => Object.assign(prefs, saved))
	.catch(err => reporter.capture(err))

function stateOf (tid) {
	if (!states.has(tid)) {
		states.set(tid, browser.sessions.getTabValue(tid, 'settings')
			.catch(err => {
				// Closed before the lookup ran
				states.delete(tid)
				console.debug(`tab ${tid}`, err)
			})
			.then(saved => Object.assign({}, defaults, saved)))
	}
	return states.get(tid)
}

function isDefault (state) {
	return controls.every(key => state[key] === defaults[key])
}

function pick (state) {
	return Object.fromEntries(controls.map(key => [key, state[key]]))
}

// Site memory and exclusions go by the host in the address bar; file: and about: pages have none
function hostOf (url) {
	const { protocol, hostname } = new URL(url)
	return protocol === 'http:' || protocol === 'https:' ? hostname : ''
}

// An excluded host covers its subdomains, so netflix.com covers www.netflix.com
function exclusionOf (host) {
	const labels = host.split('.')
	for (let i = 0; i < labels.length; i++) {
		const entry = labels.slice(i).join('.')
		if (Object.hasOwn(prefs.excluded, entry)) return entry
	}
	return null
}

// What a tab starts with on a host: the host's remembered settings, else the default gain
function startOf (host) {
	const start = Object.assign(pick(defaults), Object.hasOwn(prefs.sites, host) ? prefs.sites[host] : { gain: prefs.defaultGain })
	start.gain = Math.min(start.gain, prefs.maxGain)
	return start
}

// Moves a tab to the settings of the host it shows, unless they were set on that host already.
// Precedence: the tab's own changes on its current host, then the host's remembered settings,
// then the default gain. An excluded host overrides all three, see settingsOf.
function resolve (tid, url) {
	return Promise.all([stateOf(tid), prefsLoaded]).then(([state]) => {
		const host = hostOf(url)
		if (state.host === host) return state
		// Saved before tabs knew their host (1.7.0 and earlier): what the user set stays theirs
		if (state.host === undefined && !isDefault(state))
			Object.assign(state, { host, own: true })
		else
			Object.assign(state, startOf(host), { host, own: false })
		update(tid, state)
		return state
	})
}

// What the tab's pages get. The limiter preference rides along; content.js treats a missing one as on.
// On an excluded host every control is neutral, so pages are left alone.
function settingsOf (tid, state) {
	if (exclusionOf(state.host ?? ''))
		return Object.assign({}, defaults, { seq: state.seq, excluded: true })
	return Object.assign({ limiter: prefs.limiter, excluded: false, drm: lateKeys.get(tid) === state.host }, state)
}

// Pages that never ran a content script, like about:addons, can't take the message
function resend () {
	for (const [tid, state] of states) {
		state.then(state => browser.tabs.sendMessage(tid, { type: 'apply', settings: settingsOf(tid, state) }))
			.catch(err => console.debug(`tab ${tid}`, err))
	}
}

// Tabs that follow their host's remembered settings or the default gain move with them; all hosts without one
function refollow (host) {
	for (const [tid, state] of states) {
		state.then(state => {
			if (state.own || state.host === undefined || (host !== undefined && state.host !== host)) return
			Object.assign(state, startOf(state.host))
			update(tid, state)
		})
	}
}

function save (changes) {
	Object.assign(prefs, changes)
	browser.storage.local.set(changes).catch(err => reporter.capture(err))
}

function remember (tab) {
	// Private browsing leaves no record of the sites it visited
	if (tab.incognito) return
	return resolve(tab.id, tab.url).then(state => {
		if (!state.host) return
		state.own = false
		save({ sites: Object.assign({}, prefs.sites, { [state.host]: pick(state) }) })
		refollow(state.host)
	})
}

// Tabs that followed the forgotten host keep their sound, as their own settings
function forget (host) {
	return Promise.all(states.values()).then(list => {
		for (const state of list)
			if (state.host === host) state.own = true
		const sites = Object.assign({}, prefs.sites)
		delete sites[host]
		save({ sites })
	})
}

// The top frames of excluded sites get the page's own media functions back before any of its scripts run:
// this runs right after content.js, in the same scope. Frames that load before it's registered, and other
// frames of an excluded tab, keep content.js's wrappers, which only call through while the site is excluded.
let untouched = Promise.resolve(null)
function registerUntouched () {
	// A * in one host, which the options page used to save as typed, would fail every pattern in the call.
	// Such an entry never matched a page anyway.
	const hosts = Object.keys(prefs.excluded).filter(host => !host.includes('*'))
	untouched = untouched.then(old => {
		old?.unregister()
		if (!hosts.length) return null
		return browser.contentScripts.register({
			// *.example.com covers example.com too; an IPv6 address has no subdomains
			matches: hosts.map(host => `*://${host.startsWith('[') ? host : `*.${host}`}/*`),
			js: [{ code: 'untouched()' }],
			runAt: 'document_start',
		})
	}).catch(err => {
		// Its message can quote the patterns, which are the user's excluded hosts
		reporter.capture(new Error(`contentScripts.register failed: ${err.name}`))
		return null
	})
}
prefsLoaded.then(registerUntouched)

function exclude (host, note) {
	if (!host) return
	// A new note for a host already excluded matches the same pages
	const added = !Object.hasOwn(prefs.excluded, host)
	save({ excluded: Object.assign({}, prefs.excluded, { [host]: note ?? '' }) })
	if (added) registerUntouched()
	resend()
}

function include (host) {
	const excluded = Object.assign({}, prefs.excluded)
	delete excluded[host]
	save({ excluded })
	registerUntouched()
	resend()
}

function update (tid, state) {
	state.seq += 1
	browser.sessions.setTabValue(tid, 'settings', state)
		.catch(err => console.debug(`tab ${tid}`, err))
	// No frameId: every frame of the tab gets it
	browser.tabs.sendMessage(tid, { type: 'apply', settings: settingsOf(tid, state) })
		.catch(err => {
			console.debug(`tab ${tid}`, err)
			reporter.capture(err, { level: 'warning' })
		})
}

browser.runtime.onMessage.addListener((msg, sender) => {
	if (msg.type === 'get') {
		// Without a tab id it's a content script asking for its own tab; an extension page has none
		if (msg.tabId === undefined && !sender.tab) return
		const tab = msg.tabId === undefined ? Promise.resolve(sender.tab) : browser.tabs.get(msg.tabId)
		return tab.then(tab => resolve(tab.id, tab.url).then(state => settingsOf(tab.id, state)))
	}
	if (msg.type === 'prefs')
		return prefsLoaded.then(_ => prefs)
	if (msg.type === 'list') {
		return browser.tabs.query({}).then(tabs => Promise.all(tabs.map(tab => resolve(tab.id, tab.url)))
			.then(list => ({
				settings: Object.fromEntries(tabs.map((tab, i) => [tab.id, list[i]])),
				limited: Object.fromEntries([...limits].map(([tid, reasons]) => [tid, [...reasons]])),
				// The entry of excluded that covers the tab, for excluded tabs only
				excluded: Object.fromEntries(tabs.map((tab, i) => [tab.id, exclusionOf(list[i].host)]).filter(([, entry]) => entry)),
				// Tab id to whether any of its frames is routed
				media: Object.fromEntries([...media].map(([tid, frames]) => [tid, [...frames.values()].some(Boolean)])),
			})))
	}
	if (msg.type === 'remember')
		return browser.tabs.get(msg.tabId).then(remember)
	if (msg.type === 'forget')
		return forget(msg.host)
	// From a tab row, or a host typed into the settings
	if (msg.type === 'exclude') {
		if (msg.host) return prefsLoaded.then(_ => exclude(msg.host, msg.note))
		return browser.tabs.get(msg.tabId)
			.then(tab => tab.incognito || resolve(tab.id, tab.url).then(state => exclude(state.host, msg.note)))
	}
	if (msg.type === 'include')
		return prefsLoaded.then(_ => include(msg.host))
	if (msg.type === 'limited' && sender.tab) {
		if (!limits.has(sender.tab.id)) limits.set(sender.tab.id, new Set())
		limits.get(sender.tab.id).add(msg.reason)
		if (msg.reason === 'keys-late') lateKeys.set(sender.tab.id, hostOf(sender.tab.url))
	}
	if (msg.type === 'media' && sender.tab) {
		if (!media.has(sender.tab.id)) media.set(sender.tab.id, new Map())
		media.get(sender.tab.id).set(sender.frameId, msg.routed)
	}
	if (msg.type === 'set')
		return set(msg.tabId, _ => msg.settings)
})

// change gets the state and returns the settings to change, in the same tick as they're applied,
// so a shortcut held down steps from the gain the previous press set.
// Popup and shortcut changes both count as the tab's own, so the site's remembered settings don't replace them.
function set (tid, change) {
	return browser.tabs.get(tid).then(tab => resolve(tab.id, tab.url)).then(state => {
		Object.assign(state, change(state), { own: true })
		state.gain = Math.min(Math.max(state.gain, 0), prefs.maxGain)
		update(tid, state)
		return state
	})
}

// Shortcuts step the gain along powers of 1.25, so stepping across 1x always stops on it
const step = 1.25
// The gain a tab had before the mute shortcut, per tab id
const unmuteGains = new Map()
const badgeTimers = new Map()

function nextSettings (command, tid, gain) {
	if (command === 'reset') return { gain: 1, pan: 0, mono: false, flip: false }
	// No power of 1.25 is 0, so volume up from 0 unmutes too
	if (gain === 0)
		return { gain: command === 'volume-down' ? 0 : unmuteGains.get(tid) ?? 1 }
	const n = Math.log(gain) / Math.log(step)
	// Down past 1.25^-12 (0.07x) mutes rather than creep toward 0 forever.
	// The margins keep a gain already on a stop from counting as between two.
	if (command === 'mute' || (command === 'volume-down' && n < -12 + 1e-9)) {
		unmuteGains.set(tid, gain)
		return { gain: 0 }
	}
	return { gain: step ** (command === 'volume-up' ? Math.floor(n + 1e-9) + 1 : Math.ceil(n - 1e-9) - 1) }
}

// "2.4x" on the toolbar icon for a moment, since the popup is closed while a shortcut is used
function showBadge (tid, text) {
	clearTimeout(badgeTimers.get(tid))
	browser.browserAction.setBadgeText({ text, tabId: tid })
		.catch(err => console.debug(`tab ${tid}`, err))
	badgeTimers.set(tid, setTimeout(_ => {
		badgeTimers.delete(tid)
		browser.browserAction.setBadgeText({ text: null, tabId: tid })
			.catch(err => console.debug(`tab ${tid}`, err))
	}, 2000))
}

// The tab is the active one of the focused window, fullscreen included. Pages without the content
// script, like about:addons, keep their settings; the popup says it can't control them. Excluded sites
// are left alone too, rather than store a gain the page never gets.
browser.commands.onCommand.addListener((command, tab) => {
	browser.tabs.sendMessage(tab.id, { type: 'status' }, { frameId: 0 })
		.then(_ => resolve(tab.id, tab.url).then(state => exclusionOf(state.host) ? showBadge(tab.id, 'Off')
			: set(tab.id, state => nextSettings(command, tab.id, state.gain))
				.then(({ gain }) => showBadge(tab.id, gain === 0 ? 'Mute' : `${gain >= 10 ? Math.round(gain) : +gain.toFixed(1)}x`))),
		_ => showBadge(tab.id, 'n/a'))
		.catch(err => reporter.capture(err))
})

browser.storage.onChanged.addListener((changes, area) => {
	if (area !== 'local') return
	for (const key in changes) {
		// Only written here, and the event for an older write can arrive after a newer one.
		// lastSeenVersion shares the storage area but isn't a preference.
		if (key === 'sites' || key === 'excluded' || !(key in prefDefaults)) continue
		prefs[key] = changes[key].newValue ?? prefDefaults[key]
	}
	// A lower ceiling pulls every tab above it down, including tabs only a private popup lists
	if (changes.maxGain) {
		browser.tabs.query({}).then(tabs => {
			for (const tab of tabs) {
				resolve(tab.id, tab.url).then(state => {
					if (state.gain > prefs.maxGain) {
						state.gain = prefs.maxGain
						update(tab.id, state)
					}
				})
			}
		}).catch(err => reporter.capture(err))
	}
	if (changes.limiter) resend()
	if (changes.defaultGain) refollow()
})

// A new page is loading; a pushState in a loaded page keeps its media and so its limits
// The new page's content script asks for its settings too, but pages it can't run on still move the tab to their host
browser.tabs.onUpdated.addListener((tid, change, tab) => {
	if (tab.status === 'loading') {
		limits.delete(tid)
		media.delete(tid)
	}
	resolve(tid, tab.url).catch(err => reporter.capture(err))
}, { properties: ['url'] })
browser.tabs.onRemoved.addListener(tid => {
	states.delete(tid)
	limits.delete(tid)
	media.delete(tid)
	lateKeys.delete(tid)
	unmuteGains.delete(tid)
})

// The popup shows release highlights once, diffed against the version the update came from.
// storage.local, not sync: "has this browser shown it yet" shouldn't be eaten by another machine.
browser.runtime.onInstalled.addListener(({ reason, previousVersion }) => {
	const current = browser.runtime.getManifest().version
	let mark
	if (reason === 'install') {
		mark = browser.storage.local.set({ lastSeenVersion: current })
	} else if (reason === 'update' && previousVersion && previousVersion !== current) {
		// Two updates before the popup is opened: keep the older mark so the skipped release still shows
		mark = browser.storage.local.get({ lastSeenVersion: null })
			.then(({ lastSeenVersion }) => lastSeenVersion || browser.storage.local.set({ lastSeenVersion: previousVersion }))
	}
	mark?.catch(err => reporter.capture(err))
})
