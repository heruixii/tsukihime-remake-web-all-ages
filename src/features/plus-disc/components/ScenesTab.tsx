import { PlusDiscSceneName } from "app/utils/types"
import { playScene } from "engine/savestates"
import { prefetchSceneEntry } from "engine/scenePrefetch"
import { viewedScene } from "engine/settings"
import { useStrings } from "translation/lang"
import { SceneShortcut } from "@tsukiweb/common/ui-core"

const ScenesTab = () => {
	const strings = useStrings()

	const warm = (id: PlusDiscSceneName) => {
		prefetchSceneEntry(id, false)
	}

	const play = (id: PlusDiscSceneName) => {
		warm(id)
		playScene(id, { viewedOnly: false, extra: true })
	}

	return (
		<div className="scenes-list">
			<SceneShortcut
				unlocked={true}
				images={{
					bg: "bg/bg_19b",
					r: "tachi/ark_t01a",
				}}
				title={strings.plus_disc_scenario.pd_alliance}
				subtitle={viewedScene("pd_alliance") ? strings.plus_disc.viewed : "\u00A0"}
				onPointerDown={() => warm("pd_alliance")}
				onClick={play.bind(undefined, "pd_alliance")}
				onKeyDown={e => e.key === "Enter" && play("pd_alliance")}
				nav-auto={1}
			/>
			<SceneShortcut
				unlocked={true}
				images={{
					bg: "bg/bg_34a",
					l: "tachi/ark_t01a",
					c: "tachi/aki_t04b",
					r: "tachi/cel_t01a",
				}}
				title={strings.plus_disc_scenario.pd_geccha}
				subtitle={viewedScene("pd_geccha") ? strings.plus_disc.viewed : "\u00A0"}
				onPointerDown={() => warm("pd_geccha")}
				onClick={play.bind(undefined, "pd_geccha")}
				onKeyDown={e => e.key === "Enter" && play("pd_geccha")}
				nav-auto={1}
			/>
			<SceneShortcut
				unlocked={true}
				images={{
					bg: "bg/bg_06a",
					l: "tachi/stk_t11",
					r: "tachi/koha_t06",
				}}
				title={strings.plus_disc_scenario.pd_geccha2}
				subtitle={viewedScene("pd_geccha2") ? strings.plus_disc.viewed : "\u00A0"}
				onPointerDown={() => warm("pd_geccha2")}
				onClick={play.bind(undefined, "pd_geccha2")}
				onKeyDown={e => e.key === "Enter" && play("pd_geccha2")}
				nav-auto={1}
			/>
			<SceneShortcut
				unlocked={true}
				images={{
					bg: "bg/bg_40a",
					c: "tachi/koha_t06",
				}}
				title={strings.plus_disc_scenario.pd_experiment}
				subtitle={viewedScene("pd_experiment") ? strings.plus_disc.viewed : "\u00A0"}
				onPointerDown={() => warm("pd_experiment")}
				onClick={play.bind(undefined, "pd_experiment")}
				onKeyDown={e => e.key === "Enter" && play("pd_experiment")}
				nav-auto={1}
			/>
		</div>
	)
}

export default ScenesTab
