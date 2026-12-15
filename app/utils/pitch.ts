/**
 * YIN-style pitch detector (de Cheveigné & Kawahara, 2002).
 *
 * Compares a fixed window against itself at increasing lags and stops at the
 * first lag whose normalised difference dips under the threshold, so high notes
 * cost very little. Parabolic interpolation around that lag gives sub-sample
 * precision (≈1 cent), which a whole-sample lag cannot: at 440 Hz one sample is
 * already ±4 cents.
 *
 * Needs a buffer of at least `windowSize + sampleRate / minFrequency` samples.
 * Allocates once; the returned function allocates nothing per call.
 */
export interface PitchDetectorOptions {
  sampleRate: number;
  bufferSize: number;
  windowSize?: number;
  minFrequency?: number;
  maxFrequency?: number;
  /** Normalised difference a dip must fall under to count as the period. */
  threshold?: number;
  /** Below this RMS the input is treated as silence. */
  silenceRms?: number;
}

export function createPitchDetector({
  sampleRate,
  bufferSize,
  windowSize = 1024,
  minFrequency = 35,
  maxFrequency = 2000,
  threshold = 0.15,
  silenceRms = 0.01,
}: PitchDetectorOptions): (buffer: Float32Array) => number {
  const minLag = Math.max(2, Math.floor(sampleRate / maxFrequency));
  const maxLag = Math.min(bufferSize - windowSize - 1, Math.ceil(sampleRate / minFrequency));
  const diff = new Float32Array(maxLag + 2);

  return function detect(buf: Float32Array): number {
    let energy = 0;
    for (let i = 0; i < windowSize; i++) energy += buf[i]! * buf[i]!;
    if (Math.sqrt(energy / windowSize) < silenceRms) return 0;

    let running = 0;
    let lag = 0;
    let fallbackLag = 0;
    let fallbackVal = Infinity;
    diff[0] = 1;

    for (let tau = 1; tau <= maxLag + 1; tau++) {
      let sum = 0;
      for (let i = 0; i < windowSize; i++) {
        const delta = buf[i]! - buf[i + tau]!;
        sum += delta * delta;
      }
      running += sum;
      diff[tau] = running ? (sum * tau) / running : 1;

      const t = tau - 1; // diff[t] is a local minimum once diff[tau] rises past it
      if (t < minLag || diff[tau]! <= diff[t]!) continue;
      if (diff[t]! < threshold) {
        lag = t;
        break;
      }
      if (diff[t]! < fallbackVal && diff[t]! < diff[t - 1]!) {
        fallbackVal = diff[t]!;
        fallbackLag = t;
      }
    }

    // No dip under the threshold: accept the deepest one only if it is clearly periodic.
    if (!lag) {
      if (fallbackVal > 0.35) return 0;
      lag = fallbackLag;
    }
    if (lag < 1) return 0;

    const a = diff[lag - 1]!;
    const b = diff[lag]!;
    const c = diff[lag + 1]!;
    const curve = a - 2 * b + c;
    const shift = curve ? (a - c) / (2 * curve) : 0;
    return sampleRate / (lag + shift);
  };
}
