<template>
  <main class="min-h-screen">
    <div class="px-4 py-8 sm:px-6 lg:px-10 lg:py-10">
      <section class="mx-auto flex w-full max-w-6xl flex-col gap-6 panel-surface p-5 sm:p-6">
        <header class="space-y-2">
          <p class="panel-title">{{ t('share.page.tag') }}</p>
          <h1 class="text-2xl font-semibold text-slate-100">{{ t('share.page.title') }}</h1>
          <p class="text-sm text-slate-400">{{ t('share.page.subtitle') }}</p>
        </header>

        <div v-if="shareImageUrl" class="space-y-3">
          <img
            :src="shareImageUrl"
            :alt="t('share.page.imageAlt')"
            class="w-full rounded-2xl border border-slate-700/70 bg-slate-950/60"
          >

          <div class="flex flex-wrap gap-2">
            <a
              :href="shareImageUrl"
              download="token-tracker-calendar.svg"
              class="rounded-xl border border-slate-700/80 bg-slate-950/55 px-4 py-2 text-sm text-slate-100 transition hover:border-cyan-300/60 hover:text-cyan-100"
            >
              {{ t('share.page.downloadImage') }}
            </a>
            <a
              href="/"
              class="rounded-xl border border-cyan-300/70 bg-cyan-500/15 px-4 py-2 text-sm text-cyan-50 transition hover:border-cyan-200 hover:bg-cyan-500/30"
            >
              {{ t('share.page.backToTracker') }}
            </a>
          </div>
        </div>

        <div
          v-else
          class="rounded-2xl border border-rose-400/40 bg-rose-500/10 p-4 text-sm text-rose-100"
        >
          {{ t('share.page.invalidPayload') }}
        </div>
      </section>
    </div>
  </main>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from '@/composables/useI18n';
import {
  buildCalendarShareSvg,
  decodeCalendarSharePayload,
  toSvgDataUrl
} from '@/services/calendar-share';

const props = defineProps<{
  routeShareData?: string | null;
}>();

const { t } = useI18n();

const decodedPayload = computed(() => {
  if (!props.routeShareData) {
    return null;
  }

  return decodeCalendarSharePayload(props.routeShareData);
});

const shareImageUrl = computed(() => {
  if (!decodedPayload.value) {
    return null;
  }

  const svg = buildCalendarShareSvg(decodedPayload.value);
  return toSvgDataUrl(svg);
});
</script>
