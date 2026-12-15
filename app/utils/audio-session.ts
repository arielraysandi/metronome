type AudioSessionType = "auto" | "playback" | "play-and-record";

/**
 * iOS Safari mutes Web Audio while the ringer switch is off unless the page
 * declares itself a playback app (Audio Session API, Safari 17+). A no-op
 * wherever the API is missing.
 */
export function setAudioSession(type: AudioSessionType) {
  const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
  if (session) {
    try {
      session.type = type;
    } catch {
      // Unsupported type on this engine: keep the browser's default.
    }
  }
}
