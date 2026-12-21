import { createHash } from "node:crypto"
import { mkdir, readFile, readdir, rename, writeFile } from "node:fs/promises"
import { basename, extname, join, resolve } from "node:path"
import { parseArgs } from "node:util"
import fontverter from "fontverter"
import { Blob, Face } from "harfbuzzjs"
import subsetFont from "subset-font"

const root = resolve(import.meta.dirname, "..")
// This manual compiler accepts redistributable WOFF2, WOFF, TTF and OTF sources.
// Keep the license with the output and prepare a renamed source if its license requires it.
const columns = ["zh", "zh-tw", "jp", "en"]
const usage = `npm run fonts:build -- --font path/to/input.woff2 --name GameSerif --lang zh
  --font       WOFF2, WOFF, TTF or OTF source
  --name       output family and file stem (defaults to source stem plus -GameSubset)
  --lang       comma-separated languages: zh,zh-tw,jp,en (default: all)
  --bilingual  optional directory of offline bilingual JSON files
  --local      installed full or PostScript name (repeatable, overrides auto-detection)
  --out        output directory (default: public/fonts)
  --size       maximum code points per WOFF2 (default: 512)`

function ranges(points) {
	const list = []
	const hex = n => n.toString(16).toUpperCase().padStart(4, "0")
	for (let i = 0; i < points.length; i++) {
		const start = points[i]
		while (points[i + 1] === points[i] + 1) i++
		list.push("U+" + hex(start) + (points[i] === start ? "" : "-" + hex(points[i])))
	}
	return list.join(",")
}

// Scan the selected scripts and translations along with shared UI text and optional subtitle columns.
async function collect(languages, bilingual) {
	const counts = new Map()
	const menu = new Set()
	function add(text, priority = false) {
		for (const char of text) {
			if (/[\p{Cc}\p{Cs}\uFEFF]/u.test(char)) continue
			const code = char.codePointAt(0)
			counts.set(code, (counts.get(code) ?? 0) + 1)
			if (priority) menu.add(code)
		}
	}
	function strings(data, priority) {
		if (typeof data === "string") add(data, priority)
		else if (data && typeof data === "object")
			for (const item of Object.values(data)) strings(item, priority)
	}
	async function scan(dir, pattern) {
		for (const file of await readdir(dir, { withFileTypes: true })) {
			const path = join(dir, file.name)
			if (file.isDirectory()) await scan(path, pattern)
			// Lookup tables cover characters that never occur in the game.
			if (file.name === "furiganaDictData.ts" || file.name === "zhTradToSimp.ts") continue
			if (!file.isFile() || !pattern.test(file.name)) continue
			const text = await readFile(path, "utf8")
			if (file.name.endsWith(".json")) strings(JSON.parse(text), file.name === "lang.json")
			else add(text, file.name === "ConfigAdvancedTab.tsx" || file.name === "ConfigScreen.tsx")
		}
	}

	// Include dynamic numbers, keyboard shortcuts and shared UI strings.
	for (let i = 32; i < 127; i++) add(String.fromCodePoint(i), true)
	add("←↑→↓↵⇞⇟…　、。！？「」『』（）", true)
	const base = join(root, "public/static")
	const catalog = JSON.parse(await readFile(join(base, "languages.json"), "utf8"))
	for (const info of Object.values(catalog)) add(info["display-name"], true)
	for (const lang of languages) {
		const id = Object.keys(catalog).find(id => (id.startsWith("zh-tw") ? "zh-tw" : id.split("-")[0]) === lang)
		if (!id) throw new Error("Unknown language: " + lang)
		await scan(join(base, catalog[id].dir), /\.(txt|json|js)$/)
	}
	// Readings generated at runtime may use kana absent from the Japanese script.
	if (languages.has("jp")) {
		for (let i = 0x3041; i <= 0x3096; i++) add(String.fromCodePoint(i))
	}
	await scan(join(root, "src"), /\.(tsx?|json|scss)$/)
	await scan(join(root, "tsukiweb-common/src"), /\.(tsx?|json|scss)$/)
	if (bilingual) {
		for (const file of await readdir(bilingual, { withFileTypes: true })) {
			if (!file.isFile() || !file.name.endsWith(".json")) continue
			const data = JSON.parse(await readFile(join(bilingual, file.name), "utf8"))
			for (const row of data.t ?? [])
				for (const lang of languages) strings(row[columns.indexOf(lang)])
		}
	}
	// Put menu glyphs in the earliest shards, then order by frequency across the scanned text.
	return [...counts.keys()].sort((a, b) =>
		Number(menu.has(b)) - Number(menu.has(a)) || counts.get(b) - counts.get(a) || a - b)
}

function css(name, { local, parts, weight }) {
	return parts.map(({ file, range }) => {
		const sources = local.map(n => `local(${JSON.stringify(n)})`)
		sources.push(`url("./${encodeURIComponent(name)}/${file}") format("woff2")`)
		return `@font-face {
  font-family: ${JSON.stringify(name)};
  font-weight: ${weight};
  font-display: swap;
  src: ${sources.join(", ")};
  unicode-range: ${range};
}\n`
	}).join("\n")
}

async function publish(path, data) {
	const temp = path + "." + process.pid + ".tmp"
	await writeFile(temp, data, { flag: "wx" })
	await rename(temp, path)
}

async function build() {
	const { values } = parseArgs({ options: {
		font: { type: "string" }, name: { type: "string" }, lang: { type: "string" },
		out: { type: "string" }, bilingual: { type: "string" }, size: { type: "string" },
		local: { type: "string", multiple: true }, help: { type: "boolean", short: "h" },
	} })
	if (values.help) return console.log(usage)
	if (!values.font) throw new Error(usage)
	const source = basename(values.font)
	const extension = source.match(/(?:\.(?:otf|ttf))?\.woff2?$/i)?.[0] ?? extname(source)
	const stem = values.name ?? basename(source, extension)
	if (!/^[\p{L}\p{N}][\p{L}\p{N} _.-]{0,79}$/u.test(stem)) throw new Error("Provide a valid --name")
	const name = values.name ?? `${stem}-GameSubset`
	const out = resolve(values.out ?? join(root, "public/fonts"))
	const subsetDirectory = join(out, name)
	if (values.local?.some(name => /[\x00-\x1f]/.test(name))) throw new Error("Invalid local font name")
	const size = Number(values.size ?? 512)
	if (!Number.isInteger(size) || size < 64 || size > 4096) throw new Error("--size must be an integer from 64 to 4096")
	const languages = new Set(values.lang?.split(",") ?? columns)
	for (const lang of languages) if (!columns.includes(lang)) throw new Error("Unknown language: " + lang)

	const input = await readFile(values.font)
	const sfnt = await fontverter.convert(input, "sfnt")
	const face = new Face(new Blob(sfnt))
	const available = new Set(face.collectUnicodes())
	const requested = await collect(languages, values.bilingual)
	// The browser uses the language's fallback stack for characters absent from the source font.
	const points = requested.filter(code => available.has(code))
	const missing = requested.filter(code => !available.has(code))
	if (!points.length) throw new Error("No matching glyphs")
	const local = values.local ?? [...new Set([face.getName(4, "en"), face.getName(6, "en")].filter(Boolean))]
	const axis = face.getAxisInfos().wght
	const os2 = face.referenceTable("OS/2")
	const weight = axis ? `${axis.min} ${axis.max}` : String(os2 ? Buffer.from(os2).readUInt16BE(4) : 400)
	const parts = []
	let total = 0
	await mkdir(subsetDirectory, { recursive: true })
	for (let i = 0; i < points.length; i += size) {
		const chunk = points.slice(i, i + size).sort((a, b) => a - b)
		const data = await subsetFont(sfnt, String.fromCodePoint(...chunk), {
			targetFormat: "woff2", preserveNameIds: [0, 7, 8, 9, 13, 14],
		})
		const result = new Face(new Blob(await fontverter.convert(data, "sfnt")))
		const actual = new Set(result.collectUnicodes())
		if (chunk.some(code => !actual.has(code))) throw new Error("Missing code points in subset " + parts.length)
		const file = createHash("sha256").update(data).digest("hex").slice(0, 24) + ".woff2"
		await publish(join(subsetDirectory, file), data)
		parts.push({ file, range: ranges(chunk) })
		total += data.length
	}
	// Publish metadata after its shards. Keep old shards available for cached manifests.
	// The CSS contains the same unicode ranges for pages that load subsets without the game settings.
	const manifest = { version: 2, local, weight, parts }
	await publish(join(out, name + ".font.css"), css(name, manifest))
	await publish(join(out, name + ".font.json"), JSON.stringify(manifest) + "\n")
	console.log(`${name}: ${points.length} code points in ${parts.length} WOFF2 files, ${input.length} -> ${total} bytes`)
	if (missing.length) console.warn(`${missing.length} code points absent from the source font (first 20): ${ranges(missing.sort((a, b) => a - b).slice(0, 20))}`)
}

build().catch(error => {
	console.error(error.message)
	process.exitCode = 1
})
