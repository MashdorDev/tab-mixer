'use strict'

// Error reports to GlitchTip as hand-rolled Sentry envelopes, no SDK.
// Only the background page sends, and only once the user granted technicalAndInteraction;
// the popup and content scripts forward their errors to it.
const reporter = (() => {
	const dsn = new URL('https://67fb55bbb2544d658806ca56c104d33b@glitchtip.dorzairi.com/16')
	const endpoint = `https://${dsn.host}/api${dsn.pathname}/envelope/?sentry_key=${dsn.username}&sentry_version=7`
	const consent = { data_collection: ['technicalAndInteraction'] }
	// A loop can throw the same error thousands of times, and a broken page dozens of different ones
	const maxEvents = 5
	const base = browser.runtime.getURL('')
	const seen = new Set()
	let context = null
	let environment = null

	// moz-extension://<uuid>/ differs per install, and any other URL belongs to a page
	function scrubUrl (url) {
		if (!url.startsWith(base)) return '<external>'
		return 'app:///' + url.slice(base.length).replace(/[?#].*/, '')
	}

	function scrubText (text) {
		return text.replace(/\b[a-z][a-z0-9+.-]*:\/\/[^\s'"()<>]*/gi, scrubUrl)
	}

	// Firefox frames look like `name@url:line:col`, newest first; Sentry wants oldest first.
	// A page's frames are dropped rather than anonymised: its script address says what was playing.
	function parseFrames (stack) {
		const frames = []
		for (const line of stack.split('\n')) {
			const m = /^(.*?)@(.*):(\d+):(\d+)$/.exec(line)
			if (!m || !m[2].startsWith(base)) continue
			frames.unshift({
				function: m[1] || '?',
				filename: scrubUrl(m[2]),
				lineno: +m[3],
				colno: +m[4],
				// guard() is on every content-script stack, and never the cause
				in_app: !m[2].startsWith(base + 'reporter.js'),
			})
		}
		return frames
	}

	function describe (err, mechanism) {
		let type = mechanism === 'onunhandledrejection' ? 'UnhandledRejection' : 'Error'
		let value = ''
		let stack = ''
		// Content scripts can be handed objects from another compartment, so no instanceof
		if (err && typeof err === 'object') {
			type = String(err.name || type)
			value = String(err.message ?? '')
			stack = String(err.stack || '')
		} else {
			value = String(err)
		}
		return { type, value: scrubText(value).slice(0, 1000), frames: parseFrames(stack) }
	}

	function fresh (report) {
		const top = report.frames[report.frames.length - 1] || {}
		const key = [report.context, report.type, report.value, top.filename, top.lineno].join('|')
		if (seen.has(key) || seen.size >= maxEvents) return false
		seen.add(key)
		return true
	}

	function envelope (report, env, browserInfo, platform) {
		const eventId = crypto.randomUUID().replace(/-/g, '')
		const exception = {
			type: report.type,
			value: report.value,
			mechanism: { type: report.mechanism, handled: report.handled },
		}
		if (report.frames.length) exception.stacktrace = { frames: report.frames }
		const event = {
			event_id: eventId,
			timestamp: Date.now() / 1000,
			platform: 'javascript',
			level: report.level,
			release: `tab-mixer@${browser.runtime.getManifest().version}`,
			environment: env,
			tags: { context: report.context },
			contexts: {
				browser: { name: browserInfo.name, version: browserInfo.version },
				os: { name: platform.os },
			},
			exception: { values: [exception] },
		}
		return [
			{ event_id: eventId, sent_at: new Date().toISOString() },
			{ type: 'event' },
			event,
		].map(part => JSON.stringify(part)).join('\n')
	}

	function send (report) {
		if (!fresh(report)) return
		browser.permissions.contains(consent).then(granted => {
			if (!granted) return
			return Promise.all([environment, browser.runtime.getBrowserInfo(), browser.runtime.getPlatformInfo()])
				// A CORS request would carry Origin: moz-extension://<uuid>, and that id is random per
				// install, so it would identify the device. no-cors with these headers sends Origin: null.
				// The response can't be read, and isn't needed.
				.then(([env, browserInfo, platform]) => fetch(endpoint, {
					method: 'POST',
					mode: 'no-cors',
					referrerPolicy: 'no-referrer',
					credentials: 'omit',
					headers: { 'Content-Type': 'text/plain' },
					body: envelope(report, env, browserInfo, platform),
				}))
		}).catch(err => console.debug('Tab Mixer reporter', err))
	}

	function capture (err, { level = 'error', mechanism = 'generic', handled = true } = {}) {
		try {
			const report = Object.assign(describe(err, mechanism), { context, level, mechanism, handled })
			if (context === 'background') {
				send(report)
			} else if (fresh(report)) {
				browser.runtime.sendMessage({ type: 'report', report }).catch(_ => {})
			}
		} catch (e) {
			console.debug('Tab Mixer reporter', e)
		}
	}

	// Firefox fires neither error nor unhandledrejection on the window for a content script's
	// own errors (only for the page's), so content scripts wrap their entry points in this instead
	function guard (fn) {
		return function (...args) {
			try {
				return fn.apply(this, args)
			} catch (err) {
				capture(err, { mechanism: 'instrument', handled: false })
				throw err
			}
		}
	}

	function init (name) {
		context = name
		if (context === 'content') return
		window.addEventListener('error', e => {
			if (String(e.filename).startsWith(base))
				capture(e.error || e.message, { mechanism: 'onerror', handled: false })
		})
		window.addEventListener('unhandledrejection', e => {
			capture(e.reason, { mechanism: 'onunhandledrejection', handled: false })
		})
		if (context !== 'background') return
		environment = browser.management.getSelf()
			.then(self => self.installType === 'development' ? 'development' : 'production')
			.catch(_ => 'production')
		browser.runtime.onMessage.addListener((msg, sender) => {
			if (msg.type === 'report' && sender.id === browser.runtime.id)
				send(msg.report)
		})
	}

	// permissions.request() only works straight from a user action, hence the click handler
	function bindConsent (box) {
		const sync = () => browser.permissions.contains(consent).then(granted => { box.checked = granted })
		sync()
		box.addEventListener('click', () => {
			const change = box.checked ? browser.permissions.request(consent) : browser.permissions.remove(consent)
			change.then(sync).catch(err => capture(err))
		})
	}

	return { init, capture, guard, bindConsent }
})()
