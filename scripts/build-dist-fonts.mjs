import { cp, lstat, mkdir, readdir, writeFile } from "node:fs/promises"
import { basename, join, resolve } from "node:path"

const root = resolve(import.meta.dirname, "..")
// Vite already copies public/fonts. Deployments can supply an additional font directory.
const fonts = process.env.TSUKI_FONTS_DIR
const output = join(root, "dist/fonts")
const index = join(root, "dist/api")

await mkdir(output, { recursive: true })

// Keep each prebuilt manifest beside its shard directory. Hidden paths such as .source stay local.
if (fonts) {
	await cp(fonts, output, {
		recursive: true,
		preserveTimestamps: true,
		async filter(source) {
			return !basename(source).startsWith(".") && !(await lstat(source)).isSymbolicLink()
		},
	})
}

// Only top-level WOFF2 files and manifests are selectable. Shards are reached through their manifest.
const files = (await readdir(output, { withFileTypes: true }))
	.filter(entry => entry.isFile() && !entry.name.startsWith(".") && /\.(woff2|font\.json)$/i.test(entry.name))
	.map(entry => entry.name)
	.sort()

// Preserve source timestamps on copy so rebuilding an unchanged font keeps its cache version.
const versions = await Promise.all(files.map(async file => {
	const { size, mtimeNs } = await lstat(join(output, file), { bigint: true })
	return [file, `${size.toString(16)}-${mtimeNs.toString(16)}`]
}))

// Nginx serves the names alone by default and filename/version pairs for /api/fonts?versions=1.
await mkdir(index, { recursive: true })
await Promise.all([
	writeFile(join(index, "font-names.json"), JSON.stringify(files)),
	writeFile(join(index, "fonts"), JSON.stringify(versions)),
])
