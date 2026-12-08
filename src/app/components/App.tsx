import { useCallback } from "react";
import { Router } from "wouter";
import AnimatedRoutes from '../../app/components/AnimatedRoutes';
import { getLocale, useStrings } from "../../translation/lang";
import AppEffects from "app/components/AppEffects";
import { Slide, ToastContainer } from "react-toastify";
import { CommonProvider } from "@tsukiweb/common/context";
import type { ResolutionId } from "@tsukiweb/common/translation/lang";
import { imageSrc } from "translation/assets";
import { useObserved, useObserver } from "@tsukiweb/common/utils/Observer";
import { settings } from "engine/settings";
import cg from "features/gallery/utils/gallery";
import { BADGES_DEFINES } from "features/flowchart/components/badges";
import RemakeOverlay from "remake/RemakeOverlay";
import { reportMediaCdnFailure, reportMediaCdnSuccess } from "remake/mediaHealth";
import { getSpriteAnchorStyle, isRemakeImage, useRemakeState } from "remake/remakeStore";
import "remake/remake-theme.scss";

const LocaleSetter = () => {
	useObserver(() => {
		document.documentElement.setAttribute('lang', getLocale())
	}, settings, 'language')

	return null
}

function App() {
	useObserved(settings, 'eroBlur')
	const strings = useStrings()
	const remakeState = useRemakeState()

	const resolveImageSrc = useCallback(
		(src: string, res?: ResolutionId) => imageSrc(src, res),
		[remakeState]
	)
	const shouldFrameCg = useCallback(
		(img: string) => cg.isInGallery(img) && !isRemakeImage(img),
		[remakeState]
	)
	const getSpriteStyle = useCallback(
		(img: string) => getSpriteAnchorStyle(img),
		[remakeState]
	)

	return (
		<>
			<svg viewBox="0 0 0 0" style={{position:"absolute", height:0, width:0}}>{BADGES_DEFINES}</svg>
			<LocaleSetter />
			
			<CommonProvider config={{
				imageSrc: resolveImageSrc,
				cg: {
					shouldBlur: cg.shouldBlur,
					shouldFrame: shouldFrameCg,
				},
				hints: {
					back: strings.back,
					confirm: strings["hint-confirm"],
					navigate: strings["hint-navigate"],
				},
				getSpriteStyle,
				onImageLoad: () => reportMediaCdnSuccess(),
				onImageError: (url: string) => reportMediaCdnFailure("image", url),
			}}>
				<Router base={import.meta.env.BASE_URL}>
					<AppEffects>
						<AnimatedRoutes />
					</AppEffects>
					<RemakeOverlay />

					<ToastContainer
						transition={Slide}
						position="bottom-right"
						autoClose={3000}
						closeButton={false}
						pauseOnFocusLoss={false}
						draggable
						theme="dark" />
				</Router>
			</CommonProvider>
		</>
	)
}

export default App
