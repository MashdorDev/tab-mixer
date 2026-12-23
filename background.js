'use strict'

reporter.init('background')

const defaults = { gain: 1, pan: 0, mono: false, flip: false, seq: 0 }
// Settings live in the tab's session data, which Firefox keeps across reloads, discards and moves
// between windows, and carries over to the new tab id after undo close tab or a browser restart.
// Private tabs' session data is dropped with the private session.
// One promise per tab: every change mutates the same object synchronously, so concurrent sets
// for different controls can't lose each other's fields
const states = new Map()
// Why some media in a tab only gets volume down: 'cross-origin' or 'page-audio', per tab id.
// Only true for the page that reported it, so it stays out of the session data.
const limits = new Map()
// Whether any frame of a tab has had media, and whether any of it goes through Web Audio:
// tab id to true once routed, false while only seen. Same lifetime as limits.
const media = new Map()
// Global preferences from the popup's settings section
const prefDefaults = { maxGain: 5, limiter: true }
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

// The limiter preference rides along with the tab's settings; content.js treats a missing one as on
function withPrefs (state) {
	return Object.assign({ limiter: prefs.limiter }, state)
}

function update (tid, state) {
	state.seq += 1
	browser.sessions.setTabValue(tid, 'settings', state)
		.catch(err => console.debug(`tab ${tid}`, err))
	// No frameId: every frame of the tab gets it
	browser.tabs.sendMessage(tid, { type: 'apply', settings: withPrefs(state) })
		.catch(err => {
			console.debug(`tab ${tid}`, err)
			reporter.capture(err, { level: 'warning' })
		})
}

browser.runtime.onMessage.addListener((msg, sender) => {
	if (msg.type === 'get')
		return Promise.all([stateOf(msg.tabId ?? sender.tab.id), prefsLoaded]).then(([state]) => withPrefs(state))
	if (msg.type === 'prefs')
		return prefsLoaded.then(_ => prefs)
	if (msg.type === 'list') {
		return browser.tabs.query({}).then(tabs => Promise.all(tabs.map(tab => stateOf(tab.id)))
			.then(list => ({
				settings: Object.fromEntries(tabs.map((tab, i) => [tab.id, list[i]])),
				limited: Object.fromEntries([...limits].map(([tid, reasons]) => [tid, [...reasons]])),
				media: Object.fromEntries(media),
			})))
	}
	if (msg.type === 'limited' && sender.tab) {
		if (!limits.has(sender.tab.id)) limits.set(sender.tab.id, new Set())
		limits.get(sender.tab.id).add(msg.reason)
	}
	if (msg.type === 'media' && sender.tab)
		media.set(sender.tab.id, media.get(sender.tab.id) || msg.routed)
	if (msg.type === 'set') {
		return Promise.all([stateOf(msg.tabId), prefsLoaded]).then(([state]) => {
			Object.assign(state, msg.settings)
			state.gain = Math.min(Math.max(state.gain, 0), prefs.maxGain)
			update(msg.tabId, state)
			return state
		})
	}
})


browser.storage.onChanged.addListener((changes, area) => {
	if (area !== 'local') return
	for (const key in changes) prefs[key] = changes[key].newValue ?? prefDefaults[key]
	// A lower ceiling pulls every tab above it down, including tabs only a private popup lists
	if (changes.maxGain) {
		browser.tabs.query({}).then(tabs => {
			for (const tab of tabs) {
				stateOf(tab.id).then(state => {
					if (state.gain > prefs.maxGain) {
						state.gain = prefs.maxGain
						update(tab.id, state)
					}
				})
			}
		}).catch(err => reporter.capture(err))
	}
	// Pages that never ran a content script, like about:addons, can't take the message
	if (changes.limiter) {
		for (const [tid, state] of states) {
			state.then(state => browser.tabs.sendMessage(tid, { type: 'apply', settings: withPrefs(state) }))
				.catch(err => console.debug(`tab ${tid}`, err))
		}
	}
})

// A new page is loading; a pushState in a loaded page keeps its media and so its limits
browser.tabs.onUpdated.addListener((tid, change, tab) => {
	if (tab.status === 'loading') {
		limits.delete(tid)
		media.delete(tid)
	}
}, { properties: ['url'] })
browser.tabs.onRemoved.addListener(tid => {
	states.delete(tid)
	limits.delete(tid)
	media.delete(tid)
})
