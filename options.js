'use strict'

reporter.init('options')

// Global preferences, from the background so the defaults live in one place
const prefs = {}

const maxGainNum = document.getElementById('max-gain')
const maxGainPresets = document.querySelectorAll('.presets button')
const limiterBox = document.getElementById('limiter')
const defaultGainNum = document.getElementById('default-gain')
const sitesList = document.getElementById('sites-list')
const excludedList = document.getElementById('excluded-list')

function message (msg) {
	return browser.runtime.sendMessage(msg).catch(err => {
		console.error(msg.type, err)
		reporter.capture(err)
	})
}

function showPrefs (changes) {
	Object.assign(prefs, changes)
	maxGainNum.value = prefs.maxGain
	for (const button of maxGainPresets)
		button.setAttribute('aria-pressed', +button.dataset.max === prefs.maxGain)
	limiterBox.checked = prefs.limiter
	defaultGainNum.max = prefs.maxGain
	defaultGainNum.value = Math.min(prefs.defaultGain, prefs.maxGain).toFixed(2)
	if (changes.sites) showSites()
	if (changes.excluded) showExcluded()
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
defaultGainNum.addEventListener('change', function () {
	if (this.value === '') return showPrefs({})
	savePrefs({ defaultGain: Math.min(Math.max(Math.round(+this.value * 100) / 100, 0), prefs.maxGain) })
})
// The popup changes the site lists through the background, which writes them
browser.storage.onChanged.addListener((changes, area) => {
	if (area !== 'local') return
	showPrefs(Object.fromEntries(Object.entries(changes).map(([key, change]) => [key, change.newValue])))
})

function describe (values) {
	const parts = [`${(+values.gain).toFixed(2)}x`]
	if (values.pan != 0) parts.push(`pan ${(+values.pan).toFixed(2)}`)
	if (values.mono) parts.push('mono')
	if (values.flip) parts.push('flipped')
	return parts.join(', ')
}

function hostItem (host, middle, removeLabel, msg) {
	const item = document.createElement('li')
	const name = document.createElement('span')
	name.className = 'host-name'
	name.textContent = name.title = host
	const remove = document.createElement('button')
	remove.textContent = removeLabel
	remove.title = `${removeLabel} ${host}`
	remove.addEventListener('click', _ => message(msg))
	item.append(name, middle, remove)
	return item
}

function showSites () {
	const hosts = Object.keys(prefs.sites).sort()
	sitesList.replaceChildren(...hosts.map(host => {
		const detail = document.createElement('span')
		detail.className = 'host-detail'
		detail.textContent = describe(prefs.sites[host])
		return hostItem(host, detail, 'Forget', { type: 'forget', host })
	}))
	document.getElementById('sites-empty').hidden = hosts.length > 0
}

function showExcluded () {
	const hosts = Object.keys(prefs.excluded).sort()
	excludedList.replaceChildren(...hosts.map(host => {
		const note = document.createElement('input')
		note.type = 'text'
		note.maxLength = 80
		note.placeholder = 'No note'
		note.value = prefs.excluded[host]
		note.setAttribute('aria-label', `Note for ${host}`)
		note.addEventListener('change', _ => message({ type: 'exclude', host, note: note.value.trim() }))
		return hostItem(host, note, 'Remove', { type: 'include', host })
	}))
	document.getElementById('excluded-empty').hidden = hosts.length > 0
}

// Takes a bare host or a pasted address
const addForm = document.getElementById('exclude-add')
const addHost = document.getElementById('exclude-host')
const addNote = document.getElementById('exclude-note')
addHost.addEventListener('input', _ => addHost.setCustomValidity(''))
addForm.addEventListener('submit', e => {
	e.preventDefault()
	const text = addHost.value.trim()
	let host = ''
	try {
		// An entry already covers its subdomains, so *.netflix.com means netflix.com
		host = new URL(text.includes('://') ? text : `https://${text}`).hostname.replace(/^\*\./, '')
	} catch (err) {
		// Not an address; the field says so below
	}
	if (!host) {
		addHost.setCustomValidity('Type a site, like netflix.com')
		addHost.reportValidity()
		return
	}
	message({ type: 'exclude', host, note: addNote.value.trim() })
	addHost.value = addNote.value = ''
})
browser.runtime.sendMessage({ type: 'prefs' }).then(showPrefs).catch(err => {
	console.error(err)
	reporter.capture(err)
})

// The bindings as they are now, after any change in about:addons
browser.commands.getAll().then(commands => {
	const list = document.getElementById('shortcuts')
	for (const command of commands) {
		const name = document.createElement('dt')
		const keys = document.createElement('dd')
		name.textContent = command.description
		if (command.shortcut) {
			// MacCtrl is the manifest's name for the Control key on macOS
			keys.appendChild(document.createElement('kbd')).textContent = command.shortcut.replace('MacCtrl', 'Control')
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

// The highlights the popup showed once after each update, every release up to this one.
// Collapsed, since the list only grows.
function showReleaseNotes () {
	const current = browser.runtime.getManifest().version
	const entries = TABMX_WHATS_NEW.releasedUpTo(current)
	if (!entries.length) return
	const body = document.getElementById('release-notes')
	for (const entry of entries) {
		const heading = document.createElement('h3')
		heading.textContent = entry.version
		if (entry.version === current)
			heading.appendChild(document.createElement('span')).textContent = 'installed'
		const list = document.createElement('ul')
		for (const text of entry.highlights)
			list.appendChild(document.createElement('li')).textContent = text
		body.append(heading, list)
	}
	document.getElementById('release-notes-section').hidden = false
}
showReleaseNotes()
