import classNames from "classnames"
import { ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react"
import Lightbox, { ControllerRef, SlideImage } from 'yet-another-react-lightbox'
import Thumbnails from "yet-another-react-lightbox/plugins/thumbnails"
import "yet-another-react-lightbox/styles.css"
import Zoom from "yet-another-react-lightbox/plugins/zoom"
import "yet-another-react-lightbox/plugins/thumbnails.css"
import { MdArrowBackIos, MdArrowForwardIos, MdClose, MdLock } from "react-icons/md"
import { GalleryPlaceholderLocked, GalleryTotal } from "./GalleryComponents"
import { imageSrc } from "translation/assets"
import { GalleryImg } from "app/utils/types"
import { Button, MOBILE_LANDSCAPE_QUERY } from "@tsukiweb/common/ui-core"
import { useMediaQuery, useNavBackRef } from "@tsukiweb/common/hooks"
import { useRemakeState } from "remake/remakeStore"

declare module "yet-another-react-lightbox" {
	interface SlideImage {
		source?: GalleryImg['source']
		thumbSrc?: string
	}
}

const PREFETCH_LIMIT = 48
const loadedFullUrls = new Set<string>()
const inflightFullLoads = new Map<string, Promise<void>>()

function prefetchFullImage(url: string): Promise<void> {
	if (!url || loadedFullUrls.has(url)) return Promise.resolve()
	const existing = inflightFullLoads.get(url)
	if (existing) return existing

	const promise = new Promise<void>((resolve) => {
		const img = new Image()
		img.decoding = "async"
		const done = () => {
			if (img.naturalWidth > 0) {
				loadedFullUrls.add(url)
				if (loadedFullUrls.size > PREFETCH_LIMIT) {
					const oldest = loadedFullUrls.values().next().value
					if (oldest) loadedFullUrls.delete(oldest)
				}
			}
			inflightFullLoads.delete(url)
			resolve()
		}
		img.onload = () => {
			if (typeof img.decode === "function") {
				img.decode().then(done, done)
			} else {
				done()
			}
		}
		img.onerror = done
		img.src = url
	})
	inflightFullLoads.set(url, promise)
	return promise
}

const ProgressiveSlideContainer = ({
	slide,
	children,
}: {
	slide: SlideImage
	children?: ReactNode
}) => {
	const fullSrc = slide.src
	const thumbSrc = slide.thumbSrc
	const [hdReady, setHdReady] = useState(() => !fullSrc || loadedFullUrls.has(fullSrc))

	useEffect(() => {
		if (!fullSrc) {
			setHdReady(true)
			return
		}
		if (loadedFullUrls.has(fullSrc)) {
			setHdReady(true)
			return
		}
		let cancelled = false
		setHdReady(false)
		void prefetchFullImage(fullSrc).then(() => {
			if (!cancelled) setHdReady(true)
		})
		return () => {
			cancelled = true
		}
	}, [fullSrc])

	const showPreview = Boolean(fullSrc && thumbSrc && !hdReady)

	return (
		<div className="yarl__progressive-container">
			{showPreview && (
				<img
					src={thumbSrc}
					alt=""
					aria-hidden
					draggable={false}
					className="yarl__thumb-preview"
				/>
			)}
			{children}
		</div>
	)
}

type GalleryImageProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
	image: string
	gallery: string[]
	galleryUnlocked?: string[]
	blurred?: boolean
	showTotal?: boolean
	priority?: boolean
	getGalleryImg: (name: string) => GalleryImg & { name: string }
}

const GalleryImage = ({
	image,
	gallery = [],
	galleryUnlocked = [],
	blurred = false,
	showTotal,
	priority = false,
	getGalleryImg,
	onPointerEnter,
	onPointerLeave,
	onPointerDown,
	onTouchStart,
	onFocus,
	...props
}: GalleryImageProps) => {
	const [open, setOpen] = useState(false)
	const isSmallLandscape = useMediaQuery(MOBILE_LANDSCAPE_QUERY)
	const lightboxRef = useRef<ControllerRef>(null)
	const hoverTimerRef = useRef<number | null>(null)
	const remakeState = useRemakeState()

	const thumbUrl = useMemo(() => imageSrc(image, 'thumb'), [image, remakeState])
	const fullUrl = useMemo(() => imageSrc(image, 'src'), [image, remakeState])

	const slides: SlideImage[] = useMemo(() => {
		if (!open) return []
		return gallery.map(img => {
			if (!galleryUnlocked.includes(img)) return { src: "" }

			const { name: alt, source } = getGalleryImg(img)
			return {
				src: imageSrc(img, 'src'),
				thumbSrc: imageSrc(img, 'thumb'),
				alt,
				source,
			}
		})
	}, [open, gallery, galleryUnlocked, getGalleryImg, remakeState])

	const galleryImg = getGalleryImg(image)
	const index = useMemo(() => {
		if (!open) return 0
		const byName = slides.findIndex(slide => slide.alt === galleryImg.name)
		return byName !== -1 ? byName : slides.findIndex(slide => slide.src !== "")
	}, [open, slides, galleryImg.name])

	const warmFull = useCallback(() => {
		void prefetchFullImage(fullUrl)
	}, [fullUrl])

	const cancelHoverWarm = useCallback(() => {
		if (hoverTimerRef.current !== null) {
			window.clearTimeout(hoverTimerRef.current)
			hoverTimerRef.current = null
		}
	}, [])

	const scheduleHoverWarm = useCallback(() => {
		cancelHoverWarm()
		hoverTimerRef.current = window.setTimeout(() => {
			hoverTimerRef.current = null
			warmFull()
		}, 110)
	}, [cancelHoverWarm, warmFull])

	useEffect(() => cancelHoverWarm, [cancelHoverWarm])

	const closeLightboxRef = useNavBackRef(() => setOpen(false))
	// attach a ref to the back button to get back to the root of the lightbox
	const handleLightboxRef = useCallback((node: HTMLElement | null) => {
		while (node && !node.classList.contains("yarl__root"))
			node = node.parentElement
		closeLightboxRef(node)
	}, [closeLightboxRef])

	const plugins = useMemo(
		() => (gallery.length > 1 ? [Zoom, Thumbnails] : [Zoom]),
		[gallery.length]
	)

	return (
		<>
		<button
			{...props}
			onPointerEnter={(e) => {
				scheduleHoverWarm()
				onPointerEnter?.(e)
			}}
			onPointerLeave={(e) => {
				cancelHoverWarm()
				onPointerLeave?.(e)
			}}
			onPointerDown={(e) => {
				cancelHoverWarm()
				warmFull()
				onPointerDown?.(e)
			}}
			onTouchStart={(e) => {
				cancelHoverWarm()
				warmFull()
				onTouchStart?.(e)
			}}
			onFocus={(e) => {
				warmFull()
				onFocus?.(e)
			}}
			onClick={() => {
				cancelHoverWarm()
				warmFull()
				setOpen(true)
			}}
		>
			<img
				src={thumbUrl}
				className={classNames("thumb", { "is-alternative": galleryImg.altOf, blur: blurred })}
				alt={`Game CG ${galleryImg.name}`}
				draggable={false}
				loading={priority ? "eager" : "lazy"}
				decoding="async"
				fetchPriority={priority ? "high" : (blurred ? "low" : "auto")}
			/>
			{showTotal && gallery.length > 1 &&
				<GalleryTotal
					nbTotal={gallery.length}
					nbUnlocked={galleryUnlocked.length}
				/>
			}
		</button>

		{open && (
			<Lightbox
				slides={slides}
				open={open}
				index={index}
				close={() => setOpen(false)}
				controller={{ closeOnPullUp: true, ref: lightboxRef }}
				animation={{ fade: 140, swipe: 240 }}
				plugins={plugins}
				render={{
					buttonZoom: () => null,
					thumbnail: ({ slide }) => (
						slide.src
							? <img
								src={slide.thumbSrc || slide.src}
								alt={slide.alt ?? ""}
								draggable={false}
								loading="lazy"
								decoding="async"
								className="yarl__thumb-img"
							/>
							: <GalleryPlaceholderLocked />
					),
					slide: ({ slide }) => (slide.src ? null : <GalleryPlaceholderLocked />),
					slideContainer: ({ slide, children }) => (
						<ProgressiveSlideContainer slide={slide as SlideImage}>
							{children}
						</ProgressiveSlideContainer>
					),
					slideHeader: ({ slide }) => (slide.source && <div className="header">{slide.source}</div>),
					iconError: () => <MdLock size={24} />,
					buttonClose: () =>
						<Button onClick={() => lightboxRef.current?.close()} key="close" ref={handleLightboxRef}>
							<MdClose size={24} />
						</Button>,
					buttonPrev: () => gallery.length > 1 ?
						<Button onClick={() => lightboxRef.current?.prev()} key="prev" ref={handleLightboxRef} className="yarl__navigation_prev">
							<MdArrowBackIos />
						</Button> : null,
					buttonNext: () => gallery.length > 1 ?
						<Button onClick={() => lightboxRef.current?.next()} key="next" ref={handleLightboxRef} className="yarl__navigation_next">
							<MdArrowForwardIos />
						</Button> : null,
				}}
				carousel={{ finite: true, preload: 1, imageProps: { decoding: "async" } }}
				zoom={{ maxZoomPixelRatio: 2 }}
				thumbnails={{ position: isSmallLandscape ? "start" : "bottom" }}
			/>
		)}
		</>
	)
}

export default GalleryImage
