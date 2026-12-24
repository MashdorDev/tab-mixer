'use strict'

reporter.init('content')

// Media that played in this frame, plus what was in the DOM when the settings first changed
const known = new Set()
const sources = new WeakMap()
// Media that can't go through Web Audio gets element.volume instead, on top of the page's own volume
const volumes = new WeakMap()
const pageOwned = new WeakSet()
const reported = new Set()
// Media the page put under EME (DRM)
const encrypted = new WeakSet()
// The page made MediaKeys, which it can give any of its media at any time
let keysMade = false
let ctx = null
let collected = false
let gainNode, limiter, clipIn, clipper, panNode, splitNode, leftNode, rightNode, mergeNode, originalChannels
let settings = { gain: 1, pan: 0, mono: false, flip: false, seq: 0 }
// The user listed the tab's site as one Tab Mixer leaves alone
let excluded = false
// The page got its own media functions back when it loaded, see untouched()
let unwrapped = false
// The limiter overshoots 1 on loud content (1.09 on a full-scale sine at 50x, 1.5 when it starts), so a clipper
// after it passes everything below CLIP_KNEE untouched and rounds off the rest below 1. The clipper's input is
// scaled down by CLIP_RANGE so overshoot up to that lands on the curve instead of being cut off at its end.
const CLIP_KNEE = 0.9
const CLIP_RANGE = 2

function isDefault (s) {
	return s.gain == 1 && s.pan == 0 && !s.mono && !s.flip
}

function clipCurve () {
	const curve = new Float32Array(4097)
	for (let i = 0; i < curve.length; i++) {
		const x = (i / (curve.length - 1) * 2 - 1) * CLIP_RANGE
		const over = Math.abs(x) - CLIP_KNEE
		curve[i] = over <= 0 ? x : Math.sign(x) * (CLIP_KNEE + (1 - CLIP_KNEE) * Math.tanh(over / (1 - CLIP_KNEE)))
	}
	return curve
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

// Encrypted media comes out of a MediaElementAudioSourceNode as silence, so it only ever gets element.volume.
// Whether media is encrypted shows once it has data to play, which can be after play(): nothing is routed before.
// Firefox also refuses keys to media that ever went through Web Audio, so once the page has MediaKeys, or its tab
// saw that happen (settings.drm), clear media stays out too: an ad can turn into the protected video it comes before.
// canplay rather than loadeddata, which doesn't fire again when a seek drops the element back to metadata only.
function held (el) {
	if (sources.has(el)) return false
	if (excluded) {
		// Neutral settings: hands back the page's own volume
		setVolume(el)
		return true
	}
	// The page may have captured it into its own graph unseen, and capturing it again would play it twice
	if (unwrapped) {
		report('untracked')
		setVolume(el)
		return true
	}
	if (el.readyState < el.HAVE_CURRENT_DATA) {
		el.addEventListener('canplay', onCanPlay)
		return true
	}
	if (el.mediaKeys || encrypted.has(el) || keysMade || settings.drm) {
		report('protected')
		setVolume(el)
		return true
	}
	return false
}

const onCanPlay = reporter.guard(function () {
	if (ctx) route(this)
})

function route (el) {
	if (held(el)) return
	const crossOrigin = isCrossOrigin(el)
	if (crossOrigin) report('cross-origin')
	// Captured by the page while its site was excluded
	if (pageOwned.has(el)) report('page-audio')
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

// An excluded site's media is still tracked, without touching it, so including the site again finds it
const onPlay = reporter.guard(e => {
	track(e.target)
	if (excluded) return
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
	clipIn = ctx.createGain()
	clipIn.gain.value = 1 / CLIP_RANGE
	clipper = ctx.createWaveShaper()
	// No oversampling: its filters overshoot the curve's ceiling, and with the limiter in front only content
	// below about 1.5 kHz reaches the knee, where aliasing measured under 0.01%
	clipper.curve = clipCurve()
	// Pan is a balance: it turns the far channel down and never mixes one channel into the other.
	// StereoPanner sums both channels into the near one, which doubles centered content at full left or right.
	// This gain node upmixes mono to both channels so it keeps its level at center; the splitter's own
	// upmix would leave the right channel silent.
	panNode = ctx.createGain()
	panNode.channelCount = 2
	panNode.channelCountMode = 'explicit'
	splitNode = ctx.createChannelSplitter(2)
	leftNode = ctx.createGain()
	rightNode = ctx.createGain()
	mergeNode = ctx.createChannelMerger(2)
	panNode.connect(splitNode)
	splitNode.connect(leftNode, 0)
	splitNode.connect(rightNode, 1)
	mergeNode.connect(ctx.destination)
	limiter.connect(clipIn)
	clipIn.connect(clipper)
	clipper.connect(panNode)
	originalChannels = ctx.destination.channelCount
	ctx.addEventListener('statechange', _ => {
		if (ctx.state === 'running') for (const el of known) route(el)
	})
	// Autoplay policy keeps a context created outside a user gesture suspended
	for (const type of ['pointerdown', 'keydown'])
		window.addEventListener(type, resume, true)
}

function apply (newSettings) {
	// A frame outside any tab, like the about:blank the toolbar popup loads first, gets no settings
	if (!newSettings || newSettings.seq < settings.seq) return
	settings = newSettings
	excluded = settings.excluded === true
	if (!ctx) {
		if (isDefault(settings)) return
		// Media already there when the settings first change; anything later is caught when it plays
		if (!collected) {
			collected = true
			collect(document)
			// Settings can land while the page is still parsing, as on a reload. Media the parser created can load
			// and start playing before it's inserted, and its play event then never reaches the window.
			if (document.readyState === 'loading')
				document.addEventListener('DOMContentLoaded', reporter.guard(() => {
					collect(document)
					apply(settings)
				}), { once: true })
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
	// Same curve StereoPanner gives the far channel
	const far = Math.cos(Math.abs(settings.pan) * Math.PI / 2)
	leftNode.gain.value = settings.pan > 0 ? far : 1
	rightNode.gain.value = settings.pan < 0 ? far : 1
	ctx.destination.channelCount = settings.mono ? 1 : originalChannels
	leftNode.disconnect()
	rightNode.disconnect()
	leftNode.connect(mergeNode, 0, settings.flip ? 1 : 0)
	rightNode.connect(mergeNode, 0, settings.flip ? 0 : 1)
	for (const el of known) route(el)
}

// Media events don't bubble but do pass the window in the capture phase.
// Nothing here runs on DOM changes, so pages without media pay for a few idle listeners.
window.addEventListener('play', onPlay, true)
window.addEventListener('encrypted', e => onEncrypted(e.target), true)

// Media already routed can't play its keys: the background then keeps the tab's next pages off Web Audio
function onEncrypted (el) {
	encrypted.add(el)
	if (!excluded) report(sources.has(el) ? 'keys-late' : 'protected')
}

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

// Pages usually give media its keys before it loads, and the encrypted event misses media in shadow roots
const pageSetMediaKeys = pageMedia.setMediaKeys
exportFunction(function (keys) {
	try {
		if (keys) onEncrypted(this)
	} catch (err) {
		reporter.capture(err, { level: 'warning' })
	}
	return pageSetMediaKeys.call(this, keys)
}, pageMedia, { defineAs: 'setMediaKeys' })

// EME only exists in secure contexts
const pageAccess = window.wrappedJSObject.MediaKeySystemAccess?.prototype
const pageCreateKeys = pageAccess?.createMediaKeys
if (pageAccess) {
	exportFunction(function () {
		keysMade = true
		return pageCreateKeys.call(this)
	}, pageAccess, { defineAs: 'createMediaKeys' })
}

const pageAudio = window.wrappedJSObject.AudioContext.prototype
const pageCapture = pageAudio.createMediaElementSource
exportFunction(function (el) {
	const node = pageCapture.call(this, el)
	try {
		track(el)
		if (excluded) pageOwned.add(el)
		else onPageCapture(el)
	} catch (err) {
		reporter.capture(err, { level: 'warning' })
	}
	return node
}, pageAudio, { defineAs: 'createMediaElementSource' })

// The background registers a call to this for excluded sites' top frames. It runs right after this script and
// before any of the page's, so the page never sees a wrapper. Including the site again before a reload only
// gets the media element.volume, since nothing saw what the page captured meanwhile.
function untouched () {
	excluded = unwrapped = true
	pageMedia.play = pagePlay
	pageMedia.setMediaKeys = pageSetMediaKeys
	if (pageAccess) pageAccess.createMediaKeys = pageCreateKeys
	pageAudio.createMediaElementSource = pageCapture
}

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
