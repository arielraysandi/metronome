<script setup lang="ts">
import { computed, ref, onUnmounted } from "vue";
import { useEventListener, watchThrottled } from "@vueuse/core";

useHead({ title: "Tuner" });

const A4 = 440;
const IN_TUNE_CENTS = 5;
const SIGNAL_HOLD_MS = 1200;
const NOTES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

type Status =
  | "idle"
  | "starting"
  | "listening"
  | "denied"
  | "unsupported"
  | "no-mic"
  | "busy"
  | "error";
const status = ref<Status>("idle");

const frequency = ref(0);
const hasSignal = ref(false);
/** Set when the tuner let go of the microphone because the page was hidden. */
const stoppedInBackground = ref(false);

let audioContext: AudioContext | null = null;
let analyser: AnalyserNode | null = null;
let mediaStream: MediaStream | null = null;
let buffer = new Float32Array(0);
let rafId: number | null = null;
let lastHeard = 0;
/** Bumped by every stop, so a start still awaiting the mic knows it was cancelled. */
let session = 0;

/* ------------------ DERIVED READOUT ------------------ */
const midi = computed(() =>
  frequency.value > 0 ? 12 * Math.log2(frequency.value / A4) + 69 : 0
);
const nearest = computed(() => Math.round(midi.value));
const cents = computed(() =>
  frequency.value > 0 ? Math.round((midi.value - nearest.value) * 100) : 0
);
const noteName = computed(() =>
  frequency.value > 0 ? NOTES[((nearest.value % 12) + 12) % 12]! : "–"
);
const letter = computed(() => noteName.value.charAt(0));
const sharp = computed(() => noteName.value.includes("#"));
const octave = computed(() =>
  frequency.value > 0 ? Math.floor(nearest.value / 12) - 1 : null
);
const inTune = computed(() => hasSignal.value && Math.abs(cents.value) < IN_TUNE_CENTS);
// True minus sign, matching the gauge's −50 label.
const signedCents = computed(() =>
  cents.value > 0 ? `+${cents.value}` : cents.value < 0 ? `−${-cents.value}` : "0"
);
const needle = computed(() => `${Math.max(-50, Math.min(50, cents.value))}%`);

const direction = computed(() => {
  if (!hasSignal.value) return "Play one note";
  if (inTune.value) return "In tune";
  return cents.value < 0 ? "Flat — tune up" : "Sharp — tune down";
});

/* ------------------ PITCH DETECTION ------------------ */
// fftSize 4096 leaves room for lags down to a bass's low E (41 Hz).
const FFT_SIZE = 4096;
// Detection at ~30 Hz keeps the needle smooth at half the work of every frame.
const DETECT_INTERVAL_MS = 33;
let detect: ((buf: Float32Array) => number) | null = null;
let lastDetect = 0;

function update(now: number) {
  rafId = requestAnimationFrame(update);
  if (!analyser || !detect || now - lastDetect < DETECT_INTERVAL_MS) return;
  lastDetect = now;

  analyser.getFloatTimeDomainData(buffer);
  const freq = detect(buffer);

  if (freq > 0) {
    // Smooth small wobble, but jump straight to a new note.
    const prev = frequency.value;
    const jump = prev === 0 || Math.abs(12 * Math.log2(freq / prev)) > 0.5;
    frequency.value = jump ? freq : prev * 0.7 + freq * 0.3;
    hasSignal.value = true;
    lastHeard = now;
  } else if (now - lastHeard > SIGNAL_HOLD_MS) {
    hasSignal.value = false;
  }
}

/* ------------------ START / STOP ------------------ */
async function startTuner() {
  if (!navigator.mediaDevices?.getUserMedia) {
    status.value = "unsupported";
    return;
  }
  const token = ++session;
  status.value = "starting";
  stoppedInBackground.value = false;
  try {
    setAudioSession("play-and-record");
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
    // Stopped (page hidden or left) while the permission prompt was open.
    if (token !== session) return stream.getTracks().forEach((t) => t.stop());
    mediaStream = stream;
    audioContext = new AudioContext();
    if (audioContext.state !== "running") await audioContext.resume();
    if (token !== session) return;

    const source = audioContext.createMediaStreamSource(mediaStream);
    analyser = audioContext.createAnalyser();
    analyser.fftSize = FFT_SIZE;
    buffer = new Float32Array(FFT_SIZE);
    detect = createPitchDetector({
      sampleRate: audioContext.sampleRate,
      bufferSize: FFT_SIZE,
    });
    source.connect(analyser);

    status.value = "listening";
    rafId = requestAnimationFrame(update);
  } catch (err) {
    if (token !== session) return;
    stopTuner();
    const name = err instanceof DOMException ? err.name : "";
    status.value =
      name === "NotAllowedError" || name === "SecurityError"
        ? "denied"
        : name === "NotFoundError" || name === "OverconstrainedError"
          ? "no-mic"
          : name === "NotReadableError" || name === "AbortError"
            ? "busy"
            : "error";
  }
}

function stopTuner() {
  session++;
  if (rafId !== null) cancelAnimationFrame(rafId);
  rafId = null;
  mediaStream?.getTracks().forEach((t) => t.stop());
  mediaStream = null;
  audioContext?.close();
  audioContext = null;
  analyser = null;
  detect = null;
  frequency.value = 0;
  hasSignal.value = false;
  status.value = "idle";
  setAudioSession("auto");
}

function toggleTuner() {
  if (status.value === "starting" || status.value === "unsupported") return;
  status.value === "listening" ? stopTuner() : startTuner();
}

// Let go of the microphone while the page is hidden; the browser's mic
// indicator should never stay lit for a tuner nobody is looking at.
useEventListener(document, "visibilitychange", () => {
  if (document.hidden && (status.value === "listening" || status.value === "starting")) {
    stopTuner();
    stoppedInBackground.value = true;
  }
});

onUnmounted(stopTuner);

/* ------------------ SCREEN READER READOUT ------------------ */
// The visual readout changes ~30 times a second; announce only when the note
// or its tuning state changes, at most once a second.
const spokenNote = computed(() =>
  frequency.value > 0
    ? `${letter.value}${sharp.value ? " sharp" : ""} ${octave.value ?? ""}`.trim()
    : ""
);
const tuneState = computed(() =>
  !hasSignal.value
    ? "silent"
    : inTune.value
      ? "in tune"
      : cents.value < 0
        ? "flat"
        : "sharp"
);
const announcement = ref("");
watchThrottled(
  [spokenNote, tuneState, status],
  () => {
    if (status.value !== "listening") return (announcement.value = "");
    if (tuneState.value === "silent")
      return (announcement.value = "Listening. Play one note.");
    const offset =
      tuneState.value === "in tune"
        ? "in tune"
        : `${Math.abs(cents.value)} cents ${tuneState.value}, tune ${tuneState.value === "flat" ? "up" : "down"}`;
    announcement.value = `${spokenNote.value}, ${offset}`;
  },
  { throttle: 1000, trailing: true }
);
</script>

<template>
  <section
    aria-labelledby="tuner-title"
    class="w-full max-w-md select-none short:max-w-3xl"
  >
    <h1 id="tuner-title" class="sr-only">Tuner</h1>

    <div
      class="rounded-3xl border border-line bg-surface p-5 xs:p-6 sm:p-8 short:grid short:grid-cols-2 short:items-center short:gap-8 short:p-6"
    >
      <p class="sr-only" role="status">{{ announcement }}</p>

      <!-- Note: fixed height so the card never jumps between states -->
      <div class="mt-2 flex h-32 items-center justify-center short:mt-0" aria-hidden="true">
        <!-- No note heard yet: a tuning fork stands in -->
        <svg
          v-if="frequency === 0"
          viewBox="0 0 24 24"
          class="size-16 text-dim"
          fill="none"
          stroke="currentColor"
          stroke-width="1.5"
          stroke-linecap="round"
        >
          <path d="M8.5 2.5v7.5a3.5 3.5 0 0 0 7 0V2.5M12 13.5v8" />
        </svg>
        <!-- Last note heard stays readable but steps back when the sound stops -->
        <div
          v-else
          class="flex items-start transition-opacity duration-300"
          :class="hasSignal ? 'opacity-100' : 'opacity-40'"
        >
          <span
            class="text-9xl font-semibold leading-none tracking-tight transition-colors duration-150"
            :class="inTune ? 'text-good' : 'text-ink'"
          >
            {{ letter }}
          </span>
          <span class="ml-1 flex h-32 flex-col justify-between py-2 font-semibold leading-none">
            <span class="text-3xl" :class="sharp ? 'text-ink' : 'invisible'">♯</span>
            <span class="text-2xl text-muted tabular-nums">{{ octave ?? "" }}</span>
          </span>
        </div>
      </div>

      <div class="short:mt-0">
        <!-- Gauge -->
        <div class="mt-8 short:mt-0" aria-hidden="true">
          <div class="relative h-14 overflow-hidden rounded-2xl bg-raised">
            <!-- in-tune zone -->
            <div class="absolute inset-y-0 left-[45%] w-[10%] bg-good/15" />
            <!-- ticks -->
            <div
              v-for="t in [-40, -30, -20, -10, 10, 20, 30, 40]"
              :key="t"
              class="absolute top-1/2 h-3 w-px -translate-y-1/2 bg-line"
              :style="{ left: `${50 + t}%` }"
            />
            <div class="absolute inset-y-2 left-1/2 w-px bg-muted/60" />
            <!-- needle: the full-width layer moves by cents% of the track -->
            <div
              class="absolute inset-0 transition-transform duration-100 ease-out"
              :style="{ transform: `translateX(${needle})` }"
            >
              <div
                class="absolute inset-y-1.5 left-1/2 w-1.5 -translate-x-1/2 rounded-full transition-colors duration-150"
                :class="inTune ? 'bg-good' : hasSignal ? 'bg-off' : 'bg-dim'"
              />
            </div>
          </div>
          <div
            class="mt-2 flex justify-between text-xs font-medium text-muted tabular-nums"
          >
            <span>−50</span><span>0</span><span>+50</span>
          </div>
        </div>

        <!-- Readout -->
        <div
          v-if="status === 'listening'"
          class="mt-6 flex items-baseline justify-between text-sm"
        >
          <span
            class="font-semibold"
            :class="inTune ? 'text-good' : hasSignal ? 'text-ink' : 'text-muted'"
          >
            {{ direction }}
          </span>
          <span v-if="hasSignal" class="text-muted tabular-nums" aria-hidden="true">
            {{ signedCents }}¢ <span aria-hidden="true">·</span>
            {{ frequency.toFixed(1) }} Hz
          </span>
        </div>

        <!-- Action / status -->
        <div class="mt-6">
          <!-- One button for both states, so keyboard focus survives the switch. -->
          <button
            type="button"
            class="btn w-full min-h-14 text-lg"
            :class="status === 'listening' ? 'btn-secondary' : 'btn-primary'"
            :aria-disabled="status === 'starting' || status === 'unsupported'"
            @click="toggleTuner"
          >
            <span
              v-if="status === 'listening'"
              class="size-2.5 animate-pulse rounded-full bg-off"
              aria-hidden="true"
            />
            <svg
              v-else
              viewBox="0 0 24 24"
              class="size-5"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              aria-hidden="true"
            >
              <rect x="9" y="3" width="6" height="11" rx="3" />
              <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
            </svg>
            {{
              status === "listening"
                ? "Stop tuner"
                : status === "starting"
                  ? "Starting…"
                  : "Start tuner"
            }}
          </button>

          <p
            v-if="status === 'denied'"
            class="mt-3 text-center text-sm text-off"
            role="alert"
          >
            Microphone access is blocked. Allow it in your browser's site settings, then
            try again.
          </p>
          <p
            v-else-if="status === 'unsupported'"
            class="mt-3 text-center text-sm text-off"
            role="alert"
          >
            This browser can't use the microphone on this page. Try an up-to-date browser
            such as Chrome, Safari, Firefox or Edge.
          </p>
          <p
            v-else-if="status === 'no-mic'"
            class="mt-3 text-center text-sm text-off"
            role="alert"
          >
            No microphone found. Connect one, then try again.
          </p>
          <p
            v-else-if="status === 'busy'"
            class="mt-3 text-center text-sm text-off"
            role="alert"
          >
            The microphone is in use by another app. Close that app, then try again.
          </p>
          <p
            v-else-if="status === 'error'"
            class="mt-3 text-center text-sm text-off"
            role="alert"
          >
            Couldn't start the microphone. Reload the page, then try again.
          </p>
          <p v-else-if="stoppedInBackground" class="mt-3 text-center text-xs text-muted">
            The tuner stopped while the page was hidden, to free the microphone.
          </p>
          <p
            v-else-if="status !== 'listening'"
            class="mt-3 text-center text-xs text-muted"
          >
            Play one note at a time, close to the microphone.
          </p>
        </div>
      </div>
    </div>
  </section>
</template>
