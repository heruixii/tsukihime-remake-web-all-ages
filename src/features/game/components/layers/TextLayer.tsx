import { useEffect, useState, memo, Fragment, useRef, RefObject, useCallback, useSyncExternalStore, type CSSProperties } from "react"
import { MdVolumeUp } from "react-icons/md"
import moonIcon from '@assets/icons/icon_moon.svg'
import pageIcon from '@assets/icons/icon_bars.svg'
import { ScriptPlayer } from "engine/ScriptPlayer"
import { useObserved, useObserver } from "@tsukiweb/common/utils/Observer"
import { DivProps } from "@tsukiweb/common/types"
import { BBTypeWriter } from "@tsukiweb/common/utils/Bbcode"
import { preprocessText } from "@tsukiweb/common/utils/utils"
import { useAutoScroll, useEventState, useMousePointer } from "@tsukiweb/common/hooks"
import { AdvTextFrame, EndLineIndicator, FfwIndicator } from "@tsukiweb/common/ui-core"
import { settings } from "engine/settings";
import { voiceManager } from "engine/voice";
import { bilingualManager } from "remake/bilingualStore";
import BilingualText from "remake/BilingualText";
import { registerNextScenePrefetchHook } from "engine/script-loader";

const LEADING_BBCODE_RE = /^(?:\[[a-zA-Z]+(?:=[^\]]+)?\])+/

function hasNarrationIndent(primaryLine: string, subText: string, isEn: boolean): boolean {
  if (isEn) return false
  const strippedPrimary = primaryLine.replace(LEADING_BBCODE_RE, "")
  return strippedPrimary.startsWith("\u3000") && !/^[\s\u3000「『“"（(]/.test(subText)
}

function sizeToScale(size: string): number {
  const n = parseFloat(size)
  return Number.isFinite(n) && n > 0 ? n / 100 : 0.72
}

type Glyph = "line"|"page"
const icons: Record<Glyph, string> = {
  "line": moonIcon,
  "page": pageIcon
}

type MidQuoteFlow = {
  pageIndex: number
  startLine: number
  endLine: number
  skipsRemaining: number
}

const MID_QUOTE_BREATH_MS = 160

function countChar(s: string, ch: string): number {
  let n = 0
  for (let i = 0; i < s.length; i++) {
    if (s[i] === ch) n++
  }
  return n
}

/**
 * Compute how many mid-quote `@` click-pauses lie strictly BEFORE the closing quote mark
 * of the currently spoken voiced dialogue, stopping immediately before any stage command
 * (`ld`/`quake`/`wave`/`bg`/`br`/etc.) or unrelated quote so dramatic beats are never skipped.
 */
function computeMidQuoteFlow(script: ScriptPlayer, rawChunk: string): MidQuoteFlow | null {
  const isEn = (settings.language || "").toLowerCase().startsWith("en")
  if (!chunkStartsQuote(rawChunk, isEn)) return null
  const block = script.currentBlock
  if (!block) return null
  const pageLines = block.pages[block.pageIndex]
  const lineIdx = block.lineIndex
  if (!pageLines || lineIdx < 0 || lineIdx >= pageLines.length) return null
  const scriptLine = pageLines[lineIdx]
  if (!scriptLine || !scriptLine.startsWith("`")) return null

  const body = scriptLine.substring(1).replace(/!\w\d*/g, "")
  const cleanChunk = rawChunk.replace(/^[\u2002 ]+/, "").trim()
  const pos = cleanChunk ? body.indexOf(cleanChunk) : -1
  const tail = pos >= 0 ? body.substring(pos) : body

  const trimmedTail = tail.replace(/^[\s\u2002\u3000]+/, "")
  let openIdx = -1
  let openChar = ""
  let closeChar = ""
  if (tail.includes("「")) {
    openIdx = tail.indexOf("「")
    openChar = "「"
    closeChar = "」"
  } else if (trimmedTail.startsWith("『")) {
    openIdx = tail.indexOf("『")
    openChar = "『"
    closeChar = "』"
  } else if (trimmedTail.startsWith("“")) {
    openIdx = tail.indexOf("“")
    openChar = "“"
    closeChar = "”"
  } else if (isEn && trimmedTail.startsWith('"')) {
    openIdx = tail.indexOf('"')
    openChar = '"'
    closeChar = '"'
  }
  if (openIdx < 0 || !closeChar) return null

  // Case 1: Closing quote is on the same script line (covers ~90% of mid-quote `@` lines)
  const sameLineClose = tail.indexOf(closeChar, openIdx + 1)
  if (sameLineClose >= 0) {
    const skips = countChar(tail.slice(openIdx + 1, sameLineClose), "@")
    if (skips <= 0) return null
    return {
      pageIndex: block.pageIndex,
      startLine: lineIdx,
      endLine: lineIdx,
      skipsRemaining: skips,
    }
  }

  // Case 2: Multi-line quote spanning consecutive pure text (`...`) lines with ZERO intervening commands
  const firstTail = tail.slice(openIdx + 1)
  let totalAt = countChar(firstTail, "@")
  let endLine = lineIdx
  let foundClose = false
  const maxLine = Math.min(pageLines.length, lineIdx + 5)
  for (let j = lineIdx + 1; j < maxLine; j++) {
    const nxt = pageLines[j]
    if (!nxt || !nxt.startsWith("`")) {
      // Stop right before any stage command (ld/quake/wave/bg/br/etc.)
      break
    }
    const nxtBody = nxt.substring(1).replace(/!\w\d*/g, "")
    const nxtTrimmed = nxtBody.replace(/^[\s\u2002\u3000]+/, "")
    if (openChar === "「") {
      if (nxtTrimmed.startsWith("“")) break
      if (nxtTrimmed.startsWith("「")) {
        const cIdx = nxtBody.indexOf("」")
        if (cIdx >= 0) {
          totalAt += countChar(nxtBody.slice(0, cIdx), "@")
          endLine = j
          foundClose = true
        }
        break
      }
    } else if (
      nxtTrimmed.startsWith("「") ||
      nxtTrimmed.startsWith("『") ||
      nxtTrimmed.startsWith("“") ||
      (isEn && nxtTrimmed.startsWith('"'))
    ) {
      break
    }
    const cIdx = nxtBody.indexOf(closeChar)
    if (cIdx >= 0) {
      totalAt += countChar(nxtBody.slice(0, cIdx), "@")
      endLine = j
      foundClose = true
      break
    }
    totalAt += countChar(nxtBody, "@")
    endLine = j
  }

  if (foundClose && totalAt > 0) {
    return {
      pageIndex: block.pageIndex,
      startLine: lineIdx,
      endLine,
      skipsRemaining: totalAt,
    }
  }

  // Fallback if an intervening stage command prevented reaching closeChar:
  // still smooth internal `@` pauses strictly inside `firstTail` (never skip the trailing `@` before a command!).
  const safeSameLineAt = countChar(firstTail.replace(/@+\s*$/, ""), "@")
  if (safeSameLineAt > 0) {
    return {
      pageIndex: block.pageIndex,
      startLine: lineIdx,
      endLine: lineIdx,
      skipsRemaining: safeSameLineAt,
    }
  }
  return null
}

function onGlyph(setGlyph: (glyph: Glyph|null)=>void,
                 midQuoteFlowRef: RefObject<MidQuoteFlow | null>,
                 midQuoteTimerRef: RefObject<ReturnType<typeof setTimeout> | null>,
                 _a: string, cmd: string, script: ScriptPlayer,
                onFinish: VoidFunction) {
  if (cmd === "@" && midQuoteFlowRef.current) {
    const flow = midQuoteFlowRef.current
    const curLine = script.currentBlock?.lineIndex ?? -1
    const stillValid =
      !script.fastForwarding &&
      voiceManager.continuousVoicedQuote &&
      voiceManager.effectiveVolume > 0 &&
      script.currentPage === flow.pageIndex &&
      curLine >= flow.startLine &&
      curLine <= flow.endLine &&
      flow.skipsRemaining > 0

    if (stillValid) {
      flow.skipsRemaining--
      if (flow.skipsRemaining <= 0) {
        midQuoteFlowRef.current = null
      }
      let done = false
      const finish = () => {
        if (done) return
        done = true
        if (midQuoteTimerRef.current !== null) {
          clearTimeout(midQuoteTimerRef.current)
          midQuoteTimerRef.current = null
        }
        onFinish()
      }
      if (midQuoteTimerRef.current !== null) {
        clearTimeout(midQuoteTimerRef.current)
      }
      midQuoteTimerRef.current = setTimeout(finish, MID_QUOTE_BREATH_MS)
      return { next: finish }
    }
    midQuoteFlowRef.current = null
  } else if (cmd === "\\") {
    midQuoteFlowRef.current = null
  }

  let glyph: Glyph, delay: number
  switch (cmd) {
    case '@' : glyph = "line"; delay = settings.autoClickDelay; break
    case '\\': glyph = "page"; delay = settings.nextPageDelay; break
    default : throw Error(`Unexpected glyph command ${cmd}.`)
  }
  setGlyph(glyph)
  const next = ()=> {
    setGlyph(null)
    onFinish()
  }
  return {
    next: next,
    autoPlayDelay: delay,
    autoPlayWait: () => voiceManager.waitForEnd(),
  }
}

function chunkStartsQuote(rawChunk: string, isEn: boolean): boolean {
  const cleaned = rawChunk.replace(/\[[^\]]*\]/g, "").replace(/^[\s\u2002\u3000]+/, "")
  if (isEn) {
    return cleaned.startsWith('"') || cleaned.startsWith("“") || cleaned.includes("「")
  }
  return cleaned.includes("「") || cleaned.startsWith("『") || cleaned.startsWith("“")
}

/**
 * BlockPlayer splits text lines at every inline `@` click pause and `!w` wait command,
 * so `onText` often only receives a 1-4 char opening fragment (e.g. "「太好了。").
 * Reconstruct the full spoken quote from the current script page line(s) so voice
 * prefix matching always sees the complete sentence across ZH / ZH-TW / JP / EN.
 */
function reconstructFullQuote(script: ScriptPlayer, rawChunk: string): string | null {
  const isEn = (settings.language || "").toLowerCase().startsWith("en")
  if (!chunkStartsQuote(rawChunk, isEn)) return rawChunk
  const block = script.currentBlock
  if (!block) return rawChunk
  const pageLines = block.pages[block.pageIndex]
  const lineIdx = block.lineIndex
  if (!pageLines || lineIdx < 0 || lineIdx >= pageLines.length) return rawChunk
  const scriptLine = pageLines[lineIdx]
  if (!scriptLine || !scriptLine.startsWith("`")) return rawChunk

  const body = scriptLine.substring(1).replace(/!\w\d*/g, "")
  const cleanChunk = rawChunk.replace(/^[\u2002 ]+/, "").trim()
  const pos = cleanChunk ? body.indexOf(cleanChunk) : -1
  // Skip mid-sentence embedded 『...』 / “...” chunks after `@` inside an already-open 「...」 speech
  // (e.g. s081/s087 `「怪物就是怪物。@『目视万物的死』...」`) so they never interrupt the active voice!
  if (!isEn && pos > 0 && !cleanChunk.includes("「") && (cleanChunk.startsWith("『") || cleanChunk.startsWith("“"))) {
    const before = body.slice(0, pos)
    if (before.lastIndexOf("「") > before.lastIndexOf("」")) {
      return null
    }
  }
  let tail = pos >= 0 ? body.substring(pos) : body

  const trimmedTail = tail.replace(/^[\s\u2002\u3000]+/, "")
  let openIdx = -1
  let openChar = ""
  let closeChar = ""
  if (tail.includes("「")) {
    openIdx = tail.indexOf("「")
    openChar = "「"
    closeChar = "」"
  } else if (trimmedTail.startsWith("『")) {
    openIdx = tail.indexOf("『")
    openChar = "『"
    closeChar = "』"
  } else if (trimmedTail.startsWith("“")) {
    openIdx = tail.indexOf("“")
    openChar = "“"
    closeChar = "”"
  } else if (isEn && trimmedTail.startsWith('"')) {
    openIdx = tail.indexOf('"')
    openChar = '"'
    closeChar = '"'
  }

  const hasClose = (s: string) => closeChar !== "" && s.indexOf(closeChar, openIdx + 1) >= 0
  if (closeChar && openIdx >= 0 && !hasClose(tail)) {
    const maxLen = isEn ? 120 : 80
    for (let j = lineIdx + 1; j < pageLines.length && !hasClose(tail) && tail.length < maxLen; j++) {
      const nxt = pageLines[j]
      if (!nxt || !nxt.startsWith("`")) continue
      const nxtBody = nxt.substring(1).replace(/!\w\d*/g, "")
      const nxtTrimmed = nxtBody.replace(/^[\s\u2002\u3000]+/, "")
      if (openChar === "「") {
        // Inside an unclosed 「...」 speech, allow inner 『...』 phrases (e.g. s267 p24)
        // and allow wrapped continuation lines that repeat 「 and close with 」 (e.g. s187 p15).
        if (nxtTrimmed.startsWith("“")) break
        if (nxtTrimmed.startsWith("「")) {
          if (nxtBody.includes("」")) {
            tail += nxtBody
          }
          break
        }
      } else {
        if (
          nxtTrimmed.startsWith("「") ||
          nxtTrimmed.startsWith("『") ||
          nxtTrimmed.startsWith("“") ||
          (isEn && nxtTrimmed.startsWith('"'))
        ) {
          break
        }
      }
      tail += (isEn ? " " : "") + nxtBody
    }
  }
  return tail
}

function reconstructVoiceLine(
  script: ScriptPlayer,
  rawChunk: string,
  lastOsieteLineKeyRef: RefObject<string>,
): string | null {
  const isEn = (settings.language || "").toLowerCase().startsWith("en")
  if (!voiceManager.isUnquotedScene(script.currentLabel)) {
    return reconstructFullQuote(script, rawChunk)
  }

  const block = script.currentBlock
  if (!block) return reconstructFullQuote(script, rawChunk)
  const pageLines = block.pages[block.pageIndex]
  const lineIdx = block.lineIndex
  if (!pageLines || lineIdx < 0 || lineIdx >= pageLines.length) {
    return reconstructFullQuote(script, rawChunk)
  }
  const scriptLine = pageLines[lineIdx]
  if (!scriptLine || !scriptLine.startsWith("`")) {
    return reconstructFullQuote(script, rawChunk)
  }

  const lineKey = `${script.uid}:${block.pageIndex}:${lineIdx}`
  if (lastOsieteLineKeyRef.current === lineKey) {
    // Skip continuation chunks after an inline `@` / `!w` on the same Osiete line
    return null
  }
  lastOsieteLineKeyRef.current = lineKey

  if (chunkStartsQuote(rawChunk, isEn)) {
    return reconstructFullQuote(script, rawChunk)
  }
  return scriptLine.substring(1).replace(/!\w\d*/g, "")
}

function onText(skip: VoidFunction,
                onFinishRef: RefObject<VoidFunction | undefined>,
                lastOsieteLineKeyRef: RefObject<string>,
                midQuoteFlowRef: RefObject<MidQuoteFlow | null>,
                text: string, _cmd: string, script: ScriptPlayer,
                onFinish: VoidFunction) {
  if (_cmd == "br" || text == '\n') { // line breaks are displayed instantly
    script.text += '\n'
    return
  }
  const rawLine = text
  const voiceLine = reconstructVoiceLine(script, rawLine, lastOsieteLineKeyRef)
  text = preprocessText(script.textPrefix + text)
  script.text += text
  if (voiceLine !== null) {
    const startedVoice = voiceManager.playForLine(script.currentLabel, script.currentPage, voiceLine, script.fastForwarding)
    if (startedVoice && voiceManager.continuousVoicedQuote && !script.fastForwarding) {
      midQuoteFlowRef.current = computeMidQuoteFlow(script, rawLine)
    }
  }
  onFinishRef.current = onFinish
  return { next: ()=> {
    skip()
  }}
}

function onTextColor(color: string, _c: string, script: ScriptPlayer) {
  script.textPrefix = `[color=${color}]`
}

function onTextBox(textbox: string, _cmd: string, script: ScriptPlayer) {
  script.textBox = textbox as 'adv' | 'nvl'
}

const VoiceReplayButton = memo(({ visible }: { visible: boolean }) => {
  const voiceState = useSyncExternalStore(voiceManager.subscribe, voiceManager.getSnapshot)
  if (!visible || !voiceState.hasLastVoice) return null
  const lang = (settings.language || "").toLowerCase()
  const label = lang.startsWith("zh-tw")
    ? "重播目前語音"
    : lang.startsWith("zh")
      ? "重播当前语音"
      : (lang === "jp" || lang.startsWith("ja"))
        ? "現在の音声を再生"
        : "Replay Voice"
  return (
    <button
      type="button"
      className={`voice-replay-btn${voiceState.isPlaying ? " playing" : ""}`}
      aria-label={label}
      title={label}
      onPointerDown={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation()
        e.currentTarget.blur()
        voiceManager.replay()
      }}
    >
      <MdVolumeUp aria-hidden />
    </button>
  )
})

type Props = DivProps & {
  script: ScriptPlayer
  display: boolean
  isTopLayer: boolean
  charDelay?: number
  textbox?: "nvl"|"adv"
}

const TextLayer = ({ script, display, isTopLayer,
                     charDelay = settings.textSpeed, ...props }: Props) => {

  const [lines, setLines] = useState<string[]>([])
  const [pageKey, setPageKey] = useState<string>(() => `${script.uid}-${script.currentPage}`)
  const [glyph, setGlyph] = useState<Glyph|null>(null)
  const [textBox] = useObserved(script, 'textBox')
  const [immediate, setImmediate] = useState<boolean>(false)
  const [isFfw] = useEventState(script, "ffwStart", "ffwStop")
  const bilingualState = useSyncExternalStore(bilingualManager.subscribe, bilingualManager.getSnapshot)
  const effectiveSubLang = bilingualManager.getEffectiveSubtitleLang(settings.language)
  const onFinishRef = useRef<VoidFunction>(undefined)
  const lastOsieteLineKeyRef = useRef<string>("")
  const midQuoteFlowRef = useRef<MidQuoteFlow | null>(null)
  const midQuoteTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const textContainerRef = useAutoScroll()
  const mouseCursorVisible = useMousePointer()

  const skip = useCallback(() => setImmediate(true), [])
  const onTypeWriterFinish = useCallback(() => {
    setImmediate(false)
    const cb = onFinishRef.current
    onFinishRef.current = undefined
    cb?.()
  }, [])

  useEffect(() => {
    const unregisterPrefetch = registerNextScenePrefetchHook((nextId) => {
      void voiceManager.preloadScene(nextId)
      void bilingualManager.preloadScene(nextId)
    })
    const onBeforeBlock = (label: string) => {
      void voiceManager.preloadScene(label)
      void bilingualManager.preloadScene(label)
    }
    const clearMidQuoteFlow = () => {
      midQuoteFlowRef.current = null
      if (midQuoteTimerRef.current !== null) {
        clearTimeout(midQuoteTimerRef.current)
        midQuoteTimerRef.current = null
      }
    }
    const onPageStart = (page: number, _pages: string[][], label: string) => {
      setGlyph(null)
      setLines([])
      setPageKey(`${script.uid}-${page}`)
      lastOsieteLineKeyRef.current = ""
      clearMidQuoteFlow()
      voiceManager.onPageStart(label, page)
      void bilingualManager.preloadScene(label)
    }
    const onFfwStart = () => {
      clearMidQuoteFlow()
      voiceManager.stop()
    }
    script.addEventListener('beforeBlock', onBeforeBlock)
    script.addEventListener('pageStart', onPageStart)
    script.addEventListener('ffwStart', onFfwStart)
    return () => {
      unregisterPrefetch()
      script.removeEventListener('beforeBlock', onBeforeBlock)
      script.removeEventListener('pageStart', onPageStart)
      script.removeEventListener('ffwStart', onFfwStart)
      clearMidQuoteFlow()
      voiceManager.stop()
    }
  }, [script])

  // Immediately load current scene's alignment table & furigana if user enables bilingual mid-scene
  useEffect(() => {
    if (effectiveSubLang) {
      if (script.currentLabel) {
        void bilingualManager.preloadScene(script.currentLabel)
      }
      if (effectiveSubLang === "jp" && bilingualState.furiganaMode !== "off") {
        void bilingualManager.ensureFuriganaLoaded()
      }
    }
  }, [effectiveSubLang, bilingualState.furiganaMode, script.currentLabel])

  // Alt+B instant bilingual toggle (honoring 空巢老郎's shortcut)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey) return
      if (e.key !== "b" && e.key !== "B") return
      const target = e.target as HTMLElement | null
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) {
        return
      }
      e.preventDefault()
      e.stopPropagation()
      const next = bilingualManager.toggleQuick(settings.language)
      if (next !== "off" && script.currentLabel) {
        void bilingualManager.preloadScene(script.currentLabel)
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [script])

  useEffect(()=> {
    const _onGlyph = onGlyph.bind(null, setGlyph, midQuoteFlowRef, midQuoteTimerRef)
    const _onText = (text: string, cmd: string, s: ScriptPlayer, onFinish: VoidFunction) => {
      return onText(skip, onFinishRef, lastOsieteLineKeyRef, midQuoteFlowRef, text, cmd, s, onFinish)
    }
    script.setCommands({
      '`' : _onText, '@' : _onGlyph,
      'br': _onText, '\\': _onGlyph,
      'textcolor': onTextColor,
      'textbox': onTextBox,
    })
  }, [script, skip])

  useObserver(text => {
    const trimmed = text.trimEnd()
    setLines(trimmed ? trimmed.split('\n') : [])
  }, script, 'text')

  const {className, style: propStyle, ...remaining_props} = props
  const subtitles = effectiveSubLang
    ? bilingualManager.resolvePageSubtitles(
        script.currentLabel,
        script.currentBlock?.pages,
        script.currentPage,
        lines,
        settings.language,
      )
    : null
  // Reference dataVersion so eslint/compiler keeps reactive dependency explicit
  void bilingualState.dataVersion

  const hasFurigana = effectiveSubLang === "jp" && bilingualState.furiganaMode !== "off"
  const classList = ['layer']
  if (!display || (lines.length == 0 && !glyph))
    classList.push('hide')
  if (!mouseCursorVisible)
    classList.push('hide-mouse-pointer')
  if (textBox === "adv")
    classList.push('adv')
  if (effectiveSubLang)
    classList.push('bilingual')
  if (hasFurigana)
    classList.push('has-furigana')
  if (className)
    classList.push(className)

  const layerStyle: CSSProperties | undefined = effectiveSubLang
    ? ({
        ...propStyle,
        "--bilingual-size": bilingualState.fontSize,
        "--bilingual-scale": sizeToScale(bilingualState.fontSize),
        "--bilingual-color": bilingualState.color,
      } as CSSProperties)
    : propStyle

  const glyphNode = glyph && <EndLineIndicator icon={icons[glyph]} glyph={glyph} hide={!isTopLayer} />
  const subHtmlLang = effectiveSubLang === "jp" ? "ja" : effectiveSubLang ?? undefined

  return (
    <div className={classList.join(' ')} style={layerStyle} {...remaining_props} id="layer-text" aria-hidden={!display}>
      {textBox === "adv" &&
        <AdvTextFrame />
      }
      <div className="text-container" ref={textContainerRef}>
        {effectiveSubLang ? (
          lines.map((line, i) => {
            const isLast = i == lines.length - 1
            if (!line) {
              return isLast && glyphNode ? (
                <Fragment key={`${pageKey}-b-${i}`}>{glyphNode}</Fragment>
              ) : (
                <div key={`${pageKey}-b-${i}`} className="bilingual-blank" aria-hidden="true" />
              )
            }
            const rawSub = subtitles?.[i] ?? null
            const indentTop = rawSub ? hasNarrationIndent(line, rawSub, effectiveSubLang === "en") : false
            const activeDelay = isLast && !immediate && !glyph ? charDelay : 0
            return (
              <div className="bilingual-entry" key={`${pageKey}-b-${i}`}>
                {rawSub && (
                  <div className={`bilingual-top${indentTop ? " indented" : ""}`} lang={subHtmlLang}>
                    <BilingualText
                      text={rawSub}
                      subLang={effectiveSubLang}
                      furiganaMode={bilingualState.furiganaMode}
                      furiganaReady={bilingualState.furiganaReady}
                    />
                  </div>
                )}
                <div className="bilingual-main">
                  <BBTypeWriter
                    charDelay={activeDelay}
                    paused={!display}
                    text={line}
                    onFinish={isLast && !glyph ? onTypeWriterFinish : undefined}
                    rootSuffix={isLast ? glyphNode : undefined}
                  />
                </div>
              </div>
            )
          })
        ) : (
          lines.map((line, i) => {
            const isLast = i == lines.length - 1
            const activeDelay = isLast && !immediate && !glyph ? charDelay : 0
            return (
              <Fragment key={`${pageKey}-${i}`}>
                {line ?
                  <BBTypeWriter
                    charDelay={activeDelay}
                    paused={!display}
                    text={line}
                    onFinish={isLast && !glyph ? onTypeWriterFinish : undefined}
                    rootSuffix={isLast ? glyphNode : undefined}/>
                : isLast && glyphNode
                }
                {!isLast && <br/>}
              </Fragment>
            )
          })
        )}
        {lines.length == 0 && glyphNode}
      </div>

      <VoiceReplayButton visible={display && isTopLayer && !isFfw} />

      {isFfw && <FfwIndicator />}
    </div>
  )
}

export default memo(TextLayer)
