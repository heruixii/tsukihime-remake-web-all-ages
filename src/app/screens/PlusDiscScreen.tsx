import '@features/plus-disc/styles/plus-disc.scss'
import Cover from "@assets/images/plus-disc_cover.webp"
import { TabsBar } from '@tsukiweb/common/ui-core'
import * as m from "motion/react-m"
import { useStrings } from 'translation/lang'
import { APP_INFO } from 'app/utils/constants'
import { useQueryParam } from '@tsukiweb/common/hooks'
import GalleryTab from 'features/plus-disc/components/GalleryTab';
import ScenesTab from 'features/plus-disc/components/ScenesTab';
import { SCREEN } from 'app/utils/display';
import { useScreenAutoNavigate } from 'app/hooks';
import { Fragment } from 'react';

const PlusDiscScreen = () => {
	useScreenAutoNavigate(SCREEN.PLUS_DISC)
	const strings = useStrings()
	const [selectedTab, setSelectedTab] = useQueryParam<"scenes" | "gallery">("tab", "scenes")

	return (
		<div id="plus-disc">
			<div className="header">
				<img
					src={Cover}
					alt="Plus-Disc cover"
					className="cover"
				/>
				<div className='desc'>
					<p>
						{strings.plus_disc.desc.map((line, index) =>
							<Fragment key={index}>
								{line}<br />
							</Fragment>
						)}
						<a href={APP_INFO.PLUS_DISC_VNDB} target="_blank">
							VNDB
						</a>
					</p>
				</div>
			</div>
			<TabsBar
				tabs={[
					{
						label: strings.plus_disc.scenes,
						value: "scenes"
					},
					{
						label: strings.plus_disc.gallery,
						value: "gallery"
					}
				]}
				selected={selectedTab}
				setSelected={setSelectedTab}
			/>

			<m.div
				key={selectedTab}
				initial={{ opacity: 0 }}
				animate={{ opacity: 1 }}
				transition={{ duration: 0.12, ease: "easeOut" }}
			>
				{selectedTab === "scenes" ? (
					<ScenesTab />
				) : (
					<GalleryTab />
				)}
			</m.div>
		</div>
	)
}

export default PlusDiscScreen