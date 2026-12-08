import { useEffect } from "react"
import { ScriptPlayer } from "engine/ScriptPlayer"
import { history } from 'engine/history';
import { audio, commands, playSceneTrack, setAudioSceneLabel } from "engine/audio";
import { onAutoPlayStop, UserActionsHandler } from "features/game/utils/window-actions";
import { SCREEN, displayMode } from "app/utils/display";
import { useAutoPlayWakeLock } from "features/game/hooks/useAutoPlayWakeLock";
import { InGameLayersHandler } from "@tsukiweb/common/utils/InGameLayersHandler";

type ScriptManager = {
	script: ScriptPlayer
	history: typeof history
	layers: InGameLayersHandler
	actionsHandler: UserActionsHandler
}

const replayReturns = new WeakSet<ScriptPlayer>()

type ReplayNavigationState = {
	replayReturnTo?: SCREEN
}

export const useScriptManager = ({script, history, layers, actionsHandler}: ScriptManager) => {
	useAutoPlayWakeLock(script)

	useEffect(()=> {
		if (history.empty) displayMode.screen = SCREEN.TITLE

		actionsHandler.onScriptChange(script)
		script.setCommands(commands)

		const handleReplayEnd = () => {
			if (replayReturns.has(script))
				return
			replayReturns.add(script)
			script.stop()
			const returnScreen = (window.history.state as ReplayNavigationState|null)?.replayReturnTo
			if (returnScreen) {
				displayMode.replaceNavigation = true
				displayMode.screen = returnScreen
				return
			}
			window.history.back()
		}

		if (script.singleScene || script.extra) {
			script.addEventListener('afterBlock', handleReplayEnd)
		}

		const handlePageStart = (_page: number, _pages: unknown, label: string) => {
			setAudioSceneLabel(label || null)
		}
		script.addEventListener('pageStart', handlePageStart)

		script.addEventListener('autoPlayStop', onAutoPlayStop)
		const alreadyStarted = Boolean(script.currentBlock)
		const initialLabel = script.currentLabel ?? null
		if (!alreadyStarted) {
			const {track, looped_se} = script.audio
			playSceneTrack(track && track.length > 0 ? track : null, initialLabel)
			looped_se && looped_se.length > 0 ? audio.playWave(looped_se, true) : audio.stopWave()
			script.start()
		} else {
			const {track, looped_se} = script.audio
			playSceneTrack(track && track.length > 0 ? track : null, initialLabel)
			if (looped_se && looped_se.length > 0) {
				audio.playWave(looped_se, true)
			} else if (audio.waveLoop) {
				audio.stopWave()
			}
		}
		
		window.script = script

		return () => {
			script.removeEventListener('afterBlock', handleReplayEnd)
			script.removeEventListener('pageStart', handlePageStart)
			script.removeEventListener('autoPlayStop', onAutoPlayStop)
		}
	}, [script])
	
	useEffect(()=> {
		if (!script || history.empty) return
		//pause script execution when text is not the top layer
		const isTextTop = layers.topLayer === 'text'
		isTextTop ? script.resume() : script.pause()
	}, [layers.topLayer, script])
}