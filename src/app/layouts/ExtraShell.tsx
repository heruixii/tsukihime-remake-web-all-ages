import * as m from "motion/react-m"
import { AnimatePresence } from "motion/react"
import { PropsWithChildren, useEffect, useRef } from "react"
import "../../features/title-menu/styles/extra.scss"
import { useStrings } from "translation/lang"
import { useLocation } from "wouter"
import { BackButton, HintsBar, PageHeader, PageSwitcher, PageTitle, TitleMenuButton } from "@tsukiweb/common/ui-core"
import { dialog } from "@tsukiweb/common/ui-core/components/ModalPrompt"
import { useObserved } from "@tsukiweb/common/utils/Observer"
import { audio } from "engine/audio"
import { settings } from "engine/settings"
import { useEclipseUnlocked } from "features/endings/hooks/useEclipseUnlocked";
import { SCREEN, displayMode } from "app/utils/display";
import { useDefaultNavBack, useNavBackRef } from "@tsukiweb/common/hooks"
import { preloadRoute } from "app/utils/routePreload"

type ExtraPage = {
	screen: SCREEN
	id: string
	label: string
	attention?: boolean
}

function back() {
	displayMode.screen = SCREEN.TITLE
}

function useExtraPages(): ExtraPage[] {
	const strings = useStrings()
	const { eclipseUnlocked } = useEclipseUnlocked()
	return [
		{ screen: SCREEN.GALLERY, id: "extra-gallery", label: strings.extra.gallery },
		{ screen: SCREEN.ENDINGS, id: "extra-endings", label: strings.extra.endings, attention: eclipseUnlocked },
		{ screen: SCREEN.SCENES, id: "extra-scenes", label: strings.extra.scenes },
		{ screen: SCREEN.PLUS_DISC, id: "extra-plus-disc", label: "Plus-Disc" },
	]
}

function useUnlockAllToggle() {
	const strings = useStrings()
	const [unlocked, setUnlocked] = useObserved(settings, 'unlockEverything')
	const isZh = settings.language.startsWith('zh')

	const toggleUnlockAll = async () => {
		if (!unlocked) {
			const ok = await dialog.confirm({
				text: isZh
					? "开启后将立即解锁全部画廊 CG、全结局、流程图任意选关、里线与月蚀（不影响已有存档，随时可关闭恢复）。确定一键全解锁吗？"
					: "Unlock all CGs, Endings, Flowchart scenes, Far-Side routes, and Eclipse? (Reversible anytime without affecting saves.)",
				labelYes: strings.yes,
				labelNo: strings.no,
			})
			if (!ok) return
			setUnlocked(true)
		} else {
			setUnlocked(false)
		}
	}

	return { unlocked, isZh, toggleUnlockAll }
}

const ExtraShell = ({ children }: PropsWithChildren) => {
	const [location, navigate] = useLocation()
	const strings = useStrings()
	const pages = useExtraPages()
	const { unlocked, isZh, toggleUnlockAll } = useUnlockAllToggle()
	const extraLocation = useRef(location)
	if (pages.some(({ screen }) => location.startsWith(screen)))
		extraLocation.current = location
	const currentPage = "/" + extraLocation.current.split("/")[1]

	const contentBack = () => {
		if (!document.body.classList.contains("keyboard-navigating"))
			return back()
		const currentPage = "/" + window.location.pathname.split("/")[1]
		document.querySelector<HTMLElement>(`#extra-${currentPage.slice(1)}`)?.focus()
	}

	const navBackRef = useNavBackRef(contentBack)

	useDefaultNavBack(back)

	useEffect(()=> {
		const handleKeyDown = (event: KeyboardEvent) => {
			if (event.key === "Escape") {
				if (event.defaultPrevented || document.querySelector(".yarl__root, [role='dialog'], .modal-container, .modal")) {
					return
				}
				back()
			}
		}
		window.addEventListener("keydown", handleKeyDown)
		return () => {
			window.removeEventListener("keydown", handleKeyDown)
		}
	}, [])

	return (
		<m.div
			id="extra"
			initial={{opacity: 0}}
			animate={{opacity: 1, transition: {duration: 0.14, ease: "easeOut"}}}
			exit={{opacity: 0, transition: {duration: 0.08, ease: "easeIn"}}}>
			<div className="extra-dusk-bg" aria-hidden />

			<PageHeader className="extra-header"
				title={pages.find(({ screen }) => screen === currentPage)?.label ?? strings.title.extra} />

			<AnimatePresence mode="wait" initial={false}>
				<m.main
					className="extra-content"
					ref={navBackRef}
					initial={{opacity: 0}}
					animate={{opacity: 1, transition: {duration: 0.14, ease: "easeOut"}}}
					exit={{opacity: 0, transition: {duration: 0.08, ease: "easeIn"}}}
					key={`${extraLocation.current}-${unlocked ? "u" : "l"}`}
				>
					{children}
				</m.main>
			</AnimatePresence>

			<ExtraMenu
				pages={pages}
				currentPage={currentPage}
				navigate={navigate}
				unlocked={unlocked}
				isZh={isZh}
				toggleUnlockAll={toggleUnlockAll}
			/>

			<HintsBar className="extra-footer" audio={audio} onBack={()=>navigate(SCREEN.TITLE)}>
				<PageSwitcher className="extra-switcher" audio={audio}
					pages={pages.map(({ screen, label, attention }) => ({ value: screen, label, attention }))}
					selected={currentPage}
					onSelect={navigate} />
				<button
					type="button"
					className={`extra-unlock-mobile${unlocked ? " unlocked" : ""}`}
					onClick={() => void toggleUnlockAll()}
					title={isZh ? "一键解锁全 CG、全结局与全流程图（可随时关闭）" : "Toggle Unlock All CGs / Endings / Scenes"}
				>
					{unlocked
						? (isZh ? "✓ 全解锁" : "✓ Unlocked")
						: (isZh ? "全解锁" : "Unlock All")}
				</button>
			</HintsBar>
		</m.div>
	)
}

export default ExtraShell

type MenuProps = {
	pages: ExtraPage[]
	currentPage: string
	navigate: (screen: string) => void
	unlocked: boolean
	isZh: boolean
	toggleUnlockAll: () => Promise<void>
}

const ExtraMenu = ({ pages, currentPage, navigate, unlocked, isZh, toggleUnlockAll }: MenuProps) => {
	const strings = useStrings()

	return (
		<div className="extra-menu">
			<PageTitle>
				{strings.title.extra}
			</PageTitle>
			<div className="menus" role="tablist">
				{pages.map(({ screen, id, label, attention }) =>
					<TitleMenuButton key={id} id={id}
						audio={audio}
						onPointerEnter={() => preloadRoute(screen)}
						onTouchStart={() => preloadRoute(screen)}
						onClick={()=>navigate(screen)}
						active={currentPage === screen}
						aria-selected={currentPage === screen}
						attention={attention}
						role="tab"
						nav-auto={1}>
						{label}
					</TitleMenuButton>
				)}
				<button
					type="button"
					className={`extra-unlock-toggle${unlocked ? " unlocked" : ""}`}
					onClick={() => void toggleUnlockAll()}
					title={isZh ? "一键解锁全 CG、全结局与全流程图（可随时关闭）" : "Toggle Unlock All CGs / Endings / Scenes"}
					nav-auto={1}
				>
					{unlocked
						? (isZh ? "✓ 已全解锁（点此恢复）" : "✓ All Unlocked")
						: (isZh ? "一键解锁全 CG/剧情" : "Unlock All Content")}
				</button>
			</div>
			<div className="back-action">
				<BackButton compact audio={audio} onClick={()=>navigate(SCREEN.TITLE)} nav-auto={1} />
			</div>
		</div>
	)
}
