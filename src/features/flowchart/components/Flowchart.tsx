import { memo, useCallback, useMemo } from "react"
import "../styles/flowchart.scss"
import { FcNode, GameFlowchart } from "features/flowchart/utils/flowchart"
import { LabelName, SceneName } from "app/utils/types"
import { History } from "engine/history"
import { computeLinks, FcCanvasItem, FcNodeState, FlowchartCanvas, flowchartBounds } from "@tsukiweb/common/flowchart"
import ScenePopover from "./ScenePopover"
import { createBadgesDrawer } from "../utils/badgesCanvas"
import { settings } from "engine/settings"
import { getSceneGraph } from "engine/utils"
import cg from "features/gallery/utils/gallery"
import { FLOWCHART_REDACTED_SCENES, isBlockedHImage } from "engine/allAges"
import { isLanguageLoaded, useStrings } from "translation/lang"

type Props = {
	history?: History,
	onSceneClick?: (id: SceneName) => void,
	onScenePreload?: (id: SceneName) => void,
	mode?: 'playthrough' | 'viewer'
	/** scene centered when opened, if different from the last scene of `history` */
	currentScene?: LabelName
	topInset?: number
}

function buildItems(nodes: FcNode[], currentNode?: FcNode): FcCanvasItem<FcNode>[] {
	const refX = currentNode?.column ?? 0
	const refY = currentNode?.navY ?? 0
	return nodes.flatMap((node): FcCanvasItem<FcNode>[] => {
		if (!node.scene || node.state == FcNodeState.HIDDEN)
			return []
		if (node.state == FcNodeState.UNSEEN)
			return [{ node, kind: 'hidden' }]
		const graph = getSceneGraph(node.id as SceneName)
		const inProgress = node.active && !node.seen
		const redacted = FLOWCHART_REDACTED_SCENES.has(node.id) || Boolean(graph.bg && isBlockedHImage(graph.bg))
		const { file, left, top, width, height } = node.metadatas
		return [{
			node,
			kind: file && !redacted ? 'image' : 'box',
			thumbnail: file && !redacted ? { file, source: [left, top, width, height] } : undefined,
			blur: inProgress,
			disabled: node.state == FcNodeState.DISABLED,
			group: node.group,
			popover: !inProgress,
			nav: node.navY != null ? { x: node.column - refX, y: node.navY - refY } : undefined,
		}]
	})
}

const Flowchart = ({history, onSceneClick, onScenePreload, mode = 'viewer', currentScene, topInset}: Props) => {
	const strings = useStrings()
	const flowchart = useMemo(() => new GameFlowchart(history, mode), [history, mode])
	const nodes = useMemo(() => flowchart.listNodes(), [flowchart])
	const currentNode = flowchart.getNode(currentScene ?? flowchart.activeScene)
	const items = useMemo(() => buildItems(nodes, currentNode), [nodes, currentNode])
	const bounds = useMemo(() => flowchartBounds(nodes), [nodes])
	const links = useMemo(() => computeLinks(nodes, (parent, node) =>
		flowchart.isLinkDisabled(parent, node)), [nodes, flowchart])

	const languageKey = isLanguageLoaded() ? `${strings.id}:${strings.lastUpdate ?? ""}` : ""
	const drawBadges = useMemo(() => settings.flowchartBadges && languageKey
		? createBadgesDrawer(flowchart,
			items.filter(item => item.kind != 'hidden').map(item => item.node))
		: undefined,
	[items, languageKey, flowchart])

	const onSelect = useCallback((node: FcNode) =>
		onSceneClick?.(node.id as SceneName), [onSceneClick])

	const onPreload = useCallback((node: FcNode) =>
		onScenePreload?.(node.id as SceneName), [onScenePreload])

	return (
		<FlowchartCanvas
			items={items}
			links={links}
			bounds={bounds}
			center={currentNode?.scene ? currentNode : undefined}
			topInset={topInset}
			onSelect={onSelect}
			onPreload={onScenePreload ? onPreload : undefined}
			renderPopover={node => <ScenePopover flowchart={flowchart} node={node} />}
			drawOverlay={drawBadges}
		/>
	)
}

export default memo(Flowchart)
