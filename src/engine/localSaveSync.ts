/**
 * Triple-Layer Automatic Save & Progress Sync Engine.
 *
 * Solves mobile (iOS Safari / a-Shell / Android Termux / LAN Wi-Fi / PWA) and
 * desktop browser storage loss by automatically persisting the complete `.thfull`
 * save bundle to:
 *   1. Real local disk (`<GameRoot>/saves/tsukihime_autosave.thfull` + `.bak`)
 *      via `/api/local-save` on our built-in `local_server.py` / `local_server.ps1`.
 *   2. Browser IndexedDB mirror (`tsukihime_remaster_backup`) for transactional
 *      crash resilience even on third-party static servers.
 *   3. Standard `localStorage` (`savestates`, `settings`, `tsuki_*`).
 *
 * Guarantees:
 * - Never overwrites a non-empty disk save with an empty fresh browser boot.
 * - Automatically restores saves, read scenes, CGs, preferences, and auto-resume
 *   page position when mobile browsers wipe `localStorage` or change origin/IP/port.
 * - Automatically migrates existing v1.9.x browser saves onto disk on first run.
 * - Supports explicit Erase Data (`DELETE /api/local-save`) without ghost resurrection.
 */

import { useSyncExternalStore } from "react"
import type { JSONObject } from "@tsukiweb/common/types"
import { APP_VERSION } from "app/utils/constants"
import { isLocalMediaBase } from "remake/mediaBase"
import { subscribeRemake } from "remake/remakeStore"
import { bilingualManager } from "remake/bilingualStore"
import { history } from "./history"
import { savesManager, type SaveState } from "./savestates"
import {
	applySettingsDiff,
	readRemasterPrefs,
	restoreRemasterPrefs,
	settings,
	type Savefile,
} from "./settings"
import { voiceManager } from "./voice"

const API_PATH = "/api/local-save"
// Native shells keep the snapshot outside the HTTP document root.
type SaveRequest = { method: string; payload: string }
const host = globalThis as typeof globalThis & {
	TsukiAndroid?: { diskSave(method: string, payload: string): string | null }
	webkit?: { messageHandlers?: { tsukiSave?: { postMessage(request: SaveRequest): Promise<string> } } }
}
const iosSave = host.webkit?.messageHandlers?.tsukiSave
const nativeSave = Boolean(host.TsukiAndroid?.diskSave || iosSave)

async function requestSave(options: RequestInit): Promise<Response> {
	if (!nativeSave) return fetch(API_PATH, options)
	const method = options.method ?? "GET"
	const payload = typeof options.body === "string" ? options.body : ""
	const result = iosSave
		? await iosSave.postMessage({ method, payload })
		: host.TsukiAndroid?.diskSave(method, payload)
	if (result == null) throw new Error("Native save failed")
	if (method !== "GET") return new Response(null, { status: 204 })
	const [source, snapshot] = result ? [result[0] === "B" ? "backup" : "primary", result.slice(1)] : ["", ""]
	return new Response(JSON.stringify({ tsukiLocalSave: 1, exists: !!snapshot, source, data: snapshot ? JSON.parse(snapshot) : null }),
		{ headers: { "Content-Type": "application/json" } })
}

const SYNC_TS_KEY = "tsuki_local_sync_ts"
const IDB_NAME = "tsukihime_remaster_backup"
const IDB_STORE = "autosave"
const IDB_KEY = "latest"

export type LocalSaveSyncMode = "checking" | "disk" | "browser-only"

export type LocalSaveSyncState = {
	mode: LocalSaveSyncMode
	ready: boolean
	lastSyncedAt: number | null
	restoredFrom: "disk" | "idb" | null
	lastError: string | null
}

let state: LocalSaveSyncState = {
	mode: "checking",
	ready: false,
	lastSyncedAt: null,
	restoredFrom: null,
	lastError: null,
}

const listeners = new Set<() => void>()

function emitState(patch: Partial<LocalSaveSyncState>): void {
	state = { ...state, ...patch }
	for (const fn of listeners) {
		try { fn() } catch { /* ignore */ }
	}
}

export function subscribeLocalSaveSync(listener: () => void): () => void {
	listeners.add(listener)
	return () => { listeners.delete(listener) }
}

export function getLocalSaveSyncSnapshot(): LocalSaveSyncState {
	return state
}

export function useLocalSaveSyncState(): LocalSaveSyncState {
	return useSyncExternalStore(subscribeLocalSaveSync, getLocalSaveSyncSnapshot)
}

function readLocalSyncTs(): number {
	try {
		if (typeof localStorage === "undefined") return 0
		const raw = localStorage.getItem(SYNC_TS_KEY)
		if (!raw) return 0
		const n = Number(raw)
		return Number.isFinite(n) && n > 0 ? n : 0
	} catch {
		return 0
	}
}

function writeLocalSyncTs(ts: number): void {
	try {
		if (typeof localStorage !== "undefined") {
			localStorage.setItem(SYNC_TS_KEY, String(ts))
		}
	} catch {
		// ignore storage errors
	}
}

function hasAnyLocalStorageData(): boolean {
	try {
		if (typeof localStorage === "undefined") return false
		return (
			localStorage.getItem("savestates") !== null ||
			localStorage.getItem("settings") !== null
		)
	} catch {
		return false
	}
}

function hasMeaningfulProgress(snap: Savefile | null | undefined): boolean {
	if (!snap || typeof snap !== "object") return false
	const saves = Array.isArray(snap.saveStates) ? snap.saveStates : []
	const st = (snap.settings ?? {}) as Record<string, unknown>
	const completed = Array.isArray(st.completedScenes) ? st.completedScenes : []
	const cgs = Array.isArray(st.eventImages) ? st.eventImages : []
	const sh = snap._localSync?.sessionHistory
	const hasHistory = Boolean(sh && Array.isArray(sh.pages) && sh.pages.length > 0)
	return saves.length > 0 || completed.length > 0 || cgs.length > 0 || hasHistory
}

function hasNonDefaultSettings(snap: Savefile | null | undefined): boolean {
	if (!snap || typeof snap !== "object") return false
	const st = (snap.settings ?? {}) as Record<string, unknown>
	const keys = Object.keys(st).filter((k) => k !== "language" && k !== "lastFullExport")
	if (keys.length > 0) return true
	if (snap.remasterPrefs && Object.keys(snap.remasterPrefs).length > 0) return true
	return false
}

// ---------------------------------------------------------------------------
// IndexedDB Mirror (Transactional Browser Fallback)
// ---------------------------------------------------------------------------

function openIdb(): Promise<IDBDatabase | null> {
	if (typeof indexedDB === "undefined") return Promise.resolve(null)
	return new Promise((resolve) => {
		try {
			const req = indexedDB.open(IDB_NAME, 1)
			req.onupgradeneeded = () => {
				const db = req.result
				if (!db.objectStoreNames.contains(IDB_STORE)) {
					db.createObjectStore(IDB_STORE)
				}
			}
			req.onsuccess = () => resolve(req.result)
			req.onerror = () => resolve(null)
		} catch {
			resolve(null)
		}
	})
}

async function idbRead(): Promise<Savefile | null> {
	const db = await openIdb()
	if (!db) return null
	return new Promise((resolve) => {
		try {
			const tx = db.transaction(IDB_STORE, "readonly")
			const req = tx.objectStore(IDB_STORE).get(IDB_KEY)
			req.onsuccess = () => {
				const val = req.result
				db.close()
				resolve(val && typeof val === "object" ? (val as Savefile) : null)
			}
			req.onerror = () => {
				db.close()
				resolve(null)
			}
		} catch {
			try { db.close() } catch { /* ignore */ }
			resolve(null)
		}
	})
}

async function idbWrite(snap: Savefile): Promise<void> {
	const db = await openIdb()
	if (!db) return
	return new Promise((resolve) => {
		try {
			const tx = db.transaction(IDB_STORE, "readwrite")
			tx.objectStore(IDB_STORE).put(snap, IDB_KEY)
			tx.oncomplete = () => { db.close(); resolve() }
			tx.onerror = () => { db.close(); resolve() }
			tx.onabort = () => { db.close(); resolve() }
		} catch {
			try { db.close() } catch { /* ignore */ }
			resolve()
		}
	})
}

async function idbClear(): Promise<void> {
	const db = await openIdb()
	if (!db) return
	return new Promise((resolve) => {
		try {
			const tx = db.transaction(IDB_STORE, "readwrite")
			tx.objectStore(IDB_STORE).delete(IDB_KEY)
			tx.oncomplete = () => { db.close(); resolve() }
			tx.onerror = () => { db.close(); resolve() }
			tx.onabort = () => { db.close(); resolve() }
		} catch {
			try { db.close() } catch { /* ignore */ }
			resolve()
		}
	})
}

// ---------------------------------------------------------------------------
// Snapshot Build / Merge / Restore
// ---------------------------------------------------------------------------

let initialized = false
let diskApiSupported = false
let syncReady = false
let suppressDirty = false
let erasing = false
let userMutatedDuringBoot = false
let dirty = false
let retryCount = 0
let flushTimer: ReturnType<typeof setTimeout> | null = null
let lastSavedSessionSig = ""
let pendingExplicitSessionClear = false

function buildSnapshot(updatedAt: number): Savefile {
	const sessionHistory = pendingExplicitSessionClear
		? null
		: history.exportSessionSnapshot()
	const saves = savesManager.listSaves()
	const st = settings.getDiff()
	const prefs = readRemasterPrefs()
	const snap: Savefile = {
		version: APP_VERSION,
		settings: st,
		saveStates: saves,
		remasterPrefs: prefs,
		_localSync: {
			updatedAt,
			hasProgress:
				saves.length > 0 ||
				settings.completedScenes.length > 0 ||
				settings.eventImages.length > 0 ||
				Boolean(sessionHistory),
			sessionHistory,
		},
	}
	return snap
}

function mergeSnapshots(disk: Savefile, local: Savefile): Savefile {
	// Union saveStates by id, keeping the newer date on id conflict
	const byId = new Map<number, SaveState>()
	for (const ss of disk.saveStates ?? []) {
		const id = ss.id ?? ss.date
		byId.set(id, ss)
	}
	for (const ss of local.saveStates ?? []) {
		const id = ss.id ?? ss.date
		const prev = byId.get(id)
		if (!prev || (ss.date ?? 0) >= (prev.date ?? 0)) {
			byId.set(id, ss)
		}
	}

	const diskSt = (disk.settings ?? {}) as Record<string, unknown>
	const localSt = (local.settings ?? {}) as Record<string, unknown>
	const mergedCompleted = Array.from(new Set([
		...((Array.isArray(diskSt.completedScenes) ? diskSt.completedScenes : []) as string[]),
		...((Array.isArray(localSt.completedScenes) ? localSt.completedScenes : []) as string[]),
	])).sort()
	const mergedEvents = Array.from(new Set([
		...((Array.isArray(diskSt.eventImages) ? diskSt.eventImages : []) as string[]),
		...((Array.isArray(localSt.eventImages) ? localSt.eventImages : []) as string[]),
	]))

	const mergedSettings: Record<string, unknown> = {
		...diskSt,
		...localSt,
	}
	if (mergedCompleted.length > 0) mergedSettings.completedScenes = mergedCompleted
	if (mergedEvents.length > 0) mergedSettings.eventImages = mergedEvents

	const mergedPrefs: Record<string, string> = {
		...(disk.remasterPrefs ?? {}),
		...(local.remasterPrefs ?? {}),
	}

	const diskSh = disk._localSync?.sessionHistory
	const localSh = local._localSync?.sessionHistory
	const chosenSh =
		localSh && (!diskSh || (localSh.updatedAt ?? 0) >= (diskSh.updatedAt ?? 0))
			? localSh
			: (diskSh ?? null)

	const mergedTs = Math.max(
		Date.now(),
		disk._localSync?.updatedAt ?? 0,
		local._localSync?.updatedAt ?? 0,
	)

	return {
		version: APP_VERSION,
		settings: mergedSettings as Savefile["settings"],
		saveStates: Array.from(byId.values()),
		remasterPrefs: mergedPrefs,
		_localSync: {
			updatedAt: mergedTs,
			hasProgress:
				byId.size > 0 ||
				mergedCompleted.length > 0 ||
				mergedEvents.length > 0 ||
				Boolean(chosenSh),
			sessionHistory: chosenSh,
		},
	}
}

async function applySnapshotToBrowser(snap: Savefile, source: "disk" | "idb"): Promise<void> {
	suppressDirty = true
	try {
		if (snap.settings && typeof snap.settings === "object") {
			applySettingsDiff(snap.settings as JSONObject)
		}
		if (Array.isArray(snap.saveStates)) {
			savesManager.clear()
			if (snap.saveStates.length > 0) {
				await savesManager.add(...snap.saveStates)
			}
		}
		if (snap.remasterPrefs && typeof snap.remasterPrefs === "object") {
			restoreRemasterPrefs(snap.remasterPrefs)
		}
		const sh = snap._localSync?.sessionHistory
		if (sh && Array.isArray(sh.pages) && sh.pages.length > 0 && Array.isArray(sh.scenes) && sh.scenes.length > 0) {
			const latestSaveDate = savesManager.getLastSave()?.date ?? 0
			// Restore auto-resume session only if it isn't strictly older than an explicit save
			if ((sh.updatedAt ?? 0) >= latestSaveDate - 2000) {
				history.restoreSessionSnapshot(sh)
			}
		}
		const ts = snap._localSync?.updatedAt || Date.now()
		writeLocalSyncTs(ts)
		emitState({
			lastSyncedAt: ts,
			restoredFrom: source,
			lastError: null,
		})
	} finally {
		// Wait one macrotask so Settings' scheduled saveToStorage() does not bounce back as dirty
		setTimeout(() => {
			suppressDirty = false
		}, 50)
	}
}

// ---------------------------------------------------------------------------
// Network Push / Beacon Flush
// ---------------------------------------------------------------------------

async function fetchDiskSave(): Promise<{ supported: boolean; exists: boolean; source?: string; data?: Savefile }> {
	if (!isLocalMediaBase() || typeof fetch === "undefined") {
		return { supported: false, exists: false }
	}
	const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null
	const timer = ctrl ? setTimeout(() => ctrl.abort(), 2500) : null
	try {
		const res = await requestSave({
			method: "GET",
			cache: "no-store",
			headers: { Accept: "application/json" },
			signal: ctrl?.signal,
		})
		if (!res.ok) return { supported: false, exists: false }
		const ct = (res.headers.get("content-type") || "").toLowerCase()
		if (!ct.includes("application/json")) return { supported: false, exists: false }
		const body = (await res.json()) as {
			tsukiLocalSave?: number
			exists?: boolean
			source?: string
			data?: Savefile
		}
		if (body?.tsukiLocalSave !== 1) return { supported: false, exists: false }
		return {
			supported: true,
			exists: Boolean(body.exists && body.data && typeof body.data === "object"),
			source: body.source,
			data: body.data,
		}
	} catch {
		return { supported: false, exists: false }
	} finally {
		if (timer !== null) clearTimeout(timer)
	}
}

async function pushSnapshotNow(useBeacon = false): Promise<boolean> {
	if (erasing) return false
	if (flushTimer !== null) {
		clearTimeout(flushTimer)
		flushTimer = null
	}
	dirty = false

	const ts = Math.max(Date.now(), readLocalSyncTs() + 1)
	writeLocalSyncTs(ts)
	const snap = buildSnapshot(ts)
	pendingExplicitSessionClear = false

	// Mirror to IndexedDB (fast transactional backup)
	if (!useBeacon) {
		void idbWrite(snap)
	} else {
		// Best-effort fire-and-forget IDB write during pagehide
		void idbWrite(snap)
	}

	if (!diskApiSupported) {
		emitState({ lastSyncedAt: ts })
		return true
	}

	const payload = JSON.stringify(snap)

	if (!nativeSave && useBeacon && typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function" && payload.length < 60000) {
		try {
			const blob = new Blob([payload], { type: "application/json" })
			if (navigator.sendBeacon(API_PATH, blob)) {
				emitState({ lastSyncedAt: ts, lastError: null })
				return true
			}
		} catch {
			// fall through to keepalive fetch
		}
	}

	try {
		const res = await requestSave({
			method: "POST",
			cache: "no-store",
			keepalive: payload.length < 60000,
			headers: { "Content-Type": "application/json" },
			body: payload,
		})
		if (res.ok) {
			retryCount = 0
			emitState({ lastSyncedAt: ts, lastError: null })
			return true
		}
		emitState({ lastError: `HTTP ${res.status}` })
		dirty = true
		if (retryCount < 3 && !useBeacon) {
			retryCount++
			scheduleRetry()
		}
		return false
	} catch (err) {
		emitState({ lastError: err instanceof Error ? err.message : String(err) })
		// On iOS a-Shell, the local Python process can briefly sleep while Safari is in foreground;
		// preserve dirty=true and retry once woken so zero saves are ever silently dropped!
		dirty = true
		if (retryCount < 3 && !useBeacon) {
			retryCount++
			scheduleRetry()
		}
		return false
	}
}

function scheduleRetry(): void {
	if (flushTimer !== null || erasing) return
	flushTimer = setTimeout(() => {
		flushTimer = null
		if (dirty && !erasing && !suppressDirty) {
			void pushSnapshotNow(false)
		}
	}, 3000)
}

function markDirty(delayMs = 250): void {
	if (suppressDirty || erasing) return
	if (!syncReady) {
		userMutatedDuringBoot = true
		return
	}
	dirty = true
	if (flushTimer !== null) {
		clearTimeout(flushTimer)
	}
	flushTimer = setTimeout(() => {
		flushTimer = null
		void pushSnapshotNow(false)
	}, delayMs)
}

export async function flushLocalDiskSaveNow(): Promise<boolean> {
	if (!syncReady || erasing) return false
	return pushSnapshotNow(false)
}

export function clearAutoResumeSession(): void {
	pendingExplicitSessionClear = true
	lastSavedSessionSig = ""
	if (syncReady && !erasing) {
		markDirty(200)
	}
}

export async function clearLocalDiskSave(): Promise<void> {
	erasing = true
	dirty = false
	if (flushTimer !== null) {
		clearTimeout(flushTimer)
		flushTimer = null
	}
	try {
		await idbClear()
	} catch {
		// ignore
	}
	if (diskApiSupported && typeof fetch !== "undefined") {
		try {
			await requestSave({ method: "DELETE", cache: "no-store" })
		} catch {
			// ignore
		}
	}
	try {
		if (typeof localStorage !== "undefined") {
			localStorage.removeItem(SYNC_TS_KEY)
		}
	} catch {
		// ignore
	}
	emitState({ lastSyncedAt: null, restoredFrom: null, lastError: null })
	// Re-arm sync after ConfigAdvancedTab's 10ms localStorage.clear() settles so starting
	// a new playthrough in the same tab without refreshing continues saving to disk.
	setTimeout(() => {
		erasing = false
	}, 120)
}

// ---------------------------------------------------------------------------
// Subscriptions & Lifecycle Bootstrap
// ---------------------------------------------------------------------------

function attachMutationListeners(): void {
	// 1. Manual saves / Quick saves / Deletes / Clear
	savesManager.addListener(() => {
		markDirty(180)
	})

	// 2. Settings (completedScenes, eventImages, volumes, language, trackSource, etc.)
	window.addEventListener("tsuki:settings-saved", () => {
		markDirty(250)
	})

	// 3. Explicit .thfull import -> immediate write to disk
	window.addEventListener("tsuki:data-imported", () => {
		if (suppressDirty || erasing) return
		if (!syncReady) {
			userMutatedDuringBoot = true
			return
		}
		void pushSnapshotNow(false)
	})

	// 4. Visual mode (Remake <-> Original)
	subscribeRemake(() => {
		markDirty(300)
	})

	// 5. Bilingual preferences (filter out non-pref dataVersion ticks!)
	let lastBiKey = (() => {
		const s = bilingualManager.getSnapshot()
		return `${s.subtitleLang}:${s.furiganaMode}:${s.fontSize}:${s.color}:${s.bilingualChoices}`
	})()
	bilingualManager.subscribe(() => {
		const s = bilingualManager.getSnapshot()
		const next = `${s.subtitleLang}:${s.furiganaMode}:${s.fontSize}:${s.color}:${s.bilingualChoices}`
		if (next !== lastBiKey) {
			lastBiKey = next
			markDirty(300)
		}
	})

	// 6. Voice preferences (filter out per-line isPlaying / hasLastVoice updates!)
	let lastVoiceKey = (() => {
		const s = voiceManager.getSnapshot()
		return `${s.autoPlayWaitForVoice}:${s.continuousVoicedQuote}:${s.shikiVoiceMode}`
	})()
	voiceManager.subscribe(() => {
		const s = voiceManager.getSnapshot()
		const next = `${s.autoPlayWaitForVoice}:${s.continuousVoicedQuote}:${s.shikiVoiceMode}`
		if (next !== lastVoiceKey) {
			lastVoiceKey = next
			markDirty(300)
		}
	})

	// 7. Flowchart continuous mode & other remaster prefs
	window.addEventListener("tsuki:remaster-pref-changed", () => {
		markDirty(300)
	})

	// 8. In-game page advances -> throttled auto-resume checkpoint
	window.addEventListener("tsuki:history-updated", () => {
		const cur = history.exportSessionSnapshot()
		if (!cur) return
		const lastPage = cur.pages[cur.pages.length - 1]
		const sig = `${lastPage?.label ?? ""}:${lastPage?.page ?? -1}:${cur.pages.length}`
		if (sig !== lastSavedSessionSig) {
			lastSavedSessionSig = sig
			markDirty(1000)
		}
	})

	// 9. Immediate flush when switching apps / locking phone / closing browser
	const flushOnExit = () => {
		if (!syncReady || erasing || suppressDirty) return
		const cur = history.exportSessionSnapshot()
		const lastPage = cur?.pages[cur.pages.length - 1]
		const sig = cur ? `${lastPage?.label ?? ""}:${lastPage?.page ?? -1}:${cur.pages.length}` : ""
		if (dirty || (sig && sig !== lastSavedSessionSig)) {
			lastSavedSessionSig = sig
			void pushSnapshotNow(true)
		}
	}
	document.addEventListener("visibilitychange", () => {
		if (document.visibilityState === "hidden") {
			flushOnExit()
		} else if (document.visibilityState === "visible" && syncReady && !erasing && !suppressDirty && diskApiSupported) {
			// If a prior save failed while mobile server slept, retry immediately upon foreground return
			if (dirty) {
				retryCount = 0
				void pushSnapshotNow(false)
			} else if (window.location.pathname !== "/window") {
				// On Title/Load/Config screens, pull newer progress saved from another LAN device seamlessly
				void fetchDiskSave().then((res) => {
					if (!res.exists || !res.data || dirty || erasing || suppressDirty) return
					const diskTs = res.data._localSync?.updatedAt ?? 0
					if (diskTs > readLocalSyncTs()) {
						void applySnapshotToBrowser(res.data, "disk")
					}
				})
			}
		}
	})
	window.addEventListener("pagehide", flushOnExit)
	window.addEventListener("beforeunload", flushOnExit)
}

export function initLocalSaveSync(): Promise<void> {
	if (initialized || typeof window === "undefined") {
		return Promise.resolve()
	}
	initialized = true
	attachMutationListeners()

	// Ask mobile browsers for persistent storage quota quietly (zero prompt on modern iOS/Android)
	try {
		if (navigator.storage && typeof navigator.storage.persist === "function") {
			void navigator.storage.persist().catch(() => {})
		}
	} catch {
		// ignore
	}

	return (async () => {
		const [diskRes, idbSnap] = await Promise.all([
			fetchDiskSave(),
			idbRead().catch(() => null),
		])

		diskApiSupported = diskRes.supported
		const mode: LocalSaveSyncMode = diskApiSupported ? "disk" : "browser-only"

		const localTs = readLocalSyncTs()
		const localSnap = buildSnapshot(localTs)
		const localHasProgress = hasMeaningfulProgress(localSnap)
		const localHasData = localHasProgress || hasNonDefaultSettings(localSnap) || hasAnyLocalStorageData()

		// Choose authoritative backup: primary disk file first, else IDB mirror (e.g. if browser localStorage was wiped on 3rd-party server)
		let remoteSnap: Savefile | null = null
		let remoteSource: "disk" | "idb" | null = null
		if (diskRes.exists && diskRes.data) {
			remoteSnap = diskRes.data
			remoteSource = "disk"
		} else if (!diskRes.supported && idbSnap) {
			remoteSnap = idbSnap
			remoteSource = "idb"
		} else if (diskRes.supported && !diskRes.exists && !localHasProgress && idbSnap && hasMeaningfulProgress(idbSnap)) {
			// Rare recovery: browser localStorage cleared before disk file existed, but IDB has backup
			remoteSnap = idbSnap
			remoteSource = "idb"
		}

		const remoteTs = remoteSnap?._localSync?.updatedAt ?? 0
		const remoteHasProgress = hasMeaningfulProgress(remoteSnap)
		const remoteHasData = remoteHasProgress || hasNonDefaultSettings(remoteSnap)

		if (!remoteSnap || !remoteHasData) {
			syncReady = true
			emitState({ mode, ready: true })
			if (localHasProgress || hasNonDefaultSettings(localSnap) || userMutatedDuringBoot) {
				await pushSnapshotNow(false)
			}
			return
		}

		if ((!localHasProgress && localTs === 0 && !userMutatedDuringBoot) || (localTs > 0 && remoteTs > localTs && !userMutatedDuringBoot)) {
			// Case 1 & 3: Browser was wiped / fresh mobile origin / LAN PC newer -> RESTORE seamlessly!
			await applySnapshotToBrowser(remoteSnap, remoteSource!)
			syncReady = true
			emitState({ mode, ready: true })
			if (remoteSource === "idb" && diskApiSupported) {
				await pushSnapshotNow(false)
			} else if (diskRes.source === "backup" && diskApiSupported) {
				// Primary file was recovered from .bak -> immediately heal primary file
				await pushSnapshotNow(false)
			}
			return
		}

		if ((localHasProgress && localTs === 0) || userMutatedDuringBoot) {
			// Case 5 & 8: Both browser & disk have independent data -> SMART MERGE (zero data loss!)
			const merged = mergeSnapshots(remoteSnap, localSnap)
			await applySnapshotToBrowser(merged, remoteSource!)
			syncReady = true
			emitState({ mode, ready: true })
			await pushSnapshotNow(false)
			return
		}

		// Case 4: Local browser state is newer or equal to disk
		syncReady = true
		emitState({ mode, ready: true, lastSyncedAt: Math.max(localTs, remoteTs) || null })
		if (localTs > remoteTs || (diskApiSupported && !diskRes.exists && localHasData) || diskRes.source === "backup") {
			await pushSnapshotNow(false)
		} else {
			void idbWrite(localSnap)
		}
	})()
}

if (typeof window !== "undefined") {
	;(window as unknown as Record<string, unknown>).localSaveSync = {
		getState: getLocalSaveSyncSnapshot,
		flushNow: flushLocalDiskSaveNow,
		clearDisk: clearLocalDiskSave,
	}
}
