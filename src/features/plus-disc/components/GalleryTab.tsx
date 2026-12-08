import { settings } from "engine/settings"
import { SCREEN } from "app/utils/display"
import { useLocation } from "wouter"
import { Button } from "@tsukiweb/common/ui-core"

const GalleryTab = () => {
	const [, navigate] = useLocation()
	const lang = (settings.language || "").toLowerCase()
	const isZhTw = lang.startsWith("zh-tw")
	const isZh = lang.startsWith("zh")
	const isJp = lang === "jp" || lang.startsWith("ja")

	const title = isZhTw
		? "PLUS-DISC 特典壁紙未隨輕量網頁版打包"
		: isZh
			? "PLUS-DISC 特典壁纸未随轻量网页版打包"
			: isJp
				? "PLUS-DISC 特典壁紙は軽量Web版に同梱されていません"
				: "Plus-Disc bonus wallpapers are not bundled in the lightweight web build"

	const desc = isZhTw
		? "本篇 5 條主線共 172 張 16:9 重製畫廊 CG 均已完整收錄，可前往左側「畫廊」瀏覽。"
		: isZh
			? "本篇 5 条主线共 172 张 16:9 重制画廊 CG 均已完整收录，可前往左侧「画廊」浏览。"
			: isJp
				? "本編全5ルートの16:9リマスターCG（全172枚）は左メニュー「ギャラリー」から閲覧できます。"
				: "All 172 remastered 16:9 CGs from the 5 main routes are available in the main Gallery."

	const cta = isZhTw ? "前往本篇畫廊" : isZh ? "前往本篇画廊" : isJp ? "本編ギャラリーへ" : "Open Main Gallery"

	return (
		<div
			className="pd-gallery-notice"
			style={{
				padding: "1.6rem 1.4rem",
				marginInline: "var(--page-padding)",
				borderRadius: "8px",
				border: "1px solid rgba(242, 236, 255, 0.24)",
				background: "rgba(16, 12, 34, 0.56)",
				color: "rgba(242, 240, 252, 0.9)",
				display: "flex",
				flexDirection: "column",
				gap: "0.75rem",
				alignItems: "flex-start",
			}}
		>
			<div style={{ fontSize: "1.05em", fontWeight: 600 }}>{title}</div>
			<div style={{ fontSize: "0.92em", opacity: 0.84, lineHeight: 1.55 }}>{desc}</div>
			<Button onClick={() => navigate(SCREEN.GALLERY)} nav-auto={1}>
				{cta}
			</Button>
		</div>
	)
}

export default GalleryTab
