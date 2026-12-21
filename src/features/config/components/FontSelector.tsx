import { useEffect, useRef, useState } from "react"
import { Button } from "@tsukiweb/common/ui-core"
import { MdRestore } from "react-icons/md"
import { languages, useStrings } from "translation/lang"
import { normalizePrimaryLang, type ActiveBilingualLang } from "remake/bilingualStore"
import { defaultFonts, ensureFont, isPreset, useLanguageFonts } from "../languageFonts"

const POPULAR_FONTS = ["Noto Sans", "Noto Serif", "Noto Sans JP", "Noto Serif JP", "MS Gothic", "Sazanami Gothic"]

function CustomFont({ label, value, onChange }: { label: string, value: string, onChange: (font: string) => void }) {
	const { config } = useStrings()
	const [draft, setDraft] = useState(value)
	const [status, setStatus] = useState<"idle" | "loading" | "invalid">("idle")
	const request = useRef(0)

	// A late Google Fonts response must not overwrite a newer selection.
	useEffect(() => () => { request.current++ }, [])

	async function apply() {
		const name = draft.trim()
		if (!name || name === value) return
		const id = ++request.current
		setStatus("loading")
		const ok = await ensureFont(name)
		if (id !== request.current) return
		setStatus(ok ? "idle" : "invalid")
		if (ok) onChange(name)
	}

	return (
		<div className="config-input-wrapper">
			<input
				type="text" list="google-fonts-list" spellCheck={false}
				value={draft} maxLength={80} aria-label={`${label} ${config["font-custom"]}`}
				aria-invalid={status === "invalid"}
				placeholder={config["font-custom"]}
				className={`config-input ${status}`}
				onChange={e => { request.current++; setDraft(e.target.value); setStatus("idle") }}
				onBlur={apply}
				onKeyDown={e => {
					if (e.key === "Enter" && !e.nativeEvent.isComposing) e.currentTarget.blur()
				}}
				nav-auto={1}
			/>
			{status === "invalid" && <span role="alert">{config["font-error"]}</span>}
		</div>
	)
}

function LanguageFont({ lang, label }: { lang: ActiveBilingualLang, label: string }) {
	const { config } = useStrings()
	const { fonts, setFonts, directory } = useLanguageFonts()
	const [editing, setEditing] = useState(false)
	const selected = fonts[lang]
	const missing = selected.startsWith("file:") && !directory.has(selected)
	const custom = editing || !isPreset(selected)

	function choose(font: string) {
		setEditing(false)
		setFonts(prev => ({ ...prev, [lang]: font }))
	}

	return (
		<div className="font-row">
			<label htmlFor={`font-${lang}`}>{label}</label>
			<select id={`font-${lang}`} className="config-input" nav-auto={1}
				value={custom ? "" : missing ? "system" : selected}
				onChange={e => e.target.value ? choose(e.target.value) : setEditing(true)}>
				<option value="system">{config.default}</option>
				{Array.from(directory, ([id, { file }]) => (
					<option key={id} value={id}>{file}</option>
				))}
				<option value="Ubuntu">Ubuntu</option>
				<option value="">{config["font-custom"]}</option>
			</select>
			{(custom || selected !== defaultFonts[lang]) && (
				<Button onClick={() => choose(defaultFonts[lang])} className="font-reset-btn" nav-auto={1}
					title={config.default} aria-label={`${label} ${config.default}`}>
					<MdRestore aria-hidden />
				</Button>
			)}
			{custom && <CustomFont label={label} value={isPreset(selected) ? "" : selected} onChange={choose} />}
		</div>
	)
}

const FontSelector = () => {
	const { config } = useStrings()
	const { requestDirectory } = useLanguageFonts()
	const labels = new Map(Object.entries(languages).map(([id, info]) =>
		[normalizePrimaryLang(id), info["display-name"]] as const))
	useEffect(() => { requestDirectory(true) }, [requestDirectory])

	return (
		<div className="font-selector lang-fonts">
			{(Object.keys(defaultFonts) as ActiveBilingualLang[]).map(lang =>
				<LanguageFont key={lang} lang={lang} label={labels.get(lang) ?? lang} />
			)}
			<datalist id="google-fonts-list">
				{POPULAR_FONTS.map(font => <option key={font} value={font} />)}
			</datalist>
			<span className="font-hint">{config["font-directory"]}</span>
		</div>
	)
}

export default FontSelector
