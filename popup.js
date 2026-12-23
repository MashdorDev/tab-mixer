'use strict'

reporter.init('popup')

const elementsList = document.getElementById('elements-list')
const elementsTpl = document.getElementById('elements-tpl')
const nodes = new Map()

// One message in flight per control; values typed meanwhile collapse into the latest one,
// so a slow reply can never land after a newer value
const inFlight = new Map()
function send (tid, key, value) {
	const k = `${tid}/${key}`
	if (inFlight.has(k)) {
		inFlight.set(k, { value })
		return
	}
	inFlight.set(k, null)
	browser.runtime.sendMessage({ type: 'set', tabId: tid, settings: { [key]: value } })
		.catch(err => {
			console.error(`tab ${tid}`, err)
			reporter.capture(err)
		})
		.then(_ => {
			const pending = inFlight.get(k)
			inFlight.delete(k)
			if (pending) send(tid, key, pending.value)
		})
}

function bindRange (node, tid, key) {
	const range = node.querySelector(`.element-${key}`)
	const num = node.querySelector(`.element-${key}-num`)
	range.addEventListener('input', function () {
		num.value = (+this.value).toFixed(2)
		send(tid, key, +this.value)
	})
	num.addEventListener('input', function () {
		// Cleared field mid-edit, not a 0 to apply
		if (this.value === '') return
		if (+this.value > +this.getAttribute('max'))
			this.value = this.getAttribute('max')
		if (+this.value < +this.getAttribute('min'))
			this.value = this.getAttribute('min')
		range.value = this.value
		send(tid, key, +this.value)
	})
}

function show (node, settings) {
	for (const key of ['gain', 'pan']) {
		node.querySelector(`.element-${key}`).value = settings[key]
		node.querySelector(`.element-${key}-num`).value = (+settings[key]).toFixed(2)
	}
	node.querySelector('.element-mono').checked = settings.mono
	node.querySelector('.element-flip').checked = settings.flip
}

function createNode (tab) {
	const tid = tab.id
	const node = document.createElement('li')
	node.appendChild(document.importNode(elementsTpl.content, true))
	bindRange(node, tid, 'gain')
	bindRange(node, tid, 'pan')
	for (const key of ['mono', 'flip']) {
		const box = node.querySelector(`.element-${key}`)
		box.addEventListener('change', _ => send(tid, key, box.checked))
	}
	node.querySelector('.element-reset').onclick = function () {
		const settings = { gain: 1, pan: 0, mono: false, flip: false }
		show(node, settings)
		for (const key in settings) send(tid, key, settings[key])
	}
	browser.runtime.sendMessage({ type: 'get', tabId: tid }).then(settings => show(node, settings))
	return node
}

function render () {
	return Promise.all([
		browser.tabs.query({}),
		browser.tabs.query({ currentWindow: true, active: true }),
		browser.runtime.sendMessage({ type: 'list' }),
	]).then(([tabs, [activeTab], stored]) => {
		// Tabs with changed settings stay listed: gain 0 makes a tab inaudible
		const shown = tabs.filter(tab => tab.audible || tab.id === activeTab.id ||
			(stored[tab.id] && (stored[tab.id].gain != 1 || stored[tab.id].pan != 0 || stored[tab.id].mono || stored[tab.id].flip)))
		for (const [tid, node] of nodes) {
			if (!shown.some(tab => tab.id === tid)) {
				node.remove()
				nodes.delete(tid)
			}
		}
		shown.forEach((tab, i) => {
			if (!nodes.has(tab.id))
				nodes.set(tab.id, createNode(tab))
			const node = nodes.get(tab.id)
			const label = node.querySelector('.element-label')
			label.textContent = `${tab.title}${tab.id === activeTab.id ? ' (this tab)' : ''}`
			label.title = tab.title
			label.classList.toggle('element-not-playing', !tab.audible)
			// Moving a node under the cursor would cancel a slider drag, so only move it when out of place
			if (elementsList.children[i] !== node)
				elementsList.insertBefore(node, elementsList.children[i] || null)
		})
	})
}

browser.tabs.onUpdated.addListener(render, { properties: ['audible', 'title'] })
browser.tabs.onRemoved.addListener(render)
render()
reporter.bindConsent(document.getElementById('send-reports'))
