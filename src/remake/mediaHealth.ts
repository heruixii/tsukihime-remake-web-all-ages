import { toast } from "react-toastify"
import { getMediaBase, isLocalMediaBase } from "./mediaBase"
import { settings } from "../engine/settings"

let consecutiveCdnFailures = 0
let cdnWarningShown = false
const lastWarnAt = new Map<string, number>()

function getCdnBlockedMessage(): string {
	const lang = settings.language || ""
	if (isLocalMediaBase()) {
		if (lang === "zh-tw-yueji_yeren_hanhua_zu") {
			return "本地離線服務連線中斷。請確認啟動器視窗（或終端機 / 區網主機）仍在執行，然後重新整理頁面。"
		}
		if (lang === "jp") {
			return "ローカルサーバーへの接続が切断されました。起動ウィンドウ（またはターミナル）が実行中であることを確認し、ページを再読み込みしてください。"
		}
		if (lang === "en-mm") {
			return "Local offline server connection lost. Make sure the launcher window (or terminal / LAN host) is still running and reload the page."
		}
		return "本地离线服务连接中断。请确认启动器窗口（或终端 / 局域网主机）仍在运行，然后刷新页面。"
	}
	if (lang === "zh-tw-yueji_yeren_hanhua_zu") {
		return "媒體資源伺服器 (tsukihime-remake-media.pages.dev) 連線受阻。若無 BGM 或語音，請檢查網路、暫停攔截擴充功能，或將該網域加入代理規則後重整。"
	}
	if (lang === "jp") {
		return "メディアサーバー (tsukihime-remake-media.pages.dev) への接続が遮断されました。BGM・音声が再生されない場合はネットワークや広告ブロック拡張機能をご確認ください。"
	}
	if (lang === "en-mm") {
		return "Media server (tsukihime-remake-media.pages.dev) is unreachable. If BGM/voice is silent, check your network, ad-blocker, or proxy rules and reload."
	}
	return "媒体资源服务器 (tsukihime-remake-media.pages.dev) 连接受阻。若无 BGM 或语音，请检查网络、暂停拦截扩展，或将该域名加入代理规则后刷新。"
}

export function reportMediaCdnSuccess(): void {
	consecutiveCdnFailures = 0
}

export async function fetchResponseWithTimeout<T>(
	url: string,
	timeoutMs: number,
	readBody: (res: Response) => Promise<T>,
): Promise<{ ok: true; status: number; data: T } | { ok: false; status: number; statusText: string }> {
	const ctrl = typeof AbortController !== "undefined" && timeoutMs > 0 ? new AbortController() : null
	const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null
	try {
		const res = await fetch(url, ctrl ? { signal: ctrl.signal } : undefined)
		if (!res.ok) {
			return { ok: false, status: res.status, statusText: res.statusText }
		}
		const data = await readBody(res)
		return { ok: true, status: res.status, data }
	} finally {
		if (timer !== null) clearTimeout(timer)
	}
}

export function reportMediaCdnFailure(kind: string, url: string, err?: unknown): void {
	const now = Date.now()
	const prev = lastWarnAt.get(kind) ?? 0
	if (now - prev >= 5000) {
		lastWarnAt.set(kind, now)
		console.warn(`[MediaCDN:${kind}] failed to fetch ${url}`, err ?? "")
	}

	const base = getMediaBase()
	if (!base || !url.startsWith(base)) {
		return
	}
	consecutiveCdnFailures++
	if (consecutiveCdnFailures >= 2 && !cdnWarningShown) {
		cdnWarningShown = true
		try {
			toast.warn(getCdnBlockedMessage(), {
				toastId: "media-cdn-blocked",
				autoClose: 9000,
			})
		} catch {
			// ignore toast errors during early bootstrap
		}
	}
}
