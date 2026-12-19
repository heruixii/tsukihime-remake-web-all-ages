import { DivProps } from "../../types";
import { bb } from "../../utils/Bbcode";
import { splitFirst } from "../../utils/utils";
import { useGameConfig } from "../../context";
import classNames from "classnames";
import { AnimationEventHandler, ReactNode, useEffect, useRef, useState } from "react";
import { SpritePos, TransitionEffect, TransitionPhase } from "../types";
import AmbientBackdrop from "./AmbientBackdrop";

const IMG_RETRY_DELAYS_MS = [350, 1000, 2200, 4500] as const
const IMG_STALL_TIMEOUT_MS = 8000

export type EffectProps = {
	'data-effect': TransitionEffect['kind']
	'data-dir'?: TransitionEffect['dir']
	'data-phase': TransitionPhase
	onAnimationEnd: AnimationEventHandler
}

type Props = {
	pos: SpritePos
	image: string
	getUrl: (img: string) => string
	blur?: boolean | ((img: string) => boolean)
	framed?: boolean | ((img: string) => boolean)
	lazy?: boolean
	effectProps?: EffectProps
	props?: DivProps
}

const GraphicElement = ({ pos, image, getUrl, blur: rawBlur = false, framed: rawFramed = false, lazy = false, effectProps, props: extraProps = {} }: Props) => {
	const imgRef = useRef<HTMLImageElement>(null)
	const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
	const stallTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
	const [retryState, setRetryState] = useState<{ url: string; count: number; cycle: number; loaded: boolean; exhausted: boolean }>({
		url: "",
		count: 0,
		cycle: 0,
		loaded: false,
		exhausted: false,
	})
	const { getSpriteStyle, onImageLoad, onImageError } = useGameConfig()
	image = image || (pos == "bg" ? "#000000" : "#00000000")
	if (image.startsWith('"')) image = image.replaceAll('"', '')
	
	let text
	[image, text] = splitFirst(image, "$")

	const rawIsColor = image.startsWith("#")
	const baseImgUrl = rawIsColor ? "" : getUrl(image)
	const isColor = rawIsColor || baseImgUrl.startsWith("#")
	const resolvedColor = rawIsColor ? image : baseImgUrl
	const isSameUrl = retryState.url === baseImgUrl
	const retryCount = isSameUrl ? retryState.count : 0
	const retryCycle = isSameUrl ? retryState.cycle : 0
	const isLoaded = isSameUrl && retryState.loaded
	const isExhausted = isSameUrl && retryState.exhausted
	const bustToken = retryCycle * 10 + retryCount
	const resolvedImgUrl =
		!baseImgUrl || bustToken === 0
			? baseImgUrl
			: `${baseImgUrl}${baseImgUrl.includes("?") ? "&" : "?"}_r=${bustToken}`

	// Stall watchdog: if a live CG/BG stays incomplete on a stalled mobile/Termux socket
	// (without firing onError), abort and retry on a fresh connection instead of hanging 5 minutes!
	useEffect(() => {
		if (!baseImgUrl || isColor || isLoaded || isExhausted) return
		const el = imgRef.current
		if (el && el.complete && el.naturalWidth > 0) return

		if (stallTimerRef.current !== null) {
			clearTimeout(stallTimerRef.current)
			stallTimerRef.current = null
		}
		stallTimerRef.current = setTimeout(() => {
			stallTimerRef.current = null
			const cur = imgRef.current
			if (cur && cur.complete && cur.naturalWidth > 0) return
			if (cur) {
				try { cur.removeAttribute("src") } catch { /* ignore */ }
			}
			if (retryCount < IMG_RETRY_DELAYS_MS.length) {
				setRetryState({ url: baseImgUrl, count: retryCount + 1, cycle: retryCycle, loaded: false, exhausted: false })
			} else {
				setRetryState({ url: baseImgUrl, count: retryCount, cycle: retryCycle, loaded: false, exhausted: true })
				onImageError?.(baseImgUrl)
			}
		}, IMG_STALL_TIMEOUT_MS)

		return () => {
			if (stallTimerRef.current !== null) {
				clearTimeout(stallTimerRef.current)
				stallTimerRef.current = null
			}
		}
	}, [baseImgUrl, isColor, retryCount, retryCycle, isLoaded, isExhausted, onImageError])

	// Foreground / network recovery: if an image failed while Android/iOS froze Termux or a-Shell,
	// automatically reload with a fresh full retry cycle when the user returns or taps Retry!
	useEffect(() => {
		if (!baseImgUrl || isColor || !isExhausted) return
		const recover = () => {
			if (document.visibilityState === "hidden") return
			setRetryState((prev) =>
				prev.url === baseImgUrl && prev.exhausted
					? { url: baseImgUrl, count: 0, cycle: prev.cycle + 1, loaded: false, exhausted: false }
					: prev
			)
		}
		document.addEventListener("visibilitychange", recover)
		window.addEventListener("online", recover)
		window.addEventListener("tsuki:server-recovered", recover)
		return () => {
			document.removeEventListener("visibilitychange", recover)
			window.removeEventListener("online", recover)
			window.removeEventListener("tsuki:server-recovered", recover)
		}
	}, [baseImgUrl, isColor, isExhausted])

	useEffect(() => {
		return () => {
			if (retryTimerRef.current !== null) {
				clearTimeout(retryTimerRef.current)
				retryTimerRef.current = null
			}
			if (stallTimerRef.current !== null) {
				clearTimeout(stallTimerRef.current)
				stallTimerRef.current = null
			}
		}
	}, [baseImgUrl])

	let imageElement: ReactNode
	let overlay: ReactNode
	let framed = false
	const effectOnImg = pos != "bg" && !isColor

	if (isColor) {
		const { style, ...attrs } = extraProps
		extraProps = {
			...attrs,
			style: { background: resolvedColor, ...(style ?? {}) },
		}
	} else {
		const blur = typeof rawBlur === "function" ? rawBlur(image) : rawBlur
		framed = typeof rawFramed === "function" ? rawFramed(image) : rawFramed
		const imgStyle = pos !== "bg" ? getSpriteStyle?.(image, pos) : undefined

		const handleLoad = () => {
			if (retryTimerRef.current !== null) {
				clearTimeout(retryTimerRef.current)
				retryTimerRef.current = null
			}
			if (stallTimerRef.current !== null) {
				clearTimeout(stallTimerRef.current)
				stallTimerRef.current = null
			}
			setRetryState((prev) =>
				prev.url === baseImgUrl && prev.loaded
					? prev
					: { url: baseImgUrl, count: retryCount, cycle: retryCycle, loaded: true, exhausted: false }
			)
			onImageLoad?.(baseImgUrl)
		}

		const handleError = () => {
			if (retryTimerRef.current !== null) {
				clearTimeout(retryTimerRef.current)
				retryTimerRef.current = null
			}
			if (stallTimerRef.current !== null) {
				clearTimeout(stallTimerRef.current)
				stallTimerRef.current = null
			}
			if (retryCount < IMG_RETRY_DELAYS_MS.length) {
				const nextCount = retryCount + 1
				const delay = IMG_RETRY_DELAYS_MS[retryCount]
				retryTimerRef.current = setTimeout(() => {
					retryTimerRef.current = null
					setRetryState({ url: baseImgUrl, count: nextCount, cycle: retryCycle, loaded: false, exhausted: false })
				}, delay)
			} else {
				setRetryState({ url: baseImgUrl, count: retryCount, cycle: retryCycle, loaded: false, exhausted: true })
				onImageError?.(baseImgUrl)
			}
		}

		imageElement = <>
			<img
				ref={imgRef}
				src={resolvedImgUrl}
				alt=""
				draggable={false}
				style={imgStyle}
				className={classNames({ blur, "remake-sprite": Boolean(imgStyle) })}
				{...(effectOnImg ? effectProps : {})}
				decoding="async"
				onLoad={handleLoad}
				onError={handleError}
				{...(lazy ? { loading: "lazy" } : {})}
			/>
			{framed && <AmbientBackdrop source={imgRef} image={image} />}
		</>
	}

	if (text) {
		const match = text.match(/^(?<vAlign>[tcb])?`(?<str>[^`]*)`/)
		const { vAlign, str } = match?.groups ?? {}
		overlay = (
			<div
				className="text"
				vertical-align={vAlign ?? "c"}
			>
				{bb(str ?? "[color=red][u]/!\\ Ill-formed text")}
			</div>
		)
	}

	return (
		<div
			{...extraProps}
			{...(effectOnImg ? {} : effectProps)}
			className={classNames(pos, { framed }, extraProps.className)}
		>
			{imageElement}
			{overlay}
		</div>
	)
}

export default GraphicElement