'use strict'

// Test build only: helpers.build_extension lists this after content.js, so it shares content.js's
// scope and can read its graph. Nothing here is audible: both analysers feed a zero gain.
let probeIn, probeOut, probeLeft, probeRight
// Input RMS below this is silence; the test tone's is 0.18
const PROBE_SILENCE = 0.01
// Seconds of signal skipped before measuring: one analyser window (46 ms), then the limiter, which starts
// clamped and takes about 100 ms of signal to let a boost through
const PROBE_SETTLE = 0.25
// How much longer than the measurement itself it may wait for signal, in ms
const PROBE_WAIT = 1500

function probeState () {
	const els = [...known]
	return {
		ctx: ctx && ctx.state,
		gain: gainNode ? gainNode.gain.value : null,
		settings,
		known: known.size,
		routed: els.filter(el => sources.has(el)).length,
		volumes: els.map(el => el.volume),
		reported: [...reported],
		// The page's own functions now, and when its first script ran
		untouched: pageMedia.play === pagePlay && pageMedia.setMediaKeys === pageSetMediaKeys &&
			pageAudio.createMediaElementSource === pageCapture && window.wrappedJSObject.earlyPlay === pagePlay,
	}
}

// Input is every captured element before the gain, output is the merger, the last node before the destination.
// The output analyser downmixes to mono; left and right peaks come from their own analysers.
// Elements captured after the first call are connected on the next one.
function probeMeasure (ms) {
	if (!probeIn) {
		probeIn = ctx.createAnalyser()
		probeOut = ctx.createAnalyser()
		probeLeft = ctx.createAnalyser()
		probeRight = ctx.createAnalyser()
		const split = ctx.createChannelSplitter(2)
		const mute = ctx.createGain()
		mute.gain.value = 0
		for (const node of [probeIn, probeOut, probeLeft, probeRight]) {
			node.fftSize = 2048
			node.connect(mute)
		}
		mergeNode.connect(probeOut)
		mergeNode.connect(split)
		split.connect(probeLeft, 0)
		split.connect(probeRight, 1)
		mute.connect(ctx.destination)
	}
	for (const el of known) {
		const source = sources.get(el)
		if (source) source.connect(probeIn)
	}
	const a = new Float32Array(2048)
	const b = new Float32Array(2048)
	const l = new Float32Array(2048)
	const r = new Float32Array(2048)
	let inSum = 0
	let outSum = 0
	let peak = 0
	let left = 0
	let right = 0
	let n = 0
	// Audio time of the first signal on the input. Pauses after it count, as they would for a listener.
	let since = null
	return new Promise(resolve => {
		const timer = setInterval(() => {
			probeIn.getFloatTimeDomainData(a)
			if (since === null) {
				let level = 0
				for (const x of a) level += x * x
				// A freshly connected analyser, or media that hasn't started yet, reads zeros
				if (Math.sqrt(level / a.length) < PROBE_SILENCE) return
				since = ctx.currentTime
			}
			if (ctx.currentTime - since < PROBE_SETTLE) return
			probeOut.getFloatTimeDomainData(b)
			probeLeft.getFloatTimeDomainData(l)
			probeRight.getFloatTimeDomainData(r)
			for (let i = 0; i < a.length; i++) {
				inSum += a[i] * a[i]
				outSum += b[i] * b[i]
				peak = Math.max(peak, Math.abs(b[i]))
				left = Math.max(left, Math.abs(l[i]))
				right = Math.max(right, Math.abs(r[i]))
			}
			n += a.length
			if (n >= ms / 50 * a.length) {
				clearInterval(timer)
				resolve({ in: Math.sqrt(inSum / n), out: Math.sqrt(outSum / n), peak, left, right })
			}
		}, 50)
		// No signal settled in time: null, and the caller asks again
		setTimeout(() => {
			clearInterval(timer)
			resolve(null)
		}, ms + PROBE_WAIT)
	})
}

browser.runtime.onMessage.addListener(msg => {
	if (msg.type === 'probe') return Promise.resolve(probeState())
	if (msg.type === 'probe-measure') return Promise.resolve(ctx ? probeMeasure(msg.ms) : null)
})
