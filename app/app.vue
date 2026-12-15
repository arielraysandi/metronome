<script setup lang="ts">
useHead({
  htmlAttrs: { lang: "en" },
  titleTemplate: (titleChunk) => {
    return titleChunk ? `${titleChunk} - Metronome` : "Metronome";
  },
  meta: [
    { name: "description", content: "A metronome with tap tempo and accented beats, and a chromatic tuner." },
    // Meta tags can't read CSS variables: keep in step with --color-ground in main.css.
    { name: "theme-color", content: "#0d0e10" },
  ],
});
</script>

<template>
  <NuxtLayout>
    <NuxtPage />
  </NuxtLayout>
</template>
