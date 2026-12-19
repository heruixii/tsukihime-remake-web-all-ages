/**
 * Cross-platform clipboard copy helper that works over BOTH secure origins
 * (https://, http://127.0.0.1) AND non-HTTPS LAN Wi-Fi origins
 * (http://192.168.x.x:18888 on iOS Safari / Android Chrome / Windows) where
 * `navigator.clipboard` is undefined.
 */
export async function copyTextToClipboard(text: string): Promise<boolean> {
	if (!text) return false
	try {
		if (typeof navigator !== "undefined" && navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
			await navigator.clipboard.writeText(text)
			return true
		}
	} catch {
		// Fall through to legacy textarea copy (e.g. non-secure LAN HTTP or strict WebView)
	}
	if (typeof document === "undefined") return false
	try {
		const ta = document.createElement("textarea")
		ta.value = text
		ta.setAttribute("readonly", "")
		ta.style.position = "fixed"
		ta.style.top = "-9999px"
		ta.style.left = "-9999px"
		ta.style.opacity = "0"
		document.body.appendChild(ta)
		ta.focus()
		ta.select()
		ta.setSelectionRange(0, text.length)
		const ok = document.execCommand("copy")
		document.body.removeChild(ta)
		return ok
	} catch {
		return false
	}
}
