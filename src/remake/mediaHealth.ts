import { toast } from "react-toastify"
import { getMediaBase, isLocalMediaBase } from "./mediaBase"
import { settings } from "../engine/settings"

let consecutiveCdnFailures = 0
let consecutiveMissingPack404s = 0
let lastToastAt = 0
let lastMissingToastAt = 0
const lastWarnAt = new Map<string, number>()

function isIOSBrowser(): boolean {
	if (typeof navigator === "undefined") return false
	const ua = navigator.userAgent || ""
	return /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
}

function isAndroidBrowser(): boolean {
	if (typeof navigator === "undefined") return false
	return /Android/i.test(navigator.userAgent || "")
}

function getMissingPackMessage(): string {
	const lang = settings.language || ""
	if (lang === "zh-tw-yueji_yeren_hanhua_zu") {
		return "偵測到缺少離線圖片或語音資源（remake-assets / remake-voice）。請確認已下載並完整解壓 1.3 GB 完整整合包 Portable.zip，切勿單獨執行 1.4 MB 補丁包或原始碼 ZIP。"
	}
	if (lang === "jp") {
		return "オフライン画像・音声データ（remake-assets / remake-voice）が見つかりません。1.3 GB の完全版 Portable.zip をすべて展開したかご確認ください。"
	}
	if (lang === "en-mm") {
		return "Missing offline media folders (remake-assets / remake-voice). Please extract the full 1.3 GB Portable.zip bundle rather than running only the 1.4 MB patch or source ZIP."
	}
	return "检测到缺少离线图片或语音目录（remake-assets / remake-voice）。请确认已下载并完整解压 1.3 GB 完整整合包 Portable.zip，切勿单独运行 1.4 MB 补丁包或源码 ZIP。"
}

function getCdnBlockedMessage(): string {
	const lang = settings.language || ""
	if (isLocalMediaBase()) {
		if (isIOSBrowser()) {
			if (lang === "zh-tw-yueji_yeren_hanhua_zu") {
				return "本地離線服務連線中斷：iOS 切換背景約 10–30 秒會凍結 a-Shell 導致沒圖沒語音。iPad 請用分屏讓 a-Shell 保持在前台；iPhone 強烈建議改用電腦「手機局域網遊玩.bat」連 Wi-Fi 遊玩。"
			}
			if (lang === "jp") {
				return "ローカルサーバー接続が途切れました。iOSでは背景の a-Shell が凍結されます。iPad は Split View で前面表示、iPhone は PC の LAN モード利用を推奨します。"
			}
			if (lang === "en-mm") {
				return "Local server paused: iOS suspends background a-Shell after ~15s (causing missing images/voice). Use Split View on iPad or PC LAN Wi-Fi mode on iPhone."
			}
			return "本地离线服务连接中断：iOS 切后台约 10–30 秒会冻结 a-Shell 导致没图没语音。iPad 请用分屏挂住 a-Shell；iPhone 强烈建议用电脑双击「手机局域网游玩.bat」连 Wi-Fi 游玩。"
		}
		if (isAndroidBrowser()) {
			if (lang === "zh-tw-yueji_yeren_hanhua_zu") {
				return "本地離線服務連線中斷：請確認 Termux 未被系統切後台凍結（建議允許 Termux 後台活動並開啟 Wakelock），喚醒後重新整理即可恢復。"
			}
			if (lang === "jp") {
				return "ローカルサーバー接続が途切れました。Termux がバックグラウンド制限されていないか確認し（Wakelock 有効化推奨）、再読み込みしてください。"
			}
			if (lang === "en-mm") {
				return "Local server connection paused. Check that Termux is allowed to run in the background (with Wakelock), wake it up, and reload."
			}
			return "本地离线服务连接中断：请确认 Termux 未被系统冻结（请在电池设置允许后台活动并开启 Wakelock，或切回 Termux 唤醒后刷新）。"
		}
		if (lang === "zh-tw-yueji_yeren_hanhua_zu") {
			return "本地離線服務連線中斷。請確認啟動器黑色視窗（或終端機 / 區網主機）仍在執行未關閉，然後重新整理頁面。"
		}
		if (lang === "jp") {
			return "ローカルサーバーへの接続が切断されました。起動ウィンドウ（またはターミナル）を閉じていないか確認し、ページを再読み込みしてください。"
		}
		if (lang === "en-mm") {
			return "Local offline server connection lost. Make sure the launcher console window (or terminal / LAN host) is still open and reload."
		}
		return "本地离线服务连接中断。请确认启动器黑色窗口（或终端 / 局域网主机）仍在运行未关闭，然后刷新页面。"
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

function isTrackedMediaUrl(url: string): boolean {
	if (!url) return false
	if (isLocalMediaBase() && url.startsWith("/")) {
		return true
	}
	const base = getMediaBase()
	return Boolean(base && url.startsWith(base))
}

function isMissingOfflinePackError(kind: string, url: string, err?: unknown): boolean {
	if (!isLocalMediaBase()) return false
	const isPackPath = url.includes("/remake-assets/") || url.includes("/remake-voice/")
	if (!isPackPath) return false
	if (kind === "voice-missing") return true
	const msg = err instanceof Error ? err.message : String(err ?? "")
	return /\bHTTP\s*404\b/i.test(msg)
}

export function reportMediaCdnSuccess(): void {
	consecutiveCdnFailures = 0
	consecutiveMissingPack404s = 0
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

	if (!isTrackedMediaUrl(url)) {
		return
	}

	if (isMissingOfflinePackError(kind, url, err)) {
		consecutiveMissingPack404s++
		if (consecutiveMissingPack404s >= 2 && now - lastMissingToastAt >= 30000) {
			lastMissingToastAt = now
			try {
				toast.error(getMissingPackMessage(), {
					toastId: "offline-media-pack-missing",
					autoClose: 12000,
				})
			} catch {
				// ignore toast errors during early bootstrap
			}
		}
		return
	}

	consecutiveCdnFailures++
	if (consecutiveCdnFailures >= 2 && now - lastToastAt >= 20000) {
		lastToastAt = now
		try {
			toast.warn(getCdnBlockedMessage(), {
				toastId: "media-cdn-blocked",
				autoClose: 10000,
			})
		} catch {
			// ignore toast errors during early bootstrap
		}
	}
}
