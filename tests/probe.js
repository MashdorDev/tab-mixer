'use strict'

// Test build only: helpers.build_extension lists this after content.js, so it shares content.js's
// scope and can read its graph. Nothing here is audible: both analysers feed a zero gain.
let probeIn, probeOut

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
	}
}

// Input is every captured element before the gain, output is the pan node, after the limiter.
// apply() disconnects the pan node, so the taps are redone on every call.
function probeMeasure (ms) {
	if (!probeIn) {
		probeIn = ctx.createAnalyser()
		probeOut = ctx.createAnalyser()
		probeIn.fftSize = probeOut.fftSize = 2048
		const mute = ctx.createGain()
		mute.gain.value = 0
		probeIn.connect(mute)
		probeOut.connect(mute)
		mute.connect(ctx.destination)
	}
	for (const el of known) {
		const source = sources.get(el)
		if (source) source.connect(probeIn)
	}
	panNode.connect(probeOut)
	const a = new Float32Array(2048)
	const b = new Float32Array(2048)
	let inSum = 0
	let outSum = 0
	let peak = 0
	let n = 0
	return new Promise(resolve => {
		// The analysers hold zeros until a full window went through them
		setTimeout(() => {
			const timer = setInterval(() => {
				probeIn.getFloatTimeDomainData(a)
				probeOut.getFloatTimeDomainData(b)
				for (let i = 0; i < a.length; i++) {
					inSum += a[i] * a[i]
					outSum += b[i] * b[i]
					peak = Math.max(peak, Math.abs(b[i]))
				}
				n += a.length
			}, 50)
			setTimeout(() => {
				clearInterval(timer)
				resolve({ in: Math.sqrt(inSum / n), out: Math.sqrt(outSum / n), peak })
			}, ms)
		}, 150)
	})
}

browser.runtime.onMessage.addListener(msg => {
	if (msg.type === 'probe') return Promise.resolve(probeState())
	if (msg.type === 'probe-measure') return Promise.resolve(ctx ? probeMeasure(msg.ms) : null)
})
