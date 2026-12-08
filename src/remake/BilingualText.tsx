import { Fragment, memo, type ReactNode } from "react"
import { bilingualManager, type ActiveBilingualLang, type FuriganaMode } from "./bilingualStore"

const DASH_SPLIT_RE = /([-―─—]{2,})/

function renderTextWithDashes(text: string, keyPrefix: string): ReactNode {
  if (!DASH_SPLIT_RE.test(text)) return text
  return text.split(DASH_SPLIT_RE).map((part, idx) =>
    idx % 2 === 1 ? (
      <span key={`${keyPrefix}-d${idx}`} className="dash">
        {"\u2013".repeat(part.length)}
      </span>
    ) : (
      part
    ),
  )
}

type Props = {
  text: string
  subLang: ActiveBilingualLang
  furiganaMode: FuriganaMode
  furiganaReady: boolean
}

/**
 * Pure React renderer for stacked bilingual text (including optional Japanese `<ruby>` furigana
 * and continuous em-dashes). Never touches BBCode parsing or mutates engine script state.
 */
const BilingualText = memo(({ text, subLang, furiganaMode, furiganaReady }: Props) => {
  if (!text) return null

  if (subLang === "jp" && furiganaMode !== "off" && furiganaReady) {
    const segments = bilingualManager.segmentFurigana(text)
    if (segments && segments.length > 0) {
      return (
        <>
          {segments.map((seg, idx) =>
            seg.kind === "ruby" ? (
              <ruby key={idx}>
                {seg.base}
                <rp>(</rp>
                <rt>{seg.reading}</rt>
                <rp>)</rp>
              </ruby>
            ) : (
              <Fragment key={idx}>{renderTextWithDashes(seg.text, `t${idx}`)}</Fragment>
            ),
          )}
        </>
      )
    }
  }

  return <>{renderTextWithDashes(text, "p")}</>
})

export default BilingualText
