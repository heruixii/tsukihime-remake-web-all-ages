import { SceneShortcut } from "@tsukiweb/common/ui-core"
import { LabelName } from "app/utils/types"
import { playScene } from "engine/savestates"
import { prefetchSceneEntry } from "engine/scenePrefetch"

type Props = {
	unlocked: boolean
	ending: {
		id: string
		char?: string
		images: Parameters<typeof SceneShortcut>[0]['images']
		name: string
		type?: string
		scene: LabelName
	},
	singleScene?: boolean
	attention?: boolean
} & React.HTMLAttributes<HTMLDivElement>

const MainEnding = ({unlocked, ending, singleScene = true, attention, ...props}: Props) => {
	const {id, char, images, name, type, scene} = ending
	const warmScene = () => {
		if (unlocked) prefetchSceneEntry(scene)
	}
	const startScene = () => {
		warmScene()
		playScene(scene, {singleScene, viewedOnly: !unlocked})
	}

	return (
		<SceneShortcut
			{...props}
			unlocked={unlocked}
			className={id}
			images={unlocked ? images : undefined}
			title={unlocked ? name : "???"}
			subtitle={unlocked && char
				? <>{char} <span className="separator">{`\u2022`}</span> {type}</>
	 			: undefined
			}
			onPointerDown={warmScene}
			onClick={startScene}
			onKeyDown={e => e.key === "Enter" && startScene()}
			attention={attention}
			nav-auto={1}
		/>
	)
}

export default MainEnding