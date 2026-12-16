import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { access, copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import fontverter from "fontverter"
import { Blob, Face } from "harfbuzzjs"

test("font shards match their CSS ranges and keep the input intact", async t => {
	const out = await mkdtemp(join(tmpdir(), "tsuki-fonts-"))
	t.after(() => rm(out, { recursive: true }))
	const source = join(import.meta.dirname, "../tsukiweb-common/src/assets/fonts/Ubuntu-Regular.woff2")
	const font = join(out, "Ubuntu 中文.ttf.woff2")
	await copyFile(source, font)
	const original = await readFile(font)
	const args = [join(import.meta.dirname, "build-fonts.mjs"), "--font", font,
		"--lang", "en", "--size", "64", "--out", out]
	execFileSync(process.execPath, args, { stdio: "pipe" })
	const name = "Ubuntu 中文-GameSubset"
	const css = await readFile(join(out, `${name}.font.css`), "utf8")
	assert.ok(css.includes(`font-family: "${name}";`))
	const { version, parts } = JSON.parse(await readFile(join(out, `${name}.font.json`), "utf8"))
	assert.equal(version, 2)
	assert.ok(parts.length > 1)
	const covered = new Set()
	for (const { file, range } of parts) {
		assert.ok(css.includes(`unicode-range: ${range};`))
		assert.ok(css.includes(`./${encodeURIComponent(name)}/${file}`))
		const subset = await readFile(join(out, name, file))
		assert.equal(subset.toString("ascii", 0, 4), "wOF2")
		const face = new Face(new Blob(await fontverter.convert(subset, "sfnt")))
		const expected = []
		for (const token of range.split(",")) {
			const [start, end = start] = token.slice(2).split("-").map(s => parseInt(s, 16))
			for (let n = start; n <= end; n++) {
				assert.ok(!covered.has(n))
				covered.add(n)
				expected.push(n)
			}
		}
		assert.ok(expected.length <= 64)
		// Layout closure may retain extra glyphs (e.g. mirrored punctuation).
		const available = new Set(face.collectUnicodes())
		for (const code of expected) assert.ok(available.has(code))
	}
	for (const c of "Start Game 0123456789") assert.ok(covered.has(c.codePointAt(0)))
	assert.deepEqual(await readFile(font), original)
})

test("production copies prebuilt subsets and indexes their manifests", async t => {
	const deployment = await mkdtemp(join(tmpdir(), "tsuki-dist-fonts-"))
	t.after(() => rm(deployment, { recursive: true }))
	const sourceDir = join(deployment, "fonts/.source")
	const subsetDir = join(deployment, "fonts/Example-GameSubset")
	const app = join(deployment, "app")
	await Promise.all([
		mkdir(sourceDir, { recursive: true }),
		mkdir(subsetDir, { recursive: true }),
		mkdir(join(app, "scripts"), { recursive: true }),
	])
	const script = join(app, "scripts/build-dist-fonts.mjs")
	await copyFile(join(import.meta.dirname, "build-dist-fonts.mjs"), script)
	await writeFile(join(sourceDir, "Example.ttf"), "build input")
	await writeFile(join(deployment, "fonts/Example.woff2"), "published font")
	const shard = "0123456789abcdef01234567.woff2"
	const manifest = JSON.stringify({ version: 2, parts: [{ file: shard, range: "U+0041" }] })
	await writeFile(join(deployment, "fonts/Example-GameSubset.font.json"), manifest)
	await writeFile(join(subsetDir, shard), "prebuilt font shard")
	execFileSync(process.execPath, [script], { env: { ...process.env, TSUKI_FONTS_DIR: join(deployment, "fonts") } })

	const index = JSON.parse(await readFile(join(app, "dist/api/fonts"), "utf8"))
	assert.deepEqual(index.map(([file]) => file), ["Example-GameSubset.font.json", "Example.woff2"])
	for (const [, version] of index) assert.match(version, /^[0-9a-f]+-[0-9a-f]+$/)
	assert.equal(await readFile(join(app, "dist/fonts/Example.woff2"), "utf8"), "published font")
	assert.equal(await readFile(join(app, "dist/fonts/Example-GameSubset.font.json"), "utf8"), manifest)
	assert.equal(await readFile(join(app, "dist/fonts/Example-GameSubset", shard), "utf8"), "prebuilt font shard")
	await assert.rejects(access(join(app, "dist/fonts/.source")), { code: "ENOENT" })
})
