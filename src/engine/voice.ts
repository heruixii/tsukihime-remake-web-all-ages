import { observe, observeChildren } from "@tsukiweb/common/utils/Observer"
import { displayMode, SCREEN } from "app/utils/display"
import { isLocalMediaBase, mediaUrl } from "../remake/mediaBase"
import { fetchResponseWithTimeout, reportMediaCdnFailure, reportMediaCdnSuccess } from "../remake/mediaHealth"
import { audio } from "./audio"
import { oggOpusWorker } from "./oggOpusWorkerClient"
import { settings } from "./settings"
import { tradToSimp } from "./zhTradToSimp"
import { OSIETE_SCENE_IDS, VOICED_SCENE_IDS } from "./voicedScenes"
import { isAllAgesBlockedVoicePage } from "./allAges"

export type ShikiVoiceMode = "official" | "mute"

export type VoiceLangMode = "zh" | "zh-tw" | "jp" | "en"

export type VoiceIndexEntry = {
  id: string
  sp: string
  f: string
  p: string
  src: "o" | "t"
  u?: 1
  tw?: string
  twi?: number
  jp?: string
  jpi?: number
  ep?: string
  epi?: number
  mq?: number
  jmq?: number
  emq?: number
}

export type SceneVoiceIndex = Record<string, VoiceIndexEntry[]>

export type VoiceStateSnapshot = {
  isPlaying: boolean
  hasLastVoice: boolean
  lastSpeaker: string | null
  autoPlayWaitForVoice: boolean
  continuousVoicedQuote: boolean
  shikiVoiceMode: ShikiVoiceMode
}

const isMobileVoiceDevice =
  typeof navigator !== "undefined" &&
  (/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || "") ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1))

const STORAGE_AUTO_WAIT = "tsuki_voice_auto_wait"
const STORAGE_CONTINUOUS_VOICED = "tsuki_voice_continuous_quote"
const STORAGE_SHIKI_MODE = "tsuki_voice_shiki_mode"
const PREFETCH_BUFFER_LIMIT = isMobileVoiceDevice ? 16 : 36
const DECODED_BUFFER_LIMIT = isMobileVoiceDevice ? 10 : 24
const VOICE_WAIT_SAFETY_MS = 18000

// Per-scene audio cache revision for scenes whose OGG clips were refined in-place
// (bypasses immutable browser cache only for upgraded scenes while keeping full cache hits elsewhere)
const VOICE_AUDIO_CACHE_REV: Record<string, string> = {
  "audio/s081/": "v1910",
}

function voiceFileUrl(relFile: string): string {
  const base = mediaUrl(`/remake-voice/${relFile}`)
  for (const [prefix, rev] of Object.entries(VOICE_AUDIO_CACHE_REV)) {
    if (relFile.startsWith(prefix)) {
      return `${base}${base.includes("?") ? "&" : "?"}v=${rev}`
    }
  }
  return base
}

async function tryResumeAudioContext(ctx: AudioContext, timeoutMs = 350): Promise<boolean> {
  if ((ctx.state as string) === "running") return true
  try {
    await Promise.race([
      ctx.resume().catch(() => {}),
      new Promise<void>((resolve) => setTimeout(resolve, timeoutMs)),
    ])
  } catch {
    // ignore
  }
  return (ctx.state as string) === "running"
}

function decodeAudioDataWithTimeout(ctx: AudioContext, rawBuf: ArrayBuffer, timeoutMs = 6000): Promise<AudioBuffer> {
  return new Promise<AudioBuffer>((resolve, reject) => {
    let settled = false
    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      reject(new Error("decodeAudioData timed out"))
    }, timeoutMs)
    ctx.decodeAudioData(rawBuf).then(
      (decoded) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        resolve(decoded)
      },
      (err) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        reject(err)
      },
    )
  })
}

function releaseHtmlAudioElement(el: HTMLAudioElement): void {
  try {
    el.onended = null
    el.onerror = null
    el.pause()
    el.removeAttribute("src")
    // Force Chromium / Android WebView / Honor Browser to release the underlying MediaCodec slot immediately
    el.load()
  } catch {
    // ignore
  }
}

function readStoredBool(key: string, fallback: boolean): boolean {
  try {
    if (typeof localStorage !== "undefined") {
      const v = localStorage.getItem(key)
      if (v === "true" || v === "1") return true
      if (v === "false" || v === "0") return false
    }
  } catch {
    // ignore storage errors
  }
  return fallback
}

function readStoredShikiMode(): ShikiVoiceMode {
  try {
    if (typeof localStorage !== "undefined") {
      const v = localStorage.getItem(STORAGE_SHIKI_MODE)
      if (v === "official" || v === "mute") return v
    }
  } catch {
    // ignore storage errors
  }
  return "official"
}

function writeStored(key: string, value: string): void {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(key, value)
    }
  } catch {
    // ignore storage errors
  }
}

export function normalizeSceneId(label: string | null | undefined): string | null {
  if (!label) return null
  if (/^s\d+a?$/.test(label)) {
    return `s${label.substring(1).padStart(3, "0")}`
  }
  return label
}

const STRIP_PUNCT_RE = /[「」『』“”"'、。，．！？!?\s\u3000…―—─・ー\-（）()：:；;@\\]/g
const EN_NON_ALNUM_RE = /[^a-z0-9]/g

function getVoiceLangMode(): VoiceLangMode {
  const lang = (settings.language || "").toLowerCase()
  if (lang.startsWith("zh-tw") || lang.startsWith("zh-hk")) return "zh-tw"
  if (lang === "jp" || lang.startsWith("ja")) return "jp"
  if (lang.startsWith("en")) return "en"
  return "zh"
}

type LangPageMaps = {
  jp: Map<number, VoiceIndexEntry[]>
  en: Map<number, VoiceIndexEntry[]>
}

const langMapsCache = new WeakMap<SceneVoiceIndex, LangPageMaps>()

function getLangPageMaps(index: SceneVoiceIndex): LangPageMaps {
  let maps = langMapsCache.get(index)
  if (maps) return maps
  const jp = new Map<number, VoiceIndexEntry[]>()
  const en = new Map<number, VoiceIndexEntry[]>()
  for (const [zhPgStr, list] of Object.entries(index)) {
    const zhPg = Number(zhPgStr)
    if (!Number.isFinite(zhPg) || !Array.isArray(list)) continue
    for (const entry of list) {
      if (entry.jp) {
        const jpi = entry.jpi ?? zhPg
        let arr = jp.get(jpi)
        if (!arr) {
          arr = []
          jp.set(jpi, arr)
        }
        arr.push(entry)
      }
      if (entry.ep) {
        const epi = entry.epi ?? zhPg
        let arr = en.get(epi)
        if (!arr) {
          arr = []
          en.set(epi, arr)
        }
        arr.push(entry)
      }
    }
  }
  maps = { jp, en }
  langMapsCache.set(index, maps)
  return maps
}

function getEntriesForPage(
  index: SceneVoiceIndex,
  pageIndex: number,
  mode: VoiceLangMode,
): VoiceIndexEntry[] | undefined {
  if (mode === "jp") return getLangPageMaps(index).jp.get(pageIndex)
  if (mode === "en") return getLangPageMaps(index).en.get(pageIndex)
  return index[String(pageIndex)]
}

function getEntryPrefix(entry: VoiceIndexEntry, mode: VoiceLangMode): string {
  if (mode === "jp") return entry.jp ?? ""
  if (mode === "en") return entry.ep ?? ""
  if (mode === "zh-tw" && entry.tw) return entry.tw
  return entry.p ?? ""
}

function extractSpokenSegment(raw: string, mode: VoiceLangMode): string {
  const noTag = raw.replace(/\[[^\]]*\]/g, "").replace(/^[\s\u2002\u3000]+/, "")
  if (mode === "en") {
    let qPos = -1
    let closeCh = '"'
    for (const [open, close] of [['"', '"'], ["“", "”"], ["「", "」"]] as const) {
      const idx = noTag.indexOf(open)
      if (idx >= 0 && (qPos < 0 || idx < qPos)) {
        qPos = idx
        closeCh = close
      }
    }
    const inner = qPos >= 0 ? noTag.slice(qPos + 1) : noTag
    const closeIdx = inner.indexOf(closeCh)
    return closeIdx >= 0 ? inner.slice(0, closeIdx) : inner
  }
  const idx = noTag.indexOf("「")
  if (idx >= 0) {
    const inner = noTag.slice(idx + 1)
    const closeIdx = inner.indexOf("」")
    return closeIdx >= 0 ? inner.slice(0, closeIdx) : inner
  }
  if (noTag.startsWith("『")) {
    const inner = noTag.slice(1)
    const closeIdx = inner.indexOf("』")
    return closeIdx >= 0 ? inner.slice(0, closeIdx) : inner
  }
  if (noTag.startsWith("“")) {
    const inner = noTag.slice(1)
    const closeIdx = inner.indexOf("”")
    return closeIdx >= 0 ? inner.slice(0, closeIdx) : inner
  }
  return noTag
}

function normLinePrefix(raw: string, mode: VoiceLangMode): string {
  const seg = extractSpokenSegment(raw, mode)
  if (mode === "en") {
    return seg.toLowerCase().replace(EN_NON_ALNUM_RE, "").slice(0, 20)
  }
  const stripped = seg.replace(STRIP_PUNCT_RE, "")
  const normalized = mode === "zh-tw" ? tradToSimp(stripped) : stripped
  return normalized.slice(0, 12)
}

function normUnquotedPrefix(raw: string, mode: VoiceLangMode): string {
  const noTag = raw.replace(/\[[^\]]*\]/g, "")
  if (mode === "en") {
    return noTag.toLowerCase().replace(EN_NON_ALNUM_RE, "").slice(0, 20)
  }
  const stripped = noTag.replace(STRIP_PUNCT_RE, "")
  const normalized = mode === "zh-tw" ? tradToSimp(stripped) : stripped
  return normalized.slice(0, 12)
}

function getEntryMinQuote(entry: VoiceIndexEntry, mode: VoiceLangMode): number | undefined {
  if (mode === "jp") return entry.jmq
  if (mode === "en") return entry.emq
  return entry.mq
}

function entryMatchesLine(
  entry: VoiceIndexEntry,
  quoted: boolean,
  quotedPrefix: string,
  unquotedPrefix: string,
  isScreamPunct: boolean,
  mode: VoiceLangMode,
  quoteOrd?: number,
): boolean {
  const minQ = getEntryMinQuote(entry, mode)
  if (minQ !== undefined && quoteOrd !== undefined && quoteOrd < minQ) {
    return false
  }
  const ep = getEntryPrefix(entry, mode)
  if (entry.u === 1) {
    return unquotedPrefix.length >= 1 && prefixMatches(ep, unquotedPrefix, mode)
  }
  if (!quoted) return false
  if (isScreamPunct && ep === "") return true
  return quotedPrefix.length >= 1 && prefixMatches(ep, quotedPrefix, mode)
}

function normEntryPrefix(ep: string, mode: VoiceLangMode): string {
  if (mode === "en") {
    return ep.toLowerCase().replace(EN_NON_ALNUM_RE, "").slice(0, 20)
  }
  const stripped = ep.replace(STRIP_PUNCT_RE, "")
  const normalized = mode === "zh-tw" ? tradToSimp(stripped) : stripped
  return normalized.slice(0, 12)
}

function hasQuoteMark(raw: string, mode: VoiceLangMode): boolean {
  const cleaned = raw.replace(/\[[^\]]*\]/g, "").replace(/^[\s\u2002\u3000]+/, "")
  if (mode === "en") {
    return cleaned.startsWith('"') || cleaned.startsWith("“") || cleaned.includes("「")
  }
  // Trigger on 「 anywhere (handles rare "narration。「speech」"), or 『/“ ONLY at start of line
  // (never inline narration emphasis like "我会记得『弓塚五月』这个名字"!)
  return cleaned.includes("「") || cleaned.startsWith("『") || cleaned.startsWith("“")
}

function prefixMatches(epRaw: string, p: string, mode: VoiceLangMode): boolean {
  const ep = normEntryPrefix(epRaw, mode)
  if (!ep || !p) return false
  if (ep === p) return true
  if (mode === "en") {
    const minLen = Math.min(ep.length, p.length)
    const maxLen = Math.max(ep.length, p.length)
    if (minLen <= 8) {
      return minLen / maxLen >= 0.72 && (ep.startsWith(p) || p.startsWith(ep))
    }
    const k = Math.min(10, minLen)
    return ep.startsWith(p.slice(0, k)) || p.startsWith(ep.slice(0, k))
  }
  // Genuine 1-char voiced lines (e.g. 「嗯？」, 「はい？」, 「……咳」) ONLY match exact 1-char index entries,
  // never prefix-matching a multi-char quote!
  if (ep.length === 1 || p.length === 1) return false
  const minLen = Math.min(ep.length, p.length)
  const maxLen = Math.max(ep.length, p.length)
  // Strict guard: since TextLayer reconstructs full quotes across `@`, short lines (<= 5 chars)
  // must match nearly in full so a short Shiki line NEVER hijacks a longer heroine line!
  if (minLen <= 5) {
    return minLen / maxLen >= 0.72 && (ep.startsWith(p) || p.startsWith(ep))
  }
  const k = Math.min(6, minLen)
  if (ep.startsWith(p.slice(0, k)) || p.startsWith(ep.slice(0, k))) {
    return true
  }
  // In Traditional Chinese (zh-tw), allow at most 1 char difference over first 6 chars
  // to absorb 1-to-many Trad->Simp ambiguities (e.g. 乾/干, 復/复) without risking false hits.
  if (mode === "zh-tw" && minLen >= 6) {
    let diffs = 0
    for (let i = 0; i < k; i++) {
      if (ep[i] !== p[i]) {
        diffs++
        if (diffs > 1) return false
      }
    }
    return true
  }
  return false
}

function detectNeedsWasmOggDecoder(): boolean {
  if (typeof window === "undefined" || typeof navigator === "undefined") return false
  const ua = navigator.userAgent || ""
  const isAppleVendor = Boolean(navigator.vendor && navigator.vendor.startsWith("Apple"))
  const isSafariUA = /Safari/i.test(ua) && !/Chrome|Chromium|CriOS|FxiOS|Edg|OPR|Android/i.test(ua)
  const isIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  if (isAppleVendor || isSafariUA || isIOS) {
    // iPadOS / iOS / macOS Safari lack reliable native Ogg Opus <audio> playback and lock HTMLAudioElement.volume
    return true
  }
  try {
    const testEl = document.createElement("audio")
    const support = testEl.canPlayType('audio/ogg; codecs="opus"')
    return support === ""
  } catch {
    return true
  }
}

function encodePcmToWavBlob(channels: Float32Array[], sampleRate: number): Blob {
  const numCh = Math.max(1, channels.length)
  const numSamples = channels[0]?.length ?? 0
  const bytesPerSample = 2
  const dataBytes = numSamples * numCh * bytesPerSample
  const buf = new ArrayBuffer(44 + dataBytes)
  const view = new DataView(buf)
  const writeStr = (off: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i))
  }
  writeStr(0, "RIFF")
  view.setUint32(4, 36 + dataBytes, true)
  writeStr(8, "WAVE")
  writeStr(12, "fmt ")
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true) // PCM
  view.setUint16(22, numCh, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * numCh * bytesPerSample, true)
  view.setUint16(32, numCh * bytesPerSample, true)
  view.setUint16(34, 16, true)
  writeStr(36, "data")
  view.setUint32(40, dataBytes, true)
  let offset = 44
  for (let i = 0; i < numSamples; i++) {
    for (let ch = 0; ch < numCh; ch++) {
      const sample = Math.max(-1, Math.min(1, channels[ch][i] ?? 0))
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true)
      offset += 2
    }
  }
  return new Blob([buf], { type: "audio/wav" })
}

type OggDecoderLike = {
  ready: Promise<void>
  free?: () => void
  decodeFile: (data: Uint8Array) => Promise<{
    channelData: Float32Array[]
    samplesDecoded: number
    sampleRate: number
  }>
}

class VoiceManager {
  private _cache = new Map<string, SceneVoiceIndex | null>()
  private _inflight = new Map<string, Promise<SceneVoiceIndex | null>>()
  private _failedSceneCooldown = new Map<string, number>()
  private _audio: HTMLAudioElement | null = null
  private _blobUrl: string | null = null
  private _webSource: AudioBufferSourceNode | null = null
  private _webGain: GainNode | null = null
  private _decoderPromise: Promise<OggDecoderLike> | null = null
  private _decodeChain: Promise<unknown> = Promise.resolve()
  private _bytesCache = new Map<string, Promise<ArrayBuffer | null>>()
  private _objectUrlCache = new Map<string, string>()
  private _decodedCache = new Map<string, AudioBuffer>()
  private _decodingInflight = new Map<string, Promise<AudioBuffer | null>>()
  private _forceWasm = false
  private _nativeWebAudioFailed = false
  private _nativeDecodeFailCount = 0
  private _pendingAutoplay: { url: string; token: number } | null = null
  private _lastUrl: string | null = null
  private _lastSpeaker: string | null = null
  private _isPlaying = false
  private _autoPlayWaitForVoice: boolean
  private _continuousVoicedQuote: boolean
  private _shikiVoiceMode: ShikiVoiceMode
  private _pageCursor = new Map<string, number>()
  private _pageQuoteCount = new Map<string, number>()
  private _playedIndices = new Map<string, Set<number>>()
  private _resolveToken = 0
  private _playToken = 0
  private _waitToken = 0
  private _hiddenMuted = false
  private _postDecodePrefetch: { token: number; run: () => void } | null = null

  private _playbackDone: Promise<void> | null = null
  private _playbackDoneToken = -1
  private _resolvePlaybackDone: (() => void) | null = null
  private _safetyTimer: ReturnType<typeof setTimeout> | null = null

  private _listeners = new Set<() => void>()
  private _snapshot: VoiceStateSnapshot

  constructor() {
    this._forceWasm = detectNeedsWasmOggDecoder()
    this._autoPlayWaitForVoice = readStoredBool(STORAGE_AUTO_WAIT, true)
    this._continuousVoicedQuote = readStoredBool(STORAGE_CONTINUOUS_VOICED, true)
    this._shikiVoiceMode = readStoredShikiMode()
    this._snapshot = this._buildSnapshot()

    if (typeof window !== "undefined") {
      window.addEventListener("tsuki:remaster-prefs-restored", () => {
        this._autoPlayWaitForVoice = readStoredBool(STORAGE_AUTO_WAIT, true)
        this._continuousVoicedQuote = readStoredBool(STORAGE_CONTINUOUS_VOICED, true)
        this._shikiVoiceMode = readStoredShikiMode()
        this._emit()
      })
    }

    observeChildren(settings, "volume", () => {
      this._syncVolume()
    })
    observe(settings, "autoMute", () => {
      this._hiddenMuted = settings.autoMute && document.hidden
      this._syncVolume()
    })
    observe(settings, "language", () => {
      this._pageCursor.clear()
      this._pageQuoteCount.clear()
      this._playedIndices.clear()
    })
    observe(displayMode, "screen", (screen) => {
      if (screen !== SCREEN.WINDOW) {
        this._lastUrl = null
        this._lastSpeaker = null
        this.stop()
        this._emit()
      }
    })
    if (typeof document !== "undefined") {
      const recoverOnForeground = () => {
        if (document.hidden) return
        this._failedSceneCooldown.clear()
        unlockAudioCtx()
        const activeLabel = (window as unknown as { script?: { currentLabel?: string } }).script?.currentLabel
        if (activeLabel) {
          const sid = normalizeSceneId(activeLabel)
          if (sid && VOICED_SCENE_IDS.has(sid) && !this._cache.has(sid)) {
            void this.preloadScene(sid)
          }
        }
      }
      document.addEventListener("visibilitychange", () => {
        this._hiddenMuted = settings.autoMute && document.hidden
        this._syncVolume()
        if (!document.hidden) {
          recoverOnForeground()
        }
      })
      window.addEventListener("tsuki:server-recovered", recoverOnForeground)
      window.addEventListener("online", recoverOnForeground)
      const unlockAudioCtx = () => {
        try {
          if ((audio.context.state as string) !== "running") {
            void audio.context.resume().catch(() => {})
          }
        } catch {
          // ignore
        }
      }
      for (const evt of ["click", "mouseup", "pointerdown", "touchend", "keydown"] as const) {
        document.addEventListener(evt, unlockAudioCtx, { capture: true, passive: true })
      }
      audio.context.addEventListener("statechange", () => {
        if ((audio.context.state as string) === "running" && this._pendingAutoplay) {
          const pending = this._pendingAutoplay
          this._pendingAutoplay = null
          // Defer 60ms so if the unlocking pointerdown/mouseup is immediately followed by a
          // click advancing to a new page or next voiced line, we never emit a 40ms micro-blip.
          setTimeout(() => {
            if (
              pending.token === this._playToken &&
              this.effectiveVolume > 0 &&
              (audio.context.state as string) === "running"
            ) {
              this._playUrl(pending.url, pending.token)
            }
          }, 60)
        }
      })
    }
  }

  private _buildSnapshot(): VoiceStateSnapshot {
    return {
      isPlaying: this._isPlaying,
      hasLastVoice: this._lastUrl !== null,
      lastSpeaker: this._lastSpeaker,
      autoPlayWaitForVoice: this._autoPlayWaitForVoice,
      continuousVoicedQuote: this._continuousVoicedQuote,
      shikiVoiceMode: this._shikiVoiceMode,
    }
  }

  private _emit() {
    const next = this._buildSnapshot()
    const prev = this._snapshot
    if (
      next.isPlaying === prev.isPlaying &&
      next.hasLastVoice === prev.hasLastVoice &&
      next.lastSpeaker === prev.lastSpeaker &&
      next.autoPlayWaitForVoice === prev.autoPlayWaitForVoice &&
      next.continuousVoicedQuote === prev.continuousVoicedQuote &&
      next.shikiVoiceMode === prev.shikiVoiceMode
    ) {
      return
    }
    this._snapshot = next
    for (const listener of this._listeners) {
      listener()
    }
  }

  subscribe = (listener: () => void): (() => void) => {
    this._listeners.add(listener)
    return () => {
      this._listeners.delete(listener)
    }
  }

  getSnapshot = (): VoiceStateSnapshot => {
    return this._snapshot
  }

  get effectiveVolume(): number {
    if (this._hiddenMuted) return 0
    const master = settings.volume.master
    const voice = (settings.volume as Record<string, number>).voice ?? 10
    if (master <= 0 || voice <= 0) return 0
    return Math.max(0, Math.min(1, (master / 10) * (voice / 10)))
  }

  get lastSpeaker(): string | null {
    return this._lastSpeaker
  }

  get usingWasmFallback(): boolean {
    return this._forceWasm
  }

  get autoPlayWaitForVoice(): boolean {
    return this._autoPlayWaitForVoice
  }

  set autoPlayWaitForVoice(value: boolean) {
    if (this._autoPlayWaitForVoice === value) return
    this._autoPlayWaitForVoice = value
    writeStored(STORAGE_AUTO_WAIT, value ? "true" : "false")
    if (!value) {
      this._finishPlaybackWait(this._playbackDoneToken)
    }
    this._emit()
  }

  get continuousVoicedQuote(): boolean {
    return this._continuousVoicedQuote
  }

  set continuousVoicedQuote(value: boolean) {
    if (this._continuousVoicedQuote === value) return
    this._continuousVoicedQuote = value
    writeStored(STORAGE_CONTINUOUS_VOICED, value ? "true" : "false")
    this._emit()
  }

  get shikiVoiceMode(): ShikiVoiceMode {
    return this._shikiVoiceMode
  }

  isProtagonistSpeaker(sp: string | null | undefined): boolean {
    return sp === "shiki" || sp === "yshiki"
  }

  set shikiVoiceMode(mode: ShikiVoiceMode) {
    if (this._shikiVoiceMode === mode) return
    this._shikiVoiceMode = mode
    writeStored(STORAGE_SHIKI_MODE, mode)
    if (mode === "mute" && this.isProtagonistSpeaker(this._lastSpeaker)) {
      this.stop()
      this._lastUrl = null
      this._lastSpeaker = null
    }
    this._emit()
  }

  resetPreferences() {
    this.autoPlayWaitForVoice = true
    this.continuousVoicedQuote = true
    this.shikiVoiceMode = "official"
  }

  waitForEnd(): Promise<void> {
    if (!this._autoPlayWaitForVoice || !this._playbackDone || this.effectiveVolume <= 0) {
      return Promise.resolve()
    }
    return this._playbackDone
  }

  private _ensurePlaybackWait(waitToken: number) {
    if (this._safetyTimer !== null) {
      clearTimeout(this._safetyTimer)
      this._safetyTimer = null
    }
    this._playbackDoneToken = waitToken
    if (!this._playbackDone) {
      this._playbackDone = new Promise<void>((resolve) => {
        this._resolvePlaybackDone = resolve
      })
    }
    this._safetyTimer = setTimeout(() => {
      this._finishPlaybackWait(waitToken)
    }, VOICE_WAIT_SAFETY_MS)
  }

  private _finishPlaybackWait(waitToken: number) {
    if (waitToken !== this._playbackDoneToken) return
    if (this._safetyTimer !== null) {
      clearTimeout(this._safetyTimer)
      this._safetyTimer = null
    }
    const resolve = this._resolvePlaybackDone
    this._resolvePlaybackDone = null
    this._playbackDone = null
    this._playbackDoneToken = -1
    if (this._isPlaying) {
      this._isPlaying = false
      this._emit()
    }
    resolve?.()
  }

  private _syncVolume() {
    const vol = this.effectiveVolume
    if (this._audio) {
      this._audio.volume = vol
    }
    if (this._webGain) {
      try {
        const now = audio.context.currentTime
        this._webGain.gain.cancelScheduledValues(now)
        this._webGain.gain.setValueAtTime(vol, now)
      } catch {
        this._webGain.gain.value = vol
      }
    }
  }

  private _ensureWebGain(): GainNode {
    if (!this._webGain) {
      this._webGain = audio.context.createGain()
      this._webGain.connect(audio.context.destination)
    }
    const vol = this.effectiveVolume
    try {
      const now = audio.context.currentTime
      this._webGain.gain.cancelScheduledValues(now)
      this._webGain.gain.setValueAtTime(vol, now)
    } catch {
      this._webGain.gain.value = vol
    }
    return this._webGain
  }

  private _getDecoder(): Promise<OggDecoderLike> {
    if (!this._decoderPromise) {
      this._decoderPromise = import("ogg-opus-decoder")
        .then(async ({ OggOpusDecoder }) => {
          const dec = new OggOpusDecoder()
          await dec.ready
          return dec
        })
        .catch((err) => {
          this._decoderPromise = null
          throw err
        })
    }
    return this._decoderPromise
  }

  private _prefetchBytes(url: string): Promise<ArrayBuffer | null> {
    const hit = this._bytesCache.get(url)
    if (hit) {
      this._bytesCache.delete(url)
      this._bytesCache.set(url, hit)
      return hit
    }
    const fetchWithRetry = async (): Promise<ArrayBuffer | null> => {
      const timeoutMs = isLocalMediaBase() ? 5000 : 10000
      const backoffMs = [250, 700]
      let lastErr: unknown = null
      for (let attempt = 0; attempt < 3; attempt++) {
        const reqUrl = attempt === 0
          ? url
          : `${url}${url.includes("?") ? "&" : "?"}_r=${attempt}`
        try {
          const res = await fetchResponseWithTimeout(reqUrl, timeoutMs, (r) => r.arrayBuffer())
          if (res.ok) {
            reportMediaCdnSuccess()
            return res.data
          }
          lastErr = new Error(`HTTP ${res.status}`)
          if (res.status === 404 && isLocalMediaBase()) {
            reportMediaCdnFailure("voice-missing", url, lastErr)
          }
          if (res.status < 500) return null
        } catch (err) {
          lastErr = err
        }
        if (attempt < 2) {
          await new Promise((r) => setTimeout(r, backoffMs[attempt]))
        }
      }
      reportMediaCdnFailure("voice-audio", url, lastErr)
      return null
    }
    const req = fetchWithRetry()
      .then((buf) => {
        if (!buf && this._bytesCache.get(url) === req) {
          this._bytesCache.delete(url)
        }
        return buf
      })
    this._bytesCache.set(url, req)
    if (this._bytesCache.size > PREFETCH_BUFFER_LIMIT) {
      const oldest = this._bytesCache.keys().next().value
      if (oldest) this._bytesCache.delete(oldest)
    }
    return req
  }

  private _getOrCreateObjectUrl(url: string, buf: ArrayBuffer): string {
    const existing = this._objectUrlCache.get(url)
    if (existing) {
      this._objectUrlCache.delete(url)
      this._objectUrlCache.set(url, existing)
      return existing
    }
    const objUrl = URL.createObjectURL(new Blob([buf], { type: "audio/ogg" }))
    this._objectUrlCache.set(url, objUrl)
    if (this._objectUrlCache.size > PREFETCH_BUFFER_LIMIT) {
      const oldestKey = this._objectUrlCache.keys().next().value
      if (oldestKey) {
        const oldUrl = this._objectUrlCache.get(oldestKey)
        this._objectUrlCache.delete(oldestKey)
        if (oldUrl && oldUrl !== this._audio?.src) {
          try { URL.revokeObjectURL(oldUrl) } catch { /* ignore */ }
        }
      }
    }
    return objUrl
  }

  private _putDecodedBuffer(url: string, buf: AudioBuffer) {
    if (this._decodedCache.has(url)) {
      this._decodedCache.delete(url)
    }
    this._decodedCache.set(url, buf)
    if (this._decodedCache.size > DECODED_BUFFER_LIMIT) {
      const oldest = this._decodedCache.keys().next().value
      if (oldest) this._decodedCache.delete(oldest)
    }
  }

  private async _decodeWasmBytes(
    rawBuf: ArrayBuffer,
    urgent: boolean,
    checkToken?: number,
  ): Promise<{ channelData: Float32Array[]; samplesDecoded: number; sampleRate: number } | null> {
    if (oggOpusWorker.isAvailable) {
      try {
        const res = await oggOpusWorker.decode(rawBuf, urgent, 48000, checkToken ?? this._playToken)
        if (checkToken !== undefined && checkToken !== this._playToken) return null
        if (res && res.samplesDecoded > 0 && res.channelData.length > 0) {
          return res
        }
      } catch (err) {
        console.warn("[VoiceManager] Worker WASM decode fallback to main thread:", err)
      }
    }

    // Main-thread fallback (only if Web Workers are disabled/unsupported)
    return (await (this._decodeChain = this._decodeChain
      .catch(() => {})
      .then(async () => {
        if (checkToken !== undefined && checkToken !== this._playToken) return null
        const dec = await this._getDecoder()
        if (checkToken !== undefined && checkToken !== this._playToken) return null
        try {
          return await dec.decodeFile(new Uint8Array(rawBuf.slice(0)))
        } catch (err) {
          this._decoderPromise = null
          try { dec.free?.() } catch { /* ignore */ }
          throw err
        }
      }))) as { channelData: Float32Array[]; samplesDecoded: number; sampleRate: number } | null
  }

  private _predecodeUrl(url: string, gen = this._playToken): Promise<AudioBuffer | null> {
    const cached = this._decodedCache.get(url)
    if (cached) return Promise.resolve(cached)
    const inflight = this._decodingInflight.get(url)
    if (inflight) return inflight

    const ctx = audio.context
    if (this._forceWasm) {
      // On iOS / iPadOS / macOS Safari, eagerly pre-decode upcoming lines off the main thread
      // inside our persistent Opus Web Worker while the user reads the current line!
      if (!oggOpusWorker.isAvailable) return Promise.resolve(null)
      const p = this._prefetchBytes(url)
        .then(async (rawBuf) => {
          if (!rawBuf || gen < this._playToken) return null
          try {
            const decoded = await oggOpusWorker.decode(rawBuf, false, 48000, gen)
            if (!decoded || decoded.samplesDecoded <= 0 || decoded.channelData.length === 0) {
              return null
            }
            const sr = decoded.sampleRate || 48000
            const numCh = decoded.channelData.length
            const audioBuf = ctx.createBuffer(numCh, decoded.samplesDecoded, sr)
            for (let ch = 0; ch < numCh; ch++) {
              audioBuf.getChannelData(ch).set(decoded.channelData[ch])
            }
            this._putDecodedBuffer(url, audioBuf)
            return audioBuf
          } catch {
            return null
          }
        })
        .finally(() => {
          if (this._decodingInflight.get(url) === p) {
            this._decodingInflight.delete(url)
          }
        })
      this._decodingInflight.set(url, p)
      return p
    }

    if (this._nativeWebAudioFailed) return Promise.resolve(null)
    if ((ctx.state as string) !== "running") return Promise.resolve(null)

    const p = this._prefetchBytes(url)
      .then(async (rawBuf) => {
        if (!rawBuf || gen < this._playToken) return null
        try {
          const decoded = await decodeAudioDataWithTimeout(ctx, rawBuf.slice(0), 6000)
          this._putDecodedBuffer(url, decoded)
          return decoded
        } catch {
          return null
        }
      })
      .finally(() => {
        if (this._decodingInflight.get(url) === p) {
          this._decodingInflight.delete(url)
        }
      })
    this._decodingInflight.set(url, p)
    return p
  }

  private _collectUpcomingUrls(index: SceneVoiceIndex, pageIndex: number, nextItemIdx: number): string[] {
    const mode = getVoiceLangMode()
    const urls: string[] = []
    const seen = new Set<string>()
    const MAX_PREFETCH = isMobileVoiceDevice ? 3 : 6
    const MAX_PAGE_LOOKAHEAD = isMobileVoiceDevice ? 5 : 8

    for (let p = pageIndex; p <= pageIndex + MAX_PAGE_LOOKAHEAD && urls.length < MAX_PREFETCH; p++) {
      const list = getEntriesForPage(index, p, mode)
      if (!list || list.length === 0) continue
      const startIdx = p === pageIndex ? nextItemIdx : 0
      for (let i = startIdx; i < list.length && urls.length < MAX_PREFETCH; i++) {
        if (this._shikiVoiceMode === "mute" && this.isProtagonistSpeaker(list[i].sp)) continue
        const u = voiceFileUrl(list[i].f)
        if (!seen.has(u)) {
          seen.add(u)
          urls.push(u)
        }
      }
    }
    return urls
  }

  private _prefetchUpcoming(
    index: SceneVoiceIndex,
    pageIndex: number,
    nextItemIdx: number,
    gen = this._playToken,
    predecodeNow = true,
  ) {
    if (this.effectiveVolume <= 0) return
    if (this._forceWasm) {
      oggOpusWorker.warmup(48000)
    }
    const urls = this._collectUpcomingUrls(index, pageIndex, nextItemIdx)
    for (let i = 0; i < urls.length; i++) {
      const u = urls[i]
      void this._prefetchBytes(u)
      // Eagerly pre-decode the next 2 clips into AudioBuffer for instant (<2ms) playback on click
      if (predecodeNow && i < 2) {
        void this._predecodeUrl(u, gen)
      }
    }
  }

  private _flushPostDecodePrefetch(token: number) {
    const pending = this._postDecodePrefetch
    if (!pending || pending.token !== token) return
    this._postDecodePrefetch = null
    if (token === this._playToken) {
      pending.run()
    }
  }

  getCachedSceneIndex(label: string | null | undefined): SceneVoiceIndex | null | undefined {
    const sceneId = normalizeSceneId(label)
    if (!sceneId) return null
    return this._cache.get(sceneId)
  }

  getEntryUrl(entry: VoiceIndexEntry): string {
    return voiceFileUrl(entry.f)
  }

  isUnquotedScene(label: string | null | undefined): boolean {
    const sceneId = normalizeSceneId(label)
    return sceneId !== null && OSIETE_SCENE_IDS.has(sceneId)
  }

  isCountableQuoteLine(rawLine: string): boolean {
    if (!rawLine) return false
    const mode = getVoiceLangMode()
    if (!hasQuoteMark(rawLine, mode)) return false
    const qp = normLinePrefix(rawLine, mode)
    if (qp.length >= 1) return true
    return rawLine.includes("！") || rawLine.includes("!")
  }

  matchEntryForLine(
    index: SceneVoiceIndex | null | undefined,
    pageIndex: number,
    rawLine: string,
    usedIndices?: Set<number>,
    quoteOrd?: number,
  ): { entry: VoiceIndexEntry; index: number } | null {
    const mode = getVoiceLangMode()
    if (!index || !rawLine) return null
    const list = getEntriesForPage(index, pageIndex, mode)
    if (!list || list.length === 0) return null
    const quoted = hasQuoteMark(rawLine, mode)
    const hasUnquoted = list.some((e) => e.u === 1)
    if (!quoted && !hasUnquoted) return null
    const quotedPrefix = quoted ? normLinePrefix(rawLine, mode) : ""
    const unquotedPrefix = hasUnquoted ? normUnquotedPrefix(rawLine, mode) : ""
    const isScreamPunct = quoted && quotedPrefix.length === 0 && (rawLine.includes("！") || rawLine.includes("!"))
    if (quotedPrefix.length < 1 && unquotedPrefix.length < 1 && !isScreamPunct) return null

    for (let i = 0; i < list.length; i++) {
      if (usedIndices?.has(i)) continue
      if (entryMatchesLine(list[i], quoted, quotedPrefix, unquotedPrefix, isScreamPunct, mode, quoteOrd)) {
        usedIndices?.add(i)
        return { entry: list[i], index: i }
      }
    }
    return null
  }

  async preloadScene(label: string | null | undefined): Promise<SceneVoiceIndex | null> {
    const sceneId = normalizeSceneId(label)
    if (!sceneId) return null
    if (!VOICED_SCENE_IDS.has(sceneId)) {
      this._cache.set(sceneId, null)
      return null
    }
    if (this._cache.has(sceneId)) {
      return this._cache.get(sceneId) ?? null
    }
    const existing = this._inflight.get(sceneId)
    if (existing) return existing
    const retryAfter = this._failedSceneCooldown.get(sceneId)
    if (retryAfter !== undefined && Date.now() < retryAfter) {
      return null
    }

    const indexUrl = mediaUrl(`/remake-voice/index/${sceneId}.json?v=v19g`)
    const req = (async (): Promise<SceneVoiceIndex | null> => {
      const timeoutMs = isLocalMediaBase() ? 6000 : 8000
      const backoffMs = [300, 800]
      let lastErr: unknown = null
      for (let attempt = 0; attempt < 3; attempt++) {
        const reqUrl = attempt === 0
          ? indexUrl
          : `${indexUrl}${indexUrl.includes("?") ? "&" : "?"}_r=${attempt}`
        try {
          const res = await fetchResponseWithTimeout(reqUrl, timeoutMs, (r) => r.json() as Promise<SceneVoiceIndex>)
          if (res.ok) {
            reportMediaCdnSuccess()
            this._failedSceneCooldown.delete(sceneId)
            this._cache.set(sceneId, res.data)
            return res.data
          }
          lastErr = new Error(`HTTP ${res.status}`)
          if (res.status === 404 || res.status === 410) {
            if (isLocalMediaBase()) {
              reportMediaCdnFailure("voice-missing", indexUrl, lastErr)
            }
            this._cache.set(sceneId, null)
            return null
          }
          if (res.status < 500) {
            break
          }
        } catch (err) {
          lastErr = err
        }
        if (attempt < 2) {
          await new Promise((r) => setTimeout(r, backoffMs[attempt]))
        }
      }
      // Never poison _cache with null on transient network/CORS failures — apply a short
      // 4s cooldown to prevent request storms while allowing automatic recovery once reachable.
      this._failedSceneCooldown.set(sceneId, Date.now() + 4000)
      reportMediaCdnFailure("voice-index", indexUrl, lastErr)
      return null
    })().finally(() => {
      this._inflight.delete(sceneId)
    })
    this._inflight.set(sceneId, req)
    return req
  }

  prefetchSceneOpening(label: string | null | undefined): void {
    const sceneId = normalizeSceneId(label)
    if (!sceneId || !VOICED_SCENE_IDS.has(sceneId)) return
    if (this._forceWasm && this.effectiveVolume > 0) {
      oggOpusWorker.warmup(48000)
    }
    const startToken = this._playToken
    void this.preloadScene(sceneId).then((idx) => {
      if (idx && this._playToken === startToken) {
        this._prefetchUpcoming(idx, 0, 0, startToken)
      }
    })
  }

  onPageStart(label: string | null | undefined, pageIndex: number) {
    this.stop()
    const sceneId = normalizeSceneId(label)
    if (sceneId) {
      const key = `${sceneId}:${pageIndex}`
      this._pageCursor.set(key, 0)
      this._pageQuoteCount.set(key, 0)
      this._playedIndices.set(key, new Set())
      const startToken = this._playToken
      void this.preloadScene(sceneId).then((idx) => {
        if (idx && this._playToken === startToken) {
          this._prefetchUpcoming(idx, pageIndex, 0, startToken)
        }
      })
    }
  }

  playForLine(
    label: string | null | undefined,
    pageIndex: number,
    rawText: string,
    isFastForwarding: boolean,
  ): boolean {
    if (!rawText) {
      return false
    }
    const mode = getVoiceLangMode()
    const sceneId = normalizeSceneId(label)
    if (!sceneId || isAllAgesBlockedVoicePage(sceneId, pageIndex)) return false
    const quoted = hasQuoteMark(rawText, mode)
    const allowUnquoted = OSIETE_SCENE_IDS.has(sceneId)
    if (!quoted && !allowUnquoted) {
      return false
    }

    const quotedPrefix = quoted ? normLinePrefix(rawText, mode) : ""
    const unquotedPrefix = allowUnquoted ? normUnquotedPrefix(rawText, mode) : ""
    const isScreamPunct = quoted && quotedPrefix.length === 0 && (rawText.includes("！") || rawText.includes("!"))
    if (quotedPrefix.length < 1 && unquotedPrefix.length < 1 && !isScreamPunct) {
      return false
    }
    const cursorKey = `${sceneId}:${pageIndex}`
    let quoteOrd: number | undefined
    if (quoted && (quotedPrefix.length >= 1 || isScreamPunct)) {
      quoteOrd = this._pageQuoteCount.get(cursorKey) ?? 0
      this._pageQuoteCount.set(cursorKey, quoteOrd + 1)
    }
    if (isFastForwarding) {
      return false
    }

    const cached = this._cache.get(sceneId)
    if (cached !== undefined) {
      return this._resolveAndPlay(cached, pageIndex, cursorKey, quoted, quotedPrefix, unquotedPrefix, isScreamPunct, mode, null, quoteOrd)
    } else {
      const resolveToken = ++this._resolveToken
      const pendingWaitToken = this.effectiveVolume > 0 ? ++this._waitToken : null
      if (pendingWaitToken !== null) {
        this._ensurePlaybackWait(pendingWaitToken)
      }
      void this.preloadScene(sceneId).then((idx) => {
        if (resolveToken !== this._resolveToken) {
          if (pendingWaitToken !== null) this._finishPlaybackWait(pendingWaitToken)
          return
        }
        this._resolveAndPlay(idx, pageIndex, cursorKey, quoted, quotedPrefix, unquotedPrefix, isScreamPunct, mode, pendingWaitToken, quoteOrd)
      })
      return false
    }
  }

  private _resolveAndPlay(
    index: SceneVoiceIndex | null,
    pageIndex: number,
    cursorKey: string,
    quoted: boolean,
    quotedPrefix: string,
    unquotedPrefix: string,
    isScreamPunct: boolean,
    mode: VoiceLangMode,
    pendingWaitToken: number | null,
    quoteOrd?: number,
  ): boolean {
    if (!index) {
      if (pendingWaitToken !== null) this._finishPlaybackWait(pendingWaitToken)
      return false
    }
    const list = getEntriesForPage(index, pageIndex, mode)
    if (!list || list.length === 0) {
      if (pendingWaitToken !== null) this._finishPlaybackWait(pendingWaitToken)
      return false
    }

    let matchedIdx = -1
    const cur = this._pageCursor.get(cursorKey) ?? 0
    let played = this._playedIndices.get(cursorKey)
    if (!played) {
      played = new Set()
      this._playedIndices.set(cursorKey, played)
    }

    // 1. Exact/strict prefix match forward from cursor (skipping already-played lines)
    for (let i = cur; i < list.length; i++) {
      if (!played.has(i) && entryMatchesLine(list[i], quoted, quotedPrefix, unquotedPrefix, isScreamPunct, mode, quoteOrd)) {
        matchedIdx = i
        break
      }
    }
    // 2. Fallback across unplayed entries on this page (never replay an already-consumed line!)
    if (matchedIdx < 0 && !isScreamPunct) {
      for (let i = 0; i < list.length; i++) {
        if (!played.has(i) && entryMatchesLine(list[i], quoted, quotedPrefix, unquotedPrefix, isScreamPunct, mode, quoteOrd)) {
          matchedIdx = i
          break
        }
      }
    }
    if (matchedIdx < 0) {
      // Unmatched line: do NOT bump _playToken or cancel any currently playing/decoding voice!
      if (pendingWaitToken !== null) this._finishPlaybackWait(pendingWaitToken)
      return false
    }

    played.add(matchedIdx)
    this._pageCursor.set(cursorKey, matchedIdx + 1)
    const matched = list[matchedIdx]

    // Respect user's Protagonist Shiki Voice Mode setting ("official" vs "mute")
    // covering both adult Shiki ("shiki") and young Shiki ("yshiki" in s020/s310/s323/s414).
    if (this.isProtagonistSpeaker(matched.sp) && this._shikiVoiceMode === "mute") {
      if (pendingWaitToken !== null) this._finishPlaybackWait(pendingWaitToken)
      return false
    }

    const url = voiceFileUrl(matched.f)
    this._lastUrl = url
    this._lastSpeaker = matched.sp
    const playToken = ++this._playToken
    this._postDecodePrefetch = null
    // Cancel ONLY obsolete background lookahead from prior clicks so the current line gets
    // immediate Worker priority and its own lookahead is never wiped out.
    oggOpusWorker.cancelStaleBackgroundTasks(playToken)
    const needsUrgentWasmDecode = this._forceWasm && !this._decodedCache.has(url)
    if (needsUrgentWasmDecode) {
      // Warm compressed HTTP bytes in parallel now, but hold Worker pre-decode until the
      // urgent current line finishes decoding so nextLine1 never races ahead of currentLine!
      this._postDecodePrefetch = {
        token: playToken,
        run: () => this._prefetchUpcoming(index, pageIndex, matchedIdx + 1, playToken, true),
      }
    }
    this._playUrl(url, playToken)
    if (needsUrgentWasmDecode) {
      this._prefetchUpcoming(index, pageIndex, matchedIdx + 1, playToken, false)
    } else {
      this._prefetchUpcoming(index, pageIndex, matchedIdx + 1, playToken, true)
    }
    this._emit()
    return this.effectiveVolume > 0
  }

  private _playUrl(url: string, token: number) {
    this._pendingAutoplay = null
    this.stopAudioOnly()
    const vol = this.effectiveVolume
    const waitToken = ++this._waitToken
    if (vol <= 0) {
      this._finishPlaybackWait(this._playbackDoneToken)
      return
    }

    this._ensurePlaybackWait(waitToken)
    this._isPlaying = true
    this._emit()

    if (this._forceWasm) {
      void this._playViaWebAudioWasm(url, token, waitToken)
      return
    }

    // Prefer unified Web Audio API (native decodeAudioData -> AudioBufferSourceNode) so
    // Voice mixes inside the exact same AudioContext as BGM & SE without creating a 2nd
    // <audio> element (prevents Android/mobile AudioFocus stealing & BGM stuttering).
    if (!this._nativeWebAudioFailed) {
      void this._playViaWebAudioNative(url, token, waitToken)
      return
    }

    // Fallback: HTMLAudioElement path (auto-switches to WASM if Ogg Opus unsupported)
    const cachedObjUrl = this._objectUrlCache.get(url)
    if (cachedObjUrl) {
      this._startHtmlAudioElement(cachedObjUrl, url, vol, token, waitToken)
      return
    }
    const prefetched = this._bytesCache.get(url)
    if (prefetched) {
      void prefetched.then((buf) => {
        if (token !== this._playToken) {
          this._finishPlaybackWait(waitToken)
          return
        }
        const playSrc = buf ? this._getOrCreateObjectUrl(url, buf) : url
        this._startHtmlAudioElement(playSrc, url, this.effectiveVolume, token, waitToken)
      })
      return
    }

    this._startHtmlAudioElement(url, url, vol, token, waitToken)
  }

  private _startHtmlAudioElement(
    srcUrl: string,
    originalUrl: string,
    vol: number,
    token: number,
    waitToken: number,
    retryCount = 0,
  ) {
    if (token !== this._playToken) {
      this._finishPlaybackWait(waitToken)
      return
    }
    if (vol <= 0) {
      this._finishPlaybackWait(waitToken)
      return
    }
    const el = new Audio(srcUrl)
    el.volume = vol
    this._audio = el
    el.onended = () => {
      if (this._audio === el) {
        this._audio = null
      }
      releaseHtmlAudioElement(el)
      this._finishPlaybackWait(waitToken)
    }
    el.onerror = () => {
      const mediaErrCode = el.error?.code
      if (this._audio === el) {
        this._audio = null
      }
      releaseHtmlAudioElement(el)
      // Switch to WASM decoder when the browser reports decode or unsupported format errors
      // (MEDIA_ERR_DECODE = 3 or MEDIA_ERR_SRC_NOT_SUPPORTED = 4), never on transient network errors!
      if (token === this._playToken && !this._forceWasm && (mediaErrCode === 3 || mediaErrCode === 4)) {
        this._forceWasm = true
        void this._playViaWebAudioWasm(originalUrl, token, waitToken)
        return
      }
      // Retry once after 200ms on transient network error (MEDIA_ERR_NETWORK = 2) so weak connections don't drop lines
      if (token === this._playToken && mediaErrCode === 2 && retryCount < 1) {
        setTimeout(() => {
          if (token === this._playToken) {
            this._startHtmlAudioElement(originalUrl, originalUrl, this.effectiveVolume, token, waitToken, retryCount + 1)
          }
        }, 200)
        return
      }
      this._finishPlaybackWait(waitToken)
    }
    void el.play().catch((err: unknown) => {
      if (this._audio === el) {
        this._audio = null
      }
      releaseHtmlAudioElement(el)
      if (token !== this._playToken) {
        this._finishPlaybackWait(waitToken)
        return
      }
      const name = (err as { name?: string })?.name || ""
      if (name === "NotSupportedError") {
        // Automatic fallback to WASM Ogg-Opus decoder + Web Audio API if native Ogg playback is unsupported
        this._forceWasm = true
        void this._playViaWebAudioWasm(originalUrl, token, waitToken)
      } else if (name === "NotAllowedError") {
        // Autoplay blocked (e.g. immediately after page refresh before user gesture):
        // queue this line so the user's first click/tap automatically plays it once AudioContext unlocks.
        this._pendingAutoplay = { url: originalUrl, token }
        this._finishPlaybackWait(waitToken)
      } else {
        this._finishPlaybackWait(waitToken)
      }
    })
  }

  private async _playViaWebAudioNative(url: string, token: number, waitToken: number) {
    try {
      const ctx = audio.context
      if ((ctx.state as string) !== "running") {
        await tryResumeAudioContext(ctx, 350)
      }
      if (token !== this._playToken) {
        this._finishPlaybackWait(waitToken)
        return
      }

      let audioBuf = this._decodedCache.get(url)
      if (audioBuf) {
        this._decodedCache.delete(url)
        this._decodedCache.set(url, audioBuf)
      } else {
        const predecoding = this._decodingInflight.get(url)
        if (predecoding) {
          const pre = await predecoding
          if (token !== this._playToken) {
            this._finishPlaybackWait(waitToken)
            return
          }
          if (pre) {
            audioBuf = pre
          }
        }
      }
      if (!audioBuf) {
        const rawBuf = await this._prefetchBytes(url)
        if (token !== this._playToken) {
          this._finishPlaybackWait(waitToken)
          return
        }
        if (!rawBuf) {
          // If CORS fetch() failed (e.g. proxy/extension blocking cross-origin fetch for media),
          // try a single direct no-cors <audio> fallback before giving up on this line.
          this._startHtmlAudioElement(url, url, this.effectiveVolume, token, waitToken, 1)
          return
        }
        try {
          audioBuf = await decodeAudioDataWithTimeout(ctx, rawBuf.slice(0), 6000)
          this._nativeDecodeFailCount = 0
        } catch {
          if (token !== this._playToken) {
            this._finishPlaybackWait(waitToken)
            return
          }
          // Only permanently disable native WebAudio decode after 2 decode failures so a single
          // truncated/transient packet never locks the whole session out of WebAudio.
          this._nativeDecodeFailCount++
          if (this._nativeDecodeFailCount >= 2) {
            this._nativeWebAudioFailed = true
          }
          const playSrc = this._getOrCreateObjectUrl(url, rawBuf)
          this._startHtmlAudioElement(playSrc, url, this.effectiveVolume, token, waitToken)
          return
        }
        this._putDecodedBuffer(url, audioBuf)
      }

      if (token !== this._playToken) {
        this._finishPlaybackWait(waitToken)
        return
      }
      if (this.effectiveVolume <= 0) {
        this._finishPlaybackWait(waitToken)
        return
      }

      if ((ctx.state as string) !== "running") {
        await tryResumeAudioContext(ctx, 350)
      }
      if (token !== this._playToken) {
        this._finishPlaybackWait(waitToken)
        return
      }
      if ((ctx.state as string) !== "running") {
        const cachedObjUrl = this._objectUrlCache.get(url)
        this._startHtmlAudioElement(cachedObjUrl ?? url, url, this.effectiveVolume, token, waitToken)
        return
      }

      this.stopAudioOnly()
      const gain = this._ensureWebGain()
      const src = ctx.createBufferSource()
      src.buffer = audioBuf
      src.connect(gain)
      src.onended = () => {
        if (this._webSource === src) {
          this._webSource = null
        }
        this._finishPlaybackWait(waitToken)
      }
      this._webSource = src
      src.start(0)
    } catch (err) {
      console.warn("[VoiceManager] native WebAudio playback error:", err)
      if (token !== this._playToken) {
        this._finishPlaybackWait(waitToken)
        return
      }
      this._startHtmlAudioElement(url, url, this.effectiveVolume, token, waitToken)
    }
  }

  private async _playViaWebAudioWasm(url: string, token: number, waitToken: number) {
    try {
      const ctx = audio.context
      if ((ctx.state as string) !== "running") {
        await tryResumeAudioContext(ctx, 350)
      }
      if (token !== this._playToken) {
        this._finishPlaybackWait(waitToken)
        return
      }

      let audioBuf = this._decodedCache.get(url)
      let decodedChannels: Float32Array[] | null = null
      let decodedSampleRate = 48000

      if (audioBuf) {
        this._decodedCache.delete(url)
        this._decodedCache.set(url, audioBuf)
      } else {
        const predecoding = this._decodingInflight.get(url)
        if (predecoding) {
          const pre = await predecoding
          if (token !== this._playToken) {
            this._finishPlaybackWait(waitToken)
            return
          }
          if (pre) {
            audioBuf = pre
          }
        }
      }

      if (!audioBuf) {
        const rawBuf = await this._prefetchBytes(url)
        if (!rawBuf || token !== this._playToken) {
          this._finishPlaybackWait(waitToken)
          return
        }

        // Cancel only stale background tasks older than this click's token
        oggOpusWorker.cancelStaleBackgroundTasks(token)
        const decoded = await this._decodeWasmBytes(rawBuf, true, token)

        if (token !== this._playToken || !decoded || decoded.samplesDecoded <= 0 || decoded.channelData.length === 0) {
          this._finishPlaybackWait(waitToken)
          return
        }

        decodedChannels = decoded.channelData
        decodedSampleRate = decoded.sampleRate || 48000
        const numCh = decodedChannels.length
        audioBuf = ctx.createBuffer(numCh, decoded.samplesDecoded, decodedSampleRate)
        for (let ch = 0; ch < numCh; ch++) {
          audioBuf.getChannelData(ch).set(decodedChannels[ch])
        }
        this._putDecodedBuffer(url, audioBuf)
      }

      // Now that the urgent line is decoded, release its deferred background lookahead pre-decode
      this._flushPostDecodePrefetch(token)

      if (token !== this._playToken) {
        this._finishPlaybackWait(waitToken)
        return
      }
      this.stopAudioOnly()

      if ((ctx.state as string) !== "running") {
        await tryResumeAudioContext(ctx, 350)
      }
      if (token !== this._playToken) {
        this._finishPlaybackWait(waitToken)
        return
      }

      // If Web Audio context is still locked/interrupted by strict Safari autoplay policy,
      // play decoded PCM as a standard in-memory WAV via <audio> (100% supported on every macOS Safari!).
      if ((ctx.state as string) !== "running") {
        const chData: Float32Array[] = decodedChannels ?? Array.from(
          { length: audioBuf.numberOfChannels },
          (_, i) => audioBuf!.getChannelData(i),
        )
        const blobUrl = URL.createObjectURL(encodePcmToWavBlob(chData, audioBuf.sampleRate || decodedSampleRate))
        this._blobUrl = blobUrl
        const el = new Audio(blobUrl)
        el.setAttribute("playsinline", "")
        el.setAttribute("webkit-playsinline", "")
        el.setAttribute("x-webkit-airplay", "deny")
        el.volume = this.effectiveVolume
        this._audio = el
        el.onended = () => {
          if (this._audio === el) this._audio = null
          releaseHtmlAudioElement(el)
          if (this._blobUrl === blobUrl) {
            URL.revokeObjectURL(blobUrl)
            this._blobUrl = null
          }
          this._finishPlaybackWait(waitToken)
        }
        el.onerror = () => {
          if (this._audio === el) this._audio = null
          releaseHtmlAudioElement(el)
          if (this._blobUrl === blobUrl) {
            URL.revokeObjectURL(blobUrl)
            this._blobUrl = null
          }
          this._finishPlaybackWait(waitToken)
        }
        void el.play().catch((err: unknown) => {
          if (this._audio === el) this._audio = null
          releaseHtmlAudioElement(el)
          if (this._blobUrl === blobUrl) {
            URL.revokeObjectURL(blobUrl)
            this._blobUrl = null
          }
          const name = (err as { name?: string })?.name || ""
          if (name === "NotAllowedError" && token === this._playToken) {
            this._pendingAutoplay = { url, token }
          }
          this._finishPlaybackWait(waitToken)
        })
        return
      }

      const gain = this._ensureWebGain()

      const src = ctx.createBufferSource()
      src.buffer = audioBuf
      src.connect(gain)
      src.onended = () => {
        if (this._webSource === src) {
          this._webSource = null
        }
        this._finishPlaybackWait(waitToken)
      }
      this._webSource = src
      src.start(0)
    } catch (err) {
      console.warn("[VoiceManager] WASM playback error:", err)
      this._finishPlaybackWait(waitToken)
    }
  }

  replay() {
    if (this._lastUrl) {
      const token = ++this._playToken
      this._playUrl(this._lastUrl, token)
    }
  }

  playDirectUrl(url: string) {
    if (!url) return
    const token = ++this._playToken
    this._playUrl(url, token)
  }

  private stopAudioOnly() {
    if (this._audio) {
      releaseHtmlAudioElement(this._audio)
      this._audio = null
    }
    if (this._blobUrl) {
      try {
        URL.revokeObjectURL(this._blobUrl)
      } catch {
        // ignore
      }
      this._blobUrl = null
    }
    if (this._webSource) {
      try {
        this._webSource.onended = null
        this._webSource.stop()
        this._webSource.disconnect()
      } catch {
        // ignore
      }
      this._webSource = null
    }
  }

  stop() {
    const prevToken = this._playbackDoneToken
    this._pendingAutoplay = null
    this._postDecodePrefetch = null
    this._resolveToken++
    this._playToken++
    oggOpusWorker.cancelAllBackgroundTasks()
    this.stopAudioOnly()
    this._finishPlaybackWait(prevToken)
    if (this._isPlaying) {
      this._isPlaying = false
      this._emit()
    }
  }
}

export const voiceManager = new VoiceManager()
;(window as any).voiceManager = voiceManager
