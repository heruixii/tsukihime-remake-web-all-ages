import { ReactNode, useState } from "react"
import { MdCheckCircleOutline, MdDeleteForever, MdDownload, MdFileUpload, MdSync } from "react-icons/md"
import { Button, PageSection } from "@tsukiweb/common/ui-core"
import { bb } from "@tsukiweb/common/utils/Bbcode"
import { dialog } from "@tsukiweb/common/ui-core/components/ModalPrompt"
import { polyfillCountryFlagEmojis } from "@tsukiweb/common/utils/flagsPolyfill"
import { useConfig } from "@tsukiweb/common/hooks/useConfig";
import { exportGameData, importGameData, settings } from "engine/settings";
import { history } from "engine/history";
import { clearLocalDiskSave, flushLocalDiskSaveNow, useLocalSaveSyncState } from "engine/localSaveSync";
import { getLocale, useStrings } from "translation/lang";
import { savesManager } from "engine/savestates";
import { ConfigButtons, ConfigItem, ResetButton } from "../ConfigControls";
import ConfigModal from "../ConfigModal";
import { defaultFonts, useLanguageFonts } from "../../languageFonts"
import FontSelector from "../FontSelector";
import { FULLSAVE_EXT, SAVE_EXT } from "app/utils/constants";
import { useRemakeState } from "remake/remakeStore";

let flagSupportChecked = false
function msToS(ms: number) {
	return (ms / 1000).toLocaleString(getLocale(), { maximumSignificantDigits: 3 })
}

const ConfigAdvancedTab = () => {
	const strings = useStrings()
	useRemakeState()
	const localSaveState = useLocalSaveSyncState()
	const [syncingNow, setSyncingNow] = useState(false)
	const [modal, setModal] = useState<{show: boolean, content: ReactNode}>({show: false, content: undefined})
	const isZh = settings.language.startsWith("zh")

	const { setFonts } = useLanguageFonts()
	const [fontResetKey, setFontResetKey] = useState(0)
	const { conf, update, reset } = useConfig(settings,
		['smoothFlashes', 'flowchartBadges', 'unlockEverything'])
		

	if (!flagSupportChecked) {
		polyfillCountryFlagEmojis()
		flagSupportChecked = true
	}

	const exportData = () => {
		exportGameData()
	}

	const importData = () => {
		importGameData(`.${FULLSAVE_EXT},.${SAVE_EXT}`)
	}

	const eraseData = async () => {
		const confirmed = await dialog.confirm({
			text: strings.config["data-erase-warning"],
			labelYes: strings.yes,
			labelNo: strings.no,
			color: "#ab0000"
		})
		if (confirmed) {
			await clearLocalDiskSave()
			savesManager.clear()
			history.clear()
			try { sessionStorage.removeItem("history") } catch { /* ignore */ }
			setTimeout(async ()=> {
				localStorage.clear()
				await dialog.alert({
					text: strings.config["data-erase-confirm"],
					labelOk: strings.ok,
				})
			}, 10) // leave room for asynchronous callbacks (if any) to complete
		}
	}

	const syncDiskNow = async () => {
		setSyncingNow(true)
		try {
			await flushLocalDiskSaveNow()
		} finally {
			setSyncingNow(false)
		}
	}

	return (
		<PageSection>
			<ConfigItem
				label={strings.config["smooth-flashes"].replace('%0',msToS(conf.smoothFlashes))}
				helpAction={()=>setModal({show: true, content:
					<>
						<h2>{strings.config["smooth-flashes"]}</h2>
						{strings.config["smooth-flashes-help"].map((txt, i) =>
							<p key={i}>{bb(txt
								.replace('%0', strings.config["smooth-flashes-low"])
								.replace('%1', strings.config["smooth-flashes-high"])
							)}</p>
						)}
					</>
				})}>
				<ConfigButtons
					currentValue={conf.smoothFlashes}
					onChange={v => update('smoothFlashes', v)}
					btns={[
						{label: strings.config.off, value: 0},
						{label: strings.config["smooth-flashes-low"], value: 80},
						{label: strings.config["smooth-flashes-high"], value: 150},
					]}
				/>
			</ConfigItem>

			<ConfigItem
				id="font-settings"
				label={strings.config["game-font"]}
				helpAction={()=>setModal({show: true, content:
					<>
						<h2>{strings.config["game-font"]}</h2>
						{strings.config["game-font-help"].map((txt, i) =>
							<p key={i}>{bb(txt.replace('%0', `[url='https://fonts.google.com/']Google Fonts[/url]`))}</p>
						)}
					</>
				})}>
				<FontSelector key={fontResetKey} />
			</ConfigItem>

			<ConfigItem
				label={strings.config["display-badges"]}
			>
				<ConfigButtons
					currentValue={conf.flowchartBadges}
					onChange={v => update('flowchartBadges', v)}
					btns={[
						{ label: strings.config.on, value: true },
						{ label: strings.config.off, value: false },
					]}
				/>
			</ConfigItem>

			<ConfigItem
				label={strings.config["show-locked-content"]}
				helpAction={()=>setModal({show: true, content:
					<>
						<h2>{strings.config["show-locked-content"]}</h2>
						{strings.config["show-locked-content-help"].map((txt, i) =>
							<p key={i}>{bb(txt)}</p>
						)}
					</>
				})}>
				<ConfigButtons
					currentValue={conf.unlockEverything}
					onChange={v => update('unlockEverything', v)}
					btns={[
						{ label: strings.yes, value: true },
						{ label: strings.no, value: false },
					]}
				/>
			</ConfigItem>

			<ConfigItem label={strings.config.data}>
				<div className="config-btns">
					<Button className="config-btn"
						onClick={importData}
						title={`.${FULLSAVE_EXT}, .${SAVE_EXT}`}
						nav-auto={1}>
						<MdFileUpload aria-hidden /> {strings.config["data-import"]}
					</Button>
					<Button className="config-btn"
						onClick={exportData}
						nav-auto={1}>
						<MdDownload aria-hidden /> {strings.config["data-export"]}
					</Button>
					<Button className="config-btn erase"
						onClick={eraseData}
						nav-auto={1}>
						<MdDeleteForever aria-hidden /> {strings.config["data-erase"]}
					</Button>
				</div>
				{localSaveState.ready && (
					<div
						className="local-save-sync-status"
						style={{
							marginTop: "0.55rem",
							fontSize: "0.82rem",
							color: localSaveState.mode === "disk" ? "#9be7b0" : "var(--text-muted)",
							display: "flex",
							alignItems: "center",
							flexWrap: "wrap",
							gap: "0.5rem",
						}}
					>
						{localSaveState.mode === "disk" ? (
							<>
								<MdCheckCircleOutline aria-hidden style={{ flex: "none" }} />
								<span>
									{isZh
										? `已开启本地磁盘自动存档（saves/tsukihime_autosave.thfull）${
											localSaveState.lastSyncedAt
												? ` · 最近同步 ${new Date(localSaveState.lastSyncedAt).toLocaleTimeString()}`
												: ""
										}`
										: `Auto Disk Save active (saves/tsukihime_autosave.thfull)${
											localSaveState.lastSyncedAt
												? ` · synced ${new Date(localSaveState.lastSyncedAt).toLocaleTimeString()}`
												: ""
										}`}
								</span>
								<Button
									className="config-btn"
									style={{ padding: "0.18rem 0.55rem", fontSize: "0.78rem" }}
									onClick={syncDiskNow}
									disabled={syncingNow}
								>
									<MdSync aria-hidden /> {isZh ? (syncingNow ? "同步中..." : "立即落盘") : (syncingNow ? "Syncing..." : "Sync Now")}
								</Button>
							</>
						) : (
							<span>
								{isZh
									? "当前为浏览器存储模式（建议使用自带启动器 server/local_server.py 开启本地磁盘永久存档）"
									: "Browser storage mode (run bundled server/local_server.py to enable automatic disk saves)"}
							</span>
						)}
					</div>
				)}
			</ConfigItem>

			<ResetButton onClick={() => {
				reset()
				setFonts(defaultFonts)
				setFontResetKey(key => key + 1)
			}} />

			<ConfigModal modal={modal} setModal={setModal} />
		</PageSection>
	)
}

export default ConfigAdvancedTab