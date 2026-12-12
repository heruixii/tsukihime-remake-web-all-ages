import { Fragment, useCallback, useEffect, useRef, useMemo, useState, useSyncExternalStore } from 'react';
import * as m from "motion/react-m"
import '@features/game/styles/game.scss';
import { HiMenu } from 'react-icons/hi';
import { useDefaultNavBack, useResettable } from '@tsukiweb/common/hooks';
import { ScriptPlayer } from 'engine/ScriptPlayer';
import { history } from 'engine/history';
import { clearAutoResumeSession } from 'engine/localSaveSync';
import { isPDScene } from 'engine/utils';
import actions, { ShowLayers } from 'features/game/utils/window-actions';
import { settings } from 'engine/settings';
import { useObserver } from '@tsukiweb/common/utils/Observer';
import { RatioContainer } from '@tsukiweb/common/ui-core';
import MenuLayer from 'features/game/components/layers/MenuLayer';
import SavesLayer from 'features/game/components/layers/SavesLayer';
import SkipLayer from 'features/game/components/layers/SkipLayer';
import { useGameInputs } from 'features/game/hooks/useGameInputs';
import { useScriptManager } from 'features/game/hooks/useScriptManager';
import GraphicsLayer from 'features/game/components/layers/GraphicsLayer';
import ChoicesLayer from 'features/game/components/layers/ChoicesLayer';
import ConfigLayer from 'features/game/components/layers/ConfigLayer';
import HistoryLayer from 'features/game/components/layers/HistoryLayer';
import TextLayer from 'features/game/components/layers/TextLayer';
import { SCREEN, displayMode } from 'app/utils/display';
import { useScreenAutoNavigate } from 'app/hooks';
import { InGameLayersHandler } from "@tsukiweb/common/utils/InGameLayersHandler";
import { ViewRatio } from "@tsukiweb/common/constants";
import { useRemakeMode } from "remake/remakeStore";


const Window = () => {
	useScreenAutoNavigate(SCREEN.WINDOW)
	useDefaultNavBack(()=>actionsHandler.back())
	const rootRef = useRef(null)

	const [script, remountScript] = useResettable(()=> {
		const s = new ScriptPlayer(history)
		s.addEventListener('finish', (complete) => {
			if (complete) {
				clearAutoResumeSession()
				displayMode.screen = SCREEN.TITLE
			}
		})
		if (s.graphics.bgAlign)
			displayMode.bgAlignment = s.graphics.bgAlign
		return s
	})

	const [layers] = useResettable(()=> new InGameLayersHandler({
		backgroundMenu: 'remove'
	}))
	useSyncExternalStore(layers.subscribe, layers.getSnapshot)
	const [actionsHandler] = useResettable(()=>
		new actions.UserActionsHandler(script, layers, remountScript)
	)

	useObserver(remountScript, settings, 'language', { skipFirst: true })

	const show: ShowLayers = useMemo(() => {
		const isPd = isPDScene(script.currentLabel ?? "")
		const canSave = !script.singleScene
		return {
			graphics: true,
			history: true,
			flowchart: !script.extra && !isPd,
			save: canSave,
			load: true,
			config: true,
			title: true,
			qSave: canSave,
			qLoad: canSave,
			copyScene: true,
		}
	}, [script.currentLabel, script.extra, script.singleScene])

	useScriptManager({script, history, layers, actionsHandler})
	useGameInputs({rootRef, layers, actionsHandler, show})

	const handleBackConfig = useCallback(() => {
		layers.back()
	}, [layers])

	const [loadError, setLoadError] = useState<{ label: string; retry: () => void; retrying: boolean } | null>(null)

	useEffect(() => {
		setLoadError(null)
		const onLoadErr = (label: string, retry: () => void) => {
			setLoadError({ label: String(label || ""), retry, retrying: false })
		}
		const onRecovered = () => {
			setLoadError(null)
			window.dispatchEvent(new Event("tsuki:server-recovered"))
		}
		script.addEventListener('blockLoadError', onLoadErr)
		script.addEventListener('blockLoadRecovered', onRecovered)
		return () => {
			script.removeEventListener('blockLoadError', onLoadErr)
			script.removeEventListener('blockLoadRecovered', onRecovered)
		}
	}, [script])

	const triggerBlockRetry = useCallback(() => {
		setLoadError((prev) => {
			if (!prev || prev.retrying) return prev
			window.dispatchEvent(new Event("tsuki:server-recovered"))
			prev.retry()
			return { ...prev, retrying: true }
		})
	}, [])

	// Auto-retry automatically when user returns from waking Termux / a-Shell or reconnects Wi-Fi!
	useEffect(() => {
		if (!loadError || loadError.retrying) return
		const autoRecover = () => {
			if (document.visibilityState === "hidden") return
			triggerBlockRetry()
		}
		document.addEventListener("visibilitychange", autoRecover)
		window.addEventListener("online", autoRecover)
		return () => {
			document.removeEventListener("visibilitychange", autoRecover)
			window.removeEventListener("online", autoRecover)
		}
	}, [loadError, triggerBlockRetry])

	const topLayer = layers.topLayer
	const visualMode = useRemakeMode()

	const everSavesRef = useRef(false)
	const everConfigRef = useRef(false)
	const everMenuRef = useRef(false)
	if (layers.save || layers.load) everSavesRef.current = true
	if (layers.config) everConfigRef.current = true
	if (layers.menu) everMenuRef.current = true

	return (
		<m.div
			className="page window" ref={rootRef}
			initial={{opacity: 0}}
			animate={{opacity: 1}}
			exit={{opacity: 0}}
			transition={{duration: 0.16}}>
			<Fragment key={script.uid}>
				<RatioContainer
					obj={settings}
					defaultRatio={visualMode === 'remake' ? ViewRatio.sixteenByNine : ViewRatio.unconstrained}
					onClick={()=> actionsHandler.next()}>
					<GraphicsLayer script={script} />
					<TextLayer
						script={script}
						display={layers.text && (topLayer == 'text' || topLayer == 'menu')}
						isTopLayer={topLayer == 'text'}
					/>
				</RatioContainer>

				{!script.singleScene &&
					<ChoicesLayer
						script={script}
						display={layers.text && (topLayer == 'text' || topLayer == 'menu')}
						navigable={topLayer == 'text'}
					/>
				}
				<SkipLayer script={script} history={history} layers={layers}/>

				<HistoryLayer
					display={layers.history || layers.flowchart}
					history={history}
					layers={layers}
					singleScene={script.singleScene}
					show={show}
					onRewind={remountScript}
				/>
			</Fragment>

			{everSavesRef.current && (
				<SavesLayer
					mode={layers.save ? 'save' : layers.load ? 'load' : null}
					onBack={load => {
						layers.back()
						if (load) remountScript()
					}}
				/>
			)}
			
			{everConfigRef.current && (
				<ConfigLayer
					display={layers.config}
					onBack={handleBackConfig}
				/>
			)}

			{layers.text &&
				<button className="menu-button"
					onClick={()=>{ layers.menu = !layers.menu }}>
					<HiMenu />
				</button>
			}
			{everMenuRef.current && (
				<MenuLayer
					display={layers.menu}
					show={show}
					script={script}
					layers={layers}
					qLoad={actionsHandler.quickLoad.bind(actionsHandler)}
					qSave={actionsHandler.quickSave.bind(actionsHandler)}
				/>
			)}

			{loadError && (
				<div
					role="alertdialog"
					aria-modal="true"
					onClick={(e) => e.stopPropagation()}
					style={{
						position: "fixed",
						inset: 0,
						zIndex: 950,
						display: "flex",
						alignItems: "center",
						justifyContent: "center",
						padding: "20px",
						background: "rgba(2, 8, 28, 0.82)",
					}}
				>
					<div
						style={{
							width: "100%",
							maxWidth: "460px",
							padding: "22px 24px",
							borderRadius: "12px",
							background: "linear-gradient(180deg, rgba(6, 20, 58, 0.96), rgba(3, 12, 36, 0.98))",
							border: "1px solid rgba(132, 198, 255, 0.42)",
							boxShadow: "0 18px 48px rgba(0, 0, 0, 0.65)",
							color: "#eef5ff",
							lineHeight: 1.65,
						}}
					>
						<div style={{ fontSize: "1.1em", fontWeight: 700, marginBottom: "8px", color: "#fff" }}>
							{settings.language === "en-mm"
								? "Scene Load Interrupted"
								: settings.language === "jp"
									? "シナリオの読み込みが中断されました"
									: "后续剧情加载中断"}
						</div>
						<p style={{ margin: "0 0 14px", fontSize: "0.86em", color: "#c2d8f6" }}>
							{settings.language === "en-mm"
								? `Unable to load script (${loadError.label}). If running on Android/iOS, make sure Termux / a-Shell or your LAN server is still active, then retry.`
								: settings.language === "jp"
									? `シナリオ (${loadError.label}) の読み込みに失敗しました。Termux / a-Shell やローカルサーバーが動作中か確認して再試行してください。`
									: `无法从本地服务读取后续剧情（${loadError.label}）。若在安卓/iOS 平板或手机上游玩，通常是系统切后台冻结了 Termux / a-Shell；请切回终端唤醒服务后回来（切回本页会自动重试），或点击下方按钮重试。`}
						</p>
						<div style={{ display: "flex", flexWrap: "wrap", gap: "10px" }}>
							<button
								type="button"
								disabled={loadError.retrying}
								onClick={triggerBlockRetry}
								style={{
									flex: "1 1 160px",
									padding: "9px 16px",
									borderRadius: "8px",
									border: "1px solid rgba(140, 212, 255, 0.5)",
									background: "linear-gradient(135deg, #1d86e8, #125fb8)",
									color: "#fff",
									fontWeight: 700,
									cursor: loadError.retrying ? "wait" : "pointer",
									fontSize: "0.88em",
								}}
							>
								{loadError.retrying
									? (settings.language === "en-mm" ? "Reloading…" : "正在重新加载…")
									: (settings.language === "en-mm" ? "Retry Scene Load" : "立即重新加载后续剧情")}
							</button>
							<button
								type="button"
								onClick={() => {
									setLoadError(null)
									script.stop()
									displayMode.screen = SCREEN.TITLE
								}}
								style={{
									padding: "9px 14px",
									borderRadius: "8px",
									border: "1px solid rgba(164, 206, 255, 0.32)",
									background: "rgba(255, 255, 255, 0.08)",
									color: "#dcebff",
									cursor: "pointer",
									fontSize: "0.86em",
								}}
							>
								{settings.language === "en-mm" ? "Title Menu" : "返回标题"}
							</button>
						</div>
					</div>
				</div>
			)}
		</m.div>
	)
}

export default Window
