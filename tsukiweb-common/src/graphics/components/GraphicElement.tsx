import { DivProps } from "../../types";
import { bb } from "../../utils/Bbcode";
import { splitFirst } from "../../utils/utils";
import { useGameConfig } from "../../context";
import classNames from "classnames";
import { AnimationEventHandler, ReactNode, useEffect, useRef, useState } from "react";
import { SpritePos, TransitionEffect, TransitionPhase } from "../types";
import AmbientBackdrop from "./AmbientBackdrop";

const IMG_RETRY_DELAYS_MS = [400, 1200, 2600] as const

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
	const [retryState, setRetryState] = useState<{ url: string; count: number }>({ url: "", count: 0 })
	const { getSpriteStyle, onImageLoad, onImageError } = useGameConfig()
	image = image || (pos == "bg" ? "#000000" : "#00000000")
	if (image.startsWith('"')) image = image.replaceAll('"', '')
	
	let text
	[image, text] = splitFirst(image, "$")

	const rawIsColor = image.startsWith("#")
	const baseImgUrl = rawIsColor ? "" : getUrl(image)
	const isColor = rawIsColor || baseImgUrl.startsWith("#")
	const resolvedColor = rawIsColor ? image : baseImgUrl
	const retryCount = retryState.url === baseImgUrl ? retryState.count : 0
	const resolvedImgUrl =
		!baseImgUrl || retryCount === 0
			? baseImgUrl
			: `${baseImgUrl}${baseImgUrl.includes("?") ? "&" : "?"}_r=${retryCount}`

	useEffect(() => {
		return () => {
			if (retryTimerRef.current !== null) {
				clearTimeout(retryTimerRef.current)
				retryTimerRef.current = null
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
			onImageLoad?.(baseImgUrl)
		}

		const handleError = () => {
			if (retryTimerRef.current !== null) {
				clearTimeout(retryTimerRef.current)
				retryTimerRef.current = null
			}
			if (retryCount < IMG_RETRY_DELAYS_MS.length) {
				const nextCount = retryCount + 1
				const delay = IMG_RETRY_DELAYS_MS[retryCount]
				retryTimerRef.current = setTimeout(() => {
					retryTimerRef.current = null
					setRetryState({ url: baseImgUrl, count: nextCount })
				}, delay)
			} else {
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