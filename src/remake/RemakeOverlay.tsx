import { useEffect, useRef, useState } from "react"
import classNames from "classnames"
import { settings } from "engine/settings"
import { toggleVisualMode, useRemakeState } from "./remakeStore"

const TOAST_DURATION_MS = 1600

const RemakeOverlay = () => {
	const { visualMode, toggleTick } = useRemakeState()
	const [visible, setVisible] = useState(false)
	const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
	const lastTickRef = useRef(toggleTick)

	useEffect(() => {
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key !== "F2" || event.repeat) return
			event.preventDefault()
			toggleVisualMode()
		}
		window.addEventListener("keydown", onKeyDown, { capture: true })
		return () => {
			window.removeEventListener("keydown", onKeyDown, { capture: true })
		}
	}, [])

	useEffect(() => {
		if (toggleTick === lastTickRef.current) return
		lastTickRef.current = toggleTick
		setVisible(true)
		if (timerRef.current) {
			clearTimeout(timerRef.current)
		}
		timerRef.current = setTimeout(() => {
			setVisible(false)
			timerRef.current = null
		}, TOAST_DURATION_MS)
	}, [toggleTick])

	useEffect(() => {
		return () => {
			if (timerRef.current) {
				clearTimeout(timerRef.current)
			}
		}
	}, [])

	if (!visible) return null

	const isRemake = visualMode === "remake"
	const lang = (settings.language || "").toLowerCase()
	const isEn = lang.startsWith("en")
	const isJp = lang === "jp" || lang.startsWith("ja")
	const isTw = lang.startsWith("zh-tw")
	const label = isRemake
		? isEn
			? "Remake Visuals (16:9) · Press F2 for Original"
			: isJp
				? "リマスター画質 (16:9) · F2でオリジナル切替"
				: isTw
					? "月姬R 重製畫質 (16:9) · F2 切換原版"
					: "月姬R 重制画质 (16:9) · F2 切换原版"
		: isEn
			? "Original Visuals (4:3) · Press F2 for Remake"
			: isJp
				? "オリジナル画質 (4:3) · F2でリマスター切替"
				: isTw
					? "原版畫質 (4:3) · F2 切換重製"
					: "原版画质 (4:3) · F2 切换重制"

	return (
		<div
			className={classNames("remake-toast", isRemake ? "is-remake" : "is-original")}
			role="status"
			aria-live="polite"
		>
			<span className="remake-toast__dot" aria-hidden="true" />
			<span className="remake-toast__text">{label}</span>
		</div>
	)
}

export default RemakeOverlay
