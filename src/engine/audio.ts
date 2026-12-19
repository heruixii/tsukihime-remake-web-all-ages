import { assets, audioRemakeSlugPath, audioSePath, audioTrackPath } from "../translation/assets"
import { getMediaBase, isLocalMediaBase } from "../remake/mediaBase"
import { fetchResponseWithTimeout, reportMediaCdnFailure, reportMediaCdnSuccess } from "../remake/mediaHealth"
import { resolveRemakeTrackSlug } from "../remake/remakeBgm"
import { settings } from "./settings"
import { TrackSourceId } from "../translation/lang"
import { observe } from "@tsukiweb/common/utils/Observer"
import { asyncDelay } from "@tsukiweb/common/utils/timer"
import { splitFirst } from "@tsukiweb/common/utils/utils"
import { createCommands } from "@tsukiweb/common/audio/utils"
import { GameAudioManager } from "@tsukiweb/common/audio/AudioManager"
import { ScriptPlayer } from "engine/ScriptPlayer"
import { waitLanguageLoad } from "translation/lang"
import { displayMode, SCREEN } from "app/utils/display"

let activeSceneLabel: string | null = null
let activeLogicalTrack: string | null = null

const RESOLVED_TRACK_RE = /^\*(\d+)@([a-z]+)(?::([a-z0-9_]+))?$/i
const RAW_TRACK_RE = /^\*(\d+)$/

function stripQuotes(id: string): string {
  return id.startsWith('"') && id.endsWith('"') ? id.substring(1, id.length - 1) : id
}

function getEffectiveSceneLabel(): string | null {
  if (!audio.inGame) return null
  const liveLabel = (window as unknown as { script?: ScriptPlayer }).script?.currentLabel
  return liveLabel ?? activeSceneLabel
}

export function setAudioSceneLabel(label: string | null): void {
  activeSceneLabel = label
}

function resolveTrackKey(logicalId: string, sceneLabel: string | null): string {
  const clean = stripQuotes(logicalId)
  const resolvedMatch = clean.match(RESOLVED_TRACK_RE)
  const rawMatch = clean.match(RAW_TRACK_RE)
  const numStr = resolvedMatch?.[1] ?? rawMatch?.[1]
  if (!numStr) return clean
  const padded = String(parseInt(numStr, 10) || 1).padStart(2, '0')
  const source = settings.trackSource
  if (source === 'remake') {
    const slug = resolveRemakeTrackSlug(padded, sceneLabel)
    return `*${padded}@remake:${slug}`
  }
  return `*${padded}@${source}`
}

function resolveTrackKeyToUrl(id: string): string {
  const clean = stripQuotes(id)
  const resolvedMatch = clean.match(RESOLVED_TRACK_RE)
  if (resolvedMatch) {
    const padded = String(parseInt(resolvedMatch[1], 10) || 1).padStart(2, '0')
    const source = resolvedMatch[2] as TrackSourceId
    const slug = resolvedMatch[3]
    if (source === 'remake' && slug) {
      return audioRemakeSlugPath(slug)
    }
    return audioTrackPath(padded, source)
  }
  const rawMatch = clean.match(RAW_TRACK_RE)
  const padded = String(parseInt(rawMatch?.[1] ?? clean.substring(1), 10) || 1).padStart(2, '0')
  return audioTrackPath(padded, settings.trackSource, getEffectiveSceneLabel())
}

export function playSceneTrack(
  logicalId: string | null,
  sceneLabel?: string | null,
  forceRestart = false,
): void {
  if (sceneLabel !== undefined) {
    activeSceneLabel = sceneLabel
  }
  if (!logicalId || logicalId.length === 0) {
    activeLogicalTrack = null
    void audio.stopTrack()
    return
  }
  activeLogicalTrack = logicalId
  const effScene = sceneLabel !== undefined ? sceneLabel : getEffectiveSceneLabel()
  const key = resolveTrackKey(logicalId, effScene)
  void audio.playTrack(key, forceRestart)
}

function getUrl(id: string): string {
  id = stripQuotes(id)
  if (id.startsWith('*')) {
    return resolveTrackKeyToUrl(id)
  }
  else if (id.includes('/')) {
    const [rootDir, subPath] = splitFirst(id, '/')
    if (rootDir == 'pd')
      return audioSePath(subPath!, true)
    else {
      return id
    }
  }
  return audioSePath(id)
}

async function fetchArrayBufferWithRetry(url: string, retries = 2): Promise<ArrayBuffer> {
  let lastErr: unknown
  let isClientError = false
  const backoffMs = [350, 900, 1500]
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const result = await fetchResponseWithTimeout(url, 20000, (res) => res.arrayBuffer())
      if (result.ok) {
        reportMediaCdnSuccess()
        return result.data
      }
      lastErr = Error(`audio file ${url} not found: ${result.status} ${result.statusText}`)
      // Don't retry 4xx client errors (e.g. 404); retry transient 5xx responses
      if (result.status < 500) {
        isClientError = true
        break
      }
    } catch (err) {
      lastErr = err
    }
    if (attempt < retries) {
      await asyncDelay(backoffMs[Math.min(attempt, backoffMs.length - 1)])
    }
  }
  if (!isClientError) {
    reportMediaCdnFailure("audio", url, lastErr)
  }
  throw lastErr
}

function decodeAudioDataWithTimeout(rawBuf: ArrayBuffer, timeoutMs = 12000): Promise<AudioBuffer> {
  return new Promise<AudioBuffer>((resolve, reject) => {
    let settled = false
    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      reject(new Error(`decodeAudioData timed out after ${timeoutMs}ms`))
    }, timeoutMs)
    audio.context.decodeAudioData(rawBuf).then(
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

async function decodeUrlToBuffer(url: string, retries = 2): Promise<AudioBuffer> {
  const data = await fetchArrayBufferWithRetry(url, retries)
  return await decodeAudioDataWithTimeout(data, 12000)
}

async function createAudioBuffer(url: string): Promise<AudioBuffer> {
  try {
    return await decodeUrlToBuffer(url, 2)
  } catch (err) {
    // Fallback to native AAC .m4a if WebM/Opus fails decodeAudioData (e.g. macOS/iOS Safari)
    if (/\.webm(\?|$)/i.test(url)) {
      const m4aUrl = url.replace(/\.webm(\?|$)/i, ".m4a$1")
      return await decodeUrlToBuffer(m4aUrl, 1)
    }
    throw err
  }
}

const isMobileAudioDevice = typeof navigator !== 'undefined' && (
  /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '')
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
)
// Two-tier bounded LRU cache for BGM:
// 1. Compressed bytes (~2-3.4MB/track, max 2 mobile / 6 desktop): zero network re-downloads on track revisit.
// 2. Decoded PCM AudioBuffers (~60MB/track, max 1 mobile / 2 desktop): smooth gapless playback without OOM.
const BGM_BYTES_LRU_MAX = isMobileAudioDevice ? 2 : 6
const BGM_DECODED_LRU_MAX = isMobileAudioDevice ? 1 : 2
const bgmBytesCache = new Map<string, Promise<ArrayBuffer>>()
const bgmDecodedCache = new Map<string, Promise<AudioBuffer>>()

function fetchCachedBgmBytes(url: string, retries = 2): Promise<ArrayBuffer> {
  const hit = bgmBytesCache.get(url)
  if (hit) {
    bgmBytesCache.delete(url)
    bgmBytesCache.set(url, hit)
    return hit
  }
  const p = fetchArrayBufferWithRetry(url, retries).catch((err) => {
    if (bgmBytesCache.get(url) === p) {
      bgmBytesCache.delete(url)
    }
    throw err
  })
  bgmBytesCache.set(url, p)
  while (bgmBytesCache.size > BGM_BYTES_LRU_MAX) {
    const oldest = bgmBytesCache.keys().next().value
    if (!oldest) break
    bgmBytesCache.delete(oldest)
  }
  return p
}

function loadCachedBgmBuffer(url: string): Promise<AudioBuffer> {
  const hit = bgmDecodedCache.get(url)
  if (hit) {
    bgmDecodedCache.delete(url)
    bgmDecodedCache.set(url, hit)
    return hit
  }
  // On mobile running against our immutable local HTTP server, skip JS-heap compressed byte
  // caching & ArrayBuffer.slice(0) duplication: browser disk cache serves bytes in ~1ms, saving
  // up to ~20MB of transient RAM right before decodeAudioData allocates PCM (~60-150MB).
  const skipBytesCacheOnMobileLocal = isMobileAudioDevice && isLocalMediaBase()
  const fetchAndDecode = async (targetUrl: string, retries: number): Promise<AudioBuffer> => {
    if (skipBytesCacheOnMobileLocal) {
      const raw = await fetchArrayBufferWithRetry(targetUrl, retries)
      return await decodeAudioDataWithTimeout(raw, 15000)
    }
    const raw = await fetchCachedBgmBytes(targetUrl, retries)
    return await decodeAudioDataWithTimeout(raw.slice(0), 15000)
  }
  const p = (async () => {
    try {
      return await fetchAndDecode(url, 2)
    } catch (err) {
      if (/\.webm(\?|$)/i.test(url)) {
        bgmBytesCache.delete(url)
        const m4aUrl = url.replace(/\.webm(\?|$)/i, ".m4a$1")
        return await fetchAndDecode(m4aUrl, 1)
      }
      throw err
    }
  })().catch((err) => {
    if (bgmDecodedCache.get(url) === p) {
      bgmDecodedCache.delete(url)
    }
    throw err
  })
  bgmDecodedCache.set(url, p)
  while (bgmDecodedCache.size > BGM_DECODED_LRU_MAX) {
    const oldest = bgmDecodedCache.keys().next().value
    if (!oldest) break
    bgmDecodedCache.delete(oldest)
  }
  return p
}

const AVAILABLE_CDN_WAVES = new Set([
  'se_01', 'se_02', 'se_03', 'se_04', 'se_05', 'se_06', 'se_07', 'se_08',
  'se_09', 'se_09_2', 'se_10', 'se_11', 'se_12', 'se_13', 'se_14', 'se_15',
])

// Strong in-memory cache for SE AudioBuffers (~150KB for all 13 one-shot combat/UI SEs,
// ~1MB total across all 16 SEs) so WeakRef GC never evicts sound effects mid-scene and
// rapid battle SEs play at 0ms latency without network drops.
const strongSeBufferCache = new Map<string, Promise<AudioBuffer>>()
const SHORT_PREWARM_SES = [
  'se_01', 'se_04', 'se_05', 'se_06', 'se_07', 'se_08',
  'se_09', 'se_09_2', 'se_10', 'se_12', 'se_13', 'se_14', 'se_15',
]
const AMBIENT_PREWARM_SES = ['se_02', 'se_03', 'se_11']
let sePrewarmCompleted = false
let sePrewarmRunning = false

function loadStrongSeBuffer(url: string): Promise<AudioBuffer> {
  const cached = strongSeBufferCache.get(url)
  if (cached) return cached
  const p = createAudioBuffer(url).catch((err) => {
    if (strongSeBufferCache.get(url) === p) {
      strongSeBufferCache.delete(url)
    }
    throw err
  })
  strongSeBufferCache.set(url, p)
  return p
}

export function prewarmSoundEffects(): void {
  if (sePrewarmCompleted || sePrewarmRunning || typeof window === 'undefined') return
  if (audio.waveVolume <= 0 || audio.masterVolume <= 0) return
  sePrewarmRunning = true
  if (isMobileAudioDevice) {
    // On iOS/Android, defer SE prewarming until opening BGM, voice & CG finish decoding,
    // then trickle only short one-shot SEs 1-by-1 so CPU/RAM never spikes on scene entry.
    const runMobile = async () => {
      try {
        for (const id of SHORT_PREWARM_SES) {
          if (!audio.inGame) return
          await loadStrongSeBuffer(audioSePath(id)).catch(() => {})
          await asyncDelay(220)
        }
        sePrewarmCompleted = true
      } finally {
        sePrewarmRunning = false
      }
    }
    setTimeout(() => { void runMobile() }, 2500)
    return
  }
  const run = async () => {
    try {
      const all = [...SHORT_PREWARM_SES, ...AMBIENT_PREWARM_SES]
      for (let i = 0; i < all.length; i += 3) {
        const batch = all.slice(i, i + 3)
        await Promise.allSettled(batch.map((id) => loadStrongSeBuffer(audioSePath(id))))
      }
      sePrewarmCompleted = true
    } finally {
      sePrewarmRunning = false
    }
  }
  setTimeout(() => { void run() }, 300)
}

// Disable HTMLAudioElement streaming across all platforms so BGM always buffers
// completely and plays gaplessly from memory via WebAudio AudioSourceNode (immune
// to Cloudflare Pages HTTP-200 non-Range stalls, MediaElementAudioSourceNode
// glitches, and mobile Android AudioFocus stealing).
export const audio = new GameAudioManager(settings, assets, "audio", false, (id) => {
  const cleaned = id.startsWith('"') && id.endsWith('"') ? id.substring(1, id.length - 1) : id
  return cleaned.startsWith('*') ? getUrl(cleaned) : null
})
assets.setProvider("audio", (id)=> {
  id = stripQuotes(id)
  let audioUrl
  if (id.startsWith('*')) {
    audioUrl = resolveTrackKeyToUrl(id)
    if (audio.streamingEnabled) {
      // no need to preload streamed music.
      // Additionally, musics should not be loaded if game is muted.
      return { url: audioUrl, value: undefined }
    }
  } else if (id.startsWith('se_')) {
    audioUrl = audioSePath(id)
  } else if (id.startsWith('pd/se')) {
    const rawSe = id.substring(3)
    const normSe = rawSe.replace(/^se(\d+(?:_\d+)?)$/, 'se_$1')
    if (getMediaBase() && !AVAILABLE_CDN_WAVES.has(normSe)) {
      return null
    }
    audioUrl = audioSePath(rawSe, true)
  } else if (id.startsWith('pd/')) {
    return null
  } else {
    return undefined
  }
  const isSe = id.startsWith('se_') || id.startsWith('pd/se')
  const isBgm = id.startsWith('*')
  return {
    url: audioUrl,
    value: isSe
      ? loadStrongSeBuffer(audioUrl)
      : isBgm
        ? loadCachedBgmBuffer(audioUrl)
        : createAudioBuffer(audioUrl)
  }
})

//__________________________________observers___________________________________
// - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - -

// update track source
observe(settings, 'trackSource', ()=> {
  bgmBytesCache.clear()
  bgmDecodedCache.clear()
  assets.clear()
  if (activeLogicalTrack) {
    playSceneTrack(activeLogicalTrack, getEffectiveSceneLabel(), true)
  } else if (audio.track) {
    playSceneTrack(audio.track, getEffectiveSceneLabel(), true)
  }
})

observe(displayMode, 'screen', (screen)=> {
  const inGame = (screen == SCREEN.WINDOW)
  audio.inGame = inGame
  if (inGame) {
    prewarmSoundEffects()
  } else {
    activeSceneLabel = null
    playSceneTrack(settings.titleMusic, null)
  }
})

observe(settings.volume, 'se', () => {
  if (audio.inGame) prewarmSoundEffects()
})
observe(settings.volume, 'master', () => {
  if (audio.inGame) prewarmSoundEffects()
})

waitLanguageLoad().then(async ()=> {
  await asyncDelay(100)
  if (displayMode.screen != SCREEN.WINDOW) {
    playSceneTrack(settings.titleMusic, null)
  }
});

//___________________________________commands___________________________________
// - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - -

export const commands = {
  ...createCommands(audio),
  'play': (arg: string, _: string, script: ScriptPlayer) => {
    script.audio.track = arg
    playSceneTrack(arg, script.currentLabel ?? null)
  },
  'playstop': (_a: string, _c: string, script: ScriptPlayer) => {
    script.audio.track = null
    playSceneTrack(null)
  },
  
  //Plus-Disc-only custom command
  'wave_wait': (arg: string, _: string, script: ScriptPlayer,
               onFinish: VoidFunction)=> {
    script.audio.looped_se = null
    if (audio.waveVolume * audio.masterVolume > 0) {
      let done = false
      const finish = () => {
        if (done) return
        done = true
        onFinish()
      }
      void audio.playWave(arg, false, true).then(() => audio.waitWaveEnd()).then(finish, finish)
      return {
        next: () => {
          audio.stopWave()
          finish()
        }
      }
    }
  },
}

//##############################################################################
//#                                   DEBUG                                    #
//##############################################################################

window.audio = audio