'use strict'

reporter.init('content')

const sources = new WeakMap()
let ctx = null
let gainNode, panNode, splitNode, mergeNode, originalChannels
let settings = { gain: 1, pan: 0, mono: false, flip: false, seq: 0 }

function isDefault (s) {
	return s.gain == 1 && s.pan == 0 && !s.mono && !s.flip
}

function resume () {
	if (ctx && ctx.state === 'suspended')
		ctx.resume().catch(_ => {})
}

function setupContext () {
	ctx = new AudioContext()
	gainNode = ctx.createGain()
	panNode = ctx.createStereoPanner()
	splitNode = ctx.createChannelSplitter(2)
	mergeNode = ctx.createChannelMerger(2)
	splitNode.connect(mergeNode, 0, 1)
	splitNode.connect(mergeNode, 1, 0)
	mergeNode.connect(ctx.destination)
	gainNode.connect(panNode)
	originalChannels = ctx.destination.channelCount
}

function attach (el) {
	// createMediaElementSource silences cross-origin media without CORS,
	// so a page is only routed through Web Audio once the user changes something
	if (!ctx) return
	let source = sources.get(el)
	if (!source) {
		try {
			source = ctx.createMediaElementSource(el)
		} catch (err) {
			// Already captured by the page's own AudioContext
			console.debug('Tab Mixer', err)
			reporter.capture(err, { level: 'warning' })
			return
		}
		sources.set(el, source)
		el.addEventListener('play', resume)
	}
	source.connect(gainNode)
}

function detach (el) {
	const source = sources.get(el)
	if (source) source.disconnect()
}

function forEachMedia (node, fn) {
	if (node.nodeType !== Node.ELEMENT_NODE) return
	if (node.matches('video, audio')) fn(node)
	for (const el of node.querySelectorAll('video, audio')) fn(el)
}

function apply (newSettings) {
	if (newSettings.seq < settings.seq) return
	settings = newSettings
	if (!ctx) {
		if (isDefault(settings)) return
		setupContext()
		for (const el of document.querySelectorAll('video, audio')) attach(el)
	}
	resume()
	gainNode.gain.value = settings.gain
	panNode.pan.value = settings.pan
	ctx.destination.channelCount = settings.mono ? 1 : originalChannels
	panNode.disconnect()
	panNode.connect(settings.flip ? splitNode : ctx.destination)
}

new MutationObserver(reporter.guard(records => {
	if (!ctx) return
	for (const r of records) {
		for (const node of r.addedNodes) forEachMedia(node, attach)
		for (const node of r.removedNodes) forEachMedia(node, el => { if (!el.isConnected) detach(el) })
	}
})).observe(document, { childList: true, subtree: true })

// Autoplay policy keeps a context created outside a user gesture suspended
for (const type of ['pointerdown', 'keydown'])
	window.addEventListener(type, resume, true)

browser.runtime.onMessage.addListener(reporter.guard(msg => {
	if (msg.type === 'apply') apply(msg.settings)
}))

browser.runtime.sendMessage({ type: 'get' }).then(reporter.guard(apply))
