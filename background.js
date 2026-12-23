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

browser.runtime.onMessage.addListener((msg, sender) => {
	if (msg.type === 'get')
		return stateOf(msg.tabId ?? sender.tab.id)
	if (msg.type === 'list') {
		return browser.tabs.query({}).then(tabs => Promise.all(tabs.map(tab => stateOf(tab.id)))
			.then(list => ({
				settings: Object.fromEntries(tabs.map((tab, i) => [tab.id, list[i]])),
				limited: Object.fromEntries([...limits].map(([tid, reasons]) => [tid, [...reasons]])),
			})))
	}
	if (msg.type === 'limited' && sender.tab) {
		if (!limits.has(sender.tab.id)) limits.set(sender.tab.id, new Set())
		limits.get(sender.tab.id).add(msg.reason)
	}
	if (msg.type === 'set') {
		return stateOf(msg.tabId).then(state => {
			Object.assign(state, msg.settings)
			state.seq += 1
			browser.sessions.setTabValue(msg.tabId, 'settings', state)
				.catch(err => console.debug(`tab ${msg.tabId}`, err))
			// No frameId: every frame of the tab gets it
			browser.tabs.sendMessage(msg.tabId, { type: 'apply', settings: state })
				.catch(err => {
					console.debug(`tab ${msg.tabId}`, err)
					reporter.capture(err, { level: 'warning' })
				})
			return state
		})
	}
})

// A new page is loading; a pushState in a loaded page keeps its media and so its limits
browser.tabs.onUpdated.addListener((tid, change, tab) => {
	if (tab.status === 'loading') limits.delete(tid)
}, { properties: ['url'] })
browser.tabs.onRemoved.addListener(tid => {
	states.delete(tid)
	limits.delete(tid)
})
