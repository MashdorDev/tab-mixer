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

function createNode (tab, settings) {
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
	// The tab may have moved to another window since the row was made, so focus the one tabs.update reports.
	// The popup stays open over the old window otherwise, so close it once the tab is in front.
	node.querySelector('.element-go').onclick = function () {
		if (this.getAttribute('aria-disabled') === 'true') return
		browser.tabs.update(tid, { active: true })
			.then(updated => browser.windows.update(updated.windowId, { focused: true }))
			.then(_ => window.close())
			.catch(err => {
				console.error(`tab ${tid}`, err)
				reporter.capture(err)
			})
	}
	const icon = node.querySelector('.element-icon')
	icon.addEventListener('error', _ => icon.removeAttribute('src'))
	show(node, settings)
	return node
}

function showUnavailable (node, unavailable) {
	node.classList.toggle('element-unavailable', unavailable)
	node.title = unavailable ? 'Firefox doesn\'t let add-ons change the sound of this page' : ''
	// Switching to the tab still works
	for (const el of node.querySelectorAll('input, button:not(.element-go)')) el.disabled = unavailable
}

// Content scripts can't run on Firefox's own pages, addons.mozilla.org, reader view or the PDF viewer.
// The ping goes unanswered but resolves wherever content.js listens; a discarded tab gets it on reload.
function checkAvailable (tab, node) {
	if (tab.discarded) return showUnavailable(node, false)
	browser.tabs.sendMessage(tab.id, { type: 'ping' }, { frameId: 0 })
		.then(_ => false, _ => true)
		.then(unavailable => showUnavailable(node, unavailable))
}

const limitNotes = {
	'cross-origin': 'Media from another site: volume can only go down',
	'page-audio': 'This page mixes its own audio: volume can only go down',
}

// The slider keeps its full range: other media in the same tab, such as the main video next to
// a cross-origin ad, still gets a boost. One line is enough, both reasons mean the same for it.
function showLimited (node, reasons) {
	const reason = Object.keys(limitNotes).find(r => reasons.includes(r))
	const note = node.querySelector('.element-limited')
	note.textContent = reason ? limitNotes[reason] : ''
	note.hidden = !reason
}

function changed (s) {
	return s.gain != 1 || s.pan != 0 || s.mono || s.flip
}

// One render at a time; events arriving meanwhile collapse into one more,
// so a slow query can't overwrite a newer list
let rendering = false
let renderAgain = false
function render () {
	if (rendering) {
		renderAgain = true
		return
	}
	rendering = true
	Promise.all([
		browser.tabs.query({}),
		browser.tabs.query({ currentWindow: true, active: true }),
		browser.runtime.sendMessage({ type: 'list' }),
	]).then(([tabs, [activeTab], { settings: stored, limited }]) => {
		// Private tabs are only listed in a private window's popup, so their titles stay out of normal windows.
		// A shown tab stays until it closes, so a pause can't pull its row from under the cursor;
		// tabs with changed settings are listed too, since gain 0 makes a tab inaudible.
		const shown = tabs.filter(tab => tab.incognito === activeTab.incognito &&
			(tab.audible || tab.id === activeTab.id || nodes.has(tab.id) || changed(stored[tab.id])))
		// The current tab first, the rest in tab strip order
		shown.sort((a, b) => (b.id === activeTab.id) - (a.id === activeTab.id))
		for (const [tid, node] of nodes) {
			if (!shown.some(tab => tab.id === tid)) {
				node.remove()
				nodes.delete(tid)
			}
		}
		shown.forEach((tab, i) => {
			if (!nodes.has(tab.id))
				nodes.set(tab.id, createNode(tab, stored[tab.id]))
			const node = nodes.get(tab.id)
			const label = node.querySelector('.element-label')
			const current = tab.id === activeTab.id
			label.textContent = tab.title
			label.classList.toggle('element-not-playing', !tab.audible || tab.mutedInfo.muted)
			node.querySelector('.element-this-tab').hidden = !current
			// The current tab is already in front
			const go = node.querySelector('.element-go')
			go.setAttribute('aria-disabled', current)
			go.title = current ? tab.title : `${tab.title}\nGo to this tab`
			// Favicons of Firefox's own pages are chrome: URLs an extension page may not load
			const iconUrl = /^(https?|data):/.test(tab.favIconUrl) ? tab.favIconUrl : ''
			const icon = node.querySelector('.element-icon')
			if (icon.dataset.url !== iconUrl) {
				icon.dataset.url = iconUrl
				if (iconUrl) icon.src = iconUrl
				else icon.removeAttribute('src')
			}
			showLimited(node, limited[tab.id] || [])
			checkAvailable(tab, node)
			// Moving a node under the cursor would cancel a slider drag, so only move it when out of place
			if (elementsList.children[i] !== node)
				elementsList.insertBefore(node, elementsList.children[i] || null)
		})
	}).catch(err => {
		console.error(err)
		reporter.capture(err)
	}).then(_ => {
		rendering = false
		if (renderAgain) {
			renderAgain = false
			render()
		}
	})
}

browser.tabs.onUpdated.addListener(render, { properties: ['audible', 'title', 'favIconUrl', 'mutedInfo', 'status', 'discarded'] })
browser.tabs.onRemoved.addListener(render)
// Content scripts' messages reach the popup too, after the background
browser.runtime.onMessage.addListener(msg => {
	if (msg.type === 'limited') render()
})
render()
reporter.bindConsent(document.getElementById('send-reports'))
