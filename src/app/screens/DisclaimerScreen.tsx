import { useEffect } from 'react'
import '@features/title-menu/styles/title-menu.scss'
import * as m from "motion/react-m"
import { useStrings } from 'translation/lang'
import { settings } from 'engine/settings'
import { APP_INFO } from 'app/utils/constants'

const DisclaimerScreen = ({ onAccept }: { onAccept?: () => void }) => {
	const strings = useStrings()

	useEffect(() => {
		const onKeyDown = (e: KeyboardEvent) => {
			if (e.key === 'Enter' || e.key === ' ') dismissDisclaimer()
		}
		window.addEventListener('keydown', onKeyDown)
		return () => window.removeEventListener('keydown', onKeyDown)
	}, [])

	const dismissDisclaimer = () => {
		delete document.documentElement.dataset.preloading
		if (onAccept) onAccept()
	}

	const isEn = settings.language === "en-mm"
	const isJp = settings.language === "jp"
	const isTw = settings.language === "zh-tw-yueji_yeren_hanhua_zu"
	const hint = isEn
		? "All-Ages Edition (R18 removed) · Click anywhere to enter"
		: isJp
			? "全年齢版（R18シーン・ボイス削除済） · 画面をクリックして進む"
			: isTw
				? "全年齡版（已下架 R18 場景與語音）並知悉非營利聲明 · 點擊任意處進入"
				: "全年龄版（已下架全部 R18 场景与语音）并知悉非营利免责声明 · 点击任意处进入"

	return (
		<m.div
			className="page" id="disclaimer"
			exit={{ opacity: 0, transition: { duration: 0.9 } }}
			onClick={dismissDisclaimer}
			style={{ position: 'fixed', inset: 0, zIndex: 100 }}
		>
			<div className="box">
				<div className="brand-kicker">
					{isEn
						? `${APP_INFO.TITLE_EN} · UNOFFICIAL FAN NOTICE`
						: isJp
							? "月 姫 · リ マ ス タ ー  ｜  非 営 利 フ ァ ン 制 作 声 明"
							: isTw
								? "月 姬 · 重 製 版  ｜  非 營 利 同 人 與 免 責 聲 明"
								: "月 姬 · 重 制 版  ｜  非 营 利 同 人 与 免 责 声 明"}
				</div>
				<div className="messages">
					{strings.disclaimer.map((txt, i) =>
						<p key={i} className={i === strings.disclaimer.length - 1 ? "age-gate" : undefined}>
							{txt}
						</p>
					)}
				</div>
				<div className="decorator" aria-hidden />
				<div className="continue-hint">{hint}</div>
			</div>
		</m.div>
	)
}

export default DisclaimerScreen
