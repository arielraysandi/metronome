<script setup lang="ts">
import { computed, ref, onBeforeUnmount } from "vue";
import { useEventListener, useLocalStorage } from "@vueuse/core";

const MIN_BPM = 40;
const MAX_BPM = 240;
const MIN_BEATS = 1;
const MAX_BEATS = 12;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(v)));

/* ------------------ STATE (persisted) ------------------ */
const storedBpm = useLocalStorage("metronome:bpm", 120);
const storedBeats = useLocalStorage("metronome:beats", 4);

const bpm = computed({
  get: () => clamp(Number(storedBpm.value) || 120, MIN_BPM, MAX_BPM),
  set: (v: number) => (storedBpm.value = clamp(v, MIN_BPM, MAX_BPM)),
});
const beats = computed({
  get: () => clamp(Number(storedBeats.value) || 4, MIN_BEATS, MAX_BEATS),
  set: (v: number) => (storedBeats.value = clamp(v, MIN_BEATS, MAX_BEATS)),
});

const isPlaying = ref(false);
const currentBeat = ref(-1);
const audioError = ref(false);

const fill = computed(() => `${((bpm.value - MIN_BPM) / (MAX_BPM - MIN_BPM)) * 100}%`);

const tempoName = computed(() => {
  const b = bpm.value;
  if (b < 60) return "Largo";
  if (b < 66) return "Larghetto";
  if (b < 76) return "Adagio";
  if (b < 108) return "Andante";
  if (b < 120) return "Moderato";
  if (b < 156) return "Allegro";
  if (b < 176) return "Vivace";
  if (b < 200) return "Presto";
  return "Prestissimo";
});

/* ------------------ AUDIO SCHEDULER ------------------ */
// Clicks are scheduled on the audio clock a little ahead of time, so tempo
// stays exact even when the main thread is busy (setInterval drifts).
const LOOKAHEAD_MS = 25;
const SCHEDULE_AHEAD_S = 0.1;

let audioCtx: AudioContext | null = null;
let timerId: number | null = null;
let rafId: number | null = null;
let nextNoteTime = 0;
let nextBeat = 0;
const queue: { beat: number; time: number }[] = [];

function scheduleClick(beat: number, time: number) {
  if (!audioCtx) return;
  const accent = beat === 0 && beats.value > 1;

  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  osc.type = "square";
  osc.frequency.value = accent ? 1500 : 1000;

  // Short envelope avoids the pop of a hard start/stop.
  const peak = accent ? 0.16 : 0.1;
  gain.gain.setValueAtTime(0.0001, time);
  gain.gain.exponentialRampToValueAtTime(peak, time + 0.002);
  gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.05);

  osc.connect(gain);
  gain.connect(audioCtx.destination);
  osc.start(time);
  osc.stop(time + 0.06);
}

function scheduler() {
  if (!audioCtx) return;
  // If the page stalled past a beat, rejoin the clock instead of firing a burst of late clicks.
  if (nextNoteTime < audioCtx.currentTime - 0.05) nextNoteTime = audioCtx.currentTime + 0.05;
  while (nextNoteTime < audioCtx.currentTime + SCHEDULE_AHEAD_S) {
    if (nextBeat >= beats.value) nextBeat = 0;
    scheduleClick(nextBeat, nextNoteTime);
    queue.push({ beat: nextBeat, time: nextNoteTime });
    nextNoteTime += 60 / bpm.value;
    nextBeat++;
  }
}

// Light the beat dot when its click actually sounds.
function draw() {
  if (!audioCtx) return;
  const now = audioCtx.currentTime;
  while (queue.length && queue[0]!.time <= now) {
    currentBeat.value = queue.shift()!.beat;
  }
  rafId = requestAnimationFrame(draw);
}

async function start() {
  isPlaying.value = true;
  audioError.value = false;
  try {
    setAudioSession("playback");
    audioCtx ??= new AudioContext();
    if (audioCtx.state !== "running") await audioCtx.resume();
  } catch {
    isPlaying.value = false;
    audioError.value = true;
    return;
  }
  if (!isPlaying.value || timerId !== null) return; // stopped while resuming

  nextBeat = 0;
  nextNoteTime = audioCtx.currentTime + 0.05;
  queue.length = 0;
  scheduler();
  timerId = window.setInterval(scheduler, LOOKAHEAD_MS);
  rafId = requestAnimationFrame(draw);
}

function stop() {
  if (timerId !== null) clearInterval(timerId);
  if (rafId !== null) cancelAnimationFrame(rafId);
  timerId = rafId = null;
  queue.length = 0;
  currentBeat.value = -1;
  isPlaying.value = false;
}

function toggle() {
  isPlaying.value ? stop() : start();
}

/* ------------------ TAP TEMPO ------------------ */
const TAP_RESET_MS = 2000;
const tapTimes: number[] = [];
const tapped = ref(false);

function tapBpm() {
  const now = performance.now();
  const last = tapTimes[tapTimes.length - 1];
  if (last !== undefined && now - last > TAP_RESET_MS) tapTimes.length = 0;

  tapTimes.push(now);
  if (tapTimes.length > 5) tapTimes.shift();

  if (tapTimes.length >= 2) {
    const span = tapTimes[tapTimes.length - 1]! - tapTimes[0]!;
    bpm.value = 60000 / (span / (tapTimes.length - 1));
  }

  tapped.value = true;
  setTimeout(() => (tapped.value = false), 120);
}

/* ------------------ KEYBOARD ------------------ */
// Shortcuts keep working after a mouse click or tap leaves focus on a control.
// A control reached with Tab keeps its own Space/Enter behaviour. (:focus-visible
// can't tell the two apart here: Chrome turns it on at the first key press.)
const CONTROL = "button, a, input, [role='button']";
let pointerFocused: Element | null = null;
let swallowSpaceUp = false;

useEventListener(
  window,
  "pointerdown",
  (e: PointerEvent) => {
    pointerFocused = e.target instanceof Element ? e.target.closest(CONTROL) : null;
  },
  { capture: true }
);

useEventListener(window, "keydown", (e: KeyboardEvent) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.repeat && (e.key === " " || e.key.toLowerCase() === "t")) return; // arrows may auto-repeat
  const target = e.target instanceof HTMLElement ? e.target : null;
  const isRange = target instanceof HTMLInputElement && target.type === "range";
  const isTextEntry =
    target?.isContentEditable ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement ||
    (target instanceof HTMLInputElement && !isRange);
  if (isTextEntry) return;

  if (e.key === "Tab") pointerFocused = null; // moving focus by keyboard from here on
  const control = target?.closest(CONTROL) ?? null;
  const isControl = !!control && !isRange;
  const keyboardFocused = isControl && control !== pointerFocused;
  const step = e.shiftKey ? 5 : 1;

  switch (e.key) {
    case " ":
      if (keyboardFocused) return; // let the focused button activate
      e.preventDefault();
      if (isControl) swallowSpaceUp = true; // buttons click on keyup
      toggle();
      break;
    case "ArrowRight":
    case "ArrowUp":
      if (isRange) return; // the slider moves itself
      e.preventDefault();
      bpm.value += step;
      break;
    case "ArrowLeft":
    case "ArrowDown":
      if (isRange) return;
      e.preventDefault();
      bpm.value -= step;
      break;
    case "t":
    case "T":
      tapBpm();
      break;
  }
});

useEventListener(window, "keyup", (e: KeyboardEvent) => {
  if (e.key === " " && swallowSpaceUp) {
    e.preventDefault();
    swallowSpaceUp = false;
  }
});

/* ------------------ CLEANUP ------------------ */
onBeforeUnmount(() => {
  stop();
  audioCtx?.close();
});
</script>

<template>
  <section
    aria-labelledby="metronome-title"
    class="w-full max-w-md select-none short:max-w-3xl"
  >
    <h1 id="metronome-title" class="sr-only">Metronome</h1>

    <div
      class="rounded-3xl border border-line bg-surface p-5 xs:p-6 sm:p-8 short:grid short:grid-cols-2 short:items-center short:gap-8 short:p-6"
    >
      <!-- Beat + tempo: the part read from a distance -->
      <div>
        <div class="flex min-h-6 flex-wrap items-center justify-center gap-2.5" aria-hidden="true">
          <span
            v-for="i in beats"
            :key="i"
            class="rounded-full transition-[background-color,transform] duration-75"
            :class="[
              i === 1 && beats > 1 ? 'size-5' : 'size-3.5',
              currentBeat === i - 1
                ? 'bg-accent scale-110'
                : i === 1 && beats > 1
                  ? 'bg-dim ring-2 ring-accent/50'
                  : 'bg-dim',
            ]"
          />
        </div>

        <div class="mt-6 flex items-center justify-between gap-2 short:mt-5">
          <button
            type="button"
            class="btn btn-secondary btn-icon shrink-0"
            aria-label="Slower by 1 BPM"
            :aria-disabled="bpm <= MIN_BPM"
            @click="bpm--"
          >
            <svg viewBox="0 0 24 24" class="size-5" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" aria-hidden="true"><path d="M5 12h14" /></svg>
          </button>
          <div class="min-w-0 text-center">
            <output
              for="bpm"
              class="block text-[clamp(4.25rem,23vw,8rem)] font-semibold leading-none tracking-tight tabular-nums short:text-8xl"
            >
              {{ bpm }}
            </output>
            <p class="mt-3 whitespace-nowrap text-sm font-medium text-muted">
              BPM <span aria-hidden="true">·</span> <span class="text-ink">{{ tempoName }}</span>
            </p>
          </div>
          <button
            type="button"
            class="btn btn-secondary btn-icon shrink-0"
            aria-label="Faster by 1 BPM"
            :aria-disabled="bpm >= MAX_BPM"
            @click="bpm++"
          >
            <svg viewBox="0 0 24 24" class="size-5" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" aria-hidden="true"><path d="M5 12h14M12 5v14" /></svg>
          </button>
        </div>
      </div>

      <!-- Controls -->
      <div class="mt-6 short:mt-0">
        <label for="bpm" class="sr-only">Tempo in beats per minute</label>
        <input
          id="bpm"
          v-model.number="bpm"
          type="range"
          :min="MIN_BPM"
          :max="MAX_BPM"
          step="1"
          class="range"
          :style="{ '--fill': fill }"
        />

        <div class="mt-3 flex items-center justify-between rounded-2xl bg-raised/60 py-1 pl-4 pr-1">
          <span id="beats-label" class="whitespace-nowrap text-sm font-medium text-muted">Beats per bar</span>
          <div class="flex items-center gap-0.5" role="group" aria-labelledby="beats-label">
            <button
              type="button"
              class="btn btn-icon !size-11 !min-h-11 text-muted hover:text-ink"
              aria-label="Fewer beats per bar"
              :aria-disabled="beats <= MIN_BEATS"
              @click="beats--"
            >
              <svg viewBox="0 0 24 24" class="size-4" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><path d="M5 12h14" /></svg>
            </button>
            <span class="w-8 text-center text-lg font-semibold tabular-nums" aria-live="polite">{{ beats }}</span>
            <button
              type="button"
              class="btn btn-icon !size-11 !min-h-11 text-muted hover:text-ink"
              aria-label="More beats per bar"
              :aria-disabled="beats >= MAX_BEATS"
              @click="beats++"
            >
              <svg viewBox="0 0 24 24" class="size-4" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><path d="M5 12h14M12 5v14" /></svg>
            </button>
          </div>
        </div>

        <div class="mt-5 grid grid-cols-[1fr_auto] gap-3">
          <button type="button" class="btn btn-primary min-h-14 text-base xs:text-lg" @click="toggle">
            <svg v-if="!isPlaying" viewBox="0 0 24 24" class="size-5" fill="currentColor" aria-hidden="true"><path d="M7 4.5v15a1 1 0 0 0 1.52.85l12-7.5a1 1 0 0 0 0-1.7l-12-7.5A1 1 0 0 0 7 4.5Z" /></svg>
            <svg v-else viewBox="0 0 24 24" class="size-5" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1" /><rect x="14" y="5" width="4" height="14" rx="1" /></svg>
            {{ isPlaying ? "Stop" : "Start" }}
          </button>
          <button
            type="button"
            class="btn btn-secondary min-h-14 whitespace-nowrap px-5 text-base xs:px-6 xs:text-lg"
            :class="tapped && '!border-accent !text-accent'"
            @click="tapBpm"
          >
            Tap tempo
          </button>
        </div>
        <p v-if="audioError" class="mt-3 text-center text-sm text-off" role="alert">
          This browser couldn't start audio. Check that sound isn't blocked for this site, then press Start again.
        </p>
      </div>
    </div>

    <p class="mt-5 hidden text-center text-xs text-muted pointer-fine:block short:hidden">
      <span class="whitespace-nowrap"><kbd class="font-sans font-semibold text-ink">Space</kbd> start/stop</span>
      <span aria-hidden="true" class="mx-1.5">·</span>
      <span class="whitespace-nowrap"><kbd class="font-sans font-semibold text-ink">← →</kbd> tempo (<kbd class="font-sans font-semibold text-ink">Shift</kbd> ±5)</span>
      <span aria-hidden="true" class="mx-1.5">·</span>
      <span class="whitespace-nowrap"><kbd class="font-sans font-semibold text-ink">T</kbd> tap tempo</span>
    </p>
  </section>
</template>
