'use strict'

reporter.init('background')

const defaults = { gain: 1, pan: 0, mono: false, flip: false, seq: 0 }
// Tab ids stay the same across reloads, so the settings survive them.
// storage.session keeps them across background restarts but not browser restarts.
const loaded = browser.storage.session.get('tabs').then(r => r.tabs || {})

function stateOf (tabs, tid) {
	return Object.assign({}, defaults, tabs[tid])
}

browser.runtime.onMessage.addListener((msg, sender) => loaded.then(tabs => {
	if (msg.type === 'get')
		return stateOf(tabs, msg.tabId ?? sender.tab.id)
	if (msg.type === 'list')
		return tabs
	if (msg.type === 'set') {
		// Mutated synchronously so concurrent sets for different controls can't lose each other's fields
		const state = Object.assign(stateOf(tabs, msg.tabId), msg.settings)
		state.seq += 1
		tabs[msg.tabId] = state
		browser.storage.session.set({ tabs })
		// No frameId: every frame of the tab gets it
		browser.tabs.sendMessage(msg.tabId, { type: 'apply', settings: state })
			.catch(err => {
				console.debug(`tab ${msg.tabId}`, err)
				reporter.capture(err, { level: 'warning' })
			})
		return state
	}
}))

browser.tabs.onRemoved.addListener(tid => loaded.then(tabs => {
	delete tabs[tid]
	browser.storage.session.set({ tabs })
}))
