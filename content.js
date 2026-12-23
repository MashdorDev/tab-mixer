'use strict'

reporter.init('content')

// Media that played in this frame, plus what was in the DOM when the settings first changed
const known = new Set()
const sources = new WeakMap()
// Media that can't go through Web Audio gets element.volume instead, on top of the page's own volume
const volumes = new WeakMap()
const pageOwned = new WeakSet()
const reported = new Set()
let ctx = null
let collected = false
let gainNode, limiter, panNode, splitNode, mergeNode, originalChannels
let settings = { gain: 1, pan: 0, mono: false, flip: false, seq: 0 }

function isDefault (s) {
	return s.gain == 1 && s.pan == 0 && !s.mono && !s.flip
}

function resume () {
	if (ctx && ctx.state === 'suspended')
		ctx.resume().catch(_ => {})
}

// Tells the background that some media in the tab only gets volume up to 1, no pan, mono or flip
function report (reason) {
	if (reported.has(reason)) return
	reported.add(reason)
	browser.runtime.sendMessage({ type: 'limited', reason }).catch(_ => {})
}

// Tells the background once this frame has media, and whenever some of it starts or stops going
// through Web Audio. The popup's status reads it for every frame; it only asks the top one.
let shared = null
function shareMedia () {
	const routed = [...known].some(el => sources.has(el))
	if (shared === routed) return
	shared = routed
	browser.runtime.sendMessage({ type: 'media', routed }).catch(_ => {})
}

// createMediaElementSource outputs silence for cross-origin media loaded without CORS.
// null while the element has no source yet.
function isCrossOrigin (el) {
	if (el.srcObject || el.crossOrigin !== null) return false
	const url = el.currentSrc || el.src
	if (!url) return null
	if (url.startsWith('data:')) return false
	return new URL(url).origin !== window.origin
}

function canRun () {
	return ctx.state === 'running' || navigator.getAutoplayPolicy(ctx) === 'allowed'
}

function setVolume (el) {
	let v = volumes.get(el)
	if (!v) {
		if (settings.gain >= 1) return
		v = { base: el.volume }
		volumes.set(el, v)
		el.addEventListener('volumechange', onVolumeChange)
	}
	v.ours = v.base * Math.min(settings.gain, 1)
	el.volume = v.ours
}

function onVolumeChange () {
	const v = volumes.get(this)
	// The page changed its own volume: keep the gain on top of it
	if (v && this.volume !== v.ours) {
		v.base = this.volume
		setVolume(this)
	}
}

function route (el) {
	const crossOrigin = isCrossOrigin(el)
	if (crossOrigin) report('cross-origin')
	// Once captured an element can't be released, so one that later switches to a cross-origin src stays silent
	if (sources.has(el) || crossOrigin === null) return
	// A suspended context would silence the element until the next user gesture
	if (!crossOrigin && !pageOwned.has(el) && canRun()) {
		const source = ctx.createMediaElementSource(el)
		sources.set(el, source)
		source.connect(gainNode)
		shareMedia()
		const v = volumes.get(el)
		if (v) {
			volumes.delete(el)
			el.removeEventListener('volumechange', onVolumeChange)
			el.volume = v.base
		}
		return
	}
	setVolume(el)
}

// Firefox lets a second context capture an element without throwing, so the page's own graph would keep
// playing it at full volume next to ours. element.volume does reach the page's graph.
function onPageCapture (el) {
	pageOwned.add(el)
	report('page-audio')
	const source = sources.get(el)
	if (source) {
		source.disconnect()
		sources.delete(el)
		shareMedia()
	}
	if (ctx) route(el)
}

function track (el) {
	if (known.has(el)) return
	// Removed or never-inserted media that stopped can't be heard; its next play() tracks it again
	for (const old of known)
		if (!old.isConnected && old.paused) known.delete(old)
	known.add(el)
	shareMedia()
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

const onPlay = reporter.guard(e => {
	track(e.target)
	if (ctx) {
		resume()
		route(e.target)
	} else if (!isDefault(settings)) {
		apply(settings)
	} else if (isCrossOrigin(e.target)) {
		report('cross-origin')
	}
})

function setupContext () {
	ctx = new AudioContext()
	gainNode = ctx.createGain()
	// Only in the chain above gain 1, where the boost would otherwise clip, and only with "Prevent clipping" on
	limiter = ctx.createDynamicsCompressor()
	limiter.threshold.value = 0
	limiter.knee.value = 0
	limiter.ratio.value = 20
	limiter.attack.value = 0.001
	limiter.release.value = 0.1
	panNode = ctx.createStereoPanner()
	splitNode = ctx.createChannelSplitter(2)
	mergeNode = ctx.createChannelMerger(2)
	splitNode.connect(mergeNode, 0, 1)
	splitNode.connect(mergeNode, 1, 0)
	mergeNode.connect(ctx.destination)
	limiter.connect(panNode)
	originalChannels = ctx.destination.channelCount
	ctx.addEventListener('statechange', _ => {
		if (ctx.state === 'running') for (const el of known) route(el)
	})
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
	gainNode.disconnect()
	// A message without the limiter key keeps it on
	gainNode.connect(settings.gain > 1 && settings.limiter !== false ? limiter : panNode)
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
		reporter.capture(err, { level: 'warning' })
	}
	return pagePlay.call(this)
}, pageMedia, { defineAs: 'play' })

const pageAudio = window.wrappedJSObject.AudioContext.prototype
const pageCapture = pageAudio.createMediaElementSource
exportFunction(function (el) {
	const node = pageCapture.call(this, el)
	try {
		track(el)
		onPageCapture(el)
	} catch (err) {
		reporter.capture(err, { level: 'warning' })
	}
	return node
}, pageAudio, { defineAs: 'createMediaElementSource' })

// Settings sent while the page sat in the back-forward cache never reached it,
// and the background forgot its limits when the tab navigated away
window.addEventListener('pageshow', e => {
	if (!e.persisted) return
	browser.runtime.sendMessage({ type: 'get' }).then(reporter.guard(apply))
	for (const reason of reported)
		browser.runtime.sendMessage({ type: 'limited', reason }).catch(_ => {})
	if (shared !== null)
		browser.runtime.sendMessage({ type: 'media', routed: shared }).catch(_ => {})
})

browser.runtime.onMessage.addListener(reporter.guard(msg => {
	if (msg.type === 'apply') apply(msg.settings)
	// Media that never played isn't known yet; an older content script leaves this unanswered
	if (msg.type === 'status')
		return Promise.resolve({ media: known.size > 0 || document.querySelector('video, audio') !== null })
}))

browser.runtime.sendMessage({ type: 'get' }).then(reporter.guard(apply))
