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
function settingsOf (state) {
	if (exclusionOf(state.host ?? ''))
		return Object.assign({}, defaults, { seq: state.seq, excluded: true })
	return Object.assign({ limiter: prefs.limiter, excluded: false }, state)
}

// Pages that never ran a content script, like about:addons, can't take the message
function resend () {
	for (const [tid, state] of states) {
		state.then(state => browser.tabs.sendMessage(tid, { type: 'apply', settings: settingsOf(state) }))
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

function exclude (host, note) {
	if (!host) return
	save({ excluded: Object.assign({}, prefs.excluded, { [host]: note ?? '' }) })
	resend()
}

function include (host) {
	const excluded = Object.assign({}, prefs.excluded)
	delete excluded[host]
	save({ excluded })
	resend()
}

function update (tid, state) {
	state.seq += 1
	browser.sessions.setTabValue(tid, 'settings', state)
		.catch(err => console.debug(`tab ${tid}`, err))
	// No frameId: every frame of the tab gets it
	browser.tabs.sendMessage(tid, { type: 'apply', settings: settingsOf(state) })
		.catch(err => {
			console.debug(`tab ${tid}`, err)
			reporter.capture(err, { level: 'warning' })
		})
}

browser.runtime.onMessage.addListener((msg, sender) => {
	if (msg.type === 'get') {
		const tab = msg.tabId === undefined ? Promise.resolve(sender.tab) : browser.tabs.get(msg.tabId)
		return tab.then(tab => resolve(tab.id, tab.url)).then(settingsOf)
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
	}
	if (msg.type === 'set') {
		return browser.tabs.get(msg.tabId).then(tab => resolve(tab.id, tab.url)).then(state => {
			Object.assign(state, msg.settings, { own: true })
			state.gain = Math.min(Math.max(state.gain, 0), prefs.maxGain)
			update(msg.tabId, state)
			return state
		})
	}
})

browser.storage.onChanged.addListener((changes, area) => {
	if (area !== 'local') return
	for (const key in changes) {
		// Only written here, and the event for an older write can arrive after a newer one
		if (key === 'sites' || key === 'excluded') continue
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
	if (tab.status === 'loading') limits.delete(tid)
	resolve(tid, tab.url).catch(err => reporter.capture(err))
}, { properties: ['url'] })
browser.tabs.onRemoved.addListener(tid => {
	states.delete(tid)
	limits.delete(tid)
})
