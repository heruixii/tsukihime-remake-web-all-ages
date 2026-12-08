/**
 * Full-Text Bilingual Subtitles Store, Preferences & Runtime Line/Choice Resolver.
 *
 * Visual layout ("日文原文叠在中文之上"), offline furigana (振り仮名), bilingual choices,
 * style presets, and Alt+B quick toggle adapted from Bilibili creator 空巢老郎's v4.0.0 patch;
 * powered natively by our zero-drift per-scene alignment tables without mutating `script.text`
 * or `window.fetch` so voice playback, continuous voiced quotes, history, saves, and DOM guards
 * remain 100% intact.
 *
 * - Default OFF (`subtitleLang = "off"`): ZERO network requests, ZERO furigana chunk downloads,
 *   ZERO extra DOM nodes, ZERO impact on gameplay.
 */

import { ASSETS_PATH } from "@tsukiweb/common/constants"
import { isScene } from "engine/utils"
import { mediaUrl } from "./mediaBase"
import { fetchResponseWithTimeout } from "./mediaHealth"
import type { FuriganaSegment, FuriganaTier } from "./furiganaEngine"

export type BilingualLang = "off" | "jp" | "zh" | "zh-tw" | "en"
export type ActiveBilingualLang = Exclude<BilingualLang, "off">
export type FuriganaMode = "off" | "n5" | "n4" | "n3" | "n1" | "rare"
export type BilingualSize = "65%" | "72%" | "85%" | "100%"
export type BilingualColor = "#b9c6d6" | "#cfd8e3" | "#9fb3c8" | "#ffffff" | "#ffd9a0"

export const BILINGUAL_SIZES: readonly BilingualSize[] = ["65%", "72%", "85%", "100%"] as const
export const BILINGUAL_COLORS: readonly BilingualColor[] = [
  "#b9c6d6",
  "#cfd8e3",
  "#9fb3c8",
  "#ffffff",
  "#ffd9a0",
] as const

export const FURIGANA_TIER_MAP: Record<Exclude<FuriganaMode, "off">, FuriganaTier> = {
  n5: 0,
  n4: 1,
  n3: 2,
  n1: 3,
  rare: 4,
}

const STORAGE_KEY_LANG = "tsuki_bilingual_lang"
const STORAGE_KEY_PREFS = "tsuki_bilingual_prefs_v2"
const CACHE_LIMIT = 24
const RETRY_COOLDOWN_MS = 4000

const VALID_LANGS = new Set<BilingualLang>(["off", "jp", "zh", "zh-tw", "en"])
const VALID_FURI = new Set<FuriganaMode>(["off", "n5", "n4", "n3", "n1", "rare"])
const VALID_SIZES = new Set<BilingualSize>(BILINGUAL_SIZES)
const VALID_COLORS = new Set<BilingualColor>(BILINGUAL_COLORS)

const LANG_FOLDERS: Record<ActiveBilingualLang, string> = {
  zh: "zh-yueji_yeren_hanhua_zu",
  "zh-tw": "zh-tw-yueji_yeren_hanhua_zu",
  jp: "jp",
  en: "en-mm",
}

export type BilingualSceneData = {
  t: [string, string, string, string][]
  m: {
    zh: Record<string, number | number[]>
    jp: Record<string, number | number[]>
    en: Record<string, number | number[]>
  }
}

export type BilingualSnapshot = {
  subtitleLang: BilingualLang
  furiganaMode: FuriganaMode
  fontSize: BilingualSize
  color: BilingualColor
  bilingualChoices: boolean
  furiganaReady: boolean
  dataVersion: number
}

const COL_INDEX: Record<ActiveBilingualLang, 0 | 1 | 2 | 3> = {
  zh: 0,
  "zh-tw": 1,
  jp: 2,
  en: 3,
}

export function normalizePrimaryLang(langId: string): ActiveBilingualLang | null {
  const s = (langId || "").toLowerCase()
  if (s.startsWith("zh-tw")) return "zh-tw"
  if (s.startsWith("zh")) return "zh"
  if (s === "jp" || s.startsWith("ja")) return "jp"
  if (s.startsWith("en")) return "en"
  return null
}

export function normalizeBilingualSceneId(label?: string | null): string {
  if (!label) return ""
  const clean = label.trim()
  if (/^s\d+a?$/i.test(clean)) {
    return `s${clean.substring(1).toLowerCase().padStart(3, "0")}`
  }
  return clean.toLowerCase()
}

const WAIT_CMD_RE = /!\w\d*/g
const LINE_DASH_RE = /\[line=(\d+)\/?\]/g
const RAW_DASH_RE = /[-―─—]{2,}/g
const HIDE_TAG_RE = /\[hide\].*?\[\/[^\]]*\]/g
const BBCODE_RE = /\[\/?[a-zA-Z]+(?:=[^\]]+)?\/?\]/g

function normalizeComparable(raw: string): string {
  return raw
    .replace(WAIT_CMD_RE, "")
    .replace(HIDE_TAG_RE, "")
    .replace(LINE_DASH_RE, (_m, n) => "—".repeat(Math.max(1, parseInt(n, 10) || 1)))
    .replace(RAW_DASH_RE, (m) => "—".repeat(m.length))
    .replace(BBCODE_RE, "")
    .replace(/@/g, "")
    .replace(/[\s\u2002\u3000]+/g, "")
}

function splitPrimaryAtChunks(rawScriptBody: string): string[] {
  const cleaned = rawScriptBody
    .replace(WAIT_CMD_RE, "")
    .replace(HIDE_TAG_RE, "")
    .replace(LINE_DASH_RE, (_m, n) => "—".repeat(Math.max(1, parseInt(n, 10) || 1)))
    .replace(RAW_DASH_RE, (m) => "—".repeat(m.length))
    .replace(BBCODE_RE, "")
  return cleaned
    .split("@")
    .map((p) => p.replace(/[\s\u2002\u3000]+/g, ""))
    .filter((p) => p.length > 0)
}

function joinSubParts(parts: string[], isEn: boolean): string {
  const nonEmpty = parts.map((p) => p.trim()).filter((p) => p.length > 0)
  return nonEmpty.join(isEn ? " " : "")
}

const CLAUSE_SPLIT_RE = /[^。！？!?,、；;…]+[。！？!?,、；;…\s]*/g

function splitIntoClauses(text: string): string[] {
  const matches = text.match(CLAUSE_SPLIT_RE)
  if (!matches) return [text]
  const cleaned = matches.map((m) => m.trim()).filter((m) => m.length > 0)
  return cleaned.length > 0 ? cleaned : [text]
}

function formatSubtitleForVisibleProgress(
  rawSub: string,
  visNorm: string,
  primaryRawBody: string,
  subLang: ActiveBilingualLang,
): string | null {
  if (!rawSub) return null
  const isEn = subLang === "en"
  const subChunks = rawSub
    .split("@")
    .map((p) => p.trim())
    .filter((p) => p.length > 0)
  if (subChunks.length === 0) return null

  const primaryChunks = splitPrimaryAtChunks(primaryRawBody)
  const totalPrimary = primaryChunks.length
  if (totalPrimary <= 1) {
    return joinSubParts(subChunks, isEn)
  }

  let acc = ""
  let shownChunks = 0
  for (let c = 0; c < primaryChunks.length; c++) {
    acc += primaryChunks[c]
    shownChunks = c + 1
    if (visNorm.length <= acc.length + 1) {
      break
    }
  }

  if (shownChunks >= totalPrimary) {
    return joinSubParts(subChunks, isEn)
  }

  if (subChunks.length === totalPrimary) {
    return joinSubParts(subChunks.slice(0, shownChunks), isEn)
  }
  if (subChunks.length > 1) {
    const count = Math.max(
      1,
      Math.min(subChunks.length - 1, Math.floor((subChunks.length * shownChunks) / totalPrimary)),
    )
    return joinSubParts(subChunks.slice(0, count), isEn)
  }

  // Secondary text has no internal `@` boundary (e.g. ZH translator added an extra `@` pause
  // inside a single JP/EN sentence like eclipse L39/L44): split proportionally along clause
  // punctuation so we never leave the top subtitle blank nor spoil the trailing clause.
  const totalPrimaryChars = primaryChunks.reduce((sum, p) => sum + p.length, 0) || 1
  const visRatio = Math.min(1, visNorm.length / totalPrimaryChars)
  const clauses = splitIntoClauses(subChunks[0])
  if (clauses.length > 1) {
    const take = Math.max(1, Math.min(clauses.length - 1, Math.round(clauses.length * visRatio)))
    return joinSubParts(clauses.slice(0, take), isEn)
  }
  return visRatio >= 0.45 ? subChunks[0] : null
}

type StoredPrefs = {
  furiganaMode: FuriganaMode
  fontSize: BilingualSize
  color: BilingualColor
  bilingualChoices: boolean
  lastActiveLang: ActiveBilingualLang
}

const DEFAULT_PREFS: StoredPrefs = {
  furiganaMode: "n5",
  fontSize: "72%",
  color: "#b9c6d6",
  bilingualChoices: true,
  lastActiveLang: "jp",
}

function readStoredLang(): BilingualLang {
  try {
    if (typeof localStorage !== "undefined") {
      const val = localStorage.getItem(STORAGE_KEY_LANG) as BilingualLang | null
      if (val && VALID_LANGS.has(val)) return val
    }
  } catch {
    // ignore restricted storage
  }
  return "off"
}

function readStoredPrefs(): StoredPrefs {
  try {
    if (typeof localStorage !== "undefined") {
      const raw = localStorage.getItem(STORAGE_KEY_PREFS)
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<StoredPrefs>
        return {
          furiganaMode:
            parsed.furiganaMode && VALID_FURI.has(parsed.furiganaMode)
              ? parsed.furiganaMode
              : DEFAULT_PREFS.furiganaMode,
          fontSize:
            parsed.fontSize && VALID_SIZES.has(parsed.fontSize)
              ? parsed.fontSize
              : DEFAULT_PREFS.fontSize,
          color:
            parsed.color && VALID_COLORS.has(parsed.color)
              ? parsed.color
              : DEFAULT_PREFS.color,
          bilingualChoices:
            typeof parsed.bilingualChoices === "boolean"
              ? parsed.bilingualChoices
              : DEFAULT_PREFS.bilingualChoices,
          lastActiveLang:
            parsed.lastActiveLang && parsed.lastActiveLang !== ("off" as string) && VALID_LANGS.has(parsed.lastActiveLang)
              ? parsed.lastActiveLang
              : DEFAULT_PREFS.lastActiveLang,
        }
      }
    }
  } catch {
    // ignore restricted/corrupt storage
  }
  return { ...DEFAULT_PREFS }
}

type FuriganaFn = (line: string, minTier?: FuriganaTier) => FuriganaSegment[]

class BilingualManager {
  private _subtitleLang: BilingualLang = readStoredLang()
  private _prefs: StoredPrefs = readStoredPrefs()
  private _dataVersion = 0
  private _listeners = new Set<VoidFunction>()
  private _cache = new Map<string, BilingualSceneData>()
  private _inflight = new Map<string, Promise<BilingualSceneData | null>>()
  private _failedAt = new Map<string, number>()

  // Lazy-loaded furigana module (0 bytes downloaded when default OFF)
  private _furiganaFn: FuriganaFn | null = null
  private _furiganaPromise: Promise<void> | null = null

  // Lazy-loaded choices per target language (`static/<folder>/game.json`)
  private _choicesCache = new Map<ActiveBilingualLang, Record<string, string[]>>()
  private _choicesInflight = new Map<ActiveBilingualLang, Promise<Record<string, string[]> | null>>()
  private _choicesFailedAt = new Map<ActiveBilingualLang, number>()

  private _snapshot: BilingualSnapshot = this._buildSnapshot()

  constructor() {
    if (this._subtitleLang !== "off") {
      this._prefs.lastActiveLang = this._subtitleLang
      if (this._subtitleLang === "jp" && this._prefs.furiganaMode !== "off") {
        void this.ensureFuriganaLoaded()
      }
      if (this._prefs.bilingualChoices) {
        void this.preloadChoices(this._subtitleLang)
      }
    }
    if (typeof window !== "undefined") {
      window.addEventListener("tsuki:remaster-prefs-restored", () => {
        this._subtitleLang = readStoredLang()
        this._prefs = readStoredPrefs()
        if (this._subtitleLang !== "off") {
          this._prefs.lastActiveLang = this._subtitleLang
          if (this._subtitleLang === "jp" && this._prefs.furiganaMode !== "off") {
            void this.ensureFuriganaLoaded()
          }
          if (this._prefs.bilingualChoices) {
            void this.preloadChoices(this._subtitleLang)
          }
        }
        this._emit()
      })
    }
  }

  private _buildSnapshot(): BilingualSnapshot {
    return {
      subtitleLang: this._subtitleLang,
      furiganaMode: this._prefs.furiganaMode,
      fontSize: this._prefs.fontSize,
      color: this._prefs.color,
      bilingualChoices: this._prefs.bilingualChoices,
      furiganaReady: this._furiganaFn !== null,
      dataVersion: this._dataVersion,
    }
  }

  private _persistPrefs(): void {
    try {
      if (typeof localStorage !== "undefined") {
        localStorage.setItem(STORAGE_KEY_PREFS, JSON.stringify(this._prefs))
      }
    } catch {
      // ignore storage errors
    }
  }

  private _emit(): void {
    this._snapshot = this._buildSnapshot()
    for (const fn of this._listeners) {
      try {
        fn()
      } catch {
        // ignore listener errors
      }
    }
  }

  subscribe = (listener: VoidFunction): VoidFunction => {
    this._listeners.add(listener)
    return () => {
      this._listeners.delete(listener)
    }
  }

  getSnapshot = (): BilingualSnapshot => this._snapshot

  get subtitleLang(): BilingualLang {
    return this._subtitleLang
  }

  set subtitleLang(lang: BilingualLang) {
    const next: BilingualLang = VALID_LANGS.has(lang) ? lang : "off"
    if (next === this._subtitleLang) return
    this._subtitleLang = next
    if (next !== "off") {
      this._prefs.lastActiveLang = next
      this._persistPrefs()
      if (next === "jp" && this._prefs.furiganaMode !== "off") {
        void this.ensureFuriganaLoaded()
      }
      if (this._prefs.bilingualChoices) {
        void this.preloadChoices(next)
      }
    }
    try {
      if (typeof localStorage !== "undefined") {
        localStorage.setItem(STORAGE_KEY_LANG, next)
      }
    } catch {
      // ignore storage errors
    }
    this._emit()
  }

  get furiganaMode(): FuriganaMode {
    return this._prefs.furiganaMode
  }

  set furiganaMode(mode: FuriganaMode) {
    const next: FuriganaMode = VALID_FURI.has(mode) ? mode : DEFAULT_PREFS.furiganaMode
    if (next === this._prefs.furiganaMode) return
    this._prefs = { ...this._prefs, furiganaMode: next }
    this._persistPrefs()
    if (next !== "off" && this._subtitleLang === "jp") {
      void this.ensureFuriganaLoaded()
    }
    this._emit()
  }

  get fontSize(): BilingualSize {
    return this._prefs.fontSize
  }

  set fontSize(size: BilingualSize) {
    const next: BilingualSize = VALID_SIZES.has(size) ? size : DEFAULT_PREFS.fontSize
    if (next === this._prefs.fontSize) return
    this._prefs = { ...this._prefs, fontSize: next }
    this._persistPrefs()
    this._emit()
  }

  get color(): BilingualColor {
    return this._prefs.color
  }

  set color(col: BilingualColor) {
    const next: BilingualColor = VALID_COLORS.has(col) ? col : DEFAULT_PREFS.color
    if (next === this._prefs.color) return
    this._prefs = { ...this._prefs, color: next }
    this._persistPrefs()
    this._emit()
  }

  get bilingualChoices(): boolean {
    return this._prefs.bilingualChoices
  }

  set bilingualChoices(val: boolean) {
    const next = Boolean(val)
    if (next === this._prefs.bilingualChoices) return
    this._prefs = { ...this._prefs, bilingualChoices: next }
    this._persistPrefs()
    if (next && this._subtitleLang !== "off") {
      void this.preloadChoices(this._subtitleLang)
    }
    this._emit()
  }

  /**
   * Alt+B quick toggle (honoring 空巢老郎's shortcut):
   * - If currently active -> turns OFF immediately.
   * - If currently OFF -> restores the last chosen secondary language (or defaults to JP for non-JP / ZH for JP).
   */
  toggleQuick(primaryLanguageId: string): BilingualLang {
    const active = this.getEffectiveSubtitleLang(primaryLanguageId)
    if (active) {
      this.subtitleLang = "off"
      return "off"
    }
    const primary = normalizePrimaryLang(primaryLanguageId)
    let target = this._prefs.lastActiveLang
    if (!target || target === primary) {
      target = primary === "jp" ? "zh" : "jp"
    }
    this.subtitleLang = target
    return target
  }

  resetPreference(): void {
    this._prefs = { ...DEFAULT_PREFS }
    this._persistPrefs()
    this._subtitleLang = "off"
    try {
      if (typeof localStorage !== "undefined") {
        localStorage.setItem(STORAGE_KEY_LANG, "off")
      }
    } catch {
      // ignore
    }
    this._emit()
  }

  getEffectiveSubtitleLang(primaryLanguageId: string): ActiveBilingualLang | null {
    if (this._subtitleLang === "off") return null
    const primary = normalizePrimaryLang(primaryLanguageId)
    if (!primary || primary === this._subtitleLang) return null
    return this._subtitleLang
  }

  async ensureFuriganaLoaded(): Promise<void> {
    if (this._furiganaFn) return
    if (this._furiganaPromise) return this._furiganaPromise
    this._furiganaPromise = import("./furiganaEngine")
      .then((mod) => {
        this._furiganaFn = mod.segmentJapaneseFurigana
        this._dataVersion++
        this._emit()
      })
      .catch((err) => {
        console.warn("[bilingual] Failed to load furigana engine:", err)
      })
      .finally(() => {
        this._furiganaPromise = null
      })
    return this._furiganaPromise
  }

  segmentFurigana(text: string): FuriganaSegment[] | null {
    if (this._prefs.furiganaMode === "off" || !this._furiganaFn) return null
    const tier = FURIGANA_TIER_MAP[this._prefs.furiganaMode]
    return this._furiganaFn(text, tier)
  }

  async preloadChoices(subLang: ActiveBilingualLang): Promise<Record<string, string[]> | null> {
    if (this._subtitleLang === "off" || !this._prefs.bilingualChoices) return null
    const cached = this._choicesCache.get(subLang)
    if (cached) return cached
    const existing = this._choicesInflight.get(subLang)
    if (existing) return existing

    const lastFail = this._choicesFailedAt.get(subLang)
    if (lastFail && Date.now() - lastFail < RETRY_COOLDOWN_MS) return null

    const url = `${ASSETS_PATH}${LANG_FOLDERS[subLang]}/game.json`
    const req = (async (): Promise<Record<string, string[]> | null> => {
      try {
        const res = await fetchResponseWithTimeout(
          url,
          8000,
          (r) => r.json() as Promise<{ choices?: Record<string, string[]> }>,
        )
        if (res.ok && res.data && res.data.choices && typeof res.data.choices === "object") {
          this._choicesFailedAt.delete(subLang)
          this._choicesCache.set(subLang, res.data.choices)
          this._dataVersion++
          this._emit()
          return res.data.choices
        }
      } catch {
        // fallback cleanly to primary choice text
      }
      this._choicesFailedAt.set(subLang, Date.now())
      return null
    })().finally(() => {
      if (this._choicesInflight.get(subLang) === req) {
        this._choicesInflight.delete(subLang)
      }
    })
    this._choicesInflight.set(subLang, req)
    return req
  }

  getChoiceSubtitle(
    labelKey: string | null | undefined,
    choiceIndex: number,
    primaryLanguageId: string,
  ): string | null {
    if (!labelKey || !this._prefs.bilingualChoices) return null
    const subLang = this.getEffectiveSubtitleLang(primaryLanguageId)
    if (!subLang) return null
    const map = this._choicesCache.get(subLang)
    if (!map) return null
    const arr = map[labelKey]
    if (!Array.isArray(arr)) return null
    const val = arr[choiceIndex]
    return typeof val === "string" && val.length > 0 ? val : null
  }

  getCachedScene(label?: string | null): BilingualSceneData | null {
    const id = normalizeBilingualSceneId(label)
    if (!id) return null
    const hit = this._cache.get(id)
    if (hit) {
      this._cache.delete(id)
      this._cache.set(id, hit)
      return hit
    }
    return null
  }

  async preloadScene(label?: string | null): Promise<BilingualSceneData | null> {
    if (this._subtitleLang === "off") return null
    if (!label || !isScene(label)) return null
    const id = normalizeBilingualSceneId(label)
    if (!id || id === "ending") return null

    if (this._subtitleLang === "jp" && this._prefs.furiganaMode !== "off") {
      void this.ensureFuriganaLoaded()
    }
    if (this._prefs.bilingualChoices) {
      void this.preloadChoices(this._subtitleLang)
    }

    const cached = this.getCachedScene(id)
    if (cached) return cached

    const existing = this._inflight.get(id)
    if (existing) return existing

    const lastFail = this._failedAt.get(id)
    if (lastFail && Date.now() - lastFail < RETRY_COOLDOWN_MS) {
      return null
    }

    const url = mediaUrl(`/bilingual/${id}.json?v=v19e`)
    const req = (async (): Promise<BilingualSceneData | null> => {
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const res = await fetchResponseWithTimeout(url, 8000, (r) => r.json() as Promise<BilingualSceneData>)
          if (res.ok && res.data && Array.isArray(res.data.t) && res.data.m) {
            this._failedAt.delete(id)
            this._cache.set(id, res.data)
            while (this._cache.size > CACHE_LIMIT) {
              const oldest = this._cache.keys().next().value
              if (!oldest) break
              this._cache.delete(oldest)
            }
            this._dataVersion++
            this._emit()
            return res.data
          }
          if (res.status < 500) {
            break
          }
        } catch {
          // retry transient timeout/network error
        }
        if (attempt === 0) {
          await new Promise((r) => setTimeout(r, 400))
        }
      }
      this._failedAt.set(id, Date.now())
      return null
    })().finally(() => {
      if (this._inflight.get(id) === req) {
        this._inflight.delete(id)
      }
    })

    this._inflight.set(id, req)
    return req
  }

  resolvePageSubtitles(
    label: string | null | undefined,
    pages: string[][] | undefined,
    pageIndex: number,
    renderedLines: string[],
    primaryLanguageId: string,
  ): (string | null)[] | null {
    const subLang = this.getEffectiveSubtitleLang(primaryLanguageId)
    if (!subLang || renderedLines.length === 0) return null

    const primary = normalizePrimaryLang(primaryLanguageId)
    if (!primary || !pages || pageIndex < 0 || pageIndex >= pages.length) return null

    const sceneData = this.getCachedScene(label)
    if (!sceneData) return null

    const mapKey: "zh" | "jp" | "en" = primary === "zh-tw" ? "zh" : primary
    const lineMap = sceneData.m[mapKey]
    if (!lineMap) return null

    let pageStartOffset = 0
    for (let p = 0; p < pageIndex; p++) {
      pageStartOffset += pages[p].length
    }

    const pageLines = pages[pageIndex]
    const pageTextEntries: Array<{ absIdx: number; rawBody: string; norm: string }> = []
    for (let li = 0; li < pageLines.length; li++) {
      const raw = pageLines[li]
      if (raw && raw.startsWith("`")) {
        const body = raw.substring(1)
        const norm = normalizeComparable(body)
        if (norm) {
          pageTextEntries.push({ absIdx: pageStartOffset + li, rawBody: body, norm })
        }
      }
    }
    if (pageTextEntries.length === 0) return null

    const col = COL_INDEX[subLang]
    const results: (string | null)[] = new Array(renderedLines.length).fill(null)
    let cursor = 0
    let prevSingleRef: number | null = null

    for (let i = 0; i < renderedLines.length; i++) {
      const line = renderedLines[i]
      if (!line) continue
      const visNorm = normalizeComparable(line)
      if (!visNorm) continue

      let matchedPos = -1
      for (let k = cursor; k < pageTextEntries.length; k++) {
        const cand = pageTextEntries[k].norm
        if (cand === visNorm || cand.startsWith(visNorm) || visNorm.startsWith(cand)) {
          matchedPos = k
          break
        }
      }
      if (matchedPos < 0) continue

      cursor = matchedPos + 1
      const entry = pageTextEntries[matchedPos]
      const ref = lineMap[String(entry.absIdx)]
      if (ref === undefined) continue

      // When a single secondary sentence was split across two consecutive primary lines
      // (e.g. eclipse L35/L37 "————多么，" / "安静。"), avoid repeating the same top line twice.
      if (typeof ref === "number") {
        if (ref === prevSingleRef) continue
        prevSingleRef = ref
      } else {
        prevSingleRef = null
      }

      let rawSub = ""
      if (typeof ref === "number") {
        rawSub = sceneData.t[ref]?.[col] ?? ""
      } else if (Array.isArray(ref)) {
        const parts = ref
          .map((uid) => sceneData.t[uid]?.[col] ?? "")
          .filter((s) => s.length > 0)
        rawSub = parts.join("@")
      }
      if (!rawSub) continue

      results[i] = formatSubtitleForVisibleProgress(rawSub, visNorm, entry.rawBody, subLang)
    }

    return results
  }
}

export const bilingualManager = new BilingualManager()
