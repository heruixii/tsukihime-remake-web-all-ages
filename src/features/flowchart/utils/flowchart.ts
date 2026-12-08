import { getSceneTitle, getSceneTitles, isScene, isThScene } from "../../../engine/utils"
import { CharId, LabelName, SceneName } from "app/utils/types"
import { COLUMN_WIDTH, DY, FcNodeState, Flowchart, FlowchartNode, FlowchartNodeAttrs, SCENE_HEIGHT, SCENE_WIDTH, SpritesheetMetadataType } from "@tsukiweb/common/flowchart"
import SpritesheetMetadata from "@assets/game/spritesheet_metadata.json"
import { spriteSheetImgPath } from "translation/assets"
import { settings } from "../../../engine/settings"
import { History } from "../../../engine/history"
import FC from "../../../assets/game/flowchart.json"

//##############################################################################
//#region                       TYPES
//##############################################################################

type FcNodeId = SceneName|string
type FcNodeAttrs = FlowchartNodeAttrs<FcNodeId> & {
	col: number
	align?: FcNodeId
	cutAt?: number
}

//##############################################################################
//#region                           FLOWCHART
//##############################################################################

export class GameFlowchart extends Flowchart<FcNode> {
	public metadatas: Readonly<SpritesheetMetadataType> = SpritesheetMetadata
	private _history: History|undefined
	private _mode: 'playthrough' | 'viewer'
	constructor(history?: History, mode: 'playthrough' | 'viewer' = 'viewer') {
		super({
			...(FC.nodes ?? {}),
			...Object.fromEntries(Object.entries(FC.scenes)
				.filter(([, { col }]) => col != undefined)) // filter non-fc scenes
		})
		this._history = history
		this._mode = mode
	}

	protected createNode(id: string, attrs: FcNodeAttrs): FcNode {
		return new FcNode(id, attrs, this)
	}

	isSceneEnabled(id: FcNodeId): boolean {
		return this._history?.hasScene(id as LabelName)
			?? this.getNode(id)?.seen
			?? false
	}

	getSceneDisplayName(id: FcNodeId): string {
		const flags = this._history?.sceneContext(id as LabelName)?.flags
		if (flags)
			return getSceneTitle(flags, id as SceneName) ?? id
		else {
			const titles = getSceneTitles(id as SceneName)
			if (typeof titles == "object")
				return titles.titles.join('[br/]')
			return titles ?? id
		}
	}

	hasTransition(fromId: FcNodeId, toId: FcNodeId): boolean {
		const history = (this._history as any)?.scenes?.all()
		if (!history || history.length < 2) return false

		const fromNode = this.getNode(fromId)
		const toNode = this.getNode(toId)
		if (!fromNode || !toNode) return false

		const fromSet = new Set(fromNode.scene ? [fromId] : fromNode.parentSceneNodes.map(n => n.id))
		const toSet = new Set(toNode.scene ? [toId] : toNode.childSceneNodes.map(n => n.id))

		return history.some((scene: { label: string }, i: number) => 
			i < history.length - 1 && 
			fromSet.has(scene.label) && 
			toSet.has(history[i + 1].label)
		)
	}

	/**
	 * Playthrough mode: only transitions of the history are enabled.
	 * Viewer: links between enabled scenes are enabled.
	 */
	isLinkDisabled(parent: FcNode, node: FcNode): boolean {
		return this.mode == 'playthrough'
			? !this.hasTransition(parent.id, node.id)
			: parent.state !== FcNodeState.ENABLED || node.state !== FcNodeState.ENABLED
	}

	get mode() {
		return this._mode
	}

	getHistoryScene(id: FcNodeId) {
		return this._history?.sceneContext(id.replace(/^f/, 's') as LabelName)
	}

	get activeScene(): FcNodeId {
		return this._history?.lastScene.label ?? ""
	}
}

//##############################################################################
//#region                             NODE
//##############################################################################

export class FcNode extends FlowchartNode<FcNodeId, GameFlowchart> {
	column: number
	cutAt: number
	scene: boolean
	private _align: FcNodeId | undefined
	private _top: number | undefined
	private _state: FcNodeState | undefined
	private _navY: number | undefined

	constructor(id: FcNodeId, {col, cutAt, align, ...attrs}: FcNodeAttrs,
				flowchart: GameFlowchart) {
		super(id, attrs, flowchart)
		this.column = col
		this.cutAt = cutAt ?? 0
		this.scene = isScene(id)
		this._align = align
	}

	get navY(): number | null {
		if (!this.scene || this.state < FcNodeState.ENABLED)
			return null
		return this._navY ??= Math.max(-1, ...this.parentSceneNodes.map(n => n.navY as number)) + 1
	}

	get parentSceneNodes(): FcNode[] {
		return this.parents.flatMap(node => node.scene ? [node] : node.parentSceneNodes)
	}

	get children(): FcNode[] {
		return this.flowchart.listNodes().filter(node => node.parents.includes(this))
	}

	get childSceneNodes(): FcNode[] {
		return this.children.flatMap(node => node.scene ? [node] : node.childSceneNodes)
	}

	get alignedNode(): FcNode | undefined {
		return this._align ? this.flowchart.getNode(this._align) : undefined
	}
	get seen(): boolean {
		if (!this.scene)
			return false
		if (settings.unlockEverything)
			return true
		return settings.completedScenes.includes(this.id)
	}

	get active(): boolean {
		return this.flowchart.activeScene == this.id
	}

	get state(): FcNodeState {
		return this._state ??= this.computeState()
	}

	private computeState(): FcNodeState {
		if (isThScene(this.id)) {
			if (this.flowchart.isSceneEnabled(this.id))
				return FcNodeState.ENABLED
			return this.seen ? FcNodeState.DISABLED : FcNodeState.UNSEEN
		}
		const parents = this.parentSceneNodes
		const parentsState = Math.max(FcNodeState.HIDDEN, ...parents.map(n => n.state))
		if (parentsState < FcNodeState.ENABLED)
			return parentsState
		return Math.max(FcNodeState.UNSEEN, ...this.childSceneNodes.map(n => n.state))
	}

	get metadatas() {
		const { f, d, i } = this.flowchart.metadatas
		const [top, left, fileIndex] = i[this.id]
		const [width, height] = d
		return { file: spriteSheetImgPath(f[fileIndex]), left, top, width, height }
	}

	get top(): number {
		return this._top ??= this.computeTop()
	}

	private computeTop(): number {
		if (this.alignedNode)
			return this.alignedNode.top
		if (this.parents.length > 0)
			return Math.max(0, ...this.parents.map(node => node.bottom)) + DY*2
		return 0
	}

	get width()  : number { return this.scene ? SCENE_WIDTH : 0 }
	get height() : number { return this.scene ? SCENE_HEIGHT : 0 }
	get centerX(): number { return this.column * COLUMN_WIDTH }
	get left()   : number { return this.centerX - this.width/2 }
	get right()  : number { return this.centerX + this.width/2 }
	get bottom() : number { return this.top + this.height }
	get displayName(): string {
		return this.flowchart.getSceneDisplayName(this.id)
	}
}

//##############################################################################
//#region                   CONTINUOUS PLAY CONTEXT
//##############################################################################

const ALL_CHARS: readonly CharId[] = ['ark', 'cel', 'aki', 'his', 'koha']

type RawFcNode = { from?: string[] }
type RawBadges = {
	points?: Partial<Record<CharId, Record<string, number>>>
	flags?: Record<string, string[]>
	conditions?: Record<string, string | { condition: string }>
}

/**
 * Reconstruct a valid initial game state (story flags & heroine regard points)
 * for starting continuous play (`singleScene: false`) from any Flowchart node.
 * Walks a canonical ancestor path from "openning" -> sceneId (excluding sceneId
 * itself so its own script grants are not double-counted) and enforces all
 * prerequisite conditions along the path.
 */
export function computeFlowchartInitialContext(sceneId: SceneName): {
	flags: string[]
	points: Record<CharId, number>
} {
	const points: Record<CharId, number> = { ark: 0, cel: 0, aki: 0, his: 0, koha: 0 }
	const flagsSet = new Set<string>()

	const allNodes: Record<string, RawFcNode> = {
		...((FC.nodes ?? {}) as Record<string, RawFcNode>),
		...((FC.scenes ?? {}) as Record<string, RawFcNode>),
	}
	if (!(sceneId in allNodes)) {
		return { flags: [], points }
	}

	// Build forward adjacency list for BFS from "openning" -> sceneId
	const children = new Map<string, string[]>()
	for (const [id, attrs] of Object.entries(allNodes)) {
		for (const parent of attrs.from ?? []) {
			let list = children.get(parent)
			if (!list) {
				list = []
				children.set(parent, list)
			}
			list.push(id)
		}
	}

	const parentOf = new Map<string, string | null>()
	const queue: string[] = ['openning']
	parentOf.set('openning', null)
	let found = sceneId === 'openning'

	while (queue.length > 0 && !found) {
		const cur = queue.shift()!
		for (const nxt of children.get(cur) ?? []) {
			if (!parentOf.has(nxt)) {
				parentOf.set(nxt, cur)
				if (nxt === sceneId) {
					found = true
					break
				}
				queue.push(nxt)
			}
		}
	}

	// Reconstruct strict ancestor chain [openning, ..., immediateParent]
	const ancestors: string[] = []
	if (found) {
		let cur: string | null | undefined = parentOf.get(sceneId)
		while (cur) {
			ancestors.push(cur)
			cur = parentOf.get(cur)
		}
		ancestors.reverse()
	}

	const badges = ((FC as { badges?: RawBadges }).badges ?? {})
	const sceneToFlags = new Map<string, string[]>()
	for (const [flag, scenes] of Object.entries(badges.flags ?? {})) {
		for (const s of scenes) {
			let arr = sceneToFlags.get(s)
			if (!arr) {
				arr = []
				sceneToFlags.set(s, arr)
			}
			arr.push(flag)
		}
	}

	for (const node of ancestors) {
		for (const flg of sceneToFlags.get(node) ?? []) {
			flagsSet.add(flg)
		}
		for (const char of ALL_CHARS) {
			const delta = badges.points?.[char]?.[node]
			if (typeof delta === 'number') {
				points[char] += delta
			}
		}
	}

	// Enforce prerequisite conditions along [...ancestors, sceneId]
	const conditions = badges.conditions ?? {}
	for (const node of [...ancestors, sceneId]) {
		const raw = conditions[node]
		if (!raw) continue
		const expr = typeof raw === 'string' ? raw : raw.condition
		if (!expr) continue

		for (const rawClause of expr.split('&&')) {
			const clause = rawClause.trim()
			if (!clause || clause.includes('||')) continue

			let m: RegExpMatchArray | null
			if ((m = clause.match(/^!%flg([1-9A-Z])$/))) {
				flagsSet.delete(m[1])
			} else if ((m = clause.match(/^%flg([1-9A-Z])$/))) {
				flagsSet.add(m[1])
			} else if ((m = clause.match(/^%regard_(ark|cel|aki|his|koha)\s*>=\s*(\d+)$/))) {
				const ch = m[1] as CharId
				points[ch] = Math.max(points[ch], parseInt(m[2], 10))
			} else if ((m = clause.match(/^%regard_(ark|cel|aki|his|koha)\s*<\s*(\d+)$/))) {
				const ch = m[1] as CharId
				points[ch] = Math.min(points[ch], parseInt(m[2], 10) - 1)
			} else if ((m = clause.match(/^%regard_(ark|cel|aki|his|koha)\s*>\s*%regard_(ark|cel|aki|his|koha)$/))) {
				const c1 = m[1] as CharId
				const c2 = m[2] as CharId
				points[c1] = Math.max(points[c1], points[c2] + 1)
			} else if ((m = clause.match(/^%regard_(ark|cel|aki|his|koha)\s*>=\s*%regard_(ark|cel|aki|his|koha)$/))) {
				const c1 = m[1] as CharId
				const c2 = m[2] as CharId
				points[c1] = Math.max(points[c1], points[c2])
			}
		}
	}

	return { flags: Array.from(flagsSet), points }
}
