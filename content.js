'use strict'

// Media that played in this frame, plus what was in the DOM when the settings first changed
const known = new Set()
const sources = new WeakMap()
let ctx = null
let collected = false
let gainNode, panNode, splitNode, mergeNode, originalChannels
let settings = { gain: 1, pan: 0, mono: false, flip: false, seq: 0 }

function isDefault (s) {
	return s.gain == 1 && s.pan == 0 && !s.mono && !s.flip
}

function resume () {
	if (ctx && ctx.state === 'suspended')
		ctx.resume().catch(_ => {})
}

function route (el) {
	if (sources.has(el)) return
	try {
		const source = ctx.createMediaElementSource(el)
		sources.set(el, source)
		source.connect(gainNode)
	} catch (err) {
		// Already captured by the page's own AudioContext
		console.debug('Tab Mixer', err)
	}
}

function track (el) {
	if (known.has(el)) return
	// Removed or never-inserted media that stopped can't be heard; its next play() tracks it again
	for (const old of known)
		if (!old.isConnected && old.paused) known.delete(old)
	known.add(el)
}

// querySelectorAll doesn't look inside shadow roots
function collect (root) {
	for (const el of root.querySelectorAll('video, audio')) track(el)
	const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT)
	while (walker.nextNode()) {
		const shadow = walker.currentNode.openOrClosedShadowRoot
		if (shadow) collect(shadow)
	}
}

function onPlay (e) {
	track(e.target)
	if (ctx) {
		resume()
		route(e.target)
	} else if (!isDefault(settings)) {
		apply(settings)
	}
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
	// Autoplay policy keeps a context created outside a user gesture suspended
	for (const type of ['pointerdown', 'keydown'])
		window.addEventListener(type, resume, true)
}

function apply (newSettings) {
	if (newSettings.seq < settings.seq) return
	settings = newSettings
	if (!ctx) {
		if (isDefault(settings)) return
		// Media already there when the settings first change; anything later is caught when it plays
		if (!collected) {
			collected = true
			collect(document)
		}
		// Frames without media never get a context
		if (!known.size) return
		setupContext()
	}
	resume()
	gainNode.gain.value = settings.gain
	panNode.pan.value = settings.pan
	ctx.destination.channelCount = settings.mono ? 1 : originalChannels
	panNode.disconnect()
	panNode.connect(settings.flip ? splitNode : ctx.destination)
	for (const el of known) route(el)
}

// Media events don't bubble but do pass the window in the capture phase.
// Nothing here runs on DOM changes, so pages without media pay for a few idle listeners.
window.addEventListener('play', onPlay, true)

// Media outside the document (new Audio(), shadow roots) never reaches the window listener,
// so the page's own play() points us at it
const pageMedia = window.wrappedJSObject.HTMLMediaElement.prototype
const pagePlay = pageMedia.play
exportFunction(function () {
	try {
		this.addEventListener('play', onPlay)
	} catch (err) {
		console.debug('Tab Mixer', err)
	}
	return pagePlay.call(this)
}, pageMedia, { defineAs: 'play' })

browser.runtime.onMessage.addListener(msg => {
	if (msg.type === 'apply') apply(msg.settings)
})

browser.runtime.sendMessage({ type: 'get' }).then(apply)
