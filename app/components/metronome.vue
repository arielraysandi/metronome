<template>
  <div
    class="w-full max-w-sm mx-auto p-6 rounded-2xl bg-slate-900 text-white shadow-xl select-none"
  >
    <h2 class="text-xl font-semibold text-center mb-4">Metronome</h2>

    <!-- Beat Indicator -->
    <div class="flex justify-center mb-4">
      <div
        class="w-24 h-24 rounded-full transition-all duration-75"
        :class="beatActive ? 'bg-yellow-400 scale-110' : 'bg-slate-700 scale-100'"
      />
    </div>

    <!-- BPM Display -->
    <div class="text-center text-3xl font-bold mb-2">{{ bpm }} BPM</div>

    <!-- BPM Slider -->
    <input
      type="range"
      min="40"
      max="240"
      v-model="bpm"
      :disabled="isPlaying"
      class="w-full accent-yellow-400 mb-4"
    />

    <!-- Controls -->
    <div class="grid grid-cols-2 gap-3">
      <button
        @click="toggle"
        class="py-3 rounded-xl font-semibold transition bg-yellow-400 text-black active:scale-95"
      >
        {{ isPlaying ? "Stop" : "Start" }}
      </button>

      <button
        @click="tapBpm"
        class="py-3 rounded-xl font-semibold transition bg-slate-700 text-white active:scale-95"
      >
        Tap
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, watch, onBeforeUnmount } from "vue";

/* ------------------ STATE ------------------ */
const bpm = ref(120);
const isPlaying = ref(false);
const beatActive = ref(false);

/* ------------------ AUDIO ------------------ */
let audioCtx: AudioContext | null = null;
let intervalId: number | null = null;

function playClick() {
  if (!audioCtx) return;

  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();

  osc.type = "square";
  osc.frequency.value = 1000;
  gain.gain.value = 0.12;

  osc.connect(gain);
  gain.connect(audioCtx.destination);

  osc.start();
  osc.stop(audioCtx.currentTime + 0.05);

  // visual pulse
  beatActive.value = true;
  setTimeout(() => (beatActive.value = false), 80);
}

/* ------------------ METRONOME ------------------ */
function start() {
  if (!audioCtx) {
    audioCtx = new AudioContext();
  }

  const interval = (60 / bpm.value) * 1000;

  playClick();
  intervalId = window.setInterval(playClick, interval);
  isPlaying.value = true;
}

function stop() {
  if (intervalId) {
    clearInterval(intervalId);
    intervalId = null;
  }
  isPlaying.value = false;
}

function toggle() {
  isPlaying.value ? stop() : start();
}

/* Restart when BPM changes */
watch(bpm, () => {
  if (isPlaying.value) {
    stop();
    start();
  }
});

/* ------------------ TAP BPM ------------------ */
const tapTimes: number[] = [];

function tapBpm() {
  const now = performance.now();
  tapTimes.push(now);

  if (tapTimes.length > 5) tapTimes.shift();

  if (tapTimes.length >= 2) {
    const intervals = tapTimes.slice(1).map((t, i) => t - tapTimes[i]);

    const avg = intervals.reduce((a, b) => a + b, 0) / intervals.length;
    const calculated = Math.round(60000 / avg);

    if (calculated >= 40 && calculated <= 240) {
      bpm.value = calculated;
    }
  }
}

/* ------------------ CLEANUP ------------------ */
onBeforeUnmount(() => {
  stop();
  audioCtx?.close();
});
</script>
