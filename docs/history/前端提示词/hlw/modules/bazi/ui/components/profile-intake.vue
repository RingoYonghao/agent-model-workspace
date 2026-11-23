<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import { useI18n } from 'vue-i18n'

import { recognizeProfile, type RecognizeKind } from '@/ai/api'
import type { ProfileDraft } from '@/ai/parse'
import { startRecording, type RecordedAudio, type RecordingSession } from '@/ai/recorder'
import { aiConfig } from '@/env'

/**
 * 语音 / 拍照录入命主信息。
 *
 * <p><b>只做「填表辅助」不做「自动排盘」</b>：识别结果先回填表单、由用户看一眼再点排盘。
 * 识别必然会有误差（「十点」是上午还是晚上、农历还是公历），
 * 直接出盘等于把一个可能错的日期伪装成结论。</p>
 *
 * <p><b>整个组件由 config 决定是否出现</b>：父级用 {@code v-if="intakeEnabled"} 控制。
 * 不能只是禁用按钮 —— 一个永远点不动的按钮比没有更让人困惑。</p>
 */
const emit = defineEmits<{
  parsed: [ProfileDraft]
}>()

const { t } = useI18n()
const config = aiConfig()

/*
 * 两个能力各自决定按钮显隐。
 *
 * 语音要的是接入点配了 ASR、拍照要的是配了视觉模型，很少同时具备；
 * 只配了其中一项时，另一个按钮点了只会得到「未配置智能体」，不如不显示。
 */
const canVoice = config.voiceAgentName !== ''
const canImage = config.imageAgentName !== ''

const hintText = computed(() => {
  if (canVoice && canImage) return t('bazi.intakeHint', { second: config.maxSeconds })
  if (canVoice) return t('bazi.intakeHintVoice', { second: config.maxSeconds })
  return t('bazi.intakeHintImage')
})

type Phase = 'idle' | 'recording' | 'recognizing'

const phase = ref<Phase>('idle')
const remaining = ref(0)
const progressText = ref('')
const errorText = ref('')
const fileInput = ref<HTMLInputElement | null>(null)

let session: RecordingSession | null = null
let ticker: number | undefined

function stopTicker(): void {
  if (ticker !== undefined) {
    window.clearInterval(ticker)
    ticker = undefined
  }
  remaining.value = 0
}

/**
 * 统一收尾。
 *
 * <p>不管成功还是失败都要回到 idle：卡在「识别中」的界面没有任何可点的东西，
 * 用户只能刷新页面 —— 而他刚填的一半表单也跟着没了。</p>
 */
async function recognize(file: File, kind: RecognizeKind): Promise<void> {
  phase.value = 'recognizing'
  progressText.value = ''
  errorText.value = ''
  try {
    const draft = await recognizeProfile(file, kind, {
      onProgress: (text) => {
        progressText.value = text
      },
    })
    emit('parsed', draft)
  } catch (cause) {
    errorText.value = cause instanceof Error ? cause.message : t('bazi.intakeFailed')
  } finally {
    phase.value = 'idle'
    progressText.value = ''
  }
}

async function handleAudio(audio: RecordedAudio): Promise<void> {
  session = null
  stopTicker()
  // 带扩展名的文件名：后端按扩展名判断类型，无扩展名会被直接拒
  const file = new File([audio.blob], `voice-${Date.now()}.${audio.extension}`, {
    type: audio.mimeType,
  })
  await recognize(file, 'voice')
}

async function startVoice(): Promise<void> {
  if (phase.value !== 'idle') return
  errorText.value = ''
  try {
    session = await startRecording(config.maxSeconds, (audio) => {
      // 到点自停：走和手动停止完全相同的后续处理
      void handleAudio(audio)
    })
    phase.value = 'recording'
    remaining.value = config.maxSeconds
    ticker = window.setInterval(() => {
      remaining.value = Math.max(0, remaining.value - 1)
    }, 1000)
  } catch (cause) {
    session = null
    phase.value = 'idle'
    errorText.value = cause instanceof Error ? cause.message : t('bazi.intakeFailed')
  }
}

async function stopVoice(): Promise<void> {
  const current = session
  if (current === null) return
  session = null
  stopTicker()
  phase.value = 'recognizing'
  try {
    const audio = await current.stop()
    await handleAudio(audio)
  } catch (cause) {
    phase.value = 'idle'
    errorText.value = cause instanceof Error ? cause.message : t('bazi.intakeFailed')
  }
}

function cancelVoice(): void {
  session?.cancel()
  session = null
  stopTicker()
  phase.value = 'idle'
  errorText.value = ''
}

function pickImage(): void {
  if (phase.value !== 'idle') return
  errorText.value = ''
  fileInput.value?.click()
}

async function onImagePicked(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  // 清空 value：同一张图选第二次也要能触发 change，否则「选错了想重选同一张」没反应
  input.value = ''
  if (file === undefined) return
  await recognize(file, 'image')
}

onBeforeUnmount(() => {
  // 卸载时麦克风必须释放，否则指示灯会一直亮着
  session?.cancel()
  session = null
  stopTicker()
})
</script>

<template>
  <section class="pi">
    <div class="pi__actions">
      <button
        v-if="canVoice && phase !== 'recording'"
        class="pi__btn"
        type="button"
        :disabled="phase === 'recognizing'"
        @click="startVoice"
      >
        {{ t('bazi.voiceStart') }}
      </button>
      <template v-if="canVoice && phase === 'recording'">
        <button class="pi__btn pi__btn--live" type="button" @click="stopVoice">
          {{ t('bazi.voiceStop') }}
        </button>
        <span class="pi__countdown">{{ t('bazi.voiceRecording', { second: remaining }) }}</span>
        <button class="pi__link" type="button" @click="cancelVoice">
          {{ t('bazi.voiceCancel') }}
        </button>
      </template>

      <button
        v-if="canImage"
        class="pi__btn"
        type="button"
        :disabled="phase !== 'idle'"
        @click="pickImage"
      >
        {{ t('bazi.imagePick') }}
      </button>

      <input
        ref="fileInput"
        class="pi__file"
        type="file"
        accept="image/*"
        @change="onImagePicked"
      >
    </div>

    <p class="pi__hint">{{ hintText }}</p>

    <p v-if="phase === 'recognizing'" class="pi__progress">
      <span class="pi__spinner" aria-hidden="true" />
      {{ t('bazi.recognizing') }}
      <span v-if="progressText !== ''" class="pi__stream">{{ progressText }}</span>
    </p>

    <p v-if="errorText !== ''" class="pi__error">{{ errorText }}</p>
  </section>
</template>

<style scoped>
.pi {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 12px;
  background: var(--gold-04, rgb(200 162 74 / 4%));
  border: 1px dashed var(--line, #e4e0d6);
  border-radius: 10px;
}

.pi__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 12px;
  align-items: center;
}

.pi__file {
  display: none;
}

.pi__btn {
  padding: 6px 14px;
  font: inherit;
  font-size: 12px;
  color: var(--ink, #0b0e0d);
  cursor: pointer;
  background: #fff;
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 999px;
}

.pi__btn:hover:not(:disabled) {
  border-color: var(--gold, #c8a24a);
}

.pi__btn:disabled {
  cursor: not-allowed;
  opacity: 0.45;
}

.pi__btn--live {
  color: #fff;
  background: var(--vermilion, #c0453a);
  border-color: var(--vermilion, #c0453a);
}

.pi__countdown {
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  color: var(--vermilion, #c0453a);
}

.pi__link {
  padding: 0;
  font: inherit;
  font-size: 12px;
  color: var(--ink-3, #8a908c);
  cursor: pointer;
  background: transparent;
  border: 0;
  text-decoration: underline;
}

.pi__hint {
  margin: 0;
  font-size: 11.5px;
  line-height: 1.7;
  color: var(--ink-3, #8a908c);
}

.pi__progress {
  display: flex;
  gap: 8px;
  align-items: baseline;
  margin: 0;
  overflow: hidden;
  font-size: 12px;
  color: var(--ink-2, #3d423f);
}

.pi__spinner {
  flex: 0 0 auto;
  width: 10px;
  height: 10px;
  border: 1.5px solid var(--line, #e4e0d6);
  border-top-color: var(--gold, #c8a24a);
  border-radius: 50%;
  animation: pi-spin 0.8s linear infinite;
}

.pi__stream {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--ink-3, #8a908c);
}

.pi__error {
  margin: 0;
  font-size: 12px;
  line-height: 1.7;
  color: var(--vermilion, #c0453a);
}

@keyframes pi-spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
