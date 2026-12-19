/**
 * Priority-scheduled client for the persistent Off-Main-Thread Ogg-Opus Web Worker.
 *
 * - Uses Vite's `?worker` constructor so production builds emit a classic IIFE Worker
 *   (broadest compatibility across iOS 12-18 Safari & WKWebView) while dev uses ESM seamlessly.
 * - Keeps ONE long-lived Worker + ONE compiled OpusDecoder WASM instance per session.
 * - Supports `urgent` priority so user-clicked dialogue always jumps ahead of background pre-decode.
 * - Supports generation-scoped `cancelStaleBackgroundTasks(minGen)` so rapid clicking cancels only
 *   obsolete lookahead jobs from prior clicks without ever cancelling the current line's lookahead.
 * - Gracefully returns `null` if Web Workers fail to initialize so VoiceManager falls back to
 *   main-thread OggOpusDecoder transparently.
 */

import OggOpusWorker from "./oggOpusWorker?worker"

export type WorkerDecodedAudio = {
	channelData: Float32Array[]
	samplesDecoded: number
	sampleRate: number
}

type PendingTask = {
	id: number
	type: "warmup" | "decode"
	urgent: boolean
	gen: number
	buffer?: ArrayBuffer
	sampleRate: number
	resolve: (val: WorkerDecodedAudio | null) => void
	reject: (err: unknown) => void
}

type WorkerResponse =
	| {
			id: number
			ok: true
			channelData?: Float32Array[]
			samplesDecoded?: number
			sampleRate?: number
	  }
	| {
			id: number
			ok: false
			error?: string
	  }

class OggOpusWorkerClient {
	private _worker: Worker | null = null
	private _disabled = false
	private _warmedUp = false
	private _nextId = 1
	private _activeTask: PendingTask | null = null
	private _activeTimer: ReturnType<typeof setTimeout> | null = null
	private _queue: PendingTask[] = []

	private _ensureWorker(): Worker | null {
		if (this._disabled || typeof Worker === "undefined") {
			return null
		}
		if (this._worker) {
			return this._worker
		}
		try {
			const w = new OggOpusWorker()
			w.onmessage = (evt: MessageEvent<WorkerResponse>) => {
				const msg = evt.data
				const cur = this._activeTask
				if (!cur || cur.id !== msg.id) return
				this._clearActiveTimer()
				this._activeTask = null
				if (msg.ok) {
					if (cur.type === "warmup") {
						this._warmedUp = true
						cur.resolve(null)
					} else if (msg.channelData && msg.samplesDecoded && msg.samplesDecoded > 0) {
						cur.resolve({
							channelData: msg.channelData,
							samplesDecoded: msg.samplesDecoded,
							sampleRate: msg.sampleRate || cur.sampleRate,
						})
					} else {
						cur.resolve(null)
					}
				} else {
					cur.reject(new Error(msg.error || "Worker decode failed"))
				}
				this._pump()
			}
			w.onerror = (err) => {
				console.warn("[OggOpusWorker] Worker failed, falling back to main thread:", err)
				this._disableAndFailAll(err)
			}
			this._worker = w
			return w
		} catch (err) {
			console.warn("[OggOpusWorker] Unable to spawn Web Worker:", err)
			this._disabled = true
			return null
		}
	}

	private _clearActiveTimer() {
		if (this._activeTimer !== null) {
			clearTimeout(this._activeTimer)
			this._activeTimer = null
		}
	}

	private _disableAndFailAll(err: unknown) {
		this._clearActiveTimer()
		this._disabled = true
		if (this._worker) {
			try {
				this._worker.terminate()
			} catch {
				// ignore
			}
			this._worker = null
		}
		const active = this._activeTask
		this._activeTask = null
		if (active) active.reject(err)
		const queued = this._queue.splice(0)
		for (const q of queued) {
			q.reject(err)
		}
	}

	private _pump() {
		if (this._activeTask || this._queue.length === 0) return
		const w = this._ensureWorker()
		if (!w) {
			const queued = this._queue.splice(0)
			for (const q of queued) q.resolve(null)
			return
		}
		const next = this._queue.shift()!
		this._activeTask = next
		this._clearActiveTimer()
		const timeoutMs = next.type === "warmup" ? 8000 : 6000
		this._activeTimer = setTimeout(() => {
			if (this._activeTask?.id !== next.id) return
			console.warn(`[OggOpusWorker] ${next.type} timed out after ${timeoutMs}ms, falling back to main thread`)
			this._disableAndFailAll(new Error(`Worker ${next.type} timeout`))
		}, timeoutMs)
		try {
			if (next.type === "warmup") {
				w.postMessage({ id: next.id, type: "warmup", sampleRate: next.sampleRate })
			} else {
				const buf = next.buffer!
				next.buffer = undefined
				w.postMessage({ id: next.id, type: "decode", buffer: buf, sampleRate: next.sampleRate }, [buf])
			}
		} catch (err) {
			this._clearActiveTimer()
			this._activeTask = null
			next.reject(err)
			this._pump()
		}
	}

	get isAvailable(): boolean {
		return !this._disabled && typeof Worker !== "undefined"
	}

	get pendingCount(): number {
		return this._queue.length + (this._activeTask ? 1 : 0)
	}

	warmup(sampleRate = 48000): void {
		if (this._disabled || this._warmedUp || typeof Worker === "undefined") return
		if (this._activeTask?.type === "warmup" || this._queue.some((t) => t.type === "warmup")) return
		const w = this._ensureWorker()
		if (!w) return
		this._queue.push({
			id: this._nextId++,
			type: "warmup",
			urgent: false,
			gen: Number.MAX_SAFE_INTEGER,
			sampleRate,
			resolve: () => {},
			reject: () => {},
		})
		this._pump()
	}

	cancelStaleBackgroundTasks(minGen: number): void {
		if (this._queue.length === 0) return
		const keep: PendingTask[] = []
		for (const task of this._queue) {
			if (task.urgent || task.type === "warmup" || task.gen >= minGen) {
				keep.push(task)
			} else {
				task.resolve(null)
			}
		}
		this._queue = keep
	}

	cancelAllBackgroundTasks(): void {
		this.cancelStaleBackgroundTasks(Number.MAX_SAFE_INTEGER)
	}

	decode(rawBuf: ArrayBuffer, urgent = false, sampleRate = 48000, gen = 0): Promise<WorkerDecodedAudio | null> {
		if (this._disabled || typeof Worker === "undefined") {
			return Promise.resolve(null)
		}
		if (!this._ensureWorker()) {
			return Promise.resolve(null)
		}
		const copy = rawBuf.slice(0)
		return new Promise<WorkerDecodedAudio | null>((resolve, reject) => {
			const task: PendingTask = {
				id: this._nextId++,
				type: "decode",
				urgent,
				gen,
				buffer: copy,
				sampleRate,
				resolve,
				reject,
			}
			if (urgent) {
				// Jump immediately ahead of all background pre-decode jobs
				const insertIdx = this._queue.findIndex((t) => !t.urgent)
				if (insertIdx < 0) this._queue.push(task)
				else this._queue.splice(insertIdx, 0, task)
			} else {
				this._queue.push(task)
			}
			this._pump()
		})
	}
}

export const oggOpusWorker = new OggOpusWorkerClient()
