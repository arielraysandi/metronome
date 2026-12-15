<script setup lang="ts">
const tools = [
  { to: "/", label: "Metronome" },
  { to: "/tuner", label: "Tuner" },
];
</script>

<template>
  <div class="min-h-dvh flex flex-col bg-ground text-ink font-sans antialiased">
    <a
      href="#main"
      class="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-accent focus:px-4 focus:py-3 focus:text-accent-ink focus:font-semibold"
    >
      Skip to content
    </a>

    <header class="flex justify-center px-4 pt-5 pb-2 short:pt-3 short:pb-1">
      <nav aria-label="Tools">
        <ul class="flex gap-1 rounded-2xl border border-line bg-surface p-1">
          <li v-for="tool in tools" :key="tool.to">
            <NuxtLink
              :to="tool.to"
              class="flex min-h-11 items-center rounded-xl px-5 text-sm font-semibold text-muted transition-colors duration-150 hover:text-ink"
              exact-active-class="!bg-raised !text-ink"
            >
              {{ tool.label }}
            </NuxtLink>
          </li>
        </ul>
      </nav>
    </header>

    <main id="main" class="flex flex-1 items-center justify-center px-4 pb-8 pt-4 short:pb-4 short:pt-2">
      <slot />
    </main>
  </div>
</template>
