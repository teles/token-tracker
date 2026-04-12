<template>
  <Teleport to="body">
    <div v-if="open" class="fixed inset-0 z-[75] flex items-start justify-center overflow-y-auto p-4 sm:items-center sm:p-6">
      <button
        type="button"
        class="absolute inset-0 bg-slate-950/80 backdrop-blur-sm"
        :aria-label="t('reminder.dismissAction')"
        @click="emit('close')"
      />

      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="reminder-title"
        class="relative flex w-full max-w-md flex-col rounded-2xl border border-cyan-300/55 bg-slate-900/95 p-5 shadow-panel"
      >
        <p class="panel-title">{{ t('reminder.kicker') }}</p>
        <h2 id="reminder-title" class="mt-2 text-lg font-semibold text-slate-100">{{ t('reminder.title') }}</h2>
        <p class="mt-2 text-sm text-slate-300">
          {{ t('reminder.subtitle', { account: accountName, date }) }}
        </p>

        <div class="mt-4 space-y-2">
          <label class="space-y-1">
            <span class="text-xs uppercase tracking-[0.16em] text-slate-500">{{ t('reminder.consumedLabel') }}</span>
            <input
              v-model="consumedPercentInput"
              type="text"
              inputmode="decimal"
              class="w-full rounded-lg border border-slate-700/70 bg-slate-950/70 px-3 py-2 text-sm text-slate-100 outline-none transition focus:border-cyan-300/60"
            />
          </label>

          <label class="space-y-1">
            <span class="text-xs uppercase tracking-[0.16em] text-slate-500">{{ t('reminder.noteLabel') }}</span>
            <textarea
              v-model="dayNoteInput"
              rows="3"
              class="w-full resize-y rounded-lg border border-slate-700/70 bg-slate-950/70 px-3 py-2 text-sm text-slate-100 outline-none transition focus:border-cyan-300/60"
            />
          </label>
        </div>

        <p class="mt-3 text-xs text-slate-400">{{ t('reminder.hint') }}</p>

        <p v-if="errorMessage" class="mt-2 text-xs text-rose-200">{{ errorMessage }}</p>

        <div class="mt-4 grid grid-cols-2 gap-2">
          <button
            type="button"
            class="rounded-lg border border-slate-600/70 px-3 py-2 text-sm text-slate-200 transition hover:border-slate-400/70 hover:text-slate-100"
            @click="emit('close')"
          >
            {{ t('reminder.dismissAction') }}
          </button>
          <button
            type="button"
            class="rounded-lg border border-cyan-300/70 bg-cyan-500/20 px-3 py-2 text-sm font-medium text-cyan-50 transition hover:border-cyan-200 hover:bg-cyan-500/30"
            @click="emitReminderSubmit"
          >
            {{ t('reminder.saveAction') }}
          </button>
        </div>
      </section>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue';
import { useI18n } from '@/composables/useI18n';
import type { ISODateString } from '@/types/token-tracker';

interface Props {
  open: boolean;
  accountName: string;
  date: ISODateString;
  initialConsumedPercentInput: string;
  initialDayNoteInput: string;
  errorMessage?: string;
}

const props = defineProps<Props>();

const emit = defineEmits<{
  (event: 'close'): void;
  (event: 'submit', payload: { consumedPercentInput: string; dayNoteInput: string }): void;
}>();

const { t } = useI18n();
const consumedPercentInput = ref('');
const dayNoteInput = ref('');

watch(
  () => ({
    open: props.open,
    consumed: props.initialConsumedPercentInput,
    note: props.initialDayNoteInput
  }),
  () => {
    if (!props.open) {
      return;
    }

    consumedPercentInput.value = props.initialConsumedPercentInput;
    dayNoteInput.value = props.initialDayNoteInput;
  },
  { immediate: true }
);

function emitReminderSubmit() {
  emit('submit', {
    consumedPercentInput: consumedPercentInput.value,
    dayNoteInput: dayNoteInput.value
  });
}
</script>
