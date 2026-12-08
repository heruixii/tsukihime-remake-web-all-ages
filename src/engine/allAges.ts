/**
 * Strict All-Ages Enforcement Module
 *
 * Unconditionally blocks all R18 H-scenes, H-CGs, and R18 voice ranges across
 * all languages (zh-CN, zh-TW, jp, en-mm), Flowchart thumbnails, and Gallery.
 * Original scenario progression, flags, regard points, and post-scene page
 * indices remain intact so saves and routes never break.
 */

export type PageRange = readonly [startInclusive: number, endExclusive: number]

/**
 * Pure R18 dream scenes — always skip the entire scene in every language.
 */
const PURE_H_SCENES: ReadonlySet<string> = new Set(["s118", "s119", "s120", "s122"])

/**
 * Exact 0-indexed page ranges [start, end) for ZH-CN / ZH-TW voice index & fallback.
 */
export const ALL_AGES_SKIP_RANGES: Readonly<Record<string, readonly PageRange[]>> = {
	s118: [[0, 9999]],
	s119: [[0, 9999]],
	s120: [[0, 9999]],
	s122: [[0, 9999]],
	s121: [[0, 63]],
	s180: [[31, 56]],
	s182: [[3, 25]],
	s193: [[60, 186]],
	s289: [[54, 57]],
	s293: [[22, 24]],
	s294: [[11, 46]],
	s302: [[117, 9999]],
	s504: [[0, 179]],
	s505: [[0, 179]],
	s361: [[22, 24]],
	s374: [[64, 159], [170, 212]],
	s390: [[16, 18]],
	s402: [[15, 29], [350, 392]],
	s404: [[3, 36]],
	s409: [[112, 242]],
	s422: [[5, 17]],
	s425: [[36, 174]],
}

/**
 * Exact 0-indexed page ranges [start, end) for JP scripts (which lack inline `eroskip` directives
 * and have +1/+2 page offsets on s193, s361, s409, s425, s504, s505).
 */
const JP_SKIP_RANGES: Readonly<Record<string, readonly PageRange[]>> = {
	...ALL_AGES_SKIP_RANGES,
	s193: [[60, 187]],
	s293: [[21, 24]],
	s302: [[116, 9999]],
	s361: [[22, 25]],
	s390: [[16, 18]],
	s409: [[112, 244]],
	s422: [[5, 17]],
	s425: [[36, 175]],
	s504: [[0, 180]],
	s505: [[0, 180]],
}

/**
 * Per-scene lead-in / tail-out padding around inline `eroskip N` directives
 * (handles en-mm / zh-CN / zh-TW accurately regardless of language page offset).
 * Tuple: [leadInBeforeEroskip, extraAfterEroskipEnd, forceStartAtZero, forceSkipToEnd]
 */
const EROSKIP_PADDING: Readonly<Record<string, readonly [number, number, boolean, boolean]>> = {
	s121: [0, 0, true, false],   // skip p0..eroskipEnd -> lands right on Day 6 phase transition & morning wake-up
	s180: [1, 0, false, false],  // skip 1 page earlier (explicit lead-in)
	s182: [1, 1, false, false],  // skip 1 page earlier (skirt-tearing lead-in) & 1 page past end (naked aftermath)
	s294: [1, 0, false, false],  // skip 1 page earlier
	s302: [0, 0, false, true],   // skip from shower through end of post-shower R18 dialogue
	s374: [0, 1, false, false],  // skip post-first-H explicit line (p158)
	s402: [1, 1, false, false],  // idx=0 extends +4 to Day 8 phase (p29); idx=1 skips 1-page lead-in & 1-page aftermath
	s404: [3, 0, false, false],  // skip assault lead-in pages before eroskip
	s409: [6, 0, false, false],  // skip undressing lead-in pages before eroskip
	s425: [0, 1, false, false],  // skip off-by-1 final H-CG page (koha_h08)
	s504: [0, 0, true, false],   // skip p0..eroskipEnd -> lands on morning-after monologue
	s505: [0, 0, true, false],
}

export function normalizeAllAgesSceneId(label: string): string {
	const m = label.match(/^s0*(\d+a?)$/)
	return m ? `s${m[1]}` : label
}

/**
 * Compute all-ages skip ranges dynamically from a scene's own pages:
 * - Pure H scenes -> skip entire block [0, pages.length)
 * - Scripts with inline `eroskip N` (zh-CN, zh-TW, en-mm) -> derive exact ranges from their
 *   own `eroskip` positions + EROSKIP_PADDING so shifted translations (e.g. en-mm) never leak
 * - Scripts without inline `eroskip` (jp) -> apply verified JP_SKIP_RANGES
 */
function computeRangesForScene(label: string, pages: readonly (readonly string[])[]): PageRange[] {
	const norm = normalizeAllAgesSceneId(label)
	if (PURE_H_SCENES.has(norm)) {
		return [[0, pages.length]]
	}

	const inlineEros: Array<[number, number]> = []
	for (let pi = 0; pi < pages.length; pi++) {
		const plines = pages[pi]
		for (let li = 0; li < plines.length; li++) {
			const m = plines[li].trim().match(/^eroskip\s+(\d+)/)
			if (m) {
				const n = parseInt(m[1], 10)
				if (Number.isFinite(n) && n > 0) {
					inlineEros.push([pi, n])
				}
			}
		}
	}

	if (inlineEros.length > 0) {
		const [leadIn, tailOut, forceZero, forceEnd] = EROSKIP_PADDING[norm] ?? [0, 0, false, false]
		return inlineEros.map(([pi, n], idx) => {
			const start = forceZero && idx === 0 ? 0 : Math.max(0, pi - leadIn)
			// s374: only apply tailOut to 1st eroskip; s402: extend 1st eroskip (+4) to Day 8 phase
			const extraTail = norm === "s374" && idx > 0 ? 0 : (norm === "s402" && idx === 0 ? 4 : tailOut)
			const end = forceEnd ? pages.length : Math.min(pages.length, pi + n + extraTail)
			return [start, end] as const
		})
	}

	// No inline eroskip (Japanese script, or scenes without eroskip such as s361, s390, s422)
	// Handle en-mm page-count offsets cleanly without needing external language state
	if (norm === "s390" && pages.length >= 23) {
		return [[18, Math.min(20, pages.length)]]
	}
	if (norm === "s361") {
		// zh-CN/zh-TW merge the swallowing line into p23 (p24 is "梦"), while jp/en-mm put it on p24 (p25 is "夢/Dream")
		const p24Joined = (pages[24] ?? []).join("\n")
		const endsAt24 = p24Joined.includes("梦") || p24Joined.includes("夢")
		return [[22, Math.min(endsAt24 ? 24 : 25, pages.length)]]
	}
	const fallbackRanges = JP_SKIP_RANGES[norm]
	if (!fallbackRanges) return []
	return fallbackRanges.map(([a, b]) => [a, Math.min(b, pages.length)] as const)
}

/**
 * If `pageIndex` falls inside an R18 range for `label` in the active language,
 * return the target safe page index to jump to immediately; otherwise return null.
 */
export function resolveAllAgesSkipTarget(
	label: string,
	pageIndex: number,
	pages: readonly (readonly string[])[],
): number | null {
	const ranges = computeRangesForScene(label, pages)
	let target: number | null = null
	for (const [start, end] of ranges) {
		if (pageIndex >= start && pageIndex < end) {
			target = Math.max(target ?? 0, Math.min(end, pages.length))
		}
	}
	return target !== null && target > pageIndex ? target : null
}

/**
 * All 80 R18 H-CG asset identifiers removed from Gallery, runtime rendering, and CDN
 * (78 gallery h:true CGs + 2 variant CGs event/koha_h06a & event/koha_h06b).
 */
export const BLOCKED_H_IMAGES: ReadonlySet<string> = new Set([
	"bg/s17",
	"event/aki_h02",
	"event/aki_h03",
	"event/aki_h04",
	"event/aki_h05",
	"event/aki_h06",
	"event/aki_h07",
	"event/aki_h08",
	"event/aki_h09",
	"event/aki_h10",
	"event/aki_h11",
	"event/aki_h12",
	"event/aki_h13",
	"event/aki_h15",
	"event/ark_h01",
	"event/ark_h02",
	"event/ark_h03",
	"event/ark_h04",
	"event/ark_h06",
	"event/ark_h07",
	"event/ark_h08",
	"event/ark_h09",
	"event/ark_h10",
	"event/ark_h10b",
	"event/ark_h11",
	"event/ark_h12",
	"event/ark_h13",
	"event/cel_h01",
	"event/cel_h02",
	"event/cel_h03a",
	"event/cel_h03b",
	"event/cel_h04a",
	"event/cel_h04b",
	"event/cel_h05a",
	"event/cel_h05b",
	"event/cel_h06a",
	"event/cel_h06b",
	"event/cel_h07a",
	"event/cel_h07b",
	"event/cel_h08a",
	"event/cel_h08b",
	"event/cel_h09a",
	"event/cel_h09b",
	"event/cel_h10",
	"event/cel_h11a",
	"event/cel_h11b",
	"event/his_h01",
	"event/his_h02",
	"event/his_h03",
	"event/his_h04a",
	"event/his_h04b",
	"event/his_h05",
	"event/his_h06",
	"event/his_h06b",
	"event/his_h07",
	"event/his_h08",
	"event/his_h09",
	"event/his_h10",
	"event/his_h11",
	"event/his_h12",
	"event/his_h13",
	"event/his_h14",
	"event/his_h15",
	"event/his_h16",
	"event/koha_e07",
	"event/koha_h01",
	"event/koha_h02",
	"event/koha_h03",
	"event/koha_h04",
	"event/koha_h05",
	"event/koha_h06",
	"event/koha_h06a",
	"event/koha_h06b",
	"event/koha_h07",
	"event/koha_h08",
	"event/koha_h10",
	"event/koha_h10b",
	"event/koha_h11",
	"half-moon/aki02",
	"half-moon/his02",
])

export const SAFE_H_BG_FALLBACKS: Readonly<Record<string, string>> = {
	"event/aki_h13": "bg/bg_45b",
	"event/ark_h02": "bg/bg_29b",
	"event/ark_h03": "bg/bg_31b",
	"event/his_h02": "bg/bg_40c",
	"event/his_h14": "bg/bg_40c",
	"event/koha_e07": "bg/bg_40c",
}

export function isBlockedHImage(img: string): boolean {
	if (!img) return false
	const cleaned = img.replace(/^"+|"+$/g, "").trim()
	return BLOCKED_H_IMAGES.has(cleaned)
}

export function resolveSafeBgFallback(img: string): string {
	const cleaned = img.replace(/^"+|"+$/g, "").trim()
	return SAFE_H_BG_FALLBACKS[cleaned] ?? "#000000"
}

export function isAllAgesBlockedVoicePage(label: string, pageIndex: number): boolean {
	const norm = normalizeAllAgesSceneId(label)
	const ranges = ALL_AGES_SKIP_RANGES[norm]
	if (!ranges) return false
	return ranges.some(([start, end]) => pageIndex >= start && pageIndex < end)
}

export const FLOWCHART_REDACTED_SCENES: ReadonlySet<string> = new Set([
	"s118", "s119", "s120", "s121", "s122",
	"s180", "s182", "s193", "s294",
	"s402", "s404", "s405", "s422", "s425",
	"s504", "s505",
])
