/**
 * Media CDN / R2 base URL resolver.
 *
 * Local `npm run dev` / `npm run preview` leaves both `window.__TSUKI_MEDIA_BASE__`
 * and `VITE_MEDIA_BASE` empty, so all asset URLs stay unchanged relative/root paths.
 * In production Cloudflare Pages builds, `index.html` injects
 * `window.__TSUKI_MEDIA_BASE__ = "https://..."` synchronously in `<head>`,
 * routing heavy media & audio traffic directly to Cloudflare R2.
 */
export function isLocalMediaBase(): boolean {
	if (typeof window === "undefined") return false
	const winBase = (window as unknown as { __TSUKI_MEDIA_BASE__?: unknown }).__TSUKI_MEDIA_BASE__
	const raw =
		typeof winBase === "string" && winBase.trim().length > 0
			? winBase.trim()
			: (import.meta.env.VITE_MEDIA_BASE ?? "").trim()
	return raw === "__LOCAL__" || raw === "" || raw === window.location.origin
}

export function getMediaBase(): string {
	const winBase =
		typeof window !== "undefined"
			? (window as unknown as { __TSUKI_MEDIA_BASE__?: unknown }).__TSUKI_MEDIA_BASE__
			: undefined
	const raw =
		typeof winBase === "string" && winBase.trim().length > 0
			? winBase
			: (import.meta.env.VITE_MEDIA_BASE ?? "")
	const trimmed = typeof raw === "string" ? raw.trim() : ""
	if (trimmed === "__LOCAL__" && typeof window !== "undefined") {
		return window.location.origin.replace(/\/+$/, "")
	}
	return trimmed.replace(/\/+$/, "")
}

export function mediaUrl(rawPath: string): string {
	if (!rawPath) return rawPath
	if (/^(https?:\/\/|data:|#)/i.test(rawPath)) {
		return rawPath
	}
	const base = getMediaBase()
	if (!base) {
		return rawPath
	}
	const clean = "/" + rawPath.replace(/^(?:\.\/|\/)+/, "")
	return `${base}${clean}`
}
