import { createContext, useContext, useLayoutEffect, useState, type Dispatch, type SetStateAction } from "react"
import { DEFAULT_GAME_FONT } from "@tsukiweb/common/utils/settings"
import { isFontAvailable, loadGoogleFont } from "@tsukiweb/common/utils/fonts"
import { normalizePrimaryLang, type ActiveBilingualLang } from "remake/bilingualStore"

export type LanguageFonts = Record<ActiveBilingualLang, string>
export const defaultFonts: LanguageFonts = {
	zh: "system", "zh-tw": "system", jp: "system", en: "system",
}

export const storageKey = "tsukihime.languageFonts.v2"
const validName = (name: unknown): name is string =>
	typeof name === "string" && /^[\p{L}\p{N} _.-]{1,80}$/u.test(name) && !!name.trim()
const isFontFile = (name: unknown): name is string =>
	typeof name === "string" && !name.startsWith(".") && !/[/\\\x00-\x1f]/.test(name) && /\.woff2$/i.test(name)
export const isPreset = (name: string) => name === "system" || name === DEFAULT_GAME_FONT || name.startsWith("file:")

// local() matches full and PostScript names, which can differ from the filename.
function fontSources(file: string, version: string) {
	const stem = file.replace(/(?:\.(?:otf|ttf))?\.woff2$/i, "")
	const names = new Set([stem, stem.replace(/[-_]+/g, " ")])
	if (/[-_ ]Regular$/i.test(stem)) names.add(stem.slice(0, -8))
	const region = /^SourceHanSerif(CN|JP)-VF$/i.exec(stem)?.[1].toUpperCase()
	if (region) {
		names.add(`Source Han Serif ${region} VF`)
		names.add(`SourceHanSerif${region}VF-ExtraLight`)
		names.add(region === "CN" ? "思源宋体 CN VF" : "源ノ明朝 JP VF")
		names.add(`Source Han Serif ${region}`)
		names.add(`SourceHanSerif${region}-Regular`)
	}
	const local = Array.from(names, name => `local(${JSON.stringify(name)})`)
	return [...local, `url("/fonts/${encodeURIComponent(file)}${version ? "?v=" + version : ""}") format("woff2")`].join(", ")
}

type FontDirectory = Map<string, { file: string, family: string, version: string, load: () => void }>
type FontRecord = { file: string, version: string }
const cacheKey = "tsukihime.fontCache.v1"
const validVersion = (value: unknown): value is string =>
	typeof value === "string" && /^[0-9a-f]+-[0-9a-f]+$/.test(value)

// Keep only the metadata needed to register recent selections before paint.
// The browser's HTTP cache handles the much larger WOFF2 files.
function readCache(): FontRecord[] {
	try {
		const data = JSON.parse(localStorage.getItem(cacheKey) ?? "[]")
		if (Array.isArray(data)) return data.slice(0, 4).filter(item => isFontFile(item?.file) && validVersion(item.version))
	} catch { /* Storage is optional. */ }
	return []
}

function writeCache(records: FontRecord[]) {
	try {
		const json = JSON.stringify(records)
		if (json.length <= 512 * 1024) localStorage.setItem(cacheKey, json)
	} catch { /* A full or disabled cache should not prevent loading a font. */ }
}

export function useFontDirectory(enabled: boolean) {
	const [directory, setDirectory] = useState<FontDirectory>(new Map())
	useLayoutEffect(() => {
		if (!enabled) return
		const controller = new AbortController()
		const { signal } = controller
		const registered: FontFace[] = []
		let cache = readCache()
		let nextId = 0

		function entry({ file, version }: FontRecord) {
			const family = "DirectoryFont" + nextId++
			let started = false
			function load() {
				if (started || signal.aborted) return
				started = true
				try {
					// Allow cached bytes to decode before painting. Large standalone fonts may take longer.
					const warm = cache.some(item => item.file === file && item.version === version)
					const display = warm ? "block" : "swap"
					const face = new FontFace(family, fontSources(file, version), { weight: "1 1000", display })
					document.fonts.add(face)
					registered.push(face)
					if (version && !warm) {
						cache = [{ file, version }, ...cache.filter(item => item.file !== file)].slice(0, 4)
						writeCache(cache)
					}
				} catch {
					started = false
				}
			}
			return { file, family, version, load }
		}

		const restored: FontDirectory = new Map()
		for (const record of cache) restored.set("file:" + record.file, entry(record))
		if (restored.size) setDirectory(restored)

		async function discover() {
			const response = await fetch("/api/fonts?versions=1", { cache: "no-store", signal })
			if (!response.ok) return
			const files: unknown = await response.json()
			if (!Array.isArray(files) || signal.aborted) return
			const entries: FontDirectory = new Map()
			for (const item of files) {
				// Older servers return just the filenames.
				const [file, version] = Array.isArray(item) ? item : [item, ""]
				if (!isFontFile(file) || (version !== "" && !validVersion(version))) continue
				const id = "file:" + file
				const saved = restored.get(id)
				entries.set(id, saved && saved.version === version ? saved : entry({ file, version }))
			}
			const current = cache.filter(item => entries.get("file:" + item.file)?.version === item.version)
			if (current.length !== cache.length) writeCache(current)
			cache = current
			setDirectory(entries)
		}
		void discover().catch(() => { /* Static hosts may have no font API. */ })
		return () => {
			controller.abort()
			registered.forEach(face => document.fonts.delete(face))
		}
	}, [enabled])
	return directory
}

// Missing files and glyphs use the same local fallback as the default option.
export function fontStack(lang: ActiveBilingualLang, font: string, directory: FontDirectory) {
	const fallback = `var(--serif-${lang})`
	if (font === "system") return fallback
	const name = font.startsWith("file:") ? directory.get(font)?.family : font
	return name ? `${JSON.stringify(name)}, ${fallback}` : fallback
}

export async function ensureFont(font: string) {
	if (isPreset(font)) return true
	if (!validName(font)) return false
	return isFontAvailable(font) || loadGoogleFont(font)
}

// v1 persisted automatic choices even when the user never opened settings.
function migrateV1(lang: ActiveBilingualLang, value: unknown) {
	const previousDefault = { zh: "CN", "zh-tw": "CN", jp: "JP", en: DEFAULT_GAME_FONT }
	if (value === previousDefault[lang]) return "system"
	if (value === "CN" || value === "JP") return `file:SourceHanSerif${value}-VF.ttf.woff2`
	return value
}

export function readFonts(language: string, legacy: string): LanguageFonts {
	const fonts = { ...defaultFonts }
	try {
		const current = localStorage.getItem(storageKey)
		const saved = JSON.parse(current ?? localStorage.getItem("tsukihime.languageFonts.v1") ?? "null")
		if (saved && typeof saved === "object") {
			for (const lang of Object.keys(fonts) as ActiveBilingualLang[]) {
				const raw = saved[lang] ?? (lang === "jp" ? saved.ja : undefined)
				const value = current === null ? migrateV1(lang, raw) : raw
				if ((typeof value === "string" && value.startsWith("file:") && isFontFile(value.slice(5))) || validName(value)) {
					fonts[lang] = value
				}
			}
			return fonts
		}
	} catch { /* Storage can be unavailable in private browsing. */ }
	const active = normalizePrimaryLang(language)
	if (active && legacy !== DEFAULT_GAME_FONT && validName(legacy)) fonts[active] = legacy
	return fonts
}

export const FontContext = createContext<{
	fonts: LanguageFonts
	directory: FontDirectory
	requestDirectory: Dispatch<boolean>
	setFonts: Dispatch<SetStateAction<LanguageFonts>>
} | null>(null)

export function useLanguageFonts() {
	const context = useContext(FontContext)
	if (!context) throw new Error("Font settings require AppEffects")
	return context
}
