import { lazy } from "react"
import { SCREEN } from "app/utils/display"

export const loadConfigScreen = () => import("app/screens/ConfigScreen")
export const loadEndingsScreen = () => import("app/screens/EndingsScreen")
export const loadFlowchartScreen = () => import("app/screens/FlowchartScreen")
export const loadGalleryScreen = () => import("app/screens/GalleryScreen")
export const loadLoadScreen = () => import("app/screens/LoadScreen")
export const loadPlusDiscScreen = () => import("app/screens/PlusDiscScreen")
export const loadSceneReplayScreen = () => import("app/screens/SceneReplayScreen")

export const ConfigScreen = lazy(loadConfigScreen)
export const EndingsScreen = lazy(loadEndingsScreen)
export const FlowchartScreen = lazy(loadFlowchartScreen)
export const GalleryScreen = lazy(loadGalleryScreen)
export const LoadScreen = lazy(loadLoadScreen)
export const PlusDiscScreen = lazy(loadPlusDiscScreen)
export const SceneReplayScreen = lazy(loadSceneReplayScreen)

const preloadedRoutes = new Set<string>()

export function preloadRoute(screen: string): void {
	if (!screen || preloadedRoutes.has(screen)) return
	preloadedRoutes.add(screen)
	switch (screen) {
		case SCREEN.GALLERY: void loadGalleryScreen(); break
		case SCREEN.ENDINGS: void loadEndingsScreen(); break
		case SCREEN.SCENES: void loadFlowchartScreen(); break
		case SCREEN.PLUS_DISC: void loadPlusDiscScreen(); break
		case SCREEN.CONFIG: void loadConfigScreen(); break
		case SCREEN.LOAD: void loadLoadScreen(); break
		default: break
	}
}
