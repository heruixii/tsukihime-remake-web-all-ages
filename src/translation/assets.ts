import { splitFirst } from "@tsukiweb/common/utils/utils"
import { RouteDayName, RouteName } from "../app/utils/types"
import { settings } from "../engine/settings"
import {TrackSourceId, strings} from "./lang"
import { ResolutionId, TextImage } from "@tsukiweb/common/translation/lang"
import { closeBB } from "@tsukiweb/common/utils/Bbcode"
import { AssetsCache } from "@tsukiweb/common/utils/AssetsCache"
import { assetPath, imageFormat } from "@tsukiweb/common/utils/images"
import { APP_VERSION } from "../app/utils/constants"
import { getMediaBase, mediaUrl } from "../remake/mediaBase"
import { resolveRemakeTrackSlug } from "../remake/remakeBgm"
import { resolveRemakeImageUrl } from "../remake/remakeStore"
import { isBlockedHImage, resolveSafeBgFallback } from "../engine/allAges"

//##############################################################################
//#                                  PRIVATE                                   #
//##############################################################################

//______________________________private functions_______________________________
//------------------------------------------------------------------------------

function textImageToStr(textImg: TextImage): string {
  const {center, top, bottom, bg="#000000"} = textImg
  let [text, vAlign] = center ? [center, 'c'] :
                       top    ? [top   , 't'] :
                       bottom ? [bottom, 'b'] :
                       [null, '']
  if (text) {
    if (Array.isArray(text))
      text = text.map(closeBB).join('\n')
    text = `$${vAlign}\`${text}\``
  }
  return `${bg}${text??""}`
}

//##############################################################################
//#                                   PUBLIC                                   #
//##############################################################################

//_______________________________public functions_______________________________
//------------------------------------------------------------------------------

export function scenesDir() {
  return assetPath(`${strings['scripts-dir']}`)
}

export function spriteSheetImgPath(file: string) {
	return `/res/flowchart-spritesheets/${file}.webp?v=${APP_VERSION}`
}

function isAppleWebKit(): boolean {
  if (typeof navigator === "undefined") return false
  const vendor = navigator.vendor || ""
  const ua = navigator.userAgent || ""
  const isAppleVendor = vendor.startsWith("Apple")
  const isSafariUA = /Safari/i.test(ua) && !/Chrome|Chromium|CriOS|FxiOS|Edg|OPR|Android/i.test(ua)
  const isIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  return isAppleVendor || isSafariUA || isIOS
}

const CDN_AUDIO_EXT = isAppleWebKit() ? 'm4a' : 'webm'

function audioPath(formats: string|string[], trackName: string) {
  const format = typeof formats == 'string' ? formats : formats[0]
  return assetPath(`${format.replace('%', trackName)}.${CDN_AUDIO_EXT}`)
}

export function audioRemakeSlugPath(slug: string) {
  if (getMediaBase()) {
    return mediaUrl(`/static/jp/bgm_remake/${slug}.${CDN_AUDIO_EXT}`)
  }
  return assetPath(`./jp/bgm_remake/${slug}.${CDN_AUDIO_EXT}`)
}

export function audioTrackPath(track: string,
                               source: TrackSourceId = settings.trackSource,
                               sceneLabel?: string | null) {
  const padded = String(parseInt(track, 10) || 1).padStart(2, '0')
  if (getMediaBase()) {
    switch (source) {
      case 'original':
        return mediaUrl(`/static/jp/bgm_original/track${padded}.${CDN_AUDIO_EXT}?v=v19b`)
      case 'everafter':
        return mediaUrl(`/static/jp/bgm_everafter/track${padded}.${CDN_AUDIO_EXT}?v=v19b`)
      case 'remake': {
        const slug = resolveRemakeTrackSlug(padded, sceneLabel)
        return mediaUrl(`/static/jp/bgm_remake/${slug}.${CDN_AUDIO_EXT}`)
      }
      case 'tsukibako':
      default:
        return mediaUrl(`/static/jp/bgm/track${padded}.${CDN_AUDIO_EXT}?v=v19b`)
    }
  }
  if (source === 'remake') {
    const slug = resolveRemakeTrackSlug(padded, sceneLabel)
    return assetPath(`./jp/bgm_remake/${slug}.${CDN_AUDIO_EXT}`)
  }
  return audioPath(strings.audio["tracks"][source] ?? strings.audio["tracks"]["tsukibako"], padded)
}

export function audioSePath(se: string, pd: boolean = false) {
  if (getMediaBase()) {
    const normSe = se.replace(/^se(\d+(?:_\d+)?)$/, 'se_$1')
    return mediaUrl(`/static/jp/wave/${normSe}.${CDN_AUDIO_EXT}`)
  }
  const parent_dir = pd ? strings.audio["waves-pd"]
                        : strings.audio["waves"]
  return audioPath(parent_dir, se)
}

/**
 * Get the image source from the translation file.
 * @param img id of the image to get its source
 * @param res desired resolution.
 * @returns the requested image's url
 */
export function imageSrc(img: string, res: ResolutionId = "src") {
  if (img.startsWith('"') && img.endsWith('"'))
    img = img.substring(1, img.length-1)

  if (isBlockedHImage(img)) {
    const safeBg = resolveSafeBgFallback(img)
    if (safeBg.startsWith("#"))
      return safeBg
    img = safeBg
  }

  const [dir, name] = splitFirst(img, '/')
  const root = strings.images[res]
  let srcTemplate: string

  if (Object.hasOwn(root, img)) {
    srcTemplate = root[img as keyof typeof root]
  } else {
    if (!name)
      throw Error(`Unimplemented image format ${img}`)
    if (Object.hasOwn(root, dir)) {
      const parent = root[dir as keyof typeof root] as any as Record<string, string>
      srcTemplate = Object.hasOwn(parent, name) ? parent[name as keyof typeof parent] : parent[""]
    } else {
      srcTemplate = root[""]
    }
  }

  if (srcTemplate.startsWith('#'))
    return srcTemplate

  const replaced = srcTemplate
    .replace('%0', img)
    .replace('%1', dir)
    .replace('%2', name || "")
  const format = getMediaBase() ? 'webp' : imageFormat
  const originalUrl = mediaUrl(assetPath(`${replaced}.${format}`))
  return resolveRemakeImageUrl(img, originalUrl, res).url
}

/**
 * Get the formatted string that replaces the image.
 * @param img image id to convert
 * @returns the formatted string that replaces the image
 */
export function wordImage(img: string) : string {
  if (img.startsWith("word/"))
    img = img.substring("word/".length)
  const textImage = strings.images.words[img]
  if (!textImage) {
    throw Error(`unknown word-image ${img}`)
  }
  return textImage
}

/**
 * Get the list of formatted strings and delays for the credits.
 * @returns the list of formatted strings and delays
 */
export function credits() : [string, number][] {
  return strings.credits.map(
    ({delay=5600, ...textImage})=> [textImageToStr(textImage), delay]
  )
}

/**
 * Get the phase title and subtitle texts.
 * @param route current route
 * @param routeDay section of the route
 * @param day day number, or special section
 * @returns an array of two elements where the first element is the text
 *          for the title, and the second element is the text for the subtitle
 */
export function phaseTexts(route: RouteName, routeDay: RouteDayName, day: number|RouteDayName<"others">): [string, string] {
  const titleString = strings.scenario.routes[route]?.[routeDay] ?? ""
  let dayString = ""

  if (typeof day === "number" && day >= 1)
    dayString = strings.scenario.days[day - 1] ?? ""
  else if (typeof day === "string" && day in strings.scenario.routes['others'])
    dayString = strings.scenario.routes['others'][day]

  return [titleString, dayString]
}

export const assets = new AssetsCache<{
  'audio': AudioBuffer|undefined
  'graph': string
}>()