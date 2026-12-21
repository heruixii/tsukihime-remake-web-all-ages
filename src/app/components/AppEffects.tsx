import { useEffect, useLayoutEffect, useState } from "react"
import { settings } from "../../engine/settings"
import { useObserved } from "@tsukiweb/common/utils/Observer"
import { useArrowNavigation } from "@tsukiweb/common/hooks"
import { menuKeyMap } from "features/game/utils/keybind"
import { ensureFont, FontContext, fontStack, readFonts, storageKey, useFontDirectory } from "features/config/languageFonts"
import { normalizePrimaryLang, type ActiveBilingualLang } from "remake/bilingualStore"
import { languages, useStrings } from "translation/lang"
import "../styles/language-fonts.scss"

const AppEffects = ({ children }: { children: React.ReactNode }) => {
	useArrowNavigation(menuKeyMap)
	const [language] = useObserved(settings, "language")
	const [fonts, setFonts] = useState(() => readFonts(settings.language, settings.gameFont))
	const [requested, requestDirectory] = useState(false)
	const directory = useFontDirectory(requested || Object.values(fonts).some(font => font.startsWith("file:")))
	// Translation metadata arrives asynchronously on the first visit.
	useStrings()
	const locale = languages[language]?.locale

	useLayoutEffect(() => {
		const root = document.documentElement
		if (locale) root.lang = locale
		// The main text follows the primary language. Bilingual text uses the stack for its own lang.
		for (const lang of Object.keys(fonts) as ActiveBilingualLang[]) {
			directory.get(fonts[lang])?.load()
			root.style.setProperty(`--font-${lang}`, fontStack(lang, fonts[lang], directory))
		}
		const active = normalizePrimaryLang(language) ?? "en"
		root.style.setProperty("--game-font", `var(--font-${active})`)
	}, [language, locale, fonts, directory])

	useEffect(() => {
		try {
			// Font preferences belong to this browser. Exported and shared saves omit them.
			localStorage.setItem(storageKey, JSON.stringify(fonts))
		} catch { /* Keep in-memory choices when storage is unavailable. */ }
		for (const font of new Set(Object.values(fonts))) void ensureFont(font)
	}, [fonts])

	return <FontContext.Provider value={{ fonts, setFonts, directory, requestDirectory }}>{children}</FontContext.Provider>
}

export default AppEffects
