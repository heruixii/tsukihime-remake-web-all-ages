import '@features/title-menu/styles/title-menu.scss'
import * as m from "motion/react-m"
import { MdOutlineVolumeOff, MdOutlineVolumeUp } from 'react-icons/md'
import { useObserved } from '@tsukiweb/common/utils/Observer'
import { useLocation } from "wouter"
import { history } from 'engine/history'
import { TitleMenuButton } from '@tsukiweb/common/ui-core'
import { dialog } from '@tsukiweb/common/ui-core/components/ModalPrompt'
import classNames from "classnames"
import { audio } from "engine/audio"
import { useEffect, useState } from "react"
import { useEclipseUnlocked } from "features/endings/hooks/useEclipseUnlocked"
import { continueGame, newGame, playScene, savesManager } from "engine/savestates"
import { subscribeLocalSaveSync } from "engine/localSaveSync"
import { prefetchSceneEntry } from "engine/scenePrefetch"
import { preloadRoute } from "app/utils/routePreload"
import { exportGameData, importGameData, settings } from "engine/settings"
import AppInfo from "features/title-menu/components/AppInfo"
import ChangelogButton from "features/title-menu/components/ChangelogModal"
import TranslationSwitch from "features/title-menu/components/TranslationSwitch"
import { useStrings } from "translation/lang"
import { SCREEN } from "app/utils/display"
import { useScreenAutoNavigate } from "app/hooks"
import { APP_INFO, FULLSAVE_EXT, SAVE_EXT } from "app/utils/constants"


/**
 * Authentic 2000 Original Tsukihime vertical calligraphic kanji ("月 姫").
 * Paths preserved faithfully from game-logo.svg; color dynamically switches
 * between midnight ink-blue (title1 full moon) and luminous white (title2 eclipse).
 */
const TsukihimeCalligraphy = () => (
	<svg
		className="kanji-mark"
		viewBox="154 -8 192 528"
		role="img"
		aria-label="月姫"
		xmlns="http://www.w3.org/2000/svg"
	>
		<g className="kanji-paths">
			<path d="m293-3.18c-0.652 0.564-1.09 1.21-1.46 1.92-0.741 1.42-1.24 3.14-1.68 5.31-5e-3 0.026-0.01 0.052-0.0137 0.0781-0.143 0.846-0.0972 1.47-0.139 2.24-13.5-1.95-26.8-3.23-40.3-3.23-13.1 0-25.7 0.796-38.3 2.27-0.483-1.72-1.03-3.28-1.8-4.51-1.08-1.74-2.88-3.19-5.03-3.19-1.5 0-2.86 0.885-3.67 1.91-0.817 1.02-1.34 2.24-1.79 3.69-0.901 2.9-1.44 6.84-1.72 12-3e-3 0.0455-4e-3 0.0911-4e-3 0.137v120c0 20-1.64 41.1-4.92 62.7-6.7e-4 5e-3 -1e-3 0.0104-2e-3 0.0156-2.73 18.9-6.98 35.5-12.5 50.3-0.56 1.49-0.0206 3.54 0.59 4.7 0.653 1.24 2.35 2.29 3.7 2.17 2.33-0.208 4.45-0.541 5.5-2.37 7.2-12.5 12.6-28.2 16.8-47.4 4.2-17.2 6.39-40.7 6.39-71.2v-61.7h73.4c-0.216 10.1-0.256 20.1-0.256 30.1 0 39.6 1.1 71.7 3.31 96.5 2.21 24.8 5.11 42.2 10.1 52.4 1.06 2.17 4.32 3.62 6.43 3.65 0.972 0.0128 2.39-0.515 3.06-1.54 0.8-1.22 1.02-2.43 0.777-3.64-4.65-22.6-7.65-71.6-7.65-146v-0.016c-0.275-39.1-0.275-72-0.275-99.2 0-2.26-0.245-4.15-1.1-5.79-0.859-1.64-2.77-2.94-4.25-2.94-1.48 1.9e-4 -2.45 0.454-3.1 1.02zm-44.1 20c13.4 0 26.5 0.766 39.7 1.98-0.338 4.16-0.584 8.09-0.783 11.8h-75.2v-12.8c11.9-0.507 24-0.992 36.3-0.992zm-36.3 27.5h74.4c-0.352 4.79-0.561 9.53-0.613 14.3h-73.8z" />
			<path d="m194 269c-1.94 1.16-3.11 3.35-3.42 5.63s-0.965 5.2-1.62 7.94h-13.4c-2.95 0-5.32 0.379-7.24 1.53-1.92 1.15-3.1 3.36-3.1 5.51 0 2 1.11 4.09 2.87 5.14 1.76 1.06 3.86 1.37 6.4 1.37h11.2c-5.05 17.5-11.9 37.9-21.1 62.3l0.0703-0.17c-1.78 3.82-2.39 7.44-2.39 10.7-3.5e-4 0.0521 9.6e-4 0.104 4e-3 0.156 0.303 4.81 2.19 9.13 5.39 13.2 0.0147 0.0178 0.0297 0.0354 0.0449 0.0527 5.14 6.12 11.1 12 18.2 17.2-9.13 25.5-14.4 49.9-15.5 73.2-2e-3 0.0377-2e-3 0.0755-2e-3 0.113-0.0827 14.4 0.751 29.3 2.7 43.9 0 1.7 0.188 3.08 0.783 4.32s2.03 2.46 3.62 2.46c1.04 0 2.04-0.649 2.53-1.27 0.488-0.621 0.7-1.22 0.871-1.85 0.342-1.26 0.459-2.74 0.459-4.73 0-15.5 0.539-29.8 1.88-42.6v-6e-3c2.32-20.4 7.69-41.4 15.8-63.4 9.41 7.53 19.6 13.7 30.2 18.3 1.65 0.712 4.02 0.129 5.42-0.465 1.39-0.587 2.69-2.32 2.69-3.96 0-1.63-0.892-3.07-1.96-4.08-1.02-0.966-2.27-1.74-8.34-5.67-6.07-3.93-15.2-10.7-22.9-17 1.38-3.41 2.75-6.81 4.31-9.9 16.4-28.7 24.6-61 25.1-96.2 9e-5 -0.0124 9e-5 -0.0247 0-0.0371 0-3.67-2.58-6.62-5.9-7.94-0.296-0.117-0.613-0.178-0.932-0.178h-26.9c0.0774-2.3 0.197-4.61 0.0357-6.74-0.162-2.13-0.421-3.37-0.924-4.52-0.252-0.574-0.567-1.15-1.15-1.7-0.582-0.542-1.54-0.973-2.22-0.973s-1.12 0.122-1.51 0.354zm49.6 2.86c-2.54 0-4.59 0.321-6.3 1.24-1.71 0.923-2.96 2.83-2.96 4.73 0 1.84 0.675 3.73 2.12 4.93 1.44 1.19 3.28 1.58 5.25 1.58h38.4c-0.415 2.15-0.701 4.54-0.701 7.42 0 2.75 0.198 5.04 0.602 7.15h-30.8c-0.825-3.01-1.56-5.97-2.48-8.96-0.223-0.719-0.763-1.3-1.47-1.58-1.24-0.493-2.25-1.25-4.17-1.25-0.963 0-2.11 0.446-2.77 1.23s-0.816 1.65-0.816 2.33c-1.1e-4 0.0137-1.1e-4 0.0274 0 0.041 0.27 16.3 0.541 39.9 0.541 70.4 0 12.1 2.22 23.9 7.21 35.5 4.96 12.6 12.2 23.6 22.1 32.9 9.56 10.5 20 24.9 31.3 43.5 8.61 15.6 19 34.2 26.7 45.9 0.672 1.03 1.36 2.09 2.42 2.71 1.06 0.62 2.24 0.812 3.33 0.812 0.553 0 1.3-0.187 1.86-0.607 0.565-0.421 0.893-0.968 1.08-1.43 0.427-1.3 0.65-2.42 0.193-3.54-10-24-19.8-44.9-29.6-61.6-0.0121-0.021-0.0244-0.0418-0.0371-0.0625-6.1-9.75-12.6-19.2-19.2-28.5 0.327 0.238 0.708 0.395 1.11 0.455 1.18 0 2.04-0.673 2.51-1.22 0.472-0.546 0.749-1.09 1.01-1.69 0.513-1.19 0.919-2.68 1.33-4.58 0.557-1.16 0.863-2.41 1.16-4.19 0.349-2.1 0.639-4.78 0.879-8.11 0.48-6.66 0.748-15.9 0.748-27.7 0-16.4-1.16-29.4-3.03-39.3h16.7c5.42 0 9.78-0.868 13-3.14 3.22-2.27 4.91-6.02 4.91-10.3v-16.9c0-3.52-1.8-6.71-4.82-8.52-3.02-1.81-7.01-2.54-12-2.54h-15.7c0.249-2.03 0.41-4.3 0.41-7.15 0-2.64-0.488-5.07-1.11-7.42h30.7c1.97 0 3.82-0.38 5.31-1.52 1.49-1.14 2.33-3.07 2.33-4.99 0-1.9-1.21-3.76-2.84-4.7-1.63-0.939-3.58-1.27-5.89-1.27zm-45.2 24.3h23.3c0.59 0 0.916 0.0618 1.12 0.166-4.33 26.2-13.1 51.3-25.8 75.5-0.0213 0.0398-0.0415 0.0802-0.0606 0.121-2.18 4.76-3.88 9.36-5.61 13.9-5.06-5.18-9.33-9.92-12.1-14.2-0.0961-0.146-0.207-0.281-0.332-0.404-0.604-0.599-0.837-1.17-0.861-2.12 0.247-1.78 0.949-4.18 2.18-6.87 0.0218-0.0488 0.042-0.0983 0.0605-0.148 9.43-24.7 15.3-46.6 18.1-65.9zm52.9 15h56.6c1.27 0 2.06 0.294 2.35 0.496 0.294 0.202 0.268 0.153 0.268 0.498v13.9c0 0.675-0.0212 0.654-0.438 0.92-0.416 0.266-1.52 0.607-3.26 0.607h-53.9c-0.414-5.82-0.913-11.3-1.64-16.4zm2.4 29.2h27.2c-0.932 8.86-1.44 21.5-1.44 39.3 0 10.7 0.201 19.4 0.646 26.1 0.43 6.43 1.02 10.8 2.12 13.8 0.281 1.63 0.628 2.96 1.01 4.03-3.49-4.85-6.92-9.73-10-13.8-13.1-12.9-19.3-28.8-19.3-48.6 0-7.46-0.194-14.3-0.24-20.8z" />
		</g>
	</svg>
)


const TitleMenuScreen = () => {
	useScreenAutoNavigate(SCREEN.TITLE)
	const { sawAllEndings, sawEclipse, eclipseUnlocked } = useEclipseUnlocked()
	const isEclipseTitle = sawAllEndings || sawEclipse

	return (
		<m.div
			className={classNames("page", { "is-eclipse": isEclipseTitle })}
			id="title-menu"
			initial={{ opacity: 0 }}
			animate={{ opacity: 1, transition: { duration: 0.18, ease: "easeOut" } }}
			exit={{ opacity: 0, transition: { duration: 0.1, ease: "easeIn" } }}
		>
			<div className="title-sky-bg" aria-hidden />

			<div className="title-stage">
				<div className="emblem-stage">
					<div className="moon-anchor" aria-hidden>
						<m.img
							src="/res/ui/ui_moon_disc.webp"
							alt=""
							aria-hidden
							draggable={false}
							className="moon-disc"
							initial={{ opacity: 0.35, scale: 0.95 }}
							animate={{ opacity: 1, scale: 1 }}
							transition={{ duration: 1.0, ease: "easeOut" }}
						/>
					</div>

					<m.div
						className="calligraphy-group"
						initial={{ opacity: 0, y: 6 }}
						animate={{ opacity: 1, y: 0 }}
						transition={{ duration: 0.9, ease: "easeOut" }}
					>
						<TsukihimeCalligraphy />
						<div className="subtitle-lines" aria-label="Blue Blue Glass Moon, Under The Crimson Air.">
							<span className="line-1">Blue Blue Glass Moon,</span>
							<span className="line-2">Under The Crimson Air.</span>
						</div>
					</m.div>

					<m.div
						className="title-hairline"
						aria-hidden
						initial={{ opacity: 0, scaleX: 0.6 }}
						animate={{ opacity: 1, scaleX: 1 }}
						transition={{ duration: 0.85, delay: 0.15, ease: "easeOut" }}
					/>
				</div>

				<TitleMenu isEclipseTitle={isEclipseTitle} eclipseUnlocked={eclipseUnlocked} />
			</div>

			<OnlineMigrationBanner />

			<TopActions />

			<footer className="title-credit" aria-label="Copyright and non-commercial notice">
				{settings.language === "en-mm"
					? `©2000 TYPE-MOON · Unofficial Non-Commercial Fan Remaster by ${APP_INFO.AUTHOR} · Free & Not For Sale`
					: settings.language === "jp"
						? `©2000 TYPE-MOON · 非営利ファンリマスター by ${APP_INFO.AUTHOR}（完全無料・商用禁止・公式正版応援）`
						: settings.language === "zh-tw-yueji_yeren_hanhua_zu"
							? `©2000 TYPE-MOON · 非營利同人重製版 by ${APP_INFO.AUTHOR}（免費交流 · 嚴禁商用倒賣 · 請支持官方正版）`
							: `©2000 TYPE-MOON · 非营利同人重制版 by ${APP_INFO.AUTHOR}（免费交流 · 严禁商用倒卖 · 请支持官方正版）`}
			</footer>
		</m.div>
	)
}

export default TitleMenuScreen


type TitleMenuProps = {
	isEclipseTitle: boolean
	eclipseUnlocked: boolean
}

const TitleMenu = ({ isEclipseTitle, eclipseUnlocked }: TitleMenuProps) => {
	const strings = useStrings()
	const [, navigate] = useLocation()
	const [canResume, setCanResume] = useState(() => savesManager.savesCount > 0 || history.pagesLength > 0)

	useEffect(() => {
		const refreshResume = () => {
			setCanResume(savesManager.savesCount > 0 || history.pagesLength > 0)
		}
		refreshResume()
		savesManager.addListener(refreshResume)
		const unsubSync = subscribeLocalSaveSync(refreshResume)
		return () => {
			savesManager.removeListener(refreshResume)
			unsubSync()
		}
	}, [])

	const openLoad = async () => {
		if (savesManager.savesCount === 0) {
			const confirmed = await dialog.confirm({
				text: <>{strings.saves.empty}<br />{strings.saves.import}</>,
				labelYes: strings.yes,
				labelNo: strings.no,
			})
			if (!confirmed || !await importGameData(`.${FULLSAVE_EXT},.${SAVE_EXT}`))
				return
		}
		navigate(SCREEN.LOAD)
	}

	const startEclipse = () => {
		prefetchSceneEntry("eclipse")
		playScene("eclipse", { singleScene: true, viewedOnly: false })
	}

	return (
		<nav className="menu" aria-label="Main Menu">
			<div className="menu-buttons">
				<TitleMenuButton
					audio={audio}
					onPointerDown={() => prefetchSceneEntry("openning")}
					onClick={() => {
						prefetchSceneEntry("openning")
						newGame()
					}}
					nav-auto={1}
				>
					{strings.title.start}
				</TitleMenuButton>

				{isEclipseTitle && (
					<TitleMenuButton
						audio={audio}
						onPointerDown={() => prefetchSceneEntry("eclipse")}
						onClick={startEclipse}
						className="eclipse-entry"
						nav-auto={1}
					>
						「{strings.extra.eclipse}」
					</TitleMenuButton>
				)}

				{canResume && (
					<TitleMenuButton
						audio={audio}
						onPointerDown={() => {
							const lastScene = history.pagesLength
								? history.lastScene?.label
								: savesManager.getLastSave()?.scenes.at(-1)?.label
							if (lastScene) prefetchSceneEntry(lastScene)
						}}
						onClick={continueGame}
						nav-auto={1}
					>
						{strings.title.resume}
					</TitleMenuButton>
				)}

				<TitleMenuButton
					audio={audio}
					onPointerEnter={() => preloadRoute(SCREEN.LOAD)}
					onTouchStart={() => preloadRoute(SCREEN.LOAD)}
					onClick={openLoad}
					nav-auto={1}
				>
					{strings.title.load}
				</TitleMenuButton>

				<TitleMenuButton
					audio={audio}
					onPointerEnter={() => preloadRoute(SCREEN.CONFIG)}
					onTouchStart={() => preloadRoute(SCREEN.CONFIG)}
					onClick={() => navigate(SCREEN.CONFIG)}
					nav-auto={1}
				>
					{strings.title.config}
				</TitleMenuButton>

				<TitleMenuButton
					audio={audio}
					onPointerEnter={() => {
						preloadRoute(SCREEN.GALLERY)
						preloadRoute(SCREEN.SCENES)
					}}
					onTouchStart={() => preloadRoute(SCREEN.GALLERY)}
					onClick={() => navigate(SCREEN.GALLERY)}
					nav-auto={1}
					attention={eclipseUnlocked}
				>
					{strings.title.extra}
				</TitleMenuButton>
			</div>
		</nav>
	)
}

const TopActions = () => {
	const strings = useStrings()
	const [conf] = useObserved(settings.volume, 'master')

	return (
		<div className="top-actions">
			<m.div
				initial={{ opacity: 0 }}
				animate={{ opacity: 1 }}
				transition={{ duration: 0.9, delay: 0.25 }}>
				<button
					nav-auto={1}
					className={classNames("action-icon", { inactive: conf < 0 })}
					aria-label={strings.config['volume-master']}
					onClick={() => settings.volume.master = -settings.volume.master}
				>
					{conf < 0
						? <MdOutlineVolumeOff aria-label="mute" />
						: <MdOutlineVolumeUp aria-label="unmute" />
					}
				</button>
			</m.div>

			<m.div
				initial={{ opacity: 0 }}
				animate={{ opacity: 1 }}
				transition={{ duration: 0.9, delay: 0.2 }}>
				<ChangelogButton className="action-icon changelog-pill" nav-auto={1} />
			</m.div>

			<m.div
				initial={{ opacity: 0 }}
				animate={{ opacity: 1 }}
				transition={{ duration: 0.9, delay: 0.15 }}>
				<TranslationSwitch className="action-icon" nav-auto={1} />
			</m.div>

			<m.div
				initial={{ opacity: 0 }}
				animate={{ opacity: 1 }}
				transition={{ duration: 0.9 }}>
				<AppInfo className="action-icon" nav-auto={1} />
			</m.div>
		</div>
	)
}

const GITHUB_ALL_AGES_URL = "https://github.com/heruixii/tsukihime-remake-web-all-ages"

const OnlineMigrationBanner = () => {
	const [dismissed, setDismissed] = useState(false)
	const isHostedPages =
		typeof window !== "undefined" &&
		(window.location.hostname.endsWith(".pages.dev") ||
			window.location.search.includes("preview_migration_banner=1"))

	if (!isHostedPages || dismissed) return null

	return (
		<aside className="migration-banner" role="region" aria-label="在线站迁移通知">
			<div className="migration-banner-head">
				<span className="migration-tag">迁移通知</span>
				<span className="migration-text">
					在线站将于<strong>今日 18:00</strong> 关闭，转为 GitHub 全年龄离线版（停运后本页永久保留存档导出，存档 100% 互通）
				</span>
				<button
					type="button"
					className="migration-close"
					aria-label="收起通知"
					onClick={() => setDismissed(true)}
				>
					×
				</button>
			</div>
			<div className="migration-actions">
				<button
					type="button"
					className="migration-btn primary"
					onClick={() => exportGameData()}
				>
					一键导出存档 (.thfull)
				</button>
				<a
					className="migration-btn"
					href={GITHUB_ALL_AGES_URL}
					target="_blank"
					rel="noopener noreferrer"
				>
					GitHub 仓库 / 离线包 →
				</a>
			</div>
		</aside>
	)
}
