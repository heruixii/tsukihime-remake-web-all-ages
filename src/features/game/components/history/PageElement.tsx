import { memo, Fragment, ReactNode, useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react"
import { Button } from "@tsukiweb/common/ui-core"
import { MdHistory, MdVolumeUp } from "react-icons/md"
import classNames from "classnames"
import { Bbcode, bb, noBb } from "@tsukiweb/common/utils/Bbcode"
import { History, PageEntry } from "engine/history"
import { SceneName } from "app/utils/types"
import { DivProps } from "@tsukiweb/common/types"
import { audio } from "engine/audio"
import { settings } from "engine/settings"
import { SceneVoiceIndex, voiceManager } from "engine/voice"
import { getSceneTitle } from "engine/utils";
import { phaseTexts } from "translation/assets";
import { useStrings } from "translation/lang";


const TextContent = ({ text, label, page, onVoiceReplay }: { text: string, label: string, page: number, onVoiceReplay?: () => void }) => {
	const [sceneIndex, setSceneIndex] = useState<SceneVoiceIndex | null | undefined>(() =>
		voiceManager.getCachedSceneIndex(label)
	)
	const { shikiVoiceMode } = useSyncExternalStore(voiceManager.subscribe, voiceManager.getSnapshot)
	const lang = (settings.language || "").toLowerCase()
	const replayLabel = lang.startsWith("zh-tw")
		? "重播此句語音"
		: lang.startsWith("zh")
			? "重播此句语音"
			: (lang === "jp" || lang.startsWith("ja"))
				? "このセリフの音声を再生"
				: "Replay line voice"

	useEffect(() => {
		const cached = voiceManager.getCachedSceneIndex(label)
		if (cached !== undefined) {
			setSceneIndex(cached)
			return
		}
		let active = true
		void voiceManager.preloadScene(label).then((idx) => {
			if (active) setSceneIndex(idx)
		})
		return () => { active = false }
	}, [label])

	const lines = useMemo(() => {
		if (!text) return []
		// remove empty first and last lines
		return text.replace(/^\n+|\n+$/g, '').split('\n')
	}, [text])

	const lineVoiceUrls = useMemo(() => {
		if (!sceneIndex || lines.length === 0) return lines.map(() => null as string | null)
		const used = new Set<number>()
		let quoteOrd = 0
		return lines.map((line) => {
			const curOrd = voiceManager.isCountableQuoteLine(line) ? quoteOrd++ : undefined
			const match = voiceManager.matchEntryForLine(sceneIndex, page, line, used, curOrd)
			if (!match) return null
			if (shikiVoiceMode === "mute" && voiceManager.isProtagonistSpeaker(match.entry.sp)) {
				return null
			}
			return voiceManager.getEntryUrl(match.entry)
		})
	}, [sceneIndex, page, lines, shikiVoiceMode])

	return lines.map((line, i) => {
		const voiceUrl = lineVoiceUrls[i]
		return (
			<Fragment key={i}>
				{i > 0 && <br/>}
				{voiceUrl && (
					<button
						type="button"
						className="history-voice-btn"
						aria-label={replayLabel}
						title={replayLabel}
						onClick={(e) => {
							e.stopPropagation()
							onVoiceReplay?.()
							voiceManager.playDirectUrl(voiceUrl)
						}}
					>
						<MdVolumeUp aria-hidden />
					</button>
				)}
				<Bbcode text={line}/>
			</Fragment>
		)
	})
}

const ChoiceContent = ({ content }: { content: PageEntry<"choice"> }) => {
	const { choices, selected } = content
	return choices.map(({ str, index }) =>
		<div key={index} className={classNames('choice', { selected: index == selected })}>
			{str}
		</div>
	)
}

const SkipContent = ({ history, content }: { history: History, content: PageEntry<"skip"> }) => {
	const strings = useStrings()
	const {label} = content as PageEntry<"skip">
	const flags = history.sceneContext(label)?.flags as string[]
	const sceneTitle = getSceneTitle(flags, label as SceneName)??""
	return (
		<span className='skip'>
			{noBb(strings.history.skipped.replace('%0', sceneTitle))}
		</span>
	)
}

const PhaseContent = ({ content }: { content: PageEntry<"phase"> }) => {
	const { phase: { route, routeDay, day } } = content
	const [phaseTitle, phaseDay] = phaseTexts(route, routeDay, day)
	return (
		<span className='phase'>
			{phaseTitle && bb(phaseTitle)}
			{phaseDay && <><br/>{bb(phaseDay)}</>}
		</span>
	)
}

type Props = {
	history: History,
	content: PageEntry,
	onLoad: (page: PageEntry)=>void
	onVoiceReplay?: () => void
	navY?: number
} & Omit<DivProps, 'onLoad'|'content'>

const PageElement = ({history, content, onLoad, onVoiceReplay, navY=0, ...props}: Props)=> {
	const strings = useStrings()
	let displayContent: ReactNode

	switch(content.type) {
		case "text" :
			displayContent = <TextContent text={content.text} label={content.label} page={content.page} onVoiceReplay={onVoiceReplay}/>
			break
		case "choice":
			displayContent = <ChoiceContent content={content as PageEntry<"choice">}/>
			break
		case "skip" :
			displayContent = <SkipContent history={history} content={content as PageEntry<"skip">}/>
			break
		case "phase" :
			displayContent = <PhaseContent content={content as PageEntry<"phase">}/>
			break
		default :
			console.error(`Unknown page type ${content.type}`)
	}

	const onFocus = useCallback((e: FocusEvent)=> {
		(e.target! as HTMLElement).parentElement!.scrollIntoView({behavior: 'smooth', block: 'nearest'})
	}, [])

	return (
		<>
			<hr page-type={content.type} />
			<div {...props} className="history-page">
				{content &&
					<Button
						audio={audio} hoverSound='tick' clickSound='glass'
						onClick={onLoad.bind(null,content)} className='load'
						nav-scroll='none' nav-x={0} nav-y={navY}
						onFocus={onFocus as any}>
						<MdHistory aria-hidden /> {strings.history.load}
					</Button>
				}
				{displayContent}
			</div>
		</>
	)
}

export default memo(PageElement)