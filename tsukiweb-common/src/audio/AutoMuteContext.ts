const UNLOCK_EVENTS = [
    'click', 'mouseup', 'touchend', 'keydown',
] as const

// Tiny 44-byte header + 160-byte (~0.01s @ 8kHz mono 16-bit) valid silent PCM WAV data URI
// Used on iOS Safari / WKWebView (< 16.4 or without audioSession) to switch AVAudioSession to Playback category
// so Web Audio bypasses the physical iPhone Ring/Silent switch.
function createSilentWavBlobUrl(): string | null {
    try {
        const sampleRate = 8000
        const numSamples = 800 // 0.1s silence
        const dataBytes = numSamples * 2
        const buf = new ArrayBuffer(44 + dataBytes)
        const v = new DataView(buf)
        const w = (off: number, s: string) => {
            for (let i = 0; i < s.length; i++) v.setUint8(off + i, s.charCodeAt(i))
        }
        w(0, 'RIFF')
        v.setUint32(4, 36 + dataBytes, true)
        w(8, 'WAVE')
        w(12, 'fmt ')
        v.setUint32(16, 16, true)
        v.setUint16(20, 1, true)
        v.setUint16(22, 1, true)
        v.setUint32(24, sampleRate, true)
        v.setUint32(28, sampleRate * 2, true)
        v.setUint16(32, 2, true)
        v.setUint16(34, 16, true)
        w(36, 'data')
        v.setUint32(40, dataBytes, true)
        return URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }))
    } catch {
        return null
    }
}

function isIOSDevice(): boolean {
    if (typeof navigator === 'undefined') return false
    const ua = navigator.userAgent || ''
    return /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
}

function setPlaybackAudioSession(force = false): boolean {
    try {
        const nav = navigator as Navigator & { audioSession?: { type: string } }
        if (nav && nav.audioSession && 'type' in nav.audioSession) {
            if (force || nav.audioSession.type !== 'playback') {
                nav.audioSession.type = 'playback'
            }
            return true
        }
    } catch {
        // ignore unsupported audioSession
    }
    return false
}

/**
 * Extends the base {@link AudioContext} to add auto-mute feature, to
 * automatically mute the audio when the document visibility changes to
 * `"hidden"` (e.g., when switching to another tab) and unmute it
 * when it switches back to `"visible"` (e.g., when switching back to this tab).
 *
 * Handles macOS / iPadOS / iOS Safari gesture-unlock rules, Safari's non-standard
 * `"interrupted"` state, and iPhone's physical Ring/Silent switch via
 * `navigator.audioSession.type = "playback"` + silent HTML5 `<audio>` fallback.
 */
export class AutoMuteAudioContext extends AudioContext {

    private _autoMuteEnabled: boolean
    private _autoMuted: boolean
    private _listener: VoidFunction
    private _iosVisListener: VoidFunction
    private _unlockAttached: boolean
    private _unlockHandler: VoidFunction
    private _iosAudioSessionWoken: boolean
    private _silentAudioEl: HTMLAudioElement | null
    private _silentWavUrl: string | null

    constructor(autoMute: boolean, contextOptions?: AudioContextOptions) {
        setPlaybackAudioSession()
        super(contextOptions)
        this._autoMuteEnabled = autoMute
        this._autoMuted = false
        this._unlockAttached = false
        this._iosAudioSessionWoken = false
        this._silentAudioEl = null
        this._silentWavUrl = null
        this._listener = this._update.bind(this)
        this._iosVisListener = () => {
            if (document.visibilityState === "hidden") {
                if (this._silentAudioEl && !this._silentAudioEl.paused) {
                    try { this._silentAudioEl.pause() } catch { /* ignore */ }
                }
            } else {
                setPlaybackAudioSession(true)
                if ((this.state as string) !== "running" && this.state !== "closed") {
                    // Always re-arm gesture unlock when returning to foreground on iOS:
                    // _iosVisListener fires before _update() clears _autoMuted, and iOS
                    // Safari frequently ignores non-gesture resume() calls after app switch.
                    this._attachUnlock()
                } else if (this._silentAudioEl && this._silentAudioEl.paused) {
                    this._iosAudioSessionWoken = false
                    this._attachUnlock()
                }
            }
        }

        this._unlockHandler = () => {
            if (this._autoMuted || this.state === "closed") return

            // 1. Force-set iOS/macOS Safari AudioSession to "playback" inside a real user gesture
            //    so iPhone physical Silent Switch never mutes Web Audio BGM/SE/Voice!
            const hasNativeAudioSession = setPlaybackAudioSession(true)
            if (hasNativeAudioSession) {
                this._iosAudioSessionWoken = true
            }

            // 2. On older iOS (<16.4) / legacy WKWebView without navigator.audioSession, play a
            //    tiny looping silent HTML5 <audio playsinline> inside touchend/click to hold
            //    AVAudioSession in Playback category while the page is visible.
            if (!this._iosAudioSessionWoken && isIOSDevice() && !hasNativeAudioSession) {
                try {
                    if (!this._silentAudioEl) {
                        const wavUrl = createSilentWavBlobUrl()
                        if (wavUrl) {
                            this._silentWavUrl = wavUrl
                            const el = document.createElement('audio')
                            el.setAttribute('playsinline', '')
                            el.setAttribute('webkit-playsinline', '')
                            el.setAttribute('x-webkit-airplay', 'deny')
                            el.loop = true
                            el.preload = 'auto'
                            el.src = wavUrl
                            this._silentAudioEl = el
                        }
                    }
                    if (this._silentAudioEl) {
                        void this._silentAudioEl.play().then(() => {
                            this._iosAudioSessionWoken = true
                            if (this.state === "running") {
                                this._detachUnlock()
                            }
                        }).catch(() => {})
                    }
                } catch {
                    // ignore
                }
            }

            // 3. Resume AudioContext and play a 1-sample silent buffer inside a valid activation gesture
            //    (touchend/click/mouseup/keydown — never touchstart, which iOS ignores for audio unlock).
            if ((this.state as string) !== "running") {
                try {
                    const buf = this.createBuffer(1, 1, 22050)
                    const src = this.createBufferSource()
                    src.buffer = buf
                    src.connect(this.destination)
                    src.start(0)
                } catch {
                    // ignore
                }
                try {
                    void super.resume().then(() => {
                        if (this.state === "running" && (!isIOSDevice() || this._iosAudioSessionWoken)) {
                            this._detachUnlock()
                        }
                    }).catch(() => {})
                } catch {
                    // ignore
                }
            } else if (!isIOSDevice() || this._iosAudioSessionWoken) {
                this._detachUnlock()
            }
        }

        if (typeof document !== "undefined" && isIOSDevice()) {
            document.addEventListener("visibilitychange", this._iosVisListener)
        }
        if ((this.state as string) !== "running" || isIOSDevice()) {
            this._attachUnlock()
        }
        this.addEventListener("statechange", () => {
            if (this.state === "running") {
                setPlaybackAudioSession()
                if (!isIOSDevice() || this._iosAudioSessionWoken) {
                    this._detachUnlock()
                }
            } else if (this.state !== "closed" && !this._autoMuted) {
                this._attachUnlock()
            }
        })
    }

    private _attachUnlock() {
        if (this._unlockAttached || typeof window === "undefined") return
        this._unlockAttached = true
        for (const evt of UNLOCK_EVENTS) {
            window.addEventListener(evt, this._unlockHandler, { capture: true, passive: true })
        }
    }

    private _detachUnlock() {
        if (!this._unlockAttached || typeof window === "undefined") return
        this._unlockAttached = false
        for (const evt of UNLOCK_EVENTS) {
            window.removeEventListener(evt, this._unlockHandler, { capture: true })
        }
    }

    get autoMute() {
        return this._autoMuteEnabled
    }
    set autoMute(value: boolean) {
        if (value == !!this._autoMuteEnabled)
            return
        this._autoMuteEnabled = value
        if (value)
            document.addEventListener("visibilitychange", this._listener)
        else
            document.removeEventListener("visibilitychange", this._listener)
        this._update()
    }

    async resume() {
        setPlaybackAudioSession()
        const st = this.state as string
        let shouldResume: boolean
        if (st === "closed") {
            return super.resume() // returns rejected promise
        } else if (!this._autoMuteEnabled) {
            // auto-mute feature disabled
            shouldResume = st !== "running"
        } else if (this._autoMuted || st === "running") {
            // resume has no effect if already running or auto-muted
            shouldResume = false
        } else if (document.visibilityState == "hidden") {
            // context was suspended manually, but window is hidden now,
            // context will be resumed when window is displayed again
            this._autoMuted = true
            shouldResume = false
        } else {
            // handles both "suspended" and WebKit's non-standard "interrupted" state
            shouldResume = true
        }
        if (shouldResume) {
            return super.resume()
        }
    }

    private _update() {
        if (this._autoMuteEnabled && document.visibilityState == "hidden") {
            if (this.state == "running") {
                this.suspend()
                this._autoMuted = true
            }
        } else if (this._autoMuted) {
            this._autoMuted = false
            void this.resume()
                .catch(() => {})
                .finally(() => {
                    if ((this.state as string) !== "running" && this.state !== "closed" && !this._autoMuted) {
                        this._attachUnlock()
                    }
                })
        }
    }
}
