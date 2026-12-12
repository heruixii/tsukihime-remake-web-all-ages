import { LabelName, SceneName } from "app/utils/types"
import { fetchBlockLines, preloadLogicScript } from "./script-loader"
import { getSceneGraph, isThScene } from "./utils"
import { voiceManager } from "./voice"
import { preloadGraphic } from "features/game/utils/graphics"

const warmedScenes = new Set<string>()

/**
 * Immediately warms a target scene's script (.txt), voice index (.json),
 * and representative opening graphics (bg + sprites) in parallel — called
 * on flowchart/ending pointer-down or right as playScene/newGame fires so
 * network requests overlap 100% with screen transitions.
 */
export function prefetchSceneEntry(label: LabelName | string | null | undefined, includeGraphics = true): void {
	if (!label) return
	const clean = label.startsWith("*") ? (label.substring(1) as LabelName) : (label as LabelName)

	// 1. Fetch script text, logic table, & voice index + opening audio clip in parallel (all deduplicated/cached)
	void fetchBlockLines(clean).catch(() => {})
	void preloadLogicScript().catch(() => {})
	voiceManager.prefetchSceneOpening(clean)

	// 2. Warm opening scene BG + sprites from scene-graphs at high priority
	if (!includeGraphics || warmedScenes.has(clean)) return
	warmedScenes.add(clean)
	if (warmedScenes.size > 32) {
		warmedScenes.clear()
		warmedScenes.add(clean)
	}

	if (isThScene(clean)) {
		const graph = getSceneGraph(clean as SceneName)
		if (graph.bg && !graph.bg.startsWith("#")) {
			void preloadGraphic(graph.bg, true)
		}
		if (voiceManager.isUnquotedScene(clean)) {
			void preloadGraphic("tachi/osiete", true)
		}
		for (const pos of ["l", "c", "r"] as const) {
			const sp = graph[pos]
			if (sp && !sp.startsWith("#")) {
				void preloadGraphic(sp, false)
			}
		}
	}
}
