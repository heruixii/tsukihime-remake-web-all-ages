import { useEffect, useMemo, useRef } from 'react'
import '@features/gallery/styles/gallery.scss'
import * as m from "motion/react-m"
import { TabsBar } from '@tsukiweb/common/ui-core'
import { CharId } from 'app/utils/types'
import GalleryImage from 'features/gallery/components/GalleryImage'
import { audio } from 'engine/audio'
import { GalleryTotal } from 'features/gallery/components/GalleryComponents'
import { useQueryParam } from '@tsukiweb/common/hooks'
import { useConfig } from '@tsukiweb/common/hooks/useConfig'
import { CHARS } from 'app/utils/constants';
import { settings } from 'engine/settings';
import cg from 'features/gallery/utils/gallery';
import { useStrings } from 'translation/lang';
import { SCREEN } from 'app/utils/display';
import { useScreenAutoNavigate } from 'app/hooks';

const isShown = (image: string) =>
	cg.isUnlocked(image) || settings.unlockEverything

const getImgDetails = (image: string) => {
	let alts: string[] = [image, ...cg.getAlts(image)]
	let shownAlts: string[] = alts.filter(isShown)
	
	// if a shown alt has some unlockIds, show them too
	shownAlts.forEach(alt => {
		const unlockIds = cg.getImg(alt).unlockIds || []
		unlockIds.forEach(unlockId => {
			if (!shownAlts.includes(unlockId))
				shownAlts = [...shownAlts, unlockId]
		})
	})

	return { alts, shownAlts }
}
const GalleryScreen = () => {
	useScreenAutoNavigate(SCREEN.GALLERY)
	useConfig(settings, ['unlockEverything'])
	const strings = useStrings()
	const [selectedTab, setSelectedTab] = useQueryParam<CharId>("tab", "ark")
	const rootRef = useRef<HTMLDivElement>(null)

	const tabImages: string[] = useMemo(() => {
		const imagesTmp = cg.getByGroup(selectedTab)
		
		return imagesTmp.filter(image => !cg.getImg(image).altOf)
	}, [selectedTab])

	const tabs = CHARS.map(char => ({
		label: strings.characters[char as CharId],
		value: char,
		audio: audio
	}))

	useEffect(() => {
		requestAnimationFrame(() => rootRef.current?.scrollTo({ top: 0, behavior: "instant" }))
	}, [selectedTab])

	return (
		<div id="gallery" ref={rootRef}>
			<TabsBar tabs={tabs} selected={selectedTab} setSelected={setSelectedTab} />
			<section>
				<m.div
					key={selectedTab}
					initial={{ opacity: 0 }}
					animate={{ opacity: 1 }}
					transition={{ duration: 0.12, ease: "easeOut" }}
					className="gallery-container">
					{tabImages?.map((image, idx) => {
						const {alts, shownAlts} = getImgDetails(image)

						if (shownAlts.length > 0) {
							const mainImage = shownAlts[0]

							return (
								<GalleryImage
									key={image}
									image={mainImage}
									gallery={alts}
									galleryUnlocked={shownAlts}
									blurred={cg.shouldBlur(mainImage)}
									showTotal={true}
									priority={idx < 10}
									getGalleryImg={cg.getImg}
									nav-auto={1}
								/>
							)
						}

						return (
							<div key={image} className="placeholder" tabIndex={0} nav-auto={1}>
								{alts.length > 1 &&
									<GalleryTotal
										nbUnlocked={shownAlts.length}
										nbTotal={alts.length}
									/>
								}
							</div>
						)
					})}
				</m.div>
			</section>
		</div>
	)
}

export default GalleryScreen