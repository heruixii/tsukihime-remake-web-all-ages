// Lightweight stub for @wasm-audio-decoders/opus-ml (4.09 MB unused ML speech-enhancement model).
// VoiceManager invokes OggOpusDecoder with standard libopus (speechQualityEnhancement unset),
// so this module is never loaded at runtime; aliasing it keeps the production bundle lean.
export const OpusMLDecoder = undefined
export const OpusMLDecoderWebWorker = undefined
