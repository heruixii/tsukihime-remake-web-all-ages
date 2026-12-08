import { Dispatch } from "react"
import { languages, useStrings } from "translation/lang"
import { settings } from "engine/settings"
import { Button, Modal } from "@tsukiweb/common/ui-core"
import { audio } from "engine/audio"
import { bb } from "@tsukiweb/common/utils/Bbcode"
import { APP_INFO } from "app/utils/constants"

const ALLOWED_LANG_ORDER = [
	"zh-yueji_yeren_hanhua_zu",
	"jp",
	"zh-tw-yueji_yeren_hanhua_zu",
	"en-mm",
] as const

const LANG_BADGE: Record<string, string> = {
	"zh-yueji_yeren_hanhua_zu": "简",
	"jp": "日",
	"zh-tw-yueji_yeren_hanhua_zu": "繁",
	"en-mm": "EN",
}

type Props = {
	show: boolean
	setShow: Dispatch<boolean>
}
const ModalLanguageSelection = ({ show, setShow }: Props) => {
	const strings = useStrings()

	const selectLanguage = (id: string) => {
		settings.language = id
	}

	const orderedLanguages = ALLOWED_LANG_ORDER
		.filter((id) => id in languages)
		.map((id) => [id, languages[id]] as const)

	return (
		<Modal
			show={show}
			onRequestClose={() => setShow(false)}
			className="translation-switch-modale"
		>
			<div className="modal-scroll-body content">
				<div className="languages">
					{orderedLanguages.map(([id, info]) => {
						const selected = settings.language === id
						return (
							<Button
								key={id}
								variant="select"
								onClick={selectLanguage.bind(null, id)}
								className="language"
								active={selected}
								data-autofocus={selected || undefined}
								audio={audio}
								clickSound="glass"
								nav-auto={1}
							>
								<span className="lang-code" aria-hidden>{LANG_BADGE[id] ?? ""}</span>
								<span className="lang-name">{info["display-name"]}</span>
							</Button>
						)
					})}
				</div>

				<div className="translation-details">
					<div className="game-credits">
						<div className="line title">
							{strings.translation.name}
						</div>
						<div className="edition-tag">
							{APP_INFO.REMASTER_VERSION} · by {APP_INFO.AUTHOR}
						</div>
						{strings.translation.desc && (
							<div className="line desc">
								{bb(strings.translation.desc)}
							</div>
						)}
					</div>

					{strings["translation-pd"]?.desc && (
						<div className="game-credits pd">
							<div className="line title">
								{strings["translation-pd"].name}
							</div>
							<div className="line desc">
								{bb(strings["translation-pd"].desc)}
							</div>
						</div>
					)}
				</div>
			</div>

			<Button
				onClick={() => setShow(false)}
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

export default ModalLanguageSelection
