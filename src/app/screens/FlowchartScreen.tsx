import '@features/flowchart/styles/flowchart.scss'
import Flowchart from "features/flowchart/components/Flowchart"
import { computeFlowchartInitialContext } from "features/flowchart/utils/flowchart"
import { SceneName } from 'app/utils/types'
import { playScene } from 'engine/savestates'
import { prefetchSceneEntry } from 'engine/scenePrefetch'
import { useCallback, useEffect, useState } from 'react'
import { SCREEN } from 'app/utils/display';
import { useScreenAutoNavigate } from 'app/hooks';
import { useConfig } from '@tsukiweb/common/hooks/useConfig';
import { settings } from 'engine/settings';

const STORAGE_FC_CONTINUOUS = 'tsuki_fc_continuous'

function readContinuousPref(): boolean {
	try {
		if (typeof localStorage !== 'undefined') {
			const v = localStorage.getItem(STORAGE_FC_CONTINUOUS)
			if (v === '0' || v === 'false') return false
		}
	} catch {
		// ignore storage errors
	}
	return true
}

const FlowchartScreen = () => {
	useScreenAutoNavigate(SCREEN.SCENES)
	const { conf } = useConfig(settings, ['unlockEverything'])
	const [continuous, setContinuous] = useState<boolean>(readContinuousPref)
	const isZh = settings.language.startsWith('zh')

	const toggleContinuous = useCallback((next: boolean) => {
		setContinuous(next)
		try {
			if (typeof localStorage !== 'undefined') {
				localStorage.setItem(STORAGE_FC_CONTINUOUS, next ? '1' : '0')
			}
			window.dispatchEvent(new CustomEvent('tsuki:remaster-pref-changed'))
		} catch {
			// ignore storage errors
		}
	}, [])

	useEffect(() => {
		const onRestored = () => setContinuous(readContinuousPref())
		window.addEventListener('tsuki:remaster-prefs-restored', onRestored)
		return () => window.removeEventListener('tsuki:remaster-prefs-restored', onRestored)
	}, [])

	const onScenePreload = useCallback((id: SceneName) => {
		prefetchSceneEntry(id)
	}, [])

	const onSceneClick = useCallback((id: SceneName) => {
		prefetchSceneEntry(id)
		if (continuous) {
			const { flags, points } = computeFlowchartInitialContext(id)
			playScene(id, { singleScene: false, flags, points })
		} else {
			playScene(id, { singleScene: true })
		}
	}, [continuous])

	return (
		<div id="flowchart">
			<div className="flowchart-mode-bar" role="group" aria-label={isZh ? '剧情树进入模式' : 'Flowchart Play Mode'}>
				<button
					type="button"
					className={continuous ? 'fc-mode-btn active' : 'fc-mode-btn'}
					onClick={() => toggleContinuous(true)}
					title={isZh ? '点击任意章节后可正常进入选项并存档，不会在选项前跳出' : 'Continue through choices and allow saving from any node'}
				>
					{isZh ? '连贯游玩（可进选项 / 存档）' : 'Continuous Play (Choices & Save)'}
				</button>
				<button
					type="button"
					className={!continuous ? 'fc-mode-btn active' : 'fc-mode-btn'}
					onClick={() => toggleContinuous(false)}
					title={isZh ? '仅播放选中的单幕，播放结束后返回流程图' : 'Replay only the selected scene and return'}
				>
					{isZh ? '仅单幕回放' : 'Single Scene Replay'}
				</button>
			</div>
			<div className="flowchart-container">
				<Flowchart
					key={conf.unlockEverything ? 'unlocked' : 'normal'}
					onSceneClick={onSceneClick}
					onScenePreload={onScenePreload}
				/>
			</div>
		</div>
	)
}

export default FlowchartScreen
