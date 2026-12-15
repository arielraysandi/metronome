<script setup lang="ts">
import { ref, onMounted, onUnmounted } from "vue";

const note = ref<string>("—");
const frequency = ref<number>(0);

let audioContext: AudioContext;
let analyser: AnalyserNode;
let mediaStream: MediaStream;
let buffer = new Float32Array(2048);
let rafId: number;

const notes = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

const cents = ref<number>(0);

function getCents(freq: number) {
  const A4 = 440;
  const noteNumber = 12 * Math.log2(freq / A4) + 69;
  const rounded = Math.round(noteNumber);
  return Math.floor((noteNumber - rounded) * 100);
}

function frequencyToNote(freq: number) {
  const A4 = 440;
  const noteNumber = 12 * Math.log2(freq / A4) + 69;
  const rounded = Math.round(noteNumber);
  return {
    note: notes[rounded % 12],
    octave: Math.floor(rounded / 12) - 1,
  };
}

function autoCorrelate(buffer: Float32Array, sampleRate: number): number {
  let rms = 0;
  for (let i = 0; i < buffer.length; i++) {
    rms += buffer[i] * buffer[i];
  }
  rms = Math.sqrt(rms / buffer.length);
  if (rms < 0.01) return 0;

  let r1 = 0;
  let r2 = buffer.length - 1;
  for (let i = 0; i < buffer.length / 2; i++) {
    if (Math.abs(buffer[i]) < 0.2) {
      r1 = i;
      break;
    }
  }
  for (let i = 1; i < buffer.length / 2; i++) {
    if (Math.abs(buffer[buffer.length - i]) < 0.2) {
      r2 = buffer.length - i;
      break;
    }
  }

  buffer = buffer.slice(r1, r2);
  const size = buffer.length;
  const c = new Array(size).fill(0);

  for (let i = 0; i < size; i++) {
    for (let j = 0; j < size - i; j++) {
      c[i] += buffer[j] * buffer[j + i];
    }
  }

  let d = 0;
  while (c[d] > c[d + 1]) d++;
  let maxValue = -1;
  let maxIndex = -1;

  for (let i = d; i < size; i++) {
    if (c[i] > maxValue) {
      maxValue = c[i];
      maxIndex = i;
    }
  }

  return sampleRate / maxIndex;
}

function update() {
  analyser.getFloatTimeDomainData(buffer);
  const freq = autoCorrelate(buffer, audioContext.sampleRate);

  if (freq > 0) {
    frequency.value = Math.round(freq);

    const { note: n, octave } = frequencyToNote(freq);
    note.value = `${n}${octave}`;

    cents.value = getCents(freq);
  }

  rafId = requestAnimationFrame(update);
}

async function startTuner() {
  audioContext = new AudioContext();
  mediaStream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const source = audioContext.createMediaStreamSource(mediaStream);

  analyser = audioContext.createAnalyser();
  analyser.fftSize = 2048;

  source.connect(analyser);
  update();
}

onMounted(() => {
  startTuner();
});

onUnmounted(() => {
  cancelAnimationFrame(rafId);
  mediaStream?.getTracks().forEach((t) => t.stop());
  audioContext?.close();
});
</script>

<template>
  <div
    class="min-h-screen bg-gray-900 text-white flex flex-col items-center justify-center px-4"
  >
    <h1 class="text-lg text-gray-400 mb-6">SAYANG KAMU!</h1>

    <!-- Note Display -->
    <div
      class="text-8xl font-bold mb-2 transition-colors"
      :class="{
        'text-green-400': Math.abs(cents) < 5,
        'text-red-400': Math.abs(cents) >= 5,
      }"
    >
      {{ note }}
    </div>

    <div class="text-gray-400 text-sm mb-8">{{ frequency }} Hz</div>

    <!-- Tuning Meter -->
    <div class="relative w-full max-w-sm h-4 bg-gray-700 rounded-full overflow-hidden">
      <!-- Center line -->
      <div class="absolute left-1/2 top-0 h-full w-0.5 bg-white/60"></div>

      <!-- Needle -->
      <div
        class="absolute top-0 h-full w-1 rounded transition-all duration-100"
        :class="Math.abs(cents) < 5 ? 'bg-green-400' : 'bg-red-400'"
        :style="{
          left: `${50 + Math.max(-50, Math.min(50, cents))}%`,
        }"
      ></div>
    </div>

    <!-- Status -->
    <div class="mt-4 text-sm">
      <span v-if="Math.abs(cents) < 5" class="text-green-400"> ✓ In Tune </span>
      <span v-else class="text-gray-400">
        {{ cents < 0 ? "Flat" : "Sharp" }}
      </span>
    </div>

    <!-- Footer hint -->
    <p class="mt-10 text-xs text-gray-500 text-center">
      Play a single note clearly<br />
      Best results near the microphone
    </p>
  </div>
</template>
