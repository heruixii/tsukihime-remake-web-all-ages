import { Switch, Route, Redirect, useLocation } from "wouter";
import { AnimatePresence, LazyMotion, domAnimation } from 'motion/react';
import '@tsukiweb/common/styles/main.scss'
import '../styles/App.scss'
import '@tsukiweb/common/graphics/styles/graphics.scss'
import ExtraShell from "app/layouts/ExtraShell";
import { Suspense, useCallback, useEffect, useState } from "react";
import DisclaimerScreen from "app/screens/DisclaimerScreen";
import TitleMenuScreen from "app/screens/TitleMenuScreen";
import Window from "app/screens/Window";
import { SCREEN } from "app/utils/display";
import {
	ConfigScreen,
	EndingsScreen,
	FlowchartScreen,
	GalleryScreen,
	LoadScreen,
	PlusDiscScreen,
	SceneReplayScreen,
} from "app/utils/routePreload";

const AnimatedRoutes = () => {
	const [location] = useLocation()
	const pathname = location.split('?')[0]
	
	// Show disclaimer only if: first page of session was "/" AND disclaimer not yet seen this session
	const [showDisclaimer, setShowDisclaimer] = useState(() => {
		try {
			const entryPath = sessionStorage.getItem('app_entry_path')
			const disclaimerSeen = sessionStorage.getItem('app_disclaimer_seen')
			return entryPath === '/' && !disclaimerSeen
		} catch {
			return false
		}
	})

	useEffect(() => {
		if (showDisclaimer) {
			document.documentElement.dataset.preloading = 'disclaimer'
			return
		}

		delete document.documentElement.dataset.preloading
	}, [showDisclaimer])

	const markDisclaimerAsSeen = useCallback(() => {
		try {
			sessionStorage.setItem('app_disclaimer_seen', 'true')
		} catch {
			// ignore restricted storage errors
		}
		setShowDisclaimer(false)
	}, [])

	const isExtra = [SCREEN.GALLERY, SCREEN.ENDINGS, SCREEN.SCENES, SCREEN.PLUS_DISC].some(path =>
		pathname.startsWith(path)
	)
	const keyPresence = isExtra ? "extra" : pathname
	const titleKey = showDisclaimer ? "title-behind-disclaimer" : "title"

	return (
		<LazyMotion features={domAnimation} strict>
			<Suspense fallback={null}>
				<AnimatePresence mode="wait">
					<Switch location={pathname} key={keyPresence}>
						<Route path="/">
							<TitleMenuScreen key={titleKey} />
						</Route>
						<Route path={SCREEN.LOAD}>
							<LoadScreen />
						</Route>
						<Route path={SCREEN.CONFIG}>
							<ConfigScreen />
						</Route>

						<Route path={SCREEN.GALLERY}>
							<ExtraShell><GalleryScreen /></ExtraShell>
						</Route>
						<Route path={SCREEN.ENDINGS}>
							<ExtraShell><EndingsScreen /></ExtraShell>
						</Route>
						<Route path={`${SCREEN.SCENES}/:sceneId`}>
							<ExtraShell><SceneReplayScreen /></ExtraShell>
						</Route>
						<Route path={SCREEN.SCENES}>
							<ExtraShell><FlowchartScreen /></ExtraShell>
						</Route>
						<Route path={SCREEN.PLUS_DISC}>
							<ExtraShell><PlusDiscScreen /></ExtraShell>
						</Route>

						<Route path={SCREEN.WINDOW}>
							<Window />
						</Route>

						<Route>
							<Redirect to="/" />
						</Route>
					</Switch>
				</AnimatePresence>
			</Suspense>
			<AnimatePresence>
				{showDisclaimer && <DisclaimerScreen onAccept={markDisclaimerAsSeen} />}
			</AnimatePresence>
		</LazyMotion>
	)
}

export default AnimatedRoutes
