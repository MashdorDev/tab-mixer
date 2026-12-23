'use strict'

reporter.init('popup')

const elementsList = document.getElementById('elements-list')
const elementsTpl = document.getElementById('elements-tpl')
const nodes = new Map()

// One message in flight per control; values typed meanwhile collapse into the latest one,
// so a slow reply can never land after a newer value
const inFlight = new Map()
function send (tid, key, value) {
	rowSettings.get(tid)[key] = value
	showStatus(tid)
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

// Global preferences, from the background so the defaults live in one place
const prefs = {}

// The gain slider runs 0 to 1: its left half is 0 to 1x, its right half 1x to the ceiling on a
// log scale, so 0 to 2x keeps fine control at 50x. Two steps either side of the middle snap to 1x.
const scales = {
	gain: {
		toValue: pos => {
			if (Math.abs(pos - 0.5) < 0.011) return 1
			const gain = pos < 0.5 ? pos * 2 : prefs.maxGain ** ((pos - 0.5) * 2)
			return Math.round(gain * 100) / 100
		},
		toPos: gain => {
			gain = Math.min(gain, prefs.maxGain)
			return gain <= 1 ? gain / 2 : 0.5 + Math.log(gain) / Math.log(prefs.maxGain) / 2
		},
	},
	pan: { toValue: pos => pos, toPos: value => value },
}

function bindRange (node, tid, key) {
	const range = node.querySelector(`.element-${key}`)
	const num = node.querySelector(`.element-${key}-num`)
	const scale = scales[key]
	range.addEventListener('input', function () {
		const value = scale.toValue(+this.value)
		num.value = value.toFixed(2)
		send(tid, key, value)
	})
	num.addEventListener('input', function () {
		// Cleared field mid-edit, not a 0 to apply
		if (this.value === '') return
		if (+this.value > +this.getAttribute('max'))
			this.value = this.getAttribute('max')
		if (+this.value < +this.getAttribute('min'))
			this.value = this.getAttribute('min')
		range.value = scale.toPos(+this.value)
		send(tid, key, +this.value)
	})
}

function show (node, settings) {
	for (const key of ['gain', 'pan']) {
		node.querySelector(`.element-${key}`).value = scales[key].toPos(settings[key])
		node.querySelector(`.element-${key}-num`).value = (+settings[key]).toFixed(2)
	}
	node.querySelector('.element-mono').checked = settings.mono
	node.querySelector('.element-flip').checked = settings.flip
}

function createNode (tab, settings) {
	const tid = tab.id
	const node = document.createElement('li')
	node.appendChild(document.importNode(elementsTpl.content, true))
	node.querySelector('.element-gain-num').max = prefs.maxGain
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
	rowSettings.set(tid, Object.assign({}, settings))
	return node
}

function showUnavailable (node, unavailable) {
	node.classList.toggle('element-unavailable', unavailable)
	node.title = unavailable ? 'Firefox doesn\'t let add-ons change the sound of this page' : ''
	// Switching to the tab still works
	for (const el of node.querySelectorAll('input, button:not(.element-go)')) el.disabled = unavailable
}

// Settings as the row's controls last sent them, per tab id
const rowSettings = new Map()
// What else a row's status depends on, per tab id: what the latest render knew ({ limited, media, routed }),
// the content script's latest answer ({ media } or { unavailable }), and how many checks were sent and answered
const checks = new Map()

const limitNotes = {
	'cross-origin': 'Media from another site',
	'page-audio': 'This page mixes its own audio',
	'protected': 'Protected video',
}

// One line per row, from the first entry that matches; a new state is one more entry, and text may be
// a function of the facts. Every limited reason means the same here, so a new one needs no entry. The
// slider keeps its full range: other media in the same tab, such as the main video next to a
// cross-origin ad, can still be routed and boosted.
const statuses = [
	{ text: 'Can\'t control this page', warn: true, when: s => s.unavailable },
	// excluded is the site's note, '' when it has none
	{ text: s => `Excluded: ${s.excluded || 'Tab Mixer leaves this site alone'}`, when: s => s.excluded !== undefined },
	{ text: 'Volume only, can only go down', warn: true, when: s => s.limited.length && !s.routed,
		title: s => s.limited.map(reason => limitNotes[reason] ?? reason).join('\n') },
	{ text: 'No media found', when: s => s.media === false },
	{ text: 'Boosting', when: s => s.settings.gain > 1 },
	{ text: 'Adjusted', when: s => changed(s.settings) },
	{ text: 'Default', when: _ => true },
]

// Until the first check answers, the line stays empty rather than guess
function showStatus (tid) {
	const check = checks.get(tid)
	if (!check?.answer) return
	const info = Object.assign({ settings: rowSettings.get(tid) }, check.facts, check.answer,
		{ media: check.facts.media || check.answer.media })
	const status = statuses.find(s => s.when(info))
	const line = nodes.get(tid).querySelector('.element-status')
	line.textContent = typeof status.text === 'function' ? status.text(info) : status.text
	line.title = status.title ? status.title(info) : ''
	line.classList.toggle('element-status-warn', !!status.warn)
}

// Content scripts can't run on Firefox's own pages, addons.mozilla.org, reader view or the PDF viewer.
// The top frame answers whether it has media, including media that never played; other frames tell
// the background once theirs plays. A discarded tab gets the content script back on reload.
// A page that keeps updating, like YouTube, starts a check on every render, so any answer newer
// than the one shown applies rather than only the latest.
function checkStatus (tab, facts) {
	if (!checks.has(tab.id)) checks.set(tab.id, { sent: 0, answered: 0 })
	const check = checks.get(tab.id)
	const n = ++check.sent
	check.facts = facts
	showStatus(tab.id)
	const answer = tab.discarded ? Promise.resolve({}) : browser.tabs.sendMessage(tab.id, { type: 'status' }, { frameId: 0 })
		// An older content script leaves it unanswered: media unknown
		.then(reply => ({ media: reply?.media }), _ => ({ unavailable: true }))
	answer.then(found => {
		// The row is gone, or a later check already answered
		if (checks.get(tab.id) !== check || n < check.answered) return
		check.answered = n
		check.answer = found
		showUnavailable(nodes.get(tab.id), !!found.unavailable)
		showStatus(tab.id)
	})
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
		// Rows are placed on the gain scale, which needs the ceiling
		prefsReady,
	]).then(([tabs, [activeTab], { settings: stored, limited, media, excluded = {} }]) => {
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
				rowSettings.delete(tid)
				checks.delete(tid)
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
			checkStatus(tab, {
				limited: limited[tab.id] || [],
				media: tab.audible || tab.id in media || undefined,
				routed: !!media[tab.id],
				// The list's excluded maps a tab to the exclusion entry covering it, whose note is in prefs
				excluded: excluded[tab.id] && (prefs.excluded?.[excluded[tab.id]] ?? ''),
			})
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

const maxGainNum = document.getElementById('max-gain')
const maxGainPresets = document.querySelectorAll('.max-gain button')
const limiterBox = document.getElementById('limiter')

// The gain scale depends on the ceiling, so every slider moves too. The background clamps
// the tabs above a lowered ceiling; the rows show the clamped gain straight away.
function showPrefs (changes) {
	Object.assign(prefs, changes)
	maxGainNum.value = prefs.maxGain
	for (const button of maxGainPresets)
		button.setAttribute('aria-pressed', +button.dataset.max === prefs.maxGain)
	limiterBox.checked = prefs.limiter
	for (const [tid, node] of nodes) {
		const num = node.querySelector('.element-gain-num')
		const gain = Math.min(+num.value, prefs.maxGain)
		rowSettings.get(tid).gain = gain
		showStatus(tid)
		num.max = prefs.maxGain
		num.value = gain.toFixed(2)
		node.querySelector('.element-gain').value = scales.gain.toPos(gain)
	}
}

function savePrefs (changes) {
	showPrefs(changes)
	browser.storage.local.set(changes).catch(err => {
		console.error(err)
		reporter.capture(err)
	})
}

for (const button of maxGainPresets)
	button.addEventListener('click', _ => savePrefs({ maxGain: +button.dataset.max }))
// On change, not input: typing 20 would set a ceiling of 2 on the way and clamp tabs to it
maxGainNum.addEventListener('change', function () {
	if (this.value === '') return showPrefs({})
	savePrefs({ maxGain: Math.min(Math.max(Math.round(+this.value * 100) / 100, 1), 50) })
})
limiterBox.addEventListener('change', _ => savePrefs({ limiter: limiterBox.checked }))
// A popup in another window may change them too
browser.storage.onChanged.addListener((changes, area) => {
	if (area !== 'local') return
	showPrefs(Object.fromEntries(Object.entries(changes).map(([key, change]) => [key, change.newValue])))
})
const prefsReady = browser.runtime.sendMessage({ type: 'prefs' }).then(showPrefs)

browser.tabs.onUpdated.addListener(render, { properties: ['audible', 'title', 'favIconUrl', 'mutedInfo', 'status', 'discarded'] })
browser.tabs.onRemoved.addListener(render)
// Content scripts' messages reach the popup too, after the background
browser.runtime.onMessage.addListener(msg => {
	if (msg.type === 'limited' || msg.type === 'media') render()
})
render()

// The bindings as they are now, after any change in about:addons
browser.commands.getAll().then(commands => {
	const list = document.getElementById('shortcuts')
	for (const command of commands) {
		const name = document.createElement('dt')
		const keys = document.createElement('dd')
		name.textContent = command.description
		if (command.shortcut) {
			keys.appendChild(document.createElement('kbd')).textContent = command.shortcut
		} else {
			keys.textContent = 'Not set'
		}
		list.append(name, keys)
	}
}).catch(err => {
	console.error(err)
	reporter.capture(err)
})
reporter.bindConsent(document.getElementById('send-reports'))
