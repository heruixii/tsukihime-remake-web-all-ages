import { AssetsCache } from "../utils/AssetsCache"
import { asyncDelay } from "../utils/timer"
import { AudioSourceNode, Sound} from "./AudioSourceNode"
import { StreamingAudioNode } from "./StreamingAudioNode"
import { AutoMuteAudioContext } from "./AutoMuteContext"
import { observe } from "../utils/Observer";
import { calcGain } from "./utils";
import { Settings } from "../utils/settings";

const effects: Record<string, Sound> = {
    'glass' : {
        osc: [
            //{ type: 'sine', freq: [2000, [0.1, 1000, 'exp']] },
            { type: 'sine', freq: 1800 },
            //{ type: 'sine', freq: 1810 }
        ],
        gain: [1, [0.1, 0, 'exp']],
        stop: 0.15
    },
    'impact': {
        osc: [
            { type: 'sine', freq: [800, [0.08, 400, 'exp']] }
        ],
        gain: [1, [0.08, 0, 'exp']],
        stop: 0.15
    },
    'tick': {
        osc: [
            { type: 'sine', freq: [8285, [0.1, 10000, 'lin']] }
        ],
        gain: [0.33, [0.1, 0, 'exp']],
        stop: 0.1
    },
    'click': {
        osc: [
            { type: 'triangle', freq: [150, [0.3, 0.01, 'exp']] }
        ],
        gain: [1, [0.3, 0, 'exp']],
        stop: 0.4
    },
    'close': {
        osc: [
            { type: 'sine', freq: [800, [0.08, 400, 'exp']] }
        ],
        gain: [1, [0.08, 0, 'exp']],
        stop: 0.15
    },
}



//#endregion ###################################################################
//#region                       AudioManager
//##############################################################################
type AudioAssetsCache<K extends string> =
    AssetsCache<Record<K, AudioBuffer|undefined>>

export class AudioManager<AssetProviderKey extends string = string> {
    private _assetsCache: AudioAssetsCache<AssetProviderKey>
    private _assetProviderKey: AssetProviderKey
    private _trackFadeout: number
    private _track: string | null
    private _waveLoop: boolean
    private _wave: string | null // /!\ attr not updated when wave finishes.
    private _uiVolume: number
    private _context: AutoMuteAudioContext
    private _masterGainNode: GainNode
    private _trackNode: StreamingAudioNode|AudioSourceNode
    private _waveNode: AudioSourceNode
    private _uiNodes: Array<AudioSourceNode>
    private _isWebKit: boolean
    private _resolveTrackUrl?: (id: string) => string | null
    private _fallbackTrackEl: HTMLAudioElement | null
    private _trackToken: number
    private _loadingTrack: string | null
    private _waveToken: number
    private _stopWaveGen: number
    private _burstNodes: Set<AudioBufferSourceNode>
    private _lastBurstStart: number
    private _lastBurstEnd: number

    constructor(_assetsCache: typeof this._assetsCache,
                assetProviderKey: AssetProviderKey,
                enableAudioElements: boolean = true,
                resolveTrackUrl?: (id: string) => string | null) {
        this._assetsCache = _assetsCache
        this._assetProviderKey = assetProviderKey
        this._resolveTrackUrl = resolveTrackUrl
        this._fallbackTrackEl = null
        this._trackFadeout = 0
        this._track = null
        this._waveLoop = false
        this._wave = null
        // Use 'playback' latencyHint for a larger hardware render buffer (~40-100ms),
        // preventing BGM/SE/Voice underruns during WebP CG decoding, Bluetooth resampling,
        // power-saving modes, and mobile CPU throttling.
        this._context = new AutoMuteAudioContext(false, { latencyHint: 'playback' })
        this._masterGainNode = this._context.createGain()
        // WebKit's MediaElementAudioSourceNode has silent/gain-bypass bugs on macOS & iOS Safari/WKWebView.
        const ua = navigator.userAgent || ''
        const isWebKit = (navigator.vendor || '').startsWith('Apple')
            || (/Safari/i.test(ua) && !/Chrome|Chromium|CriOS|FxiOS|Edg|OPR|Android/i.test(ua))
            || /iPad|iPhone|iPod/.test(ua)
            || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
        this._isWebKit = isWebKit
        if (enableAudioElements && !isWebKit) {
            this._trackNode = new StreamingAudioNode(this._context)
        } else {
            this._trackNode = new AudioSourceNode(this._context)
        }
        this._waveNode = new AudioSourceNode(this._context)
        this._uiNodes = new Array<AudioSourceNode>()
        this._uiVolume = 1
        this._trackToken = 0
        this._loadingTrack = null
        this._waveToken = 0
        this._stopWaveGen = 0
        this._burstNodes = new Set()
        this._lastBurstStart = 0
        this._lastBurstEnd = 0
        this._trackNode.connect(this._masterGainNode)
        this._waveNode.connect(this._masterGainNode)
        this._masterGainNode.connect(this._context.destination)

        // When WebKit/Safari unlocks AudioContext on the user's first gesture (or recovers from iOS "interrupted"),
        // force-start any pending BGM track with a fresh AudioBufferSourceNode after CoreAudio is running.
        let unlockedOnce = this._context.state === 'running'
        let wasInterrupted = false
        this._context.addEventListener('statechange', () => {
            const st = this._context.state as string
            if (st === 'interrupted') {
                wasInterrupted = true
                if (this._fallbackTrackEl && !this._fallbackTrackEl.paused) {
                    try { this._fallbackTrackEl.pause() } catch { /* ignore */ }
                }
            } else if (st === 'suspended') {
                if (this._fallbackTrackEl && !this._fallbackTrackEl.paused) {
                    try { this._fallbackTrackEl.pause() } catch { /* ignore */ }
                }
            } else if (st === 'running') {
                const forceRestart = !unlockedOnce || wasInterrupted
                unlockedOnce = true
                wasInterrupted = false
                if (this._fallbackTrackEl) {
                    if (this._track && this.trackVolume > 0 && this.masterVolume > 0) {
                        this._syncFallbackVolume()
                        if (this._fallbackTrackEl.paused) {
                            void this._fallbackTrackEl.play().catch(() => {})
                        }
                    }
                } else if (this._track && (forceRestart || !this._trackNode.playing)
                    && this.trackVolume > 0 && this.masterVolume > 0) {
                    void this.playTrack(this._track, forceRestart)
                }
                if (this._waveLoop && this._wave && (forceRestart || !this._waveNode.playing)
                    && this.waveVolume > 0 && this.masterVolume > 0) {
                    void this.playWave(this._wave, true)
                }
            }
        })
    }

    get context() { return this._context }

    get streamingEnabled() { return this._trackNode instanceof StreamingAudioNode }
    
    get autoMute() { return this._context.autoMute }
    set autoMute(value: boolean) {
        this._context.autoMute = value
    }
    
    get masterVolume() { return this._masterGainNode.gain.value }
    set masterVolume(value: number) {
        let previousVolume = this.masterVolume
        this._masterGainNode.gain.value = value
        this._syncFallbackVolume()
        if (previousVolume == 0) {
            if (this.trackVolume > 0 && this.track) this.playTrack(this.track)
            if (this.waveVolume > 0 && this.waveLoop) this.playWave(this.waveLoop, true)
        }
    }
    get trackVolume() { return this._trackNode.gain.value }
    set trackVolume(value: number) {
        let previousVolume = this.trackVolume
        this._trackNode.gain.value = value
        this._syncFallbackVolume()
        if (previousVolume == 0 && this.masterVolume > 0 && this.track)
            this.playTrack(this.track)
    }
    
    get waveVolume() { return this._waveNode.gain.value }
    set waveVolume(value: number) {
        let previousVolume = this.waveVolume
        this._waveNode.gain.value = value
        if (previousVolume == 0 && this.masterVolume > 0 && this.waveLoop)
            this.playWave(this.waveLoop, true)
    }
    
    get uiVolume() { return this._uiVolume }
    set uiVolume(value: number) {
        this._uiVolume = value
        for (const node of this._uiNodes)
            node.gain.value = value
    }

    get trackFadeout() { return this._trackFadeout }
    set trackFadeout(value: number) {
        this._trackFadeout = value
    }

    get track() { return this._track }
    set track(id: string | null) {
        if (id)
            this.playTrack(id)
        else
            this.stopTrack()
    }
    get waveLoop() { return this._waveLoop ? this._wave : null}
    set waveLoop(id: string | null) {
        if (id)
            this.playWave(id, true)
        else
            this.stopWave()
    }
    
    set wave(id: string) {
        this.playWave(id, false)
    }
    
    playUiSound(id: keyof typeof effects, gainFactor: number = 1) {
        if (this._context.state != 'running')
            return
        let node = null
        for (const n of this._uiNodes) {
            if (!n.playing) {
                node = n
                break
            }
        }
        if (!node) {
            node = new AudioSourceNode(this._context, {
                gain: this._uiVolume * gainFactor})
            node.connect(this._masterGainNode)
            this._uiNodes.push(node)
        }
        node.gain.value = this._uiVolume * gainFactor
        node.play(effects[id], 0.05) // small delay to avoid clicking sound
    }

    async playTrack(id: string, forceRestart = false) {
        const fallbackActive = this._fallbackTrackEl != null && !this._fallbackTrackEl.paused
        if (!forceRestart && this._track == id && (this._trackNode.playing || fallbackActive || this._loadingTrack === id))
            return
        const token = ++this._trackToken
        this._track = id
        this._loadingTrack = null
        if (this.trackVolume == 0 || this.masterVolume == 0) {
            this._stopFallbackTrack()
            return
        }
        if ((this._context.state as string) !== 'running' && this._context.state !== 'closed') {
            void this._context.resume().catch(() => {})
        }
        await this._stopStreamingTrack(this._trackNode)
        if (this._trackToken !== token || this._track !== id)
            return
        if (this.trackVolume == 0 || this.masterVolume == 0)
            return
        if (this._trackNode instanceof StreamingAudioNode) {
            const url = this._assetsCache.getUrl(this._assetProviderKey, id)
            await this._trackNode.play(url, true)
        } else {
            this._loadingTrack = id
            try {
                let loadErr: unknown = null
                const buffer = await this._assetsCache.get(this._assetProviderKey, id).catch((err) => {
                    loadErr = err
                    return null
                })
                if (this._trackToken !== token || this._track !== id
                    || this.trackVolume <= 0 || this.masterVolume <= 0) {
                    return
                }
                if (buffer) {
                    this._stopFallbackTrack()
                    this._trackNode.play({buffer, loop: true})
                } else {
                    console.warn(`[AudioManager] WebAudio BGM load failed for ${id}:`, loadErr)
                    // Last-resort no-cors HTMLAudioElement rescue for non-WebKit browsers
                    // (e.g. if a proxy/extension strips CORS headers from fetch() or breaks decodeAudioData).
                    if (!this._isWebKit) {
                        this._startFallbackTrack(id, token)
                    }
                }
            } finally {
                if (this._trackToken === token) {
                    this._loadingTrack = null
                }
            }
        }
    }

    private _syncFallbackVolume() {
        if (!this._fallbackTrackEl) return
        const vol = Math.max(0, Math.min(1, this.masterVolume * this.trackVolume))
        this._fallbackTrackEl.volume = vol
        if (vol <= 0 && !this._fallbackTrackEl.paused) {
            try { this._fallbackTrackEl.pause() } catch { /* ignore */ }
        }
    }

    private _stopFallbackTrack() {
        if (!this._fallbackTrackEl) return
        const el = this._fallbackTrackEl
        this._fallbackTrackEl = null
        el.onerror = null
        try { el.pause() } catch { /* ignore */ }
        try { el.src = '' } catch { /* ignore */ }
    }

    private _startFallbackTrack(id: string, token: number) {
        if (this._trackToken !== token || this._track !== id) return
        const url = this._resolveTrackUrl?.(id)
        if (!url) return
        this._stopFallbackTrack()
        const el = new Audio()
        el.loop = true
        el.preload = 'auto'
        el.volume = Math.max(0, Math.min(1, this.masterVolume * this.trackVolume))
        let triedM4a = false
        el.onerror = () => {
            if (this._fallbackTrackEl !== el || this._trackToken !== token) return
            if (!triedM4a && /\.webm(\?|$)/i.test(url)) {
                triedM4a = true
                el.src = url.replace(/\.webm(\?|$)/i, '.m4a$1')
                void el.play().catch(() => {})
                return
            }
            this._stopFallbackTrack()
        }
        el.src = url
        this._fallbackTrackEl = el
        void el.play().catch((err: unknown) => {
            if (this._fallbackTrackEl !== el || this._trackToken !== token) return
            const name = (err as { name?: string })?.name || ''
            if (name === 'NotAllowedError' || name === 'AbortError') {
                // Will auto-resume inside AudioContext 'running' statechange on next user gesture.
                return
            }
            this._stopFallbackTrack()
        })
    }

    private async _stopStreamingTrack(node: StreamingAudioNode|AudioSourceNode) {
        this._stopFallbackTrack()
        if (node.playing) {
            if (this._trackFadeout) {
                const prevGain = node.gain.value
                node.gainRamp(0, this._trackFadeout)
                await asyncDelay(this._trackFadeout)
                node.stop()
                node.gain.cancelScheduledValues(this._context.currentTime)
                node.gain.value = prevGain
                return
            }
            node.stop()
        }
    }
    
    async stopTrack() {
        this._trackToken++
        this._loadingTrack = null
        this._track = null
        await this._stopStreamingTrack(this._trackNode)
    }
    
    private _clearBurstNodes() {
        for (const src of this._burstNodes) {
            src.onended = null
            try { src.stop() } catch { /* already stopped */ }
            try { src.disconnect() } catch { /* ignore */ }
        }
        this._burstNodes.clear()
        this._lastBurstStart = 0
        this._lastBurstEnd = 0
    }

    async playWave(id: string, loop: boolean = false, exclusive: boolean = false) {
        if (loop && this.waveLoop == id && this._waveNode.playing)
            return
        if ((this._context.state as string) !== 'running' && this._context.state !== 'closed') {
            void this._context.resume().catch(() => {})
        }

        if (loop) {
            this._stopWaveGen++
            const token = ++this._waveToken
            this._wave = id
            this._waveLoop = true
            this._clearBurstNodes()
            if (this._waveNode.playing) {
                this._waveNode.stop()
            }
            if (this.waveVolume == 0 || this.masterVolume == 0)
                return
            const buffer = await this._assetsCache.get(this._assetProviderKey, id).catch(() => null)
            if (!buffer || this._waveToken !== token || !this._waveLoop || this._wave !== id)
                return
            this._waveNode.play({buffer, loop: true})
            return
        }

        // One-shot SE: stop any active looping SE, but preserve rapid back-to-back
        // one-shot bursts (e.g. s085 `wave se_05` x4 door bangs) by staggering slightly
        // instead of dropping or overwriting them into silence.
        if (this._waveLoop || exclusive) {
            this._waveLoop = false
            this._clearBurstNodes()
            if (this._waveNode.playing) {
                this._waveNode.stop()
            }
        }
        this._wave = id
        const stopGen = this._stopWaveGen
        if (this.waveVolume == 0 || this.masterVolume == 0)
            return

        const now = this._context.currentTime
        const isRapidBurst = !exclusive && this._lastBurstStart > 0 && (now - this._lastBurstStart) < 0.18
        let burstOffset = 0
        if (isRapidBurst) {
            const scheduleAt = Math.min(Math.max(now, this._lastBurstEnd), now + 1.2)
            burstOffset = Math.max(0, scheduleAt - now)
            this._lastBurstEnd = scheduleAt + 0.22
        } else {
            this._lastBurstStart = now
            this._lastBurstEnd = now + 0.22
        }

        const buffer = await this._assetsCache.get(this._assetProviderKey, id).catch(() => null)
        if (!buffer || this._stopWaveGen !== stopGen || this._waveLoop)
            return
        if (this.waveVolume == 0 || this.masterVolume == 0)
            return

        if (!exclusive && (isRapidBurst || this._waveNode.playing)) {
            const src = this._context.createBufferSource()
            src.buffer = buffer
            src.connect(this._waveNode)
            this._burstNodes.add(src)
            src.onended = () => {
                this._burstNodes.delete(src)
                try { src.disconnect() } catch { /* ignore */ }
            }
            src.start(this._context.currentTime + burstOffset)
        } else {
            this._waveNode.play({buffer, loop: false})
        }
    }

    async waitWaveEnd() {
        return this._waveNode.waitStop()
    }

    stopWave(wait = false) {
        this._stopWaveGen++
        this._waveToken++
        this._clearBurstNodes()
        if (this._wave || this._waveNode.playing) {
            this._waveNode.stop()
            if (wait)
                return this._waveNode.waitStop()
        }
        this._wave = null
        this._waveLoop = false
    }
}

//#endregion ###################################################################
//#region                       GameAudio
//##############################################################################

export class GameAudioManager<S extends Settings,
                              AssetProviderKey extends string = string
                            > extends AudioManager<AssetProviderKey> {
    private _inGame: boolean = false
    private _settings: S

    constructor(settings: S, ...params: ConstructorParameters<typeof AudioManager<AssetProviderKey>>) {
        super(...params)
        this._settings = settings
        this._updateVolumes = this._updateVolumes.bind(this)
        this._updateVolumes()
        for (const attr of ['master', 'se', 'titleTrack', 'systemSE', 'track'] as const)
            observe(settings.volume, attr, this._updateVolumes)
        observe(settings, 'autoMute', (m) => { this.autoMute = m })
        this.autoMute = settings.autoMute
    }
    
    private _updateVolumes() {
        this.masterVolume = calcGain(this._settings.volume.master)
        this.uiVolume     = calcGain(this._settings.volume.systemSE)
        this.waveVolume   = calcGain(this._settings.volume.se)
        this.trackVolume  = calcGain(
            (this._inGame) ? this._settings.volume.track
                           : this._settings.volume.titleTrack)
    }

    get inGame() { return this._inGame }
    set inGame(inGame: boolean) {
        if (inGame != this._inGame) {
            this._inGame = inGame
            this.stopTrack()
            this.stopWave()
            this._updateVolumes()
        }
    }
}

//#endregion ###################################################################

