import { Dispatch, useState } from "react"
import { MdCopyAll, MdGetApp, MdInfoOutline, MdShare } from "react-icons/md"
import { toast } from "react-toastify"
import { Button, Modal } from "@tsukiweb/common/ui-core"
import { bb } from "@tsukiweb/common/utils/Bbcode"
import { audio } from "engine/audio"
import { usePWA } from "@tsukiweb/common/hooks"
import { useStrings } from "translation/lang"
import { APP_INFO } from "app/utils/constants"
import { copyTextToClipboard } from "app/utils/clipboard"
import { SCREEN } from "app/utils/display"
import { settings } from "engine/settings"

type Props = Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'onClick'>

const AppInfo = (props?: Props) => {
	const [show, setShow] = useState<boolean>(false)
	return (
		<>
			<button
				{...props}
				aria-label="show information modal"
				onClick={() => setShow(true)}>
				<MdInfoOutline aria-hidden />
			</button>
			<ModalInfo show={show} setShow={setShow} />
		</>
	)
}

export default AppInfo


type ModalInfoProps = {
	show: boolean
	setShow: Dispatch<boolean>
}
const ModalInfo = ({ show, setShow }: ModalInfoProps) => {
	const strings = useStrings()
	const { canInstallPWA, installPWA } = usePWA()

	const copyCurrentUrl = () => {
		void copyTextToClipboard(window.location.origin).then((ok) => {
			if (!ok) return
			toast(strings.title.copied, {
				toastId: "copy-url",
				type: "info",
				autoClose: 2000,
				closeButton: false,
				pauseOnHover: false,
				hideProgressBar: true,
				icon: () => <MdCopyAll />
			})
		})
	}
	const hide = () => setShow(false)

	const isEn = settings.language === "en-mm"
	const isJp = settings.language === "jp"
	const workTitle = isEn
		? APP_INFO.TITLE_EN
		: isJp
			? "月姫 · リマスター版"
			: APP_INFO.TITLE_ZH
	const authorLabel = isEn
		? `Crafted by ${APP_INFO.AUTHOR}`
		: `制作 · ${APP_INFO.AUTHOR}`

	const about = strings.title.about
	const creditsItems = (about["credits-items"] ?? []).filter(Boolean)
	const legalItems = (about["legal-items"] ?? []).filter(Boolean)

	return (
		<Modal
			show={show}
			onRequestClose={hide}
			className="app-info-modale"
		>
			<div className="modal-scroll-body">
				<div className="title-modal">
					<div className="infos">
						<div className="header">
							<div className="brand-title">{workTitle}</div>
							<div className="brand-meta">
								<span className="version-tag">{APP_INFO.REMASTER_VERSION}</span>
								<span className="author-tag">{authorLabel}</span>
							</div>
						</div>
						<div className="moon-rule" aria-hidden />

						<div className="content">
							<p className="lead">{bb(about.port)}</p>

							{about.visuals && (
								<div className="spec-item">
									{bb(about.visuals)}
								</div>
							)}

							{about.voices && (
								<div className="spec-item">
									{bb(about.voices)}
								</div>
							)}

							<div className="spec-item" onClick={(e) => {
								if ((e.target as HTMLElement).closest('a')) hide()
							}}>
								{bb(about.data
									.replace('%0', `[url='${SCREEN.CONFIG}?tab=advanced']`)
									.replace('%1', "[/url]"))}
							</div>
						</div>
					</div>

					<div className="sidebar">
						<img
							src="/res/ui/remake_cover.webp"
							alt="Tsukihime Remaster cover"
							className="tsuki-cover"
							draggable={false}
							width={200}
							height={200}
						/>

						<div className="actions">
							<Button variant="select" onClick={copyCurrentUrl} nav-auto={1}>
								<MdShare aria-hidden /> {strings.title.share}
							</Button>

							{canInstallPWA &&
								<Button variant="select" onClick={installPWA} nav-auto={1}>
									<MdGetApp aria-hidden /> {strings.title.install}
								</Button>
							}
						</div>
					</div>
				</div>

				{(creditsItems.length > 0 || legalItems.length > 0) && (
					<div className="dossier-declarations">
						{creditsItems.length > 0 && (
							<section className="decl-box">
								<h4 className="decl-title">{about["credits-title"]}</h4>
								<ul>
									{creditsItems.map((item, idx) => (
										<li key={idx}>{bb(item)}</li>
									))}
								</ul>
							</section>
						)}

						{legalItems.length > 0 && (
							<section className="decl-box decl-legal">
								<h4 className="decl-title">{about["legal-title"]}</h4>
								<ul>
									{legalItems.map((item, idx) => (
										<li key={idx}>
											{bb(item
												.replace('%0', `[url='${APP_INFO.REMAKE_URL}']`)
												.replace('%1', "[/url]"))}
										</li>
									))}
								</ul>
							</section>
						)}
					</div>
				)}
			</div>

			<Button
				onClick={hide}
				className="close-btn"
				audio={audio}
				clickSound="close"
				nav-auto={1}
			>
				{strings.close}
			</Button>
		</Modal>
	)
}
