export type SourceMode = 'native' | 'transcode'

/**
 * MIME types browsers can usually decode natively. Formats not listed here
 * (ape, dsd, wma, aiff/aif, mka, dff, dsf ...) are sent through FFmpeg.
 */
const NATIVE_MIME: Record<string, string> = {
  mp3: 'audio/mpeg',
  flac: 'audio/flac',
  m4a: 'audio/mp4',
  mp4: 'audio/mp4',
  aac: 'audio/aac',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  opus: 'audio/ogg',
  wav: 'audio/wav',
  webm: 'audio/webm',
}

/** Returns true when the browser reports it can probably play the format directly. */
export function canPlayNative(format: string, canPlayType: (mime: string) => string): boolean {
  const mime = NATIVE_MIME[(format || '').toLowerCase().replace(/^\./, '')]
  if (!mime) return false
  try {
    return canPlayType(mime) !== ''
  } catch {
    return false
  }
}

export function buildStreamUrl(trackId: string): string {
  return `/api/v1/tracks/${encodeURIComponent(trackId)}/stream`
}

/**
 * URL for the FFmpeg-backed endpoint; start is in seconds and lets users seek inside a transcoded stream.
 * bitrateKbps = 0 means "original": the server follows the source track's own bitrate.
 */
export function buildTranscodeUrl(trackId: string, startSec: number, bitrateKbps = 0, format: 'mp3' | 'aac' = 'mp3'): string {
  const start = Math.max(0, Math.floor(startSec * 1000) / 1000)
  const params = new URLSearchParams({
    format,
    bitrate: bitrateKbps > 0 ? String(bitrateKbps) : 'original',
    start: start > 0 ? String(start) : '0',
  })
  return `/api/v1/tracks/${encodeURIComponent(trackId)}/transcode?${params.toString()}`
}

export interface ResolvedSource {
  mode: SourceMode
  url: string
  /** Seconds into the track where this source starts (0 for native streams). */
  offset: number
}

/** Picks direct streaming when the browser supports the codec, otherwise transcoding. */
export function resolveSource(
  track: { id: string; format: string },
  canPlayType: (mime: string) => string,
  options: { startSec?: number; bitrate?: number; forceTranscode?: boolean } = {},
): ResolvedSource {
  const startSec = Math.max(0, options.startSec ?? 0)
  const bitrate = options.bitrate ?? 0
  if (!options.forceTranscode && canPlayNative(track.format, canPlayType)) {
    return { mode: 'native', url: buildStreamUrl(track.id), offset: 0 }
  }
  return { mode: 'transcode', url: buildTranscodeUrl(track.id, startSec, bitrate), offset: startSec }
}
