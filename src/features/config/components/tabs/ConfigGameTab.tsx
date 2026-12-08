import { Button, PageSection } from "@tsukiweb/common/ui-core"
import { fullscreen } from "@tsukiweb/common/utils/utils"
import { ViewRatio, TEXT_SPEEDS } from "@tsukiweb/common/constants"
import { useIsFullscreen } from "@tsukiweb/common/hooks"
import { useConfig } from "@tsukiweb/common/hooks/useConfig";
import { getLocale, languages, strings, useStrings } from "translation/lang";
import { ConfigButtons, ConfigItem, ConfigRange, ResetButton } from "../ConfigControls";
import ModalLanguageSelection from "../ModalLanguageSelection";
import { useEffect, useMemo, useState, useSyncExternalStore, type CSSProperties, type JSX } from "react";
import { settings } from "engine/settings";
import { dialog } from "@tsukiweb/common/ui-core/components/ModalPrompt";
import { BBTypeWriter } from "@tsukiweb/common/utils/Bbcode";
import { setVisualMode, useRemakeMode, type VisualMode } from "remake/remakeStore";
import {
	BILINGUAL_COLORS,
	BILINGUAL_SIZES,
	bilingualManager,
	normalizePrimaryLang,
	type ActiveBilingualLang,
	type BilingualColor,
	type BilingualLang,
	type BilingualSize,
	type FuriganaMode,
} from "remake/bilingualStore";
import BilingualText from "remake/BilingualText";

const MAX_DELAY = 3000
const DELAY_STEP = 100

const PREVIEW_SAMPLES: Record<ActiveBilingualLang, string> = {
	jp: "気がつくと病院のベッドにいた。",
	zh: "醒来时发现自己躺在医院的病床上。",
	"zh-tw": "醒來時發現自己躺在醫院的病床上。",
	en: "When I came to, I was in a hospital bed.",
}

const ConfigGameTab = () => {
	const [showLanguage, setShowLanguage] = useState<boolean>(false)
	const strings = useStrings()
	const { conf, update, reset } = useConfig(settings,
		['textSpeed', 'fixedRatio', 'autoClickDelay', 'nextPageDelay', 'unlockEverything'])
	const isFullscreen = useIsFullscreen()
	const isStandalonePwa = typeof window !== "undefined" && (
		window.matchMedia?.("(display-mode: fullscreen)").matches
		|| window.matchMedia?.("(display-mode: standalone)").matches
		|| (navigator as Navigator & { standalone?: boolean }).standalone === true
	)
	const visualMode = useRemakeMode()
	const bilingualState = useSyncExternalStore(bilingualManager.subscribe, bilingualManager.getSnapshot)
	const primaryNorm = normalizePrimaryLang(settings.language)
	const isZh = settings.language.startsWith('zh')
	const isZhTw = settings.language.startsWith('zh-tw')
	const isJp = settings.language === 'jp'

	const bilingualLabel = isZhTw
		? "雙語字幕"
		: isZh
			? "双语字幕"
			: isJp
				? "二言語字幕"
				: "Bilingual Subtitles"

	const bilingualCurrentValue: BilingualLang =
		bilingualState.subtitleLang !== "off" && bilingualState.subtitleLang === primaryNorm
			? "off"
			: bilingualState.subtitleLang

	const activeBilingualLang: ActiveBilingualLang | null =
		bilingualCurrentValue === "off" ? null : bilingualCurrentValue

	// Ensure furigana dictionary loads immediately for the live Settings preview when JP is selected
	useEffect(() => {
		if (activeBilingualLang === "jp" && bilingualState.furiganaMode !== "off") {
			void bilingualManager.ensureFuriganaLoaded()
		}
	}, [activeBilingualLang, bilingualState.furiganaMode])

	const bilingualOptions = useMemo(() => {
		const all: { label: string; value: BilingualLang }[] = [
			{ label: isZhTw ? "關閉" : isZh ? "关闭" : isJp ? "オフ" : "Off", value: "off" },
			{ label: isZh ? "日文" : isJp ? "日本語" : "Japanese", value: "jp" },
			{ label: isZhTw ? "簡體中文" : isZh ? "简体中文" : isJp ? "簡体字" : "简体中文", value: "zh" },
			{ label: isZhTw ? "繁體中文" : isZh ? "繁体中文" : isJp ? "繁体字" : "繁體中文", value: "zh-tw" },
			{ label: "English", value: "en" },
		]
		return all.filter((opt) => opt.value === "off" || opt.value !== primaryNorm)
	}, [isZh, isZhTw, isJp, primaryNorm])

	const furiganaOptions = useMemo<{ label: string; value: FuriganaMode }[]>(() => [
		{ label: isZhTw ? "關閉" : isZh ? "关闭" : isJp ? "オフ" : "Off", value: "off" },
		{ label: isZh ? "N5以上" : "N5+", value: "n5" },
		{ label: isZh ? "N4以上" : "N4+", value: "n4" },
		{ label: isZh ? "N3以上" : "N3+", value: "n3" },
		{ label: isZh ? "N1以上" : "N1+", value: "n1" },
		{ label: isZhTw ? "僅生僻" : isZh ? "仅生僻" : isJp ? "難読のみ" : "Rare", value: "rare" },
	], [isZh, isZhTw, isJp])

	const sizeOptions = useMemo<{ label: string; value: BilingualSize }[]>(() =>
		BILINGUAL_SIZES.map((s) => ({ label: s, value: s })),
	[])

	const colorOptions = useMemo<{ label: JSX.Element; value: BilingualColor }[]>(() => {
		const names: Record<BilingualColor, string> = isZhTw
			? { "#b9c6d6": "冰藍灰", "#cfd8e3": "淺銀白", "#9fb3c8": "靜藍灰", "#ffffff": "純白", "#ffd9a0": "暖琥珀" }
			: isZh
				? { "#b9c6d6": "冰蓝灰", "#cfd8e3": "浅银白", "#9fb3c8": "静蓝灰", "#ffffff": "纯白", "#ffd9a0": "暖琥珀" }
				: isJp
					? { "#b9c6d6": "標準", "#cfd8e3": "銀白", "#9fb3c8": "青灰", "#ffffff": "純白", "#ffd9a0": "暖色" }
					: { "#b9c6d6": "Ice", "#cfd8e3": "Silver", "#9fb3c8": "Slate", "#ffffff": "White", "#ffd9a0": "Amber" }
		return BILINGUAL_COLORS.map((hex) => ({
			value: hex,
			label: (
				<span className="bilingual-color-opt">
					<span className="color-dot" style={{ backgroundColor: hex }} aria-hidden="true" />
					<span>{names[hex]}</span>
				</span>
			),
		}))
	}, [isZh, isZhTw, isJp])

	const handleToggleUnlockAll = async (nextVal: boolean) => {
		if (nextVal && !conf.unlockEverything) {
			const confirmed = await dialog.confirm({
				text: isZh
					? "开启后将立即解锁全部画廊 CG、全结局、流程图任意选关、里线与月蚀（不会覆盖个人存档，可随时关闭恢复）。确定开启吗？"
					: "Unlock all Gallery CGs, Endings, Flowchart scenes, Far-Side routes, and Eclipse? (Reversible anytime without affecting saves.)",
				labelYes: strings.yes,
				labelNo: strings.no,
			})
			if (!confirmed) return
		}
		update('unlockEverything', nextVal)
	}
	
	const msToS = (ms: number)=>
		(ms / 1000).toLocaleString(getLocale(), { maximumSignificantDigits: 3 })

	const adjustDelay = (key: 'autoClickDelay' | 'nextPageDelay', delta: number) => {
		const newVal = Math.max(0, Math.min(MAX_DELAY, conf[key] + delta))
		update(key, newVal)
	}
	const adjustTextSpeed = (delta: number)=> {
		const i = Math.max(0, Math.min(TEXT_SPEEDS.length - 1, textSpeedIndex + delta))
		update("textSpeed", TEXT_SPEEDS[i])
	}
	const textSpeedIndex = useMemo(()=>{
		let i = TEXT_SPEEDS.indexOf(conf.textSpeed)
		if (i >= 0)
			return i
		let minDelta = Math.abs(TEXT_SPEEDS[0]-conf.textSpeed)
		let bestI = 0
		for (let i=1; i < TEXT_SPEEDS.length; i++) {
			const delta = Math.abs(TEXT_SPEEDS[i] - conf.textSpeed)
			if (delta < minDelta) {
				minDelta = delta
				bestI = i
			}
		}
		return bestI;
	}, [conf.textSpeed])

	const previewPrimary = PREVIEW_SAMPLES[primaryNorm ?? "zh"]
	const previewSub = activeBilingualLang ? PREVIEW_SAMPLES[activeBilingualLang] : ""
	const previewHasFuri = activeBilingualLang === "jp" && bilingualState.furiganaMode !== "off"

	return (
		<PageSection>
			<ConfigItem label={strings.config.language}>
				<Button
					nav-auto={1}
					className="config-btn flag"
					onClick={()=>setShowLanguage(true)}>
					{languages?.[settings.language]?.["display-name"]} +{Object.keys(languages).length - 1}
				</Button>
				<ModalLanguageSelection show={showLanguage} setShow={setShowLanguage} />
			</ConfigItem>

			<ConfigItem label={bilingualLabel}>
				<ConfigButtons<BilingualLang>
					currentValue={bilingualCurrentValue}
					onChange={(v) => { bilingualManager.subtitleLang = v }}
					btns={bilingualOptions}
				/>
			</ConfigItem>

			{activeBilingualLang && (
				<div className="sub bilingual-sub-panel">
					<div className="title">
						{isZhTw
							? "雙語顯示與注音（方案貢獻：B站UP主 空巢老郎 · 快捷鍵 Alt+B）"
							: isZh
								? "双语显示与注音（方案贡献：B站UP主 空巢老郎 · 快捷键 Alt+B）"
								: isJp
									? "二言語表示設定（Alt+B で切替）"
									: "Bilingual & Furigana Options (Contributed by 空巢老郎 · Alt+B)"}
					</div>

					{activeBilingualLang === "jp" && (
						<ConfigItem label={isZhTw ? "日文假名注音 (振り仮名)" : isZh ? "日文假名注音 (振り仮名)" : isJp ? "振り仮名" : "Japanese Furigana"}>
							<ConfigButtons<FuriganaMode>
								currentValue={bilingualState.furiganaMode}
								onChange={(v) => { bilingualManager.furiganaMode = v }}
								btns={furiganaOptions}
							/>
						</ConfigItem>
					)}

					<ConfigItem label={isZhTw ? "雙語字號" : isZh ? "双语字号" : isJp ? "字幕サイズ" : "Subtitle Size"}>
						<ConfigButtons<BilingualSize>
							currentValue={bilingualState.fontSize}
							onChange={(v) => { bilingualManager.fontSize = v }}
							btns={sizeOptions}
						/>
					</ConfigItem>

					<ConfigItem label={isZhTw ? "雙語顏色" : isZh ? "双语颜色" : isJp ? "字幕カラー" : "Subtitle Color"}>
						<ConfigButtons<BilingualColor>
							currentValue={bilingualState.color}
							onChange={(v) => { bilingualManager.color = v }}
							btns={colorOptions}
						/>
					</ConfigItem>

					<ConfigItem label={isZhTw ? "選項雙語" : isZh ? "选项双语" : isJp ? "選択肢の二言語表示" : "Bilingual Choices"}>
						<ConfigButtons<boolean>
							currentValue={bilingualState.bilingualChoices}
							onChange={(v) => { bilingualManager.bilingualChoices = v }}
							btns={[
								{ label: strings.config.on, value: true },
								{ label: strings.config.off, value: false },
							]}
						/>
					</ConfigItem>

					<ConfigItem label={isZhTw ? "效果預覽" : isZh ? "效果预览" : isJp ? "プレビュー" : "Preview"}>
						<div
							className={`bilingual-preview${previewHasFuri ? " has-furigana" : ""}`}
							style={{
								"--bilingual-size": bilingualState.fontSize,
								"--bilingual-color": bilingualState.color,
							} as CSSProperties}
						>
							<div
								className="bilingual-preview-top"
								lang={activeBilingualLang === "jp" ? "ja" : activeBilingualLang}
							>
								<BilingualText
									text={previewSub}
									subLang={activeBilingualLang}
									furiganaMode={bilingualState.furiganaMode}
									furiganaReady={bilingualState.furiganaReady}
								/>
							</div>
							<div className="bilingual-preview-main">{previewPrimary}</div>
						</div>
					</ConfigItem>
				</div>
			)}

			<ConfigItem label={strings.config.fullscreen}>
				<ConfigButtons
					currentValue={isStandalonePwa || isFullscreen}
					onChange={v => v ? fullscreen.setOn() : fullscreen.setOff()}
					btns={[
						{ label: strings.config.on, value: true },
						{ label: strings.config.off, value: false },
					]}
					disabled={!fullscreen.isSupported || isStandalonePwa}
				/>
			</ConfigItem>
			<div style={{
				fontSize: "0.78rem",
				lineHeight: 1.55,
				color: "rgba(196, 216, 245, 0.78)",
				padding: "0.15rem 0 0.6rem",
				borderBottom: "1px solid rgba(208, 226, 255, 0.12)",
			}}>
				{isZhTw
					? "平板/手機沉浸全螢幕：在瀏覽器點擊「分享 → 加入主畫面」並從桌面圖示啟動，即可隱藏左上角 × 與瀏覽器頂欄（Android/鴻蒙平板可同時隱藏系統狀態列）。"
					: isZh
						? "平板/手机沉浸全屏：在浏览器点击「分享 → 添加到主屏幕」并从桌面图标启动，即可隐藏左上角 × 与浏览器顶栏（安卓/鸿蒙平板可同时隐藏系统状态栏）。"
						: isJp
							? "タブレット／スマホの全画面表示：ブラウザの「共有 → ホーム画面に追加」から起動すると、左上の × やツールバーなしでプレイできます。"
							: "Tablet / mobile immersive fullscreen: use Share → Add to Home Screen and launch from the icon to remove browser bars and Safari's top-left × button."}
			</div>

			<ConfigItem label={strings.config.ratio}>
				<ConfigButtons
					currentValue={conf.fixedRatio}
					onChange={v => update('fixedRatio', v)}
					btns={[
						{ label: strings.config["ratio-auto"], value: ViewRatio.unconstrained },
						{ label: strings.config["ratio-4-3"], value: ViewRatio.fourByThree },
						{ label: strings.config["ratio-16-9"], value: ViewRatio.sixteenByNine }
					]}
				/>
			</ConfigItem>

			<ConfigItem label={isZh ? "画质模式 (F2)" : "Visual Mode (F2)"}>
				<ConfigButtons<VisualMode>
					currentValue={visualMode}
					onChange={v => setVisualMode(v, true)}
					btns={[
						{ label: isZh ? "月姬R 重制 (16:9)" : "Remake (16:9)", value: "remake" },
						{ label: isZh ? "原版 (4:3)" : "Original (4:3)", value: "original" },
					]}
				/>
			</ConfigItem>

			<ConfigItem label={strings.config["show-locked-content"]}>
				<ConfigButtons
					currentValue={conf.unlockEverything}
					onChange={handleToggleUnlockAll}
					btns={[
						{ label: isZh ? "全部解锁" : strings.config.on, value: true },
						{ label: isZh ? "按进度解锁" : strings.config.off, value: false },
					]}
				/>
			</ConfigItem>

			<ConfigItem label={strings.config["text-speed"].replace('%0',conf.textSpeed.toString())}>
				<ConfigRange
					min={0}
					max={TEXT_SPEEDS.length-1}
					step={1}
					value={textSpeedIndex}
					onDecrement={() => adjustTextSpeed(-1)}
					onIncrement={() => adjustTextSpeed(+1)}
					onChange={e => update('textSpeed', TEXT_SPEEDS[parseInt(e.target.value)])}
				/>
				<div className="text-speed-preview">
					<span className="placeholder" aria-hidden>{strings.config["text-speed-test"]}</span>
					<span>
						<BBTypeWriter key={conf.textSpeed} text={strings.config["text-speed-test"]} charDelay={conf.textSpeed}/>
					</span>
				</div>
			</ConfigItem>

			<ConfigItem label={strings.config["auto-play-delay-text"].replace('%0',msToS(conf.autoClickDelay))}>
				<ConfigRange
					min={0}
					max={MAX_DELAY}
					step={DELAY_STEP}
					value={conf.autoClickDelay}
					onDecrement={() => adjustDelay('autoClickDelay', -DELAY_STEP)}
					onIncrement={() => adjustDelay('autoClickDelay', DELAY_STEP)}
					onChange={e => update('autoClickDelay', parseInt(e.target.value))}
				/>
			</ConfigItem>

			<ConfigItem label={strings.config["auto-play-delay-page"].replace('%0',msToS(conf.nextPageDelay))}>
				<ConfigRange
					min={0}
					max={MAX_DELAY}
					step={DELAY_STEP}
					value={conf.nextPageDelay}
					onDecrement={() => adjustDelay('nextPageDelay', -DELAY_STEP)}
					onIncrement={() => adjustDelay('nextPageDelay', DELAY_STEP)}
					onChange={e => update('nextPageDelay', parseInt(e.target.value))}
				/>
			</ConfigItem>

			<ResetButton onClick={() => {
				reset()
				bilingualManager.resetPreference()
			}} />
		</PageSection>
	)
}

export default ConfigGameTab