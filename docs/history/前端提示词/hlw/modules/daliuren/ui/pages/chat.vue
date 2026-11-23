<script setup lang="ts">
/**
 * 大六壬 AI 断课。
 *
 * <p>进入即把整盘提示词发出去（`buildDaliurenPrompt` 已含取用约定、四课三传、
 * 天地盘映射、口径说明与篇幅约束），用户看到的第一屏是判断而不是空输入框。</p>
 *
 * <p>会话 id 生成一次写回 storage：离开再进来要接着聊，而不是每次开新会话。</p>
 */
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'

import type { ChatEvent, ChatMessage } from '@/ai/chat-turn'
import {
  canAttachActions,
  errorText,
  isStreaming,
  noteGenMeta,
  reduceTurn,
  startTurn,
  truncationText,
  turnText,
} from '@/ai/chat-turn'
import ChatWaiting from '@/ai/chat-waiting.vue'
import LoginGate from '@/ai/login-gate.vue'
import InsightActions from '@/ai/insight-actions.vue'
import { useAiWaiting } from '@/ai/use-ai-waiting'
import { useInsightSave } from '@/ai/use-insight-save'
import type { InsightTarget } from '@/ai/insight-config'
import { sendInsight } from '@/ai/insight-chat'
import { isLoggedIn } from '@/session'

import { saveDlrCase } from '../../lib/archive'
import { patchDlrConversationId, patchDlrProfileId, readDlrResult } from '../../lib/context'
import { buildDaliurenPrompt } from '../../lib/prompt'

const router = useRouter()
const { t } = useI18n()

/** 未登录不能用 AI 解读（解读结果会写进档案，必须先有身份） */
const loggedIn = isLoggedIn()

const result = readDlrResult()

const messages = ref<ChatMessage[]>([])
const input = ref('')
const sending = ref(false)

/** 等待态：骨架 + 阶段文案 + 已等秒数（AI 首字延迟可达 25 秒以上） */
const {
  label: waitingLabel,
  seconds: waitingSeconds,
  begin: waitingBegin,
  step: waitingStep,
  end: waitingEnd,
} = useAiWaiting()

let controller: AbortController | null = null

/** 本次实际用到的技能名：配置可能多组降级，保存时必须记录真实生效的那一个 */
const usedSkill = ref('')
let started = false

const conversationId = result?.conversationId ?? `daliuren-${Date.now().toString(16)}`

/** 气泡上只显示一行摘要：整盘提示词不给用户看（几十行装盘文本会把回答挤出屏幕） */
const autoSummary = result ? `${result.chart.keti} · 第 ${result.chart.ju} 局 · ${result.form.matter}` : ''

function pushAssistant(): void {
  messages.value = [...messages.value, { role: 'assistant', turn: startTurn() }]
}

/**
 * 推进最后一条 assistant 消息的状态。
 *
 * <p>收尾语义全在 {@code @/ai/chat-turn}：终态一旦确立就不再变化，所以这里不需要
 * 关心「停止」和「流自然结束」谁先到 —— 那是旧实现里最容易写漏的一处。</p>
 */
function updateLast(event: ChatEvent): void {
  const list = [...messages.value]
  const last = list[list.length - 1]
  if (last === undefined || last.role !== 'assistant') return
  list[list.length - 1] = { ...last, turn: reduceTurn(last.turn, event) }
  messages.value = list
}

function appendToLast(delta: string): void {
  updateLast({ type: 'append', delta })
}

async function send(
  input: string | ((target: InsightTarget) => string),
  options: { silentUser?: boolean } = {},
): Promise<void> {
  // 传函数用于首次发送：换一组备选就要用该组的 sections 重建提示词
  const immediate = typeof input === 'string' ? input.trim() : ''
  if (sending.value) return
  if (typeof input === 'string' && immediate === '') return

  if (options.silentUser !== true && immediate !== '') {
    messages.value = [...messages.value, { role: 'user', text: immediate }]
  }
  pushAssistant()
  sending.value = true
  waitingBegin()
  controller = new AbortController()

  try {
    const used = await sendInsight(
      'daliuren',
      (target) => (typeof input === 'string' ? input : input(target)),
      conversationId,
      {
        onText: (delta) => appendToLast(delta),
        onStep: (step) => waitingStep(step),
        onError: (reason) => updateLast({ type: 'failed', message: reason }),
        onDone: (done) => {
          // 没收到 DONE：网关读超时 / 后端异常没转成 SSE / 网络断开，正文是半截的
          if (!done.completed) {
            updateLast({ type: 'interrupted' })
            return
          }
          // 布尔决定「是否不完整」，成因只决定提示措辞：
          // 后端只给布尔没给成因时，仍然必须标成截断，否则界面会说「已完成」
          updateLast(done.truncated ? { type: 'done', truncation: done.truncation ?? {} } : { type: 'done' })
        },
      },
      controller.signal,
    )
    usedSkill.value = used.endpoint === 'skill' ? used.skillName : ''
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') {
      updateLast({ type: 'aborted' })
    } else {
      updateLast({
        type: 'failed',
        message: e instanceof Error ? e.message : t('common.insightFailed'),
      })
    }
  } finally {
    sending.value = false
    controller = null
    waitingEnd()
    patchDlrConversationId(conversationId)
  }
}

function stop(): void {
  // 先落终态再断流：abort 之后流会以异常结束，先落能让结果与事件先后无关
  updateLast({ type: 'aborted' })
  controller?.abort()
}

function retry(): void {
  const lastUser = [...messages.value].reverse().find((m) => m.role === 'user')
  if (lastUser === undefined || lastUser.role !== 'user') return
  void send(lastUser.text, { silentUser: true })
}

function submitInput(): void {
  const text = input.value
  input.value = ''
  void send(text)
}

/* ==================== 保存解读 ==================== */

/**
 * 保存到档案。
 *
 * <p>逻辑抽在 {@code @/ai/use-insight-save}，五个术数模块共用 —— 其中「没档案先建」
 * 与「id 写回快照」两处任一漏掉都会出错（前者让用户多点一次，后者会重复建档）。</p>
 */
const {
  savedIndexes,
  savedIds,
  savingIndex,
  canSave,
  error: saveError,
  notice: saveNotice,
  save,
} = useInsightSave({
  getProfileId: () => result?.profileId ?? '',
  setProfileId: (id) => patchDlrProfileId(id),
  createProfile: () => {
    if (result === null) return Promise.reject(new Error('没有可保存的课'))
    return saveDlrCase(result)
  },
  getTitle: () => autoSummary,
    getSkill: () => usedSkill.value,
})

/** 模板按「消息」调用，composable 按「正文 + 下标」，这里只做转接 */
function saveInsight(message: ChatMessage, index: number): Promise<string> {
  return save(turnText(message), index, noteGenMeta(message))
}

onMounted(() => {
  // 未登录不发起解读：既省一次必然失败的请求，也不会留下半个会话
  if (!loggedIn) return
  if (result === null || started) return
  started = true
  messages.value = [{ role: 'user', text: autoSummary }]
  void send((target) => buildDaliurenPrompt(result.chart, {
      matter: result.form.matter,
      matterType: result.form.matterType,
      ...(result.form.matterSubType === undefined ? {} : { matterSubType: result.form.matterSubType }),
      ...(result.form.name === '' ? {} : { name: result.form.name }),
      gender: result.form.gender,
      ...(result.form.place === undefined ? {} : { place: result.form.place }),
    }, target.sections),
    { silentUser: true },
  )
})

onBeforeUnmount(() => {
  controller?.abort()
})
</script>

<template>
  <section class="qc">
    <header class="qc__head">
      <div>
        <p class="qc__eyebrow">大六壬 · AI 断课</p>
        <h1 class="qc__title">
          {{ result ? `${result.chart.keti} · 第 ${result.chart.ju} 局` : 'AI 断课' }}
        </h1>
        <p v-if="result" class="qc__sub">
          {{ result.form.matter }} · {{ result.chart.solarText }} · {{ result.chart.pillars.join(' ') }}
        </p>
      </div>
      <div class="qc__head-actions">
        <button class="qc__ghost" type="button" @click="router.push('/daliuren')">回排盘</button>
      </div>
    </header>

    <LoginGate v-if="!loggedIn" />

    <p v-else-if="result === null" class="qc__empty">
      还没有可解读的课。请先回<a href="/qimen">大六壬起课</a>排一盘。
    </p>

    <template v-else>
      <div class="qc__list">
        <article
          v-for="(message, index) in messages"
          :key="index"
          class="qc__msg"
          :class="`qc__msg--${message.role}`"
        >
          <p class="qc__role">{{ message.role === 'user' ? '我' : '断课' }}</p>
          <div class="qc__bubble">
            <p v-if="turnText(message) !== ''" class="qc__text">{{ turnText(message) }}</p>
            <ChatWaiting
              v-else-if="isStreaming(message)"
              :label="waitingLabel"
              :seconds="waitingSeconds"
            />
            <p v-if="errorText(message, t)" class="qc__error">{{ errorText(message, t) }}</p>
            <!-- 截断不是失败：正文能读、能存，但必须说清它不完整 -->
            <p v-if="truncationText(message, t)" class="qc__truncated">{{ truncationText(message, t) }}</p>
          </div>
          <!-- 只给「答完且没出错」的 assistant 消息挂保存/导出：流式中的是半句话，断流或报错的是残稿 -->
          <div v-if="canAttachActions(message)" class="qc__msg-actions">
            <span v-if="!canSave" class="qc__save-hint">{{ t('common.insightNeedLogin') }}</span>
            <InsightActions
              v-else
              title="六壬解读"
              :note-id="savedIds.get(index) ?? ''"
              :saved="savedIndexes.has(index)"
              :saving="savingIndex === index"
              :ensure-note-id="() => saveInsight(message, index)"
              :notice="saveNotice"
              :error-text="saveError"
            />
          </div>
        </article>
      </div>

      <form class="qc__composer" @submit.prevent="submitInput">
        <textarea
          v-model="input"
          rows="2"
          maxlength="500"
          placeholder="继续追问，如：这件事该往哪个方位办？"
          @keydown.enter.exact.prevent="submitInput"
        />
        <div class="qc__composer-actions">
          <button v-if="sending" class="qc__stop" type="button" @click="stop">停止</button>
          <button v-else-if="messages.length > 0" class="qc__ghost" type="button" @click="retry">重答</button>
          <button class="qc__send" type="submit" :disabled="sending || input.trim() === ''">发送</button>
        </div>
      </form>
      <p class="qc__tip">AI 解读仅供传统文化研究参考。</p>
    </template>
  </section>
</template>

<style scoped>
.qc {
  display: flex;
  flex-direction: column;
  gap: 20px;
  max-width: 880px;
  padding: 56px var(--gutter, 48px) 96px 32px;
}

.qc__head {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 14px;
  padding-bottom: 18px;
  border-bottom: 1px solid var(--line, #e4e0d6);
}

.qc__eyebrow {
  margin: 0 0 8px;
  font-size: 11.5px;
  letter-spacing: 0.18em;
  color: var(--ink-3, #8a908c);
}

.qc__title {
  margin: 0;
  font-family: var(--serif, 'Songti SC', serif);
  font-size: 26px;
  letter-spacing: 0.08em;
  color: var(--gold, #c8a24a);
}

.qc__sub {
  margin: 8px 0 0;
  font-size: 12.5px;
  color: var(--ink-3, #8a908c);
}

.qc__ghost {
  padding: 8px 18px;
  font-family: inherit;
  font-size: 13px;
  color: var(--ink, #0b0e0d);
  background: none;
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 999px;
  cursor: pointer;
}

.qc__ghost:hover {
  border-color: var(--gold, #c8a24a);
  color: var(--gold, #c8a24a);
}

.qc__list {
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.qc__msg {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.qc__msg--user {
  align-items: flex-end;
}

.qc__role {
  margin: 0;
  font-size: 11px;
  letter-spacing: 0.14em;
  color: var(--ink-3, #8a908c);
}

.qc__bubble {
  max-width: 88%;
  padding: 14px 18px;
  background: var(--surface, #fff);
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 12px;
}

.qc__msg--user .qc__bubble {
  background: color-mix(in srgb, var(--gold, #c8a24a) 9%, transparent);
  border-color: color-mix(in srgb, var(--gold, #c8a24a) 26%, transparent);
}

.qc__text {
  margin: 0;
  font-size: 14px;
  line-height: 1.95;
  color: var(--ink, #0b0e0d);
  white-space: pre-wrap;
  word-break: break-word;
}

.qc__pending {
  margin: 0;
  font-size: 13px;
  color: var(--ink-3, #8a908c);
}

/* 保存按钮靠右贴在回答末尾：读到哪里想留档，手就在哪里 */
.qc__msg-actions {
  display: flex;
  justify-content: flex-end;
  margin-top: 10px;
}

/* 保存/导出按钮的样式在 @/ai/insight-actions.vue 内，这里只留「未登录」提示 */
.qc__save-hint {
  font-size: 12px;
  color: var(--ink-3, #8a908c);
}

.qc__error {
  margin: 6px 0 0;
  font-size: 12.5px;
  color: var(--vermilion, #c0453a);
}

.qc__truncated {
  margin: 8px 0 0;
  padding-left: 8px;
  font-size: 12.5px;
  line-height: 1.7;
  color: var(--gold, #c8a24a);
  border-left: 2px solid var(--gold, #c8a24a);
}

.qc__composer {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 14px 16px;
  background: var(--surface, #fff);
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 12px;
}

.qc__composer textarea {
  padding: 8px 10px;
  font-family: inherit;
  font-size: 14px;
  line-height: 1.8;
  color: var(--ink, #0b0e0d);
  background: var(--paper, #faf9f6);
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 8px;
  resize: vertical;
  outline: none;
}

.qc__composer textarea:focus {
  border-color: var(--gold, #c8a24a);
}

.qc__composer-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 10px;
}

.qc__send {
  padding: 9px 26px;
  font-family: inherit;
  font-size: 13.5px;
  color: var(--paper, #faf9f6);
  background: var(--ink, #0b0e0d);
  border: 1px solid var(--ink, #0b0e0d);
  border-radius: 8px;
  cursor: pointer;
}

.qc__send:disabled {
  opacity: 0.45;
  cursor: default;
}

.qc__stop {
  padding: 8px 18px;
  font-family: inherit;
  font-size: 13px;
  color: var(--vermilion, #c0453a);
  background: none;
  border: 1px solid color-mix(in srgb, var(--vermilion, #c0453a) 40%, transparent);
  border-radius: 999px;
  cursor: pointer;
}

.qc__tip {
  margin: 0;
  font-size: 11.5px;
  color: var(--ink-3, #8a908c);
  text-align: center;
}

.qc__empty {
  margin: 0;
  padding: 28px;
  font-size: 13px;
  color: var(--ink-3, #8a908c);
  text-align: center;
  border: 1px dashed var(--line, #e4e0d6);
  border-radius: 14px;
}

@media (width <= 960px) {
  .qc {
    padding: 40px var(--gutter, 24px) 72px 20px;
  }

  .qc__bubble {
    max-width: 100%;
  }
}
</style>
