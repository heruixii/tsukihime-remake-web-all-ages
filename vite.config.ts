import { defineConfig, type Plugin, type Connect } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { glob, rm } from 'node:fs/promises';

const serverUrl = 'https://tsukidev.holofield.fr'

// List assets files to use from remote instead of fetching from local
const remotePaths: string[] = [
	'/res/flowchart-spritesheets',
	'^/static/[^/]+/CD_everafter',
	'^/static/[^/]+/CD_original',
	'^/static/[^/]+/CD_tsukibako',
	'^/static/[^/]+/images',
	'^/static/[^/]+/images_thumb',
	'^/static/[^/]+/scenes',
	'^/static/[^/]+/wave',
	'^/static/[^/]+/wave_pd',
]
const proxyRules: Record<string, any> = {}
remotePaths.forEach((p) => {
	proxyRules[p] = {
		target: serverUrl,
		changeOrigin: true,
	}
})

const MIME_TYPES: Record<string, string> = {
	'.json': 'application/json; charset=utf-8',
	'.woff2': 'font/woff2',
	'.css': 'text/css; charset=utf-8',
	'.png': 'image/png',
	'.webp': 'image/webp',
	'.avif': 'image/avif',
	'.jpg': 'image/jpeg',
	'.jpeg': 'image/jpeg',
	'.svg': 'image/svg+xml',
	'.gif': 'image/gif',
	'.webm': 'audio/webm',
	'.ogg': 'audio/ogg',
	'.wav': 'audio/wav',
	'.mp3': 'audio/mpeg',
	'.flac': 'audio/flac',
	'.m4a': 'audio/mp4',
	'.aac': 'audio/aac',
}

const IMAGE_EXT_FALLBACKS = ['.png', '.webp', '.avif', '.jpg', '.jpeg']
const AUDIO_EXT_FALLBACKS = ['.webm', '.ogg', '.wav', '.mp3', '.flac', '.m4a', '.aac']

function safeResolveInside(rootDir: string, relPath: string): string | null {
	const cleaned = relPath.replace(/^[/\\]+/, '')
	const resolved = path.resolve(rootDir, cleaned)
	if (resolved === rootDir || resolved.startsWith(rootDir + path.sep)) {
		return resolved
	}
	return null
}

function isRegularFile(filePath: string | null): filePath is string {
	if (!filePath) return false
	try {
		return fs.statSync(filePath).isFile()
	} catch {
		return false
	}
}

function findImageWithFallback(baseDir: string, relPath: string): string | null {
	const exact = safeResolveInside(baseDir, relPath)
	if (isRegularFile(exact)) return exact

	const parsed = path.parse(relPath)
	const relNoExt = parsed.dir ? path.join(parsed.dir, parsed.name) : parsed.name
	for (const ext of IMAGE_EXT_FALLBACKS) {
		const candidate = safeResolveInside(baseDir, `${relNoExt}${ext}`)
		if (isRegularFile(candidate)) return candidate
	}
	return null
}

function findFirstExisting(dirs: string[], stems: string[], exts: string[]): string | null {
	const uniqueStems = [...new Set(stems.filter(Boolean))]
	for (const dir of dirs) {
		for (const stem of uniqueStems) {
			for (const ext of exts) {
				const candidate = safeResolveInside(dir, `${stem}${ext}`)
				if (isRegularFile(candidate)) return candidate
			}
		}
	}
	return null
}

function fontVersion(file: string) {
	const stat = fs.statSync(file, { bigint: true })
	return stat.size.toString(16) + '-' + stat.mtimeNs.toString(16)
}

function sendFile(req: IncomingMessage, res: ServerResponse, filePath: string, immutable = false): void {
	let stat: fs.Stats
	try {
		stat = fs.statSync(filePath)
		if (!stat.isFile()) {
			res.statusCode = 404
			res.end('Not Found')
			return
		}
	} catch {
		res.statusCode = 404
		res.end('Not Found')
		return
	}

	const ext = path.extname(filePath).toLowerCase()
	const contentType = MIME_TYPES[ext] ?? 'application/octet-stream'
	res.setHeader('Content-Type', contentType)
	res.setHeader('Accept-Ranges', 'bytes')
	res.setHeader('Cache-Control', immutable ? 'private, max-age=31536000, immutable' : 'no-cache')

	const rangeHeader = req.headers.range
	if (rangeHeader && stat.size > 0) {
		const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim())
		if (match) {
			const start = match[1] ? parseInt(match[1], 10) : 0
			const end = match[2] ? Math.min(parseInt(match[2], 10), stat.size - 1) : stat.size - 1
			if (!Number.isNaN(start) && !Number.isNaN(end) && start <= end && start < stat.size) {
				res.statusCode = 206
				res.setHeader('Content-Range', `bytes ${start}-${end}/${stat.size}`)
				res.setHeader('Content-Length', end - start + 1)
				if (req.method === 'HEAD') {
					res.end()
					return
				}
				fs.createReadStream(filePath, { start, end }).pipe(res)
				return
			}
		}
		res.statusCode = 416
		res.setHeader('Content-Range', `bytes */${stat.size}`)
		res.end()
		return
	}

	res.statusCode = 200
	res.setHeader('Content-Length', stat.size)
	if (req.method === 'HEAD') {
		res.end()
		return
	}
	fs.createReadStream(filePath).pipe(res)
}

function send404(res: ServerResponse): void {
	res.statusCode = 404
	res.setHeader('Content-Type', 'text/plain; charset=utf-8')
	res.end('Not Found')
}

function createRemakeLocalAssetsMiddleware(mode: string, fontDir: string): Connect.NextHandleFunction {
	const publicStaticDir = path.resolve(import.meta.dirname, 'public/static')
	const remakeAssetsDir = path.resolve(import.meta.dirname, '../../assets_output/remake_16x9')
	const voicePackDir = path.resolve(import.meta.dirname, '../../assets_output/voice_pack')
	const anchorsFile = path.resolve(import.meta.dirname, '../../mappings/anchors_16x9.json')
	const unpackedRoot = path.resolve(import.meta.dirname, '../../assets_input/old_tsukihime_unpacked')
	const unpackedImagesDir = path.join(unpackedRoot, 'images')
	const unpackedWaveDir = path.join(unpackedRoot, 'wave')
	const unpackedBgmDir = path.join(unpackedRoot, 'bgm')

	return (req, res, next) => {
		if (!req.url || (req.method !== 'GET' && req.method !== 'HEAD')) {
			return next()
		}

		let pathname: string
		try {
			pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname)
		} catch {
			return next()
		}

		if (pathname === '/api/fonts' || pathname.startsWith('/fonts/')) {
			let fonts: string[] = []
			try {
				if (!fs.lstatSync(fontDir).isSymbolicLink()) {
					const name = pathname.slice('/fonts/'.length)
					const shard = /^([\p{L}\p{N}][\p{L}\p{N} _.-]*)\/[a-f0-9]{24}\.woff2$/u.exec(name)
					if (shard && fs.lstatSync(path.join(fontDir, shard[1])).isDirectory()) {
						const file = path.join(fontDir, name)
						if (fs.lstatSync(file).isFile()) return sendFile(req, res, file, true)
					}
					const entries = fs.readdirSync(fontDir, { withFileTypes: true })
					if (name.endsWith('.font.css') && entries.some(e => e.isFile() && e.name === name && !name.startsWith('.'))) {
						return sendFile(req, res, path.join(fontDir, name))
					}
					fonts = entries
						.filter(f => f.isFile() && !f.name.startsWith('.') && /\.(woff2|font\.json)$/i.test(f.name))
						.map(f => f.name).sort()
				}
			} catch { /* The directory is optional. */ }
			if (pathname.startsWith('/fonts/')) {
				const name = pathname.slice('/fonts/'.length)
				if (!fonts.includes(name)) return send404(res)
				const file = path.join(fontDir, name)
				const versioned = /\.woff2$/i.test(name) && req.url.endsWith('?v=' + fontVersion(file))
				return sendFile(req, res, file, versioned)
			}
			res.setHeader('Content-Type', 'application/json; charset=utf-8')
			res.setHeader('Cache-Control', 'no-store')
			const list = req.url === '/api/fonts?versions=1'
				? fonts.map(name => [name, fontVersion(path.join(fontDir, name))])
				: fonts
			return res.end(JSON.stringify(list))
		}

		// 1. /remake-config/anchors_16x9.json -> ../../mappings/anchors_16x9.json
		if (pathname === '/remake-config/anchors_16x9.json') {
			if (isRegularFile(anchorsFile)) {
				return sendFile(req, res, anchorsFile)
			}
			return send404(res)
		}

		// 2. /remake-assets/* -> ../../assets_output/remake_16x9/* (strictly local, 404 if absent)
		if (pathname.startsWith('/remake-assets/')) {
			const relPath = pathname.slice('/remake-assets/'.length)
			const target = safeResolveInside(remakeAssetsDir, relPath)
			if (isRegularFile(target)) {
				return sendFile(req, res, target)
			}
			return send404(res)
		}

		// 2b. /remake-voice/* -> ../../assets_output/voice_pack/* (strictly local 48kHz Opus voice pack)
		if (pathname.startsWith('/remake-voice/')) {
			const relPath = pathname.slice('/remake-voice/'.length)
			const target = safeResolveInside(voicePackDir, relPath)
			if (isRegularFile(target)) {
				return sendFile(req, res, target)
			}
			return send404(res)
		}

		// 3. /static/<lang>/images/* & /static/<lang>/images_thumb/*
		const imgMatch = /^\/static\/([^/]+)\/(images|images_thumb)\/(.+)$/.exec(pathname)
		if (imgMatch) {
			const [, lang, kind, relPath] = imgMatch
			const publicCandidate = safeResolveInside(publicStaticDir, path.join(lang, kind, relPath))
			if (isRegularFile(publicCandidate)) {
				return next()
			}
			const localImg = findImageWithFallback(unpackedImagesDir, relPath)
			if (localImg) {
				return sendFile(req, res, localImg)
			}
			return mode === 'proxy' ? next() : send404(res)
		}

		// 4. /static/<lang>/wave/* & /static/<lang>/wave_pd/*
		const waveMatch = /^\/static\/([^/]+)\/(wave|wave_pd)\/(.+)$/.exec(pathname)
		if (waveMatch) {
			const [, lang, kind, relPath] = waveMatch
			const publicCandidate = safeResolveInside(publicStaticDir, path.join(lang, kind, relPath))
			if (isRegularFile(publicCandidate)) {
				return next()
			}
			const parsed = path.parse(relPath)
			const rawStem = parsed.dir ? path.join(parsed.dir, parsed.name) : parsed.name
			const stems = [
				rawStem,
				rawStem.replace(/^se_/, 'se'),
				rawStem.replace(/^se0?(\d+)$/, 'se_$1'),
			]
			const dirs = kind === 'wave_pd'
				? [path.join(unpackedWaveDir, 'pd'), unpackedWaveDir]
				: [unpackedWaveDir]
			const localWave = findFirstExisting(dirs, stems, AUDIO_EXT_FALLBACKS)
			if (localWave) {
				return sendFile(req, res, localWave)
			}
			return mode === 'proxy' ? next() : send404(res)
		}

		// 5. /static/<lang>/CD_*/* -> ../../assets_input/old_tsukihime_unpacked/bgm/*
		const cdMatch = /^\/static\/([^/]+)\/(CD_[^/]+)\/(.+)$/.exec(pathname)
		if (cdMatch) {
			const [, lang, cdFolder, relPath] = cdMatch
			const publicCandidate = safeResolveInside(publicStaticDir, path.join(lang, cdFolder, relPath))
			if (isRegularFile(publicCandidate)) {
				return next()
			}
			const parsed = path.parse(relPath)
			const rawStem = parsed.name
			const digitsMatch = rawStem.match(/\d+/)
			const digits = digitsMatch ? digitsMatch[0] : ''
			const padded = digits ? digits.padStart(2, '0') : ''
			const stems = [
				rawStem,
				padded,
				padded ? `track${padded}` : '',
				padded ? `track_${padded}` : '',
				padded ? `Track${padded}` : '',
				padded ? `TMCD-0101_${padded}` : '',
				digits ? String(Number(digits)) : '',
			]
			const dirs = [
				path.join(unpackedBgmDir, cdFolder),
				unpackedBgmDir,
			]
			const localTrack = findFirstExisting(dirs, stems, AUDIO_EXT_FALLBACKS)
			if (localTrack) {
				return sendFile(req, res, localTrack)
			}
			return mode === 'proxy' ? next() : send404(res)
		}

		return next()
	}
}

function remakeLocalAssetsPlugin(mode: string): Plugin {
	return {
		name: 'remake-local-assets',
		configureServer(server) {
			server.middlewares.use(createRemakeLocalAssetsMiddleware(mode, path.join(server.config.publicDir, 'fonts')))
		},
		configurePreviewServer(server) {
			const fonts = path.resolve(server.config.root, server.config.build.outDir, 'fonts')
			server.middlewares.use(createRemakeLocalAssetsMiddleware(mode, fonts))
		},
	}
}

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => ({
	plugins: [
		react(),
		remakeLocalAssetsPlugin(mode),
		{
			name: 'exclude-sources-from-build',
			apply: 'build',
			async closeBundle() {
				for await (const sources of glob('dist/static/*/sources')) {
					await rm(sources, { recursive: true, force: true })
				}
			},
		},
	],
	resolve: {
		tsconfigPaths: true,
		alias: {
			'@wasm-audio-decoders/opus-ml': path.resolve(__dirname, 'src/remake/opusMlStub.ts'),
		},
	},
	build: {
		chunkSizeWarningLimit: 1000,
	},
	server: {
		proxy: mode === 'proxy' ? proxyRules : {}
	}
}))
