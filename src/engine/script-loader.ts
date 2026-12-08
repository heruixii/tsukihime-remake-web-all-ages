import { LabelName } from "../app/utils/types";
import { APP_VERSION } from "../app/utils/constants";
import { waitLanguageLoad } from "../translation/lang"
import { credits, scenesDir } from "translation/assets";
import { ASSETS_PATH } from "@tsukiweb/common/constants";
import { isScene } from "./utils";

const SCENE_CACHE_LIMIT = 16
const sceneLinesCache = new Map<string, Promise<string[]>>()
const prefetchedSources = new Set<string>()
const nextSceneHooks = new Set<(nextSceneId: string) => void>()

export function registerNextScenePrefetchHook(hook: (nextSceneId: string) => void): () => void {
	nextSceneHooks.add(hook)
	return () => {
		nextSceneHooks.delete(hook)
	}
}

function normalizeSceneFileId(sceneId: string): string {
	if (/^s\d+a?$/.test(sceneId))
		return `s${sceneId.substring(1).padStart(3, '0')}`
	return sceneId
}

async function fetchScene(sceneId: string): Promise<string[]> {
	await waitLanguageLoad()
	if (sceneId == "ending") {
		return creditsScript(true)
	}
	const normId = normalizeSceneFileId(sceneId)
	const dir = scenesDir()
	const cacheKey = `${dir}/${normId}`
	const hit = sceneLinesCache.get(cacheKey)
	if (hit) {
		return hit
	}

	const path = `${dir}/${normId}.txt?v=${APP_VERSION}`
	const fetchWithRetry = async (): Promise<string[]> => {
		try {
			const response = await fetch(path)
			if (!response?.ok) throw Error(`Cannot load file ${path}`)
			return (await response.text()).trim().split(/\r?\n/)
		} catch (firstErr) {
			await new Promise((r) => setTimeout(r, 400))
			const retry = await fetch(path)
			if (!retry?.ok) throw firstErr
			return (await retry.text()).trim().split(/\r?\n/)
		}
	}
	const req = fetchWithRetry().catch((err) => {
		sceneLinesCache.delete(cacheKey)
		throw err
	})

	sceneLinesCache.set(cacheKey, req)
	if (sceneLinesCache.size > SCENE_CACHE_LIMIT) {
		const oldest = sceneLinesCache.keys().next().value
		if (oldest) sceneLinesCache.delete(oldest)
	}
	return req
}

let cachedLogicScript: string | null = null

async function fetchLogicBlock(label: string) : Promise<string[]> {
	await waitLanguageLoad()

	const logicScript = cachedLogicScript ||= await fetch(
		`${ASSETS_PATH}logic.txt?v=${APP_VERSION}`
	).then(response => response.text())
	if (!logicScript)
		throw Error(`Failed to load logic file`)
	
	let start = logicScript.search(new RegExp(`^\\*${label}\\b`, "m"))
	if (start == -1)
		return []
	start = logicScript.indexOf('\n', start+1)+1 // move to next line
	let end = logicScript.indexOf('\n*', start) // position of next label
	let nextLabel, lines
	if (end >= 0) {
		nextLabel = logicScript.substring(end+1, logicScript.indexOf('\n', end+1))
	} else {
		nextLabel = '*endofplay'
		end = logicScript.length
	}
	lines = logicScript.substring(start, end).split(/\r?\n/)
	// add goto at the end in case the script intends on continuing to next block
	const lastLine = lines.at(-1) as string
	if (!(lastLine.startsWith('select') || lastLine.startsWith('goto')))
		lines.push(`goto ${nextLabel}`)
	return lines
}

export async function fetchBlockLines(label: LabelName): Promise<string[]> {
	if (isScene(label))
		return fetchScene(label)
	else if (label == "endofplay")
		return ["skip 0"]
	else
		return fetchLogicBlock(label)
}

/**
 * Cross-scene lookahead preloader: near the end of a scene, resolve the next likely
 * scene(s) from logic.txt, prefetch their .txt scripts, preload their voice indices,
 * and warm their first few unique bg/tachi/event WebP graphics in RAM.
 */
export async function prefetchNextScenes(
	currentLabel: LabelName,
	onGraphicAssets: (assetIds: Set<string>) => void,
): Promise<void> {
	if (!currentLabel || prefetchedSources.has(currentLabel)) return
	prefetchedSources.add(currentLabel)
	if (prefetchedSources.size > 64) {
		prefetchedSources.clear()
		prefetchedSources.add(currentLabel)
	}

	const candidateScenes: string[] = []
	try {
		if (currentLabel === "openning") {
			candidateScenes.push("s20")
		} else if (/^s\d+a?$/.test(currentLabel)) {
			const skipLabel = `skip${currentLabel.substring(1)}`
			const logicLines = await fetchLogicBlock(skipLabel)
			for (const line of logicLines) {
				for (const m of line.matchAll(/\*(s\d+a?)\b/g)) {
					const target = m[1]
					if (target !== currentLabel && !candidateScenes.includes(target)) {
						candidateScenes.push(target)
					}
					if (candidateScenes.length >= 2) break
				}
				if (candidateScenes.length >= 2) break
			}
		}
	} catch {
		return
	}

	for (const nextId of candidateScenes) {
		for (const hook of nextSceneHooks) {
			try { hook(nextId) } catch { /* ignore */ }
		}
		void fetchScene(nextId)
			.then((lines) => {
				const assetIds = new Set<string>()
				for (const line of lines) {
					if (line.startsWith('`')) continue
					for (const match of line.matchAll(/"([^"]+)"/g)) {
						const val = match[1]
						if (val.startsWith("bg/") || val.startsWith("tachi/") || val.startsWith("event/")) {
							assetIds.add(val)
							if (assetIds.size >= 6) break
						}
					}
					if (assetIds.size >= 6) break
				}
				if (assetIds.size > 0) {
					onGraphicAssets(assetIds)
				}
			})
			.catch(() => {})
	}
}

export function creditsScript(insertEndOfPlay: boolean = false): string[] {
	return [
		'play "*10"',
		'bg #000000,crossfade,400',
		...credits().flatMap(([text, delay])=> [
			...(text ? [`bg ${text},crossfade,800`] : []),
			`delay ${delay}`,
		]),
		'bg #000000,crossfade,1500',
		...(insertEndOfPlay ? ["goto *endofplay"] : [])
	]
}
