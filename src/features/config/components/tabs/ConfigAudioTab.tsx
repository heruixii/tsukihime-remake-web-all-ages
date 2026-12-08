import { ReactNode, useState, useSyncExternalStore } from "react"
import { MdOutlineVolumeOff, MdOutlineVolumeUp } from "react-icons/md"
import { PageSection } from "@tsukiweb/common/ui-core"
import { negative } from "@tsukiweb/common/utils/utils"
import { bb } from "@tsukiweb/common/utils/Bbcode"
import { useConfig } from "@tsukiweb/common/hooks/useConfig";
import { useStrings } from "translation/lang";
import { ConfigButtons, ConfigIconButton, ConfigItem, ConfigRange, ResetButton } from "../ConfigControls";
import ConfigModal from "../ConfigModal";
import { settings } from "engine/settings";
import { ShikiVoiceMode, voiceManager } from "engine/voice";

const ConfigAudioTab = () => {
	const strings = useStrings()
	const { conf, update, reset } = useConfig(settings, ['volume', 'trackSource', 'autoMute'])
	const [modal, setModal] = useState<{show: boolean, content: ReactNode}>({show: false, content: undefined})
	const voiceState = useSyncExternalStore(voiceManager.subscribe, voiceManager.getSnapshot)
	const isZh = settings.language.startsWith('zh')
	type VolumeKey = Extract<keyof typeof conf.volume, string>

	const volumeNames: Partial<Record<VolumeKey, string>> = {
		'master': strings.config["volume-master"],
		'track': strings.config["volume-track"],
		'se': strings.config["volume-se"],
		'voice': strings.config["volume-voice"] || "角色语音",
		'titleTrack': strings.config["volume-title-track"],
		'systemSE': strings.config["volume-system-se"]
	}

	const updateVol = (key: VolumeKey, val: number) => {
		const nextVol = { ...conf.volume, [key]: val }
		update('volume', nextVol)
	}

	const adjustVolume = (key: VolumeKey, newAbs: number) => {
		const sign = Math.sign(conf.volume[key]) || 1
		const clampedAbs = Math.max(0, Math.min(10, newAbs))

		updateVol(key, sign * clampedAbs)
	}

	return (
		<PageSection>
			{(Object.keys(volumeNames) as VolumeKey[]).map(key=>
				<ConfigItem key={key} label={volumeNames[key]}>
					<ConfigRange
						min={0}
						max={10}
						step={1}
						value={Math.abs(conf.volume[key])}
						onDecrement={() => adjustVolume(key, Math.abs(conf.volume[key]) - 1)}
						onIncrement={() => adjustVolume(key, Math.abs(conf.volume[key]) + 1)}
						onChange={e => adjustVolume(key, parseInt(e.target.value))}
					>
						<ConfigIconButton
							onClick={()=> updateVol(key, -conf.volume[key])}
							icon={negative(conf.volume[key])
								? <MdOutlineVolumeOff aria-label="mute" className="off" />
								: <MdOutlineVolumeUp aria-label="unmute" />
							}
						>
						</ConfigIconButton>
					</ConfigRange>
				</ConfigItem>
			)}
			
			<ConfigItem
				label={strings.config["track-source"]}
				helpAction={()=>setModal({show: true, content:
					<>
						<h2>{strings.config["track-source"]}</h2>
						<ul>
						{strings.config["track-source-help"].map((txt, i) =>
							<li key={i}>{bb(txt)}</li>
						)}
						</ul>
					</>
				})}
			>
				<ConfigButtons
					currentValue={conf.trackSource}
					onChange={v => update('trackSource', v)}
					btns={Object.entries(strings.config["track-sources"]).map(
						([id, name])=> ({label: name, value: id as typeof conf.trackSource}))}
				/>
			</ConfigItem>

			<ConfigItem label={strings.config['auto-mute']}>
				<ConfigButtons
					currentValue={conf.autoMute}
					onChange={v => update('autoMute', v)}
					btns={[
						{ label: strings.config.on, value: true },
						{ label: strings.config.off, value: false },
					]}
				/>
			</ConfigItem>

			<ConfigItem label={isZh ? "自动模式等待语音播完" : "Auto-Play Wait for Voice"}>
				<ConfigButtons
					currentValue={voiceState.autoPlayWaitForVoice}
					onChange={(v: boolean) => { voiceManager.autoPlayWaitForVoice = v }}
					btns={[
						{ label: strings.config.on, value: true },
						{ label: strings.config.off, value: false },
					]}
				/>
			</ConfigItem>

			<ConfigItem
				label={
					settings.language === "zh-tw-yueji_yeren_hanhua_zu"
						? "有聲長句連貫顯示"
						: isZh
							? "有声长句连贯显示"
							: settings.language === "jp"
								? "ボイス付き長文の連続表示"
								: "Continuous Voiced Dialogue"
				}
			>
				<ConfigButtons
					currentValue={voiceState.continuousVoicedQuote}
					onChange={(v: boolean) => { voiceManager.continuousVoicedQuote = v }}
					btns={[
						{ label: strings.config.on, value: true },
						{ label: strings.config.off, value: false },
					]}
				/>
			</ConfigItem>

			<ConfigItem label={isZh ? "主角志贵语音" : "Protagonist (Shiki) Voice"}>
				<ConfigButtons
					currentValue={voiceState.shikiVoiceMode}
					onChange={(v: ShikiVoiceMode) => { voiceManager.shikiVoiceMode = v }}
					btns={[
						{ label: isZh ? "仅官配高光" : "Official Highlights", value: "official" as ShikiVoiceMode },
						{ label: isZh ? "静音（经典无声）" : "Muted (Classic)", value: "mute" as ShikiVoiceMode },
					]}
				/>
			</ConfigItem>

			<ResetButton onClick={() => {
				reset()
				voiceManager.resetPreferences()
			}} />

			<ConfigModal modal={modal} setModal={setModal} />
		</PageSection>
	)
}

export default ConfigAudioTab