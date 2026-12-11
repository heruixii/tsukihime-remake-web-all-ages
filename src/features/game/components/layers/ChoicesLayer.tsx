import { memo, RefObject, useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties } from "react"
import { ScriptPlayer } from "engine/ScriptPlayer"
import { ChoicesMenu } from "@tsukiweb/common/choices"
import { audio } from "engine/audio"
import { checkIfCondition } from "@tsukiweb/common/script/utils"
import { Choice, LabelName } from "app/utils/types";
import { strings } from "translation/lang";
import { history } from "engine/history"
import { settings } from "engine/settings"
import { bilingualManager } from "remake/bilingualStore"
import BilingualText from "remake/BilingualText"

type SelectionCallback = (choice: Choice)=>void
type ChoicePromptState = {
	labelKey: LabelName | null
	items: Choice[]
}

//##############################################################################
//#region                       COMMAND HANDLERS
//##############################################################################


function processSelect(setPrompt: (prompt: ChoicePromptState)=>void,
											 onSelection: RefObject<SelectionCallback|undefined>,
											 arg: string, _cmd: string, script: ScriptPlayer,
											 onFinish: VoidFunction) {
	const currentLabel = script.currentLabel.replace('skip', 'f') as LabelName
	const labels = arg.split(',')
	const choices: Choice[] = labels.map((item, index) => {
		const m = item.match(/^(\([^\)]*\))?(\[[^\]]*\])?(\*\w+)$/)
		if (!m)
			throw Error(`Unable to parse choice entry "${item}"`)
		const hideCondition = m[1]?.substring(1, m[1]!.length-1) // remove ()
		const disableCondition = m[2]?.substring(1, m[2]!.length-1) // remove []
		const label = m[3] as LabelName
		if (!label)
			throw Error(`missing label in ${item}`)
		if (hideCondition && !checkIfCondition(hideCondition, script))
			return null
		const disable = disableCondition ?
			!checkIfCondition(disableCondition, script)
			: false
		const choiceTexts = strings.choices?.[currentLabel]
		return {
			index,
			str: choiceTexts?.[index] ?? `${index + 1}. ${label.replace(/^\*/, '')}`,
			label,
			disable
		}
	}).filter(x => x != null)

	if (choices.length == 0)
		console.error(`canot parse choices ${arg}`)

	onSelection.current = (choice)=> {
		//console.debug(choice)
		script.setNextLabel(choice.label)
		script.skipCurrentBlock()
		onSelection.current = undefined
		setPrompt({ labelKey: null, items: [] })
		onFinish()
		history.onChoiceSelected(choice.index)
	}

	if (choices.length == 1)
		onSelection.current(choices[0])
	else {
		setPrompt({ labelKey: currentLabel, items: choices })
		history.onChoicePrompt(choices)
		return {
			next: ()=>{}, // prevent continuing to next instruction
		}
	}
}

//#endregion ###################################################################
//#region                           COMPONENT
//##############################################################################

type Props = {
	script: ScriptPlayer
	display: boolean
	navigable: boolean
}

const ChoicesLayer = ({script, display, navigable}: Props) => {
	const [prompt, setPrompt] = useState<ChoicePromptState>({ labelKey: null, items: [] })
	const onSelection = useRef<SelectionCallback|undefined>(undefined)
	const bilingualState = useSyncExternalStore(bilingualManager.subscribe, bilingualManager.getSnapshot)
	const effectiveSubLang = bilingualManager.getEffectiveSubtitleLang(settings.language)

	useEffect(()=> {
		script.setCommand('select',
			processSelect.bind(null, setPrompt, onSelection))
	}, [script])

	useEffect(() => {
		if (effectiveSubLang && bilingualState.bilingualChoices && prompt.items.length > 0) {
			void bilingualManager.preloadChoices(effectiveSubLang)
			if (effectiveSubLang === "jp" && bilingualState.furiganaMode !== "off") {
				void bilingualManager.ensureFuriganaLoaded()
			}
		}
	}, [effectiveSubLang, bilingualState.bilingualChoices, bilingualState.furiganaMode, prompt.items.length])

	const displayChoices = useMemo(() => {
		if (!effectiveSubLang || !bilingualState.bilingualChoices || !prompt.labelKey) {
			return prompt.items
		}
		const hasFuri = effectiveSubLang === "jp" && bilingualState.furiganaMode !== "off"
		const topStyle = {
			"--bilingual-size": bilingualState.fontSize,
			"--bilingual-color": bilingualState.color,
		} as CSSProperties
		return prompt.items.map((choice) => {
			const sub = bilingualManager.getChoiceSubtitle(prompt.labelKey, choice.index, settings.language)
			if (!sub) return choice
			return {
				...choice,
				prefixNode: (
					<span
						className={`bilingual-choice-top${hasFuri ? " has-furigana" : ""}`}
						lang={effectiveSubLang === "jp" ? "ja" : effectiveSubLang}
						style={topStyle}
					>
						<BilingualText
							text={sub}
							subLang={effectiveSubLang}
							furiganaMode={bilingualState.furiganaMode}
							furiganaReady={bilingualState.furiganaReady}
						/>
					</span>
				),
			}
		})
	}, [
		prompt.items,
		prompt.labelKey,
		effectiveSubLang,
		bilingualState.bilingualChoices,
		bilingualState.fontSize,
		bilingualState.color,
		bilingualState.furiganaMode,
		bilingualState.furiganaReady,
		bilingualState.dataVersion,
	])

	return (
		<ChoicesMenu
			show={display && displayChoices.length > 0}
			id="layer-choices"
			className="layer"
			choices={displayChoices}
			onSelect={choice => onSelection.current?.(choice)}
			navigable={navigable}
			audio={audio}
		/>
	)
}

export default memo(ChoicesLayer)