import { useEffect, useState } from 'react'
import '@features/title-menu/styles/title-menu.scss'
import * as m from "motion/react-m"
import { retryLanguageLoad, useStrings } from 'translation/lang'
import { settings } from 'engine/settings'
import { APP_INFO } from 'app/utils/constants'

const DisclaimerScreen = ({ onAccept }: { onAccept?: () => void }) => {
	const strings = useStrings()
	const [slowLoadHint, setSlowLoadHint] = useState(false)
	const [retryingLang, setRetryingLang] = useState(false)
	const [dismissed, setDismissed] = useState(false)
	const langPending = !strings.id

	useEffect(() => {
		if (!langPending) {
			setSlowLoadHint(false)
			setRetryingLang(false)
			return
		}
		const t = setTimeout(() => setSlowLoadHint(true), 3500)
		return () => clearTimeout(t)
	}, [langPending])

	useEffect(() => {
		const onKeyDown = (e: KeyboardEvent) => {
			if (e.key === 'Enter' || e.key === ' ') {
				e.preventDefault()
				e.stopPropagation()
				dismissDisclaimer()
			}
		}
		window.addEventListener('keydown', onKeyDown, true)
		return () => window.removeEventListener('keydown', onKeyDown, true)
	}, [])

	const dismissDisclaimer = () => {
		setDismissed(true)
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
			exit={{ opacity: 0, transition: { duration: 0.35 } }}
			onClick={dismissDisclaimer}
			style={{ position: 'fixed', inset: 0, zIndex: 100, pointerEvents: dismissed ? 'none' : 'auto' }}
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
					{langPending && slowLoadHint && (
						<p
							onClick={(e) => e.stopPropagation()}
							style={{
								marginTop: '10px',
								padding: '10px 12px',
								borderRadius: '8px',
								background: 'rgba(18, 52, 118, 0.55)',
								border: '1px solid rgba(124, 198, 255, 0.36)',
								fontSize: '0.84em',
								color: '#d9ecff',
							}}
						>
							正在连接本地服务加载语言数据… 若在安卓/iOS 平板或手机上等待较久，请确认 Termux / a-Shell 未被系统冻结，建议在系统设置允许 Termux 后台运行并开启 Wakelock。
							<br />
							<button
								type="button"
								disabled={retryingLang}
								onClick={() => {
									setRetryingLang(true)
									void retryLanguageLoad().finally(() => setRetryingLang(false))
								}}
								style={{
									marginTop: '8px',
									padding: '6px 14px',
									borderRadius: '6px',
									border: '1px solid rgba(140, 212, 255, 0.5)',
									background: 'rgba(29, 134, 232, 0.85)',
									color: '#fff',
									cursor: retryingLang ? 'wait' : 'pointer',
									fontWeight: 600,
								}}
							>
								{retryingLang ? '正在重新连接…' : '重新连接本地服务'}
							</button>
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
