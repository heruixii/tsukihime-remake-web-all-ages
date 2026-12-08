import { type CSSProperties, useSyncExternalStore } from "react"
import { mediaUrl } from "./mediaBase"
import bundledRemakeIndex from "./remake_index.json"
import bundledAnchors from "./anchors_16x9.json"

export type VisualMode = "remake" | "original"

export interface AnchorProfile {
	character_key: string
	display_name?: string
	scale: number
	offset_x_pct: number
	offset_y_pct: number
	eye_line_pct: number
	max_height_pct: number
}

export interface RemakeStateSnapshot {
	visualMode: VisualMode
	remakeManifest: Record<string, string>
	anchors: Record<string, AnchorProfile>
	defaultAnchor: AnchorProfile
	manifestLoaded: boolean
	anchorsLoaded: boolean
	toggleTick: number
}

const STORAGE_KEY = "tsuki_remake_visual_mode"

export const DEFAULT_ANCHOR: AnchorProfile = {
	character_key: "default",
	scale: 1.0,
	offset_x_pct: 0.0,
	offset_y_pct: 0.0,
	eye_line_pct: 0.34,
	max_height_pct: 0.92,
}

export const DEFAULT_ANCHOR_PROFILES: Record<string, AnchorProfile> = {
	ark: {
		character_key: "ark",
		display_name: "爱尔奎特·布伦史塔德 (Arcueid Brunestud)",
		scale: 1.0,
		offset_x_pct: 0.0,
		offset_y_pct: 0.0,
		eye_line_pct: 0.34,
		max_height_pct: 0.92,
	},
	cel: {
		character_key: "cel",
		display_name: "希耶尔 (Ciel)",
		scale: 1.0,
		offset_x_pct: 0.0,
		offset_y_pct: 0.0,
		eye_line_pct: 0.34,
		max_height_pct: 0.92,
	},
	aki: {
		character_key: "aki",
		display_name: "远野秋叶 (Akiha Tohno)",
		scale: 0.96,
		offset_x_pct: 0.0,
		offset_y_pct: 0.0,
		eye_line_pct: 0.35,
		max_height_pct: 0.89,
	},
	his: {
		character_key: "his",
		display_name: "翡翠 (Hisui)",
		scale: 0.95,
		offset_x_pct: 0.0,
		offset_y_pct: 0.0,
		eye_line_pct: 0.35,
		max_height_pct: 0.88,
	},
	koh: {
		character_key: "koh",
		display_name: "琥珀 (Kohaku)",
		scale: 0.95,
		offset_x_pct: 0.0,
		offset_y_pct: 0.0,
		eye_line_pct: 0.35,
		max_height_pct: 0.88,
	},
	shiki: {
		character_key: "shiki",
		display_name: "远野志贵 (Shiki Tohno)",
		scale: 1.01,
		offset_x_pct: 0.0,
		offset_y_pct: 0.0,
		eye_line_pct: 0.33,
		max_height_pct: 0.93,
	},
	nero: {
		character_key: "nero",
		display_name: "尼禄·卡奥斯 (Nrvnqsr Chaos)",
		scale: 1.06,
		offset_x_pct: 0.0,
		offset_y_pct: 0.0,
		eye_line_pct: 0.30,
		max_height_pct: 0.96,
	},
	satsuki: {
		character_key: "satsuki",
		display_name: "弓冢五月 (Satsuki Yumizuka)",
		scale: 0.96,
		offset_x_pct: 0.0,
		offset_y_pct: 0.0,
		eye_line_pct: 0.35,
		max_height_pct: 0.89,
	},
	arihiko: {
		character_key: "arihiko",
		display_name: "乾有彦 (Arihiko Inui)",
		scale: 1.01,
		offset_x_pct: 0.0,
		offset_y_pct: 0.0,
		eye_line_pct: 0.33,
		max_height_pct: 0.93,
	},
	roa: {
		character_key: "roa",
		display_name: "米海尔·罗亚·巴尔丹姆杨 (Michael Roa Valdamjong)",
		scale: 1.04,
		offset_x_pct: 0.0,
		offset_y_pct: 0.0,
		eye_line_pct: 0.31,
		max_height_pct: 0.95,
	},
	siki: {
		character_key: "siki",
		display_name: "远野四季（幼年）(Young Siki)",
		scale: 0.85,
		offset_x_pct: 0.0,
		offset_y_pct: 0.0,
		eye_line_pct: 0.39,
		max_height_pct: 0.80,
	},
	man: {
		character_key: "man",
		display_name: "尸鬼男 (Dead Apostle Man)",
		scale: 1.02,
		offset_x_pct: 0.0,
		offset_y_pct: 0.0,
		eye_line_pct: 0.32,
		max_height_pct: 0.94,
	},
	kemo: {
		character_key: "kemo",
		display_name: "黑之兽 (Black Beast)",
		scale: 0.88,
		offset_x_pct: 0.0,
		offset_y_pct: 0.0,
		eye_line_pct: 0.45,
		max_height_pct: 0.78,
	},
	osiete: {
		character_key: "osiete",
		display_name: "教えて!! 知得留先生 (Teach Me Ciel-Sensei)",
		scale: 1.0,
		offset_x_pct: 0.0,
		offset_y_pct: 0.0,
		eye_line_pct: 0.50,
		max_height_pct: 1.0,
	},
	hal: {
		character_key: "hal",
		display_name: "远野四季 (SHIKI Tohno)",
		scale: 1.02,
		offset_x_pct: 0.0,
		offset_y_pct: 0.0,
		eye_line_pct: 0.32,
		max_height_pct: 0.94,
	},
}

const CHARACTER_PREFIX_ALIASES: Record<string, string> = {
	ark: "ark",
	arc: "ark",
	arcueid: "ark",
	cel: "cel",
	ciel: "cel",
	aki: "aki",
	akiha: "aki",
	his: "his",
	hisui: "his",
	koh: "koh",
	koha: "koh",
	kohaku: "koh",
	shiki: "shiki",
	siki: "siki",
	hal: "hal",
	nero: "nero",
	nrvnqsr: "nero",
	stk: "satsuki",
	satsuki: "satsuki",
	ari: "arihiko",
	arihiko: "arihiko",
	roa: "roa",
	man: "man",
	kemo: "kemo",
	osiete: "osiete",
}

function readStoredVisualMode(): VisualMode {
	try {
		if (typeof localStorage !== "undefined") {
			const stored = localStorage.getItem(STORAGE_KEY)
			if (stored === "original" || stored === "remake") {
				return stored
			}
		}
	} catch {
		// ignore storage access errors
	}
	return "remake"
}

function writeStoredVisualMode(mode: VisualMode): void {
	try {
		if (typeof localStorage !== "undefined") {
			localStorage.setItem(STORAGE_KEY, mode)
		}
	} catch {
		// ignore storage access errors
	}
}

function syncBodyClass(mode: VisualMode): void {
	if (typeof document !== "undefined" && document.body) {
		document.body.classList.toggle("remake-mode", mode === "remake")
	}
}

const initialMode = readStoredVisualMode()
const initialManifest = parseManifestJson(bundledRemakeIndex)
const initialAnchors = parseAnchorsJson(bundledAnchors)

let state: RemakeStateSnapshot = {
	visualMode: initialMode,
	remakeManifest: initialManifest,
	anchors: initialAnchors.anchors,
	defaultAnchor: initialAnchors.defaultAnchor,
	manifestLoaded: true,
	anchorsLoaded: true,
	toggleTick: 0,
}

const listeners = new Set<() => void>()

function emitChange(): void {
	syncBodyClass(state.visualMode)
	for (const listener of listeners) {
		listener()
	}
}

syncBodyClass(initialMode)

if (typeof window !== "undefined") {
	window.addEventListener("tsuki:remaster-prefs-restored", () => {
		const next = readStoredVisualMode()
		if (state.visualMode !== next) {
			state = { ...state, visualMode: next }
			emitChange()
		}
	})
}

export function normalizeLogicalId(raw: string): string {
	let id = raw.trim()
	if (id.startsWith('"') && id.endsWith('"')) {
		id = id.slice(1, -1)
	}
	const dollarIdx = id.indexOf("$")
	if (dollarIdx >= 0) {
		id = id.slice(0, dollarIdx)
	}
	return id.replace(/\\/g, "/").replace(/^\.?\//, "")
}

function stripImageExtension(id: string): string {
	return id.replace(/\.(png|webp|avif|jpe?g)$/i, "")
}

function lookupManifestPath(logicalId: string): string | undefined {
	const manifest = state.remakeManifest
	const normalized = normalizeLogicalId(logicalId)
	if (!normalized || normalized.startsWith("#")) return undefined

	if (Object.hasOwn(manifest, normalized)) return manifest[normalized]
	const lower = normalized.toLowerCase()
	if (Object.hasOwn(manifest, lower)) return manifest[lower]
	const noExt = stripImageExtension(normalized)
	if (Object.hasOwn(manifest, noExt)) return manifest[noExt]
	const noExtLower = noExt.toLowerCase()
	if (Object.hasOwn(manifest, noExtLower)) return manifest[noExtLower]

	return undefined
}

export function getVisualMode(): VisualMode {
	return state.visualMode
}

export function getRemakeSnapshot(): RemakeStateSnapshot {
	return state
}

export function setVisualMode(mode: VisualMode, recordToggle = false): void {
	if (state.visualMode === mode && !recordToggle) return
	writeStoredVisualMode(mode)
	state = {
		...state,
		visualMode: mode,
		toggleTick: recordToggle ? state.toggleTick + 1 : state.toggleTick,
	}
	emitChange()
}

export function toggleVisualMode(): VisualMode {
	const next: VisualMode = state.visualMode === "remake" ? "original" : "remake"
	setVisualMode(next, true)
	return next
}

export function subscribeRemake(listener: () => void): () => void {
	listeners.add(listener)
	return () => {
		listeners.delete(listener)
	}
}

export function useRemakeMode(): VisualMode {
	return useSyncExternalStore(subscribeRemake, getVisualMode)
}

export function useRemakeState(): RemakeStateSnapshot {
	return useSyncExternalStore(subscribeRemake, getRemakeSnapshot)
}

const V18_UPDATED_ASSETS = new Set([
	"event/cel_e04.webp",
	"event_thumb/cel_e04.webp",
	"tachi/ark_t01b.webp",
	"tachi_thumb/ark_t01b.webp",
	"tachi/aki_t01a.webp",
	"tachi/aki_t02.webp",
	"tachi/aki_t04a.webp",
	"tachi/aki_t12a.webp",
	"tachi/aki_t21.webp",
	"tachi_thumb/aki_t01a.webp",
	"tachi_thumb/aki_t02.webp",
	"tachi_thumb/aki_t04a.webp",
	"tachi_thumb/aki_t12a.webp",
	"tachi_thumb/aki_t21.webp",
	"tachi/koha_t02b.webp",
	"tachi/koha_t03b.webp",
	"tachi/koha_t04b.webp",
	"tachi/koha_t05b.webp",
	"tachi/koha_t08.webp",
	"tachi/koha_t09b.webp",
	"tachi/koha_t10.webp",
	"tachi/koha_t11.webp",
	"tachi/koha_t12.webp",
	"tachi/koha_t13.webp",
	"tachi/koha_t14.webp",
	"tachi/koha_t15.webp",
	"tachi/koha_t16.webp",
	"tachi/koha_t19.webp",
	"tachi_thumb/koha_t02b.webp",
	"tachi_thumb/koha_t03b.webp",
	"tachi_thumb/koha_t04b.webp",
	"tachi_thumb/koha_t05b.webp",
	"tachi_thumb/koha_t08.webp",
	"tachi_thumb/koha_t09b.webp",
	"tachi_thumb/koha_t10.webp",
	"tachi_thumb/koha_t11.webp",
	"tachi_thumb/koha_t12.webp",
	"tachi_thumb/koha_t13.webp",
	"tachi_thumb/koha_t14.webp",
	"tachi_thumb/koha_t15.webp",
	"tachi_thumb/koha_t16.webp",
	"tachi_thumb/koha_t19.webp",
])

const V19_UPDATED_ASSETS = new Set([
	"event/ark_e01.webp",
	"event_thumb/ark_e01.webp",
])

export function resolveRemakeImageUrl(
	logicalId: string,
	originalUrl: string,
	res: string = "src",
): { url: string; isRemakeAsset: boolean } {
	if (state.visualMode !== "remake") {
		return { url: originalUrl, isRemakeAsset: false }
	}
	const mapped = lookupManifestPath(logicalId)
	if (!mapped) {
		return { url: originalUrl, isRemakeAsset: false }
	}
	let rel = mapped.replace(/\\/g, "/").replace(/^\.?\//, "")
	if (res === "thumb") {
		if (rel.startsWith("event/")) {
			rel = `event_thumb/${rel.slice("event/".length)}`
		} else if (rel.startsWith("bg/")) {
			rel = `bg_thumb/${rel.slice("bg/".length)}`
		} else if (rel.startsWith("tachi/")) {
			rel = `tachi_thumb/${rel.slice("tachi/".length)}`
		}
	}
	const suffix = V19_UPDATED_ASSETS.has(rel)
		? "?v=v19"
		: V18_UPDATED_ASSETS.has(rel)
			? "?v=v18"
			: ""
	return {
		url: mediaUrl(`/remake-assets/${rel}${suffix}`),
		isRemakeAsset: true,
	}
}

export function isRemakeImage(logicalId: string): boolean {
	return state.visualMode === "remake" && Boolean(lookupManifestPath(logicalId))
}

export function extractCharacterPrefix(logicalId: string): string | null {
	const normalized = normalizeLogicalId(logicalId).toLowerCase()
	if (!normalized.startsWith("tachi/")) return null
	const basename = normalized.slice("tachi/".length)
	const rawPrefix = basename.split("_")[0] ?? ""
	if (!rawPrefix) return null
	return CHARACTER_PREFIX_ALIASES[rawPrefix] ?? rawPrefix
}

export function getAnchorProfile(logicalId: string): AnchorProfile | null {
	const charKey = extractCharacterPrefix(logicalId)
	if (!charKey) return null
	return state.anchors[charKey] ?? state.defaultAnchor
}

export function getSpriteAnchorStyle(logicalId: string): CSSProperties | undefined {
	if (!isRemakeImage(logicalId)) return undefined
	const profile = getAnchorProfile(logicalId) ?? state.defaultAnchor
	return {
		"--remake-scale": String(profile.scale),
		"--remake-offset-x": `${(profile.offset_x_pct * 100).toFixed(2)}%`,
		"--remake-offset-y": `${(profile.offset_y_pct * 100).toFixed(2)}%`,
		"--remake-max-h": `${(profile.max_height_pct * 100).toFixed(2)}%`,
	} as CSSProperties
}

function parseManifestJson(raw: unknown): Record<string, string> {
	if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {}
	const obj = raw as Record<string, unknown>
	const candidate =
		(obj.entries && typeof obj.entries === "object" && !Array.isArray(obj.entries) ? obj.entries :
		obj.assets && typeof obj.assets === "object" && !Array.isArray(obj.assets) ? obj.assets :
		obj.manifest && typeof obj.manifest === "object" && !Array.isArray(obj.manifest) ? obj.manifest :
		obj.files && typeof obj.files === "object" && !Array.isArray(obj.files) ? obj.files :
		obj) as Record<string, unknown>

	const manifest: Record<string, string> = {}
	for (const [key, value] of Object.entries(candidate)) {
		if (typeof value === "string" && value.trim().length > 0) {
			manifest[normalizeLogicalId(key)] = value.trim()
		}
	}
	return manifest
}

function parseAnchorsJson(raw: unknown): {
	defaultAnchor: AnchorProfile
	anchors: Record<string, AnchorProfile>
} {
	if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
		return {
			defaultAnchor: { ...DEFAULT_ANCHOR },
			anchors: { ...DEFAULT_ANCHOR_PROFILES },
		}
	}
	const obj = raw as Record<string, unknown>
	const rawDefaults = (obj.defaults && typeof obj.defaults === "object" ? obj.defaults : {}) as Partial<AnchorProfile>
	const defaultAnchor: AnchorProfile = {
		...DEFAULT_ANCHOR,
		...rawDefaults,
		character_key: "default",
	}

	const anchors: Record<string, AnchorProfile> = { ...DEFAULT_ANCHOR_PROFILES }
	if (obj.profiles && typeof obj.profiles === "object" && !Array.isArray(obj.profiles)) {
		for (const [key, val] of Object.entries(obj.profiles as Record<string, unknown>)) {
			if (val && typeof val === "object" && !Array.isArray(val)) {
				const profile = val as Partial<AnchorProfile>
				const normalizedKey = key.toLowerCase()
				anchors[normalizedKey] = {
					...defaultAnchor,
					...profile,
					character_key: profile.character_key ?? normalizedKey,
				}
			}
		}
	}
	return { defaultAnchor, anchors }
}

let initialized = false

export function initRemakeAssets(): void {
	if (initialized || typeof window === "undefined") {
		return
	}
	initialized = true

	// Re-sync body class once DOM is ready if module evaluated early
	if (document.readyState === "loading") {
		document.addEventListener("DOMContentLoaded", () => syncBodyClass(state.visualMode), { once: true })
	}
}

initRemakeAssets()
