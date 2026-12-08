/**
 * Offline Japanese Furigana (振り仮名) Segmenter.
 *
 * Adapted from Bilibili creator 空巢老郎's "Tsukiweb 月姬 · 日中双语 v4.0.0" patch.
 * Dynamically imported only when Japanese bilingual furigana is active.
 */

import { FURI_DICT_RAW, KANJI_TIERS } from "./furiganaDictData"

export type FuriganaSegment =
  | { kind: "text"; text: string }
  | { kind: "ruby"; base: string; reading: string }

export type FuriganaTier = 0 | 1 | 2 | 3 | 4 // 0=N5+, 1=N4+, 2=N3+, 3=N1+, 4=Rare only

const RE_KANJI = /[\u4E00-\u9FFF\u3400-\u4DBF\u3005\u3006\u3007]/
const isKanji = (c: string): boolean => RE_KANJI.test(c)
const kataToHira = (s: string): string =>
  s.replace(/[\u30A1-\u30F6]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60))

// Proper-noun & Tsukihime-lore overrides (longest match wins).
// Each value is pre-split into exact segments so kana particles (e.g. さつき / の)
// never receive redundant ruby annotations.
const FURI_OVERRIDES: Record<string, readonly FuriganaSegment[]> = {
  // Core overrides from 空巢老郎 v4.0.0
  遠野志貴: [{ kind: "ruby", base: "遠野志貴", reading: "とおのしき" }],
  遠野家: [{ kind: "ruby", base: "遠野家", reading: "とおのけ" }],
  遠野: [{ kind: "ruby", base: "遠野", reading: "とおの" }],
  志貴: [{ kind: "ruby", base: "志貴", reading: "しき" }],
  秋葉: [{ kind: "ruby", base: "秋葉", reading: "あきは" }],
  琥珀: [{ kind: "ruby", base: "琥珀", reading: "こはく" }],
  翡翠: [{ kind: "ruby", base: "翡翠", reading: "ひすい" }],
  弓塚さつき: [
    { kind: "ruby", base: "弓塚", reading: "ゆみづか" },
    { kind: "text", text: "さつき" },
  ],
  弓塚: [{ kind: "ruby", base: "弓塚", reading: "ゆみづか" }],
  蒼崎青子: [{ kind: "ruby", base: "蒼崎青子", reading: "あおざきあおこ" }],
  蒼崎: [{ kind: "ruby", base: "蒼崎", reading: "あおざき" }],
  青子: [{ kind: "ruby", base: "青子", reading: "あおこ" }],
  有間: [{ kind: "ruby", base: "有間", reading: "ありま" }],
  都古: [{ kind: "ruby", base: "都古", reading: "みやこ" }],
  槙久: [{ kind: "ruby", base: "槙久", reading: "まきひさ" }],
  啓子: [{ kind: "ruby", base: "啓子", reading: "けいこ" }],
  文臣: [{ kind: "ruby", base: "文臣", reading: "ふみおみ" }],
  乾有彦: [{ kind: "ruby", base: "乾有彦", reading: "いぬいありひこ" }],
  有彦: [{ kind: "ruby", base: "有彦", reading: "ありひこ" }],
  直死の魔眼: [
    { kind: "ruby", base: "直死", reading: "ちょくし" },
    { kind: "text", text: "の" },
    { kind: "ruby", base: "魔眼", reading: "まがん" },
  ],
  直死の眼: [
    { kind: "ruby", base: "直死", reading: "ちょくし" },
    { kind: "text", text: "の" },
    { kind: "ruby", base: "眼", reading: "め" },
  ],
  // Tsukihime core proper nouns & lore terms absent from IPADIC
  知得留: [{ kind: "ruby", base: "知得留", reading: "ちえる" }],
  七夜: [{ kind: "ruby", base: "七夜", reading: "ななや" }],
  羅亜: [{ kind: "ruby", base: "羅亜", reading: "ろあ" }],
  軋間: [{ kind: "ruby", base: "軋間", reading: "きしま" }],
  紅摩: [{ kind: "ruby", base: "紅摩", reading: "こうま" }],
  三咲: [{ kind: "ruby", base: "三咲", reading: "みさき" }],
  月姫: [{ kind: "ruby", base: "月姫", reading: "つきひめ" }],
  死徒: [{ kind: "ruby", base: "死徒", reading: "しと" }],
  真祖: [{ kind: "ruby", base: "真祖", reading: "しんそ" }],
  魔眼: [{ kind: "ruby", base: "魔眼", reading: "まがん" }],
  直死: [{ kind: "ruby", base: "直死", reading: "ちょくし" }],
  埋葬機関: [{ kind: "ruby", base: "埋葬機関", reading: "まいそうきかん" }],
  直行: [{ kind: "ruby", base: "直行", reading: "ちょっこう" }],
}

const OVERRIDE_KEYS = Object.keys(FURI_OVERRIDES).sort((a, b) => b.length - a.length)

let tierMap: Map<string, number> | null = null
function getTierMap(): Map<string, number> {
  if (!tierMap) {
    tierMap = new Map<string, number>()
    KANJI_TIERS.forEach((chars, t) => {
      for (const c of chars) tierMap!.set(c, t)
    })
  }
  return tierMap
}

function tierOf(c: string): number {
  const t = getTierMap().get(c)
  return t === undefined ? 4 : t
}

let furiMap: Map<string, string> | null = null
let furiMaxLen = 0

function getFuriMap(): Map<string, string> {
  if (!furiMap) {
    furiMap = new Map<string, string>()
    for (const line of FURI_DICT_RAW.split("\n")) {
      const idx = line.indexOf("\t")
      if (idx > 0) {
        const surface = line.slice(0, idx)
        const reading = line.slice(idx + 1)
        if (surface.length > furiMaxLen) furiMaxLen = surface.length
        furiMap.set(surface, reading)
      }
    }
  }
  return furiMap
}

function pushText(out: FuriganaSegment[], text: string): void {
  if (!text) return
  const last = out[out.length - 1]
  if (last && last.kind === "text") {
    last.text += text
  } else {
    out.push({ kind: "text", text })
  }
}

/**
 * Compute exact ruby parts for a single corpus token; returns null when uncertain
 * (multiple disjoint kanji blocks or non-aligning okurigana) so readings are never guessed.
 */
function rubyPartsFor(surface: string, reading: string): FuriganaSegment[] | null {
  if (!surface || !reading) return null
  const hira = kataToHira(reading)
  if (hira === surface) return null
  const chars = [...surface]
  if (!chars.some(isKanji)) return null

  const runs: Array<{ s: number; e: number; text: string }> = []
  let i = 0
  while (i < chars.length) {
    if (isKanji(chars[i])) {
      const s = i
      while (i < chars.length && isKanji(chars[i])) i++
      runs.push({ s, e: i, text: chars.slice(s, i).join("") })
    } else {
      i++
    }
  }
  if (runs.length !== 1) return null

  const run = runs[0]
  const pre = chars.slice(0, run.s).join("")
  const post = chars.slice(run.e).join("")
  if (!hira.startsWith(pre) || !hira.endsWith(post)) return null
  const rt = hira.slice(pre.length, hira.length - post.length)
  if (!rt) return null

  const parts: FuriganaSegment[] = []
  if (pre) parts.push({ kind: "text", text: pre })
  parts.push({ kind: "ruby", base: run.text, reading: rt })
  if (post) parts.push({ kind: "text", text: post })
  return parts
}

function tokenizeJa(seg: string): Array<{ surface: string; reading: string | null }> {
  const map = getFuriMap()
  const out: Array<{ surface: string; reading: string | null }> = []
  let i = 0
  while (i < seg.length) {
    let hit: { surface: string; reading: string } | null = null
    const max = Math.min(furiMaxLen, seg.length - i)
    for (let len = max; len >= 1; len--) {
      const s = seg.substring(i, i + len)
      const r = map.get(s)
      if (r !== undefined) {
        hit = { surface: s, reading: r }
        break
      }
    }
    if (hit) {
      out.push(hit)
      i += hit.surface.length
    } else {
      out.push({ surface: seg[i], reading: null })
      i++
    }
  }
  return out
}

function flushSegment(seg: string, minTier: FuriganaTier, out: FuriganaSegment[]): void {
  if (!seg) return
  for (const tok of tokenizeJa(seg)) {
    if (!tok.reading) {
      pushText(out, tok.surface)
      continue
    }
    const parts = rubyPartsFor(tok.surface, tok.reading)
    if (!parts) {
      pushText(out, tok.surface)
      continue
    }
    const kanjiChars = [...tok.surface].filter(isKanji)
    const maxTier = kanjiChars.reduce((m, c) => Math.max(m, tierOf(c)), 0)
    if (maxTier >= minTier) {
      for (const p of parts) {
        if (p.kind === "text") pushText(out, p.text)
        else out.push(p)
      }
    } else {
      pushText(out, tok.surface)
    }
  }
}

const MEMO_LIMIT = 512
const memoCache = new Map<string, FuriganaSegment[]>()

/**
 * Annotate a Japanese string into typed text/ruby segments with LRU memoization.
 */
export function segmentJapaneseFurigana(line: string, minTier: FuriganaTier = 0): FuriganaSegment[] {
  if (!line) return []
  const cacheKey = `${minTier}\0${line}`
  const cached = memoCache.get(cacheKey)
  if (cached) return cached

  const out: FuriganaSegment[] = []
  let buf = ""
  let i = 0
  while (i < line.length) {
    let hit: string | null = null
    for (const k of OVERRIDE_KEYS) {
      if (line.startsWith(k, i)) {
        hit = k
        break
      }
    }
    if (hit) {
      if (buf) {
        flushSegment(buf, minTier, out)
        buf = ""
      }
      for (const seg of FURI_OVERRIDES[hit]) {
        if (seg.kind === "text") pushText(out, seg.text)
        else out.push(seg)
      }
      i += hit.length
    } else {
      buf += line[i]
      i++
    }
  }
  if (buf) {
    flushSegment(buf, minTier, out)
  }

  memoCache.set(cacheKey, out)
  if (memoCache.size > MEMO_LIMIT) {
    const oldest = memoCache.keys().next().value
    if (oldest !== undefined) memoCache.delete(oldest)
  }
  return out
}
