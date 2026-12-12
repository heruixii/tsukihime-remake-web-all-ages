import { objectMatch, splitFirst } from "@tsukiweb/common/utils/utils";
import { settings } from "../../../engine/settings";
import { assets, imageSrc, wordImage } from "translation/assets";
import { BG_POSITIONS, Graphics, GraphicsTransition, Quake, Rocket, SPRITES_POSITIONS } from "@tsukiweb/common/graphics";
import { ScriptPlayer } from "engine/ScriptPlayer";
import Timer from "@tsukiweb/common/utils/timer";
import cg from "features/gallery/utils/gallery";
import { displayMode } from "app/utils/display";
import { isImage } from "@tsukiweb/common/utils/images";
import { getGameVariable } from "engine/variables";
import { NumVarName } from "@tsukiweb/common/script/types";
import { subscribeRemake } from "remake/remakeStore";
import { isLocalMediaBase } from "remake/mediaBase";


/**
 * Move background up or down
 */
export function moveBg(direction: "up"|"down") {
	let index = BG_POSITIONS.indexOf(displayMode.bgAlignment)
	if (direction == "down" && index < 2) index++
	else if(direction == "up" && index > 0) index--

	displayMode.bgAlignment = BG_POSITIONS[index]
}

function extractImage(image: string) {
	let text;
	[image, text] = splitFirst(image, '$')
	if (image.startsWith('"') && image.endsWith('"')) {
		image = image.substring(1, image.length-1)
		const [dir, name] = image.split('/')
		
		// Save to gallery if it's a new image
		if (cg.isInGallery(image) && !cg.isUnlocked(image)) {
			settings.eventImages.push(image)
		}

		if (dir == "word") {
			if (text)
				throw Error(`Cannot cumulate word image and text (${image}, ${text})`);
			[image, text] = splitFirst(wordImage(image), '$')
		}
	} else if (!image.startsWith('#')) { // not image nor color
		throw Error(`cannot extract image from "${image}"`)
	}
	return text ? `${image}$${text}` : image
}

const isMobileGraphicsDevice =
	typeof navigator !== "undefined" &&
	(/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || "") ||
		(navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1))

// Keep decoded HTMLImageElements pinned in a bounded RAM LRU so fast-clicking across BGs/sprites
// never re-downloads or re-decodes WebPs. Use tighter caps on iOS/Android to stay well below
// mobile browser Jetsam memory ceilings (~150MB vs ~850MB desktop) and prevent decode thrashing.
const DECODED_IMG_LRU_LIMIT = isMobileGraphicsDevice ? 22 : 120
const decodedImgLru = new Map<string, HTMLImageElement>()
const activeImgLoads = new Map<string, Promise<string>>()
const pendingImgLoads = new Map<string, Promise<string>>()
const recentGraphicIds: string[] = []
const MAX_CONCURRENT_BG_PRELOAD = isMobileGraphicsDevice ? 2 : 5
let activeBgPreloads = 0
const bgPreloadQueue: Array<() => void> = []

function touchDecodedImg(url: string, img: HTMLImageElement) {
	if (decodedImgLru.has(url)) decodedImgLru.delete(url)
	decodedImgLru.set(url, img)
	if (decodedImgLru.size > DECODED_IMG_LRU_LIMIT) {
		const oldest = decodedImgLru.keys().next().value
		if (oldest) decodedImgLru.delete(oldest)
	}
}

function loadAndDecodeImage(url: string, highPriority = false): Promise<string> {
	const cached = decodedImgLru.get(url)
	if (cached && cached.complete && cached.naturalWidth > 0) {
		touchDecodedImg(url, cached)
		return Promise.resolve(url)
	}
	// If this URL is ALREADY actively downloading/decoding, reuse it even for highPriority!
	const active = activeImgLoads.get(url)
	if (active) return active
	const queued = pendingImgLoads.get(url)
	if (queued && !highPriority) return queued

	const attemptLoad = (srcUrl: string, timeoutMs: number) =>
		new Promise<HTMLImageElement>((resolve, reject) => {
			const img = new Image()
			img.decoding = "async"
			if (highPriority && "fetchPriority" in img) {
				try {
					;(img as HTMLImageElement & { fetchPriority?: string }).fetchPriority = "high"
				} catch {
					// ignore
				}
			}
			let settled = false
			const timer = setTimeout(() => {
				if (settled) return
				settled = true
				img.onload = null
				img.onerror = null
				// Abort the underlying HTTP request immediately so timed-out preloads never
				// leak zombie sockets in the browser's 6-connection HTTP/1.1 pool!
				try { img.src = "" } catch { /* ignore */ }
				reject(new Error(`Image preload timed out: ${srcUrl}`))
			}, timeoutMs)
			const succeed = () => {
				if (settled) return
				settled = true
				clearTimeout(timer)
				if (img.naturalWidth > 0) {
					resolve(img)
				} else {
					reject(new Error(`Empty image loaded: ${srcUrl}`))
				}
			}
			const fail = () => {
				if (settled) return
				settled = true
				clearTimeout(timer)
				reject(new Error(`Image preload failed: ${srcUrl}`))
			}
			img.onload = () => {
				if (typeof img.decode === "function") {
					img.decode().then(succeed, succeed)
				} else {
					succeed()
				}
			}
			img.onerror = fail
			img.src = srcUrl
		})

	const startLoad = async (): Promise<string> => {
		const attemptTimeoutMs = isLocalMediaBase() ? 7000 : 12000
		let img: HTMLImageElement
		try {
			img = await attemptLoad(url, attemptTimeoutMs)
		} catch {
			// Single retry with cache-bust parameter so transient packet drops recover cleanly
			const retryUrl = `${url}${url.includes("?") ? "&" : "?"}_r=1`
			await new Promise((r) => setTimeout(r, 450))
			img = await attemptLoad(retryUrl, attemptTimeoutMs)
		}
		touchDecodedImg(url, img)
		return url
	}

	let promise: Promise<string>
	if (highPriority || activeBgPreloads < MAX_CONCURRENT_BG_PRELOAD) {
		if (!highPriority) activeBgPreloads++
		promise = startLoad().finally(() => {
			if (activeImgLoads.get(url) === promise) {
				activeImgLoads.delete(url)
			}
			if (pendingImgLoads.get(url) === promise) {
				pendingImgLoads.delete(url)
			}
			if (!highPriority) {
				activeBgPreloads = Math.max(0, activeBgPreloads - 1)
				const next = bgPreloadQueue.shift()
				if (next) next()
			}
		})
		activeImgLoads.set(url, promise)
	} else {
		promise = new Promise<string>((resolve, reject) => {
			bgPreloadQueue.push(() => {
				// If already promoted by highPriority or decoded while waiting in queue, skip duplicate fetch!
				const alreadyCached = decodedImgLru.get(url)
				if (alreadyCached && alreadyCached.complete && alreadyCached.naturalWidth > 0) {
					if (pendingImgLoads.get(url) === promise) pendingImgLoads.delete(url)
					resolve(url)
					const next = bgPreloadQueue.shift()
					if (next) next()
					return
				}
				const alreadyActive = activeImgLoads.get(url)
				if (alreadyActive) {
					alreadyActive.then(resolve, reject)
					const next = bgPreloadQueue.shift()
					if (next) next()
					return
				}
				activeBgPreloads++
				const runP = startLoad().finally(() => {
					if (activeImgLoads.get(url) === runP) {
						activeImgLoads.delete(url)
					}
					if (pendingImgLoads.get(url) === promise) {
						pendingImgLoads.delete(url)
					}
					activeBgPreloads = Math.max(0, activeBgPreloads - 1)
					const next = bgPreloadQueue.shift()
					if (next) next()
				})
				activeImgLoads.set(url, runP)
				runP.then(resolve, reject)
			})
		})
	}
	pendingImgLoads.set(url, promise)
	return promise
}

export async function preloadGraphic(image: string, highPriority = false) {
	let src = splitFirst(image, '$')[0]
	if (!src || !isImage(src))
		return
	if (src.startsWith('"'))
		src = src.replaceAll('"', '')
	if (src.startsWith('#'))
		return
	const url = imageSrc(src)
	if (!url || url.startsWith('#'))
		return
	if (highPriority) {
		return loadAndDecodeImage(url, true).catch(() => {})
	}
	return assets.get("graph", src).catch(() => {})
}

function recordGraphicId(id: string) {
	if (!recentGraphicIds.includes(id)) {
		recentGraphicIds.push(id)
		if (recentGraphicIds.length > 48) recentGraphicIds.shift()
	}
}

assets.setProvider('graph', (id: string)=> {
	if (id.startsWith('"') && id.endsWith('"'))
		id = id.substring(1, id.length - 1)
	const match = id.match(/^(word|bg|tachi|event)\/(.*)/)
	if (match) {
		if (match[1] == 'word')
			return null
		recordGraphicId(id)
		const url = imageSrc(id)
		if (!url || url.startsWith('#'))
			return null
		return {
			url: url,
			value: loadAndDecodeImage(url, false)
		}
	}
	return undefined
})

subscribeRemake(() => {
	assets.clear()
	if (isMobileGraphicsDevice) {
		// Release old-mode decoded bitmaps immediately on visual mode switch to prevent mobile RAM spikes
		decodedImgLru.clear()
	}
	// Re-warm active scene remake assets immediately after manifest loads or visual mode toggles
	for (const id of recentGraphicIds.slice(isMobileGraphicsDevice ? -8 : -24)) {
		try {
			assets.load("graph", id)
		} catch {
			// ignore
		}
	}
})

//##############################################################################
//#region                       COMMAND HANDLERS
//##############################################################################

export function processImageCmd(
						 setTransition: (t: GraphicsTransition|undefined)=>void,
						 arg: string, cmd: string, script: ScriptPlayer,
						 onFinish: VoidFunction) {
	let pos = 'bg', image = '', effect = '',
		time: string|number = '', rest: string[] = []
	switch (cmd) {
		case 'bg' : [image, effect, time, ...rest] = arg.split(/,(?!.*`)/); break; // ignore commas inside image
		case 'ld' : [pos, image, effect, time] = arg.split(','); break;
		case 'cl' : [pos, effect, time] = arg.split(','); break;
		default : throw Error(`unknown image command ${cmd} ${arg}`)
	}
	if (time && time.startsWith('%'))
		time = getGameVariable(script, time as NumVarName)
	let alignment: Graphics['bgAlign'] = undefined;
	if (rest.length > 0 && BG_POSITIONS.some(x=>rest.includes(x))) {
		alignment = rest.find(x=>BG_POSITIONS.includes(x as typeof BG_POSITIONS[number])) as Graphics['bgAlign']
		displayMode.bgMoveTime = +time || 0
	}
	if (image)
		image = extractImage(image)
	const duration = +time || 0
	const change = (pos == 'a' ) ? { l: "", c: "", r: "" }
			 : (pos == 'bg') ? { bg: image, bgAlign: alignment }
			 : { [pos]: image }
	const to = (cmd == 'bg') ? { l: "", c: "", r: "", ...change } : change
	let finished = false
	let safetyTimer: ReturnType<typeof setTimeout> | undefined

	const _onFinish = ()=> {
		if (finished)
			return
		finished = true
		if (safetyTimer !== undefined) {
			clearTimeout(safetyTimer)
			safetyTimer = undefined
		}
		if (!objectMatch(script.graphics, to)) {
			if (pos == 'bg') {
				if (alignment) {
					displayMode.bgAlignment = alignment
					displayMode.bgMoveTime = 0
				} else if (script.graphics.bgAlign) {
					displayMode.bgAlignment = "center"
				}
			}
			script.graphics = to
			setTransition(undefined)
		}
		onFinish()
	}

	// get image
	if (!objectMatch(script.graphics, to)) {
		if (duration <= 0) {
			_onFinish()
			return
		}
		let timer: Timer|undefined
		const startTransition = () => {
			if (finished)
				return
			setTransition({
				to: to,
				effect,
				duration,
				onFinish: _onFinish
			})
			if (to.bgAlign && to.bg == script.graphics.bg) {
				// Alignment transitions don't automatically call 'onFinish'.
				// Simulate with timer as a workaround.
				timer = new Timer(duration, _onFinish, false)
				timer.start()
			} else {
				// Safety fallback: prevent permanent stall if CSS onAnimationEnd is skipped (e.g. backgrounded tab)
				safetyTimer = setTimeout(_onFinish, duration + 400)
			}
		}
		if (script.fastForwarding) {
			void preloadGraphic(image, true)
			startTransition()
		} else {
			const preload = preloadGraphic(image, true)
			if (preload) {
				// Cap wait at 180ms so rapid clicking never stalls on slow CDN round-trips
				const cap = new Promise<void>((res) => setTimeout(res, 180))
				void Promise.race([preload, cap]).finally(startTransition)
			} else {
				startTransition()
			}
		}
		return { next: () => timer ? timer.skip() : _onFinish() }
	} else {
		setTransition(undefined)
	}
}


export function processQuake(
	setQuake: (quake: Quake|undefined)=>void,
	arg: string, cmd: string, _script: ScriptPlayer,
	onFinish: VoidFunction) {
	const [ampl, duration] = arg.split(',').map(x=>parseInt(x))
	let finished = false
	let safetyTimer: ReturnType<typeof setTimeout> | undefined
	const _onFinish = ()=> {
		if (finished) return
		finished = true
		if (safetyTimer !== undefined) {
			clearTimeout(safetyTimer)
			safetyTimer = undefined
		}
		setQuake(undefined)
		onFinish()
	}
	if (Number.isFinite(duration) && duration > 0) {
		safetyTimer = setTimeout(_onFinish, duration + 400)
	}
	switch(cmd) {
		case 'quakex' :
			setQuake({duration, x: ampl, y: 0, onFinish: _onFinish})
			break
		case 'quakey' :
			setQuake({duration, x: 0, y: ampl, onFinish: _onFinish})
			break
		case 'quakexy' :
			setQuake({duration, x: ampl, y: ampl, onFinish: _onFinish})
			break
		default : throw Error(`Unknown quake command ${cmd} ${arg}`)
	}
	return { next: _onFinish }
}

export function processRocket(
	setRocket: (rocket: Rocket | undefined) => void,
	arg: string,
	_cmd: string,
	script: ScriptPlayer,
	onFinish: VoidFunction
) {
	const params = Object.fromEntries(arg.split(' ').map(part => part.split('=')))
	const layer = params.layer as Rocket['layer']

	if (!SPRITES_POSITIONS.includes(layer)) {
		console.error(`Invalid layer for @rocket: ${layer}`)
		return
	}
	const wait = params.wait != "false"
	const time = parseInt(params.time || '0')
	let finished = false
	let safetyTimer: ReturnType<typeof setTimeout> | undefined
	const finish = () => {
		if (finished || !wait)
			return
		finished = true
		if (safetyTimer !== undefined) {
			clearTimeout(safetyTimer)
			safetyTimer = undefined
		}
		onFinish()
	}
	if (wait && Number.isFinite(time) && time > 0) {
		safetyTimer = setTimeout(finish, time + 400)
	}

	setRocket({
		layer,
		image: script.graphics[layer],
		my: parseFloat(params.my || '0'),
		magnify: parseFloat(params.magnify || '1'),
		time,
		opacity: parseInt(params.opacity || '255'),
		onAnimationEnd: finish,
	})
	if (wait)
		return { next: finish }
}

export function processMonocro(color: string, _: string, script: ScriptPlayer) {
	if (color == "off")
		color = ""
	script.graphics.monochrome = color
}