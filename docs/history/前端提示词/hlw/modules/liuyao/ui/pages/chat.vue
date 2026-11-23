<script setup lang="ts">
/**
 * 六爻 AI 解卦。
 *
 * <p><b>首条消息不是用户打的</b>：进入页面就把整盘提示词发出去，用户看到的第一屏
 * 是一段解读而不是一个空输入框。提示词全文不在气泡里显示，只显示一行摘要 ——
 * 那张盘已经在上一页看过了，把 40 行装卦文本再铺一遍只会把回答挤到屏幕外。</p>
 *
 * <p>会话 id 生成一次就写回 storage：离开页面再进来要接着聊，
 * 而不是每进来一次就开一个新会话（那会让 AI 忘记前文）。</p>
 */
import type { InsightTarget } from '@/ai/insight-config'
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
import { isLoggedIn } from '@/session'

import { chatStream } from '../../api/chat'
import { saveLiuYaoCase } from '../../lib/archive'
import { patchConversationId, patchProfileId, readLiuYaoResult } from '../../lib/context'
import { buildLiuYaoPrompt } from '../../lib/prompt'

const router = useRouter()
const { t } = useI18n()

/** 未登录不能用 AI 解读（解读结果会写进档案，必须先有身份） */
const loggedIn = isLoggedIn()

const result = readLiuYaoResult()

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

const conversationId = result?.conversationId ?? `liuyao-${Date.now().toString(16)}`

/** 自动提示词的摘要（气泡上只显示这一行） */
const autoSummary = result
  ? `${result.chart.benGuaName} · 用神 ${result.chart.yongShen ?? '官鬼'} · ${result.form.matter}`
  : ''

function pushAssistant(): void {
  messages.value = [...messages.value, { role: 'assistant', turn: startTurn() }]
}

/** 对最新一条 assistant 气泡做增量追加（不可变更新，保证响应式） */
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
    const used = await chatStream(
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
    patchConversationId(conversationId)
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
  setProfileId: (id) => patchProfileId(id),
  createProfile: () => {
    if (result === null) return Promise.reject(new Error('没有可保存的卦'))
    return saveLiuYaoCase(result)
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
  void send((target) => buildLiuYaoPrompt(result.chart, {
    matter: result.form.matter,
    matterType: result.form.matterType,
    matterSubType: result.form.matterSubType,
    name: result.form.name,
    gender: result.form.gender,
    date: result.form.date,
    method: result.form.method,
  }, target.sections), { silentUser: true })
})

onBeforeUnmount(() => {
  controller?.abort()
})
</script>

<template>
  <section class="lc">
    <header class="lc__head">
      <div>
        <p class="lc__eyebrow">六爻 · AI 解卦</p>
        <h1 class="lc__title">{{ result?.chart.benGuaName ?? 'AI 解卦' }}</h1>
        <p v-if="result" class="lc__sub">
          {{ result.form.matter }} · 用神 {{ result.chart.yongShen ?? '官鬼' }} ·
          {{ result.chart.dayGanZhi }}日 {{ result.chart.xunKong }}旬空
        </p>
      </div>
      <div class="lc__head-actions">
        <button class="lc__ghost" type="button" @click="router.push('/liuyao')">回排盘</button>
      </div>
    </header>

    <LoginGate v-if="!loggedIn" />

    <p v-else-if="result === null" class="lc__empty">
      还没有可解读的卦。请先回<a href="/liuyao">六爻起卦</a>排一盘。
    </p>

    <template v-else>
      <div class="lc__list">
        <article
          v-for="(message, index) in messages"
          :key="index"
          class="lc__msg"
          :class="`lc__msg--${message.role}`"
        >
          <p class="lc__role">{{ message.role === 'user' ? '我' : '解卦' }}</p>
          <div class="lc__bubble">
            <p v-if="turnText(message) !== ''" class="lc__text">{{ turnText(message) }}</p>
            <ChatWaiting
              v-else-if="isStreaming(message)"
              :label="waitingLabel"
              :seconds="waitingSeconds"
            />
            <p v-if="errorText(message, t)" class="lc__error">{{ errorText(message, t) }}</p>
            <!-- 截断不是失败：正文能读、能存，但必须说清它不完整 -->
            <p v-if="truncationText(message, t)" class="lc__truncated">{{ truncationText(message, t) }}</p>
          </div>
          <!-- 只给「答完且没出错」的 assistant 消息挂保存/导出：流式中的是半句话，断流或报错的是残稿 -->
          <div v-if="canAttachActions(message)" class="lc__msg-actions">
            <span v-if="!canSave" class="lc__save-hint">{{ t('common.insightNeedLogin') }}</span>
            <InsightActions
              v-else
              title="六爻解读"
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


      <form class="lc__composer" @submit.prevent="submitInput">
        <textarea
          v-model="input"
          rows="2"
          maxlength="500"
          placeholder="继续追问，如：应期大概在什么时候？"
          @keydown.enter.exact.prevent="submitInput"
        />
        <div class="lc__composer-actions">
          <button v-if="sending" class="lc__stop" type="button" @click="stop">停止</button>
          <button v-else-if="messages.length > 0" class="lc__ghost" type="button" @click="retry">重答</button>
          <button class="lc__send" type="submit" :disabled="sending || input.trim() === ''">发送</button>
        </div>
      </form>
      <p class="lc__tip">AI 解读仅供参考，不作决策依据。</p>
    </template>
  </section>
</template>

<style scoped>
.lc {
  display: flex;
  flex-direction: column;
  gap: 20px;
  max-width: 880px;
  padding: 56px var(--gutter, 48px) 96px 32px;
}

.lc__head {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 14px;
  padding-bottom: 18px;
  border-bottom: 1px solid var(--line, #e4e0d6);
}

.lc__eyebrow {
  margin: 0 0 8px;
  font-size: 11.5px;
  letter-spacing: 0.18em;
  color: var(--ink-3, #8a908c);
}

.lc__title {
  margin: 0;
  font-family: var(--serif, 'Songti SC', serif);
  font-size: 26px;
  letter-spacing: 0.08em;
  color: var(--ink, #0b0e0d);
}

.lc__sub {
  margin: 8px 0 0;
  font-size: 12.5px;
  color: var(--ink-3, #8a908c);
}

.lc__ghost {
  padding: 8px 18px;
  font-family: inherit;
  font-size: 13px;
  color: var(--ink, #0b0e0d);
  background: none;
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 999px;
  cursor: pointer;
}

.lc__ghost:hover {
  border-color: var(--gold, #c8a24a);
  color: var(--gold, #c8a24a);
}

.lc__list {
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.lc__msg {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.lc__msg--user {
  align-items: flex-end;
}

.lc__role {
  margin: 0;
  font-size: 11px;
  letter-spacing: 0.14em;
  color: var(--ink-3, #8a908c);
}

.lc__bubble {
  max-width: 88%;
  padding: 14px 18px;
  background: var(--surface, #fff);
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 12px;
}

.lc__msg--user .lc__bubble {
  background: color-mix(in srgb, var(--gold, #c8a24a) 9%, transparent);
  border-color: color-mix(in srgb, var(--gold, #c8a24a) 26%, transparent);
}

.lc__text {
  margin: 0;
  font-size: 14px;
  line-height: 1.95;
  color: var(--ink, #0b0e0d);
  white-space: pre-wrap;
  word-break: break-word;
}

.lc__pending {
  margin: 0;
  font-size: 13px;
  color: var(--ink-3, #8a908c);
}

/* 保存按钮靠右贴在回答末尾：读到哪里想留档，手就在哪里 */
.lc__msg-actions {
  display: flex;
  justify-content: flex-end;
  margin-top: 10px;
}

/* 保存/导出按钮的样式在 @/ai/insight-actions.vue 内，这里只留「未登录」提示 */
.lc__save-hint {
  font-size: 12px;
  color: var(--ink-3, #8a908c);
}

.lc__error {
  margin: 6px 0 0;
  font-size: 12.5px;
  color: var(--vermilion, #c0453a);
}

.lc__truncated {
  margin: 8px 0 0;
  padding-left: 8px;
  font-size: 12.5px;
  line-height: 1.7;
  color: var(--gold, #c8a24a);
  border-left: 2px solid var(--gold, #c8a24a);
}

.lc__composer {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 14px 16px;
  background: var(--surface, #fff);
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 12px;
}

.lc__composer textarea {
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

.lc__composer textarea:focus {
  border-color: var(--gold, #c8a24a);
}

.lc__composer-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 10px;
}

.lc__send {
  padding: 9px 26px;
  font-family: inherit;
  font-size: 13.5px;
  color: var(--paper, #faf9f6);
  background: var(--ink, #0b0e0d);
  border: 1px solid var(--ink, #0b0e0d);
  border-radius: 8px;
  cursor: pointer;
}

.lc__send:disabled {
  opacity: 0.45;
  cursor: default;
}

.lc__stop {
  padding: 8px 18px;
  font-family: inherit;
  font-size: 13px;
  color: var(--vermilion, #c0453a);
  background: none;
  border: 1px solid color-mix(in srgb, var(--vermilion, #c0453a) 40%, transparent);
  border-radius: 999px;
  cursor: pointer;
}

.lc__tip {
  margin: 0;
  font-size: 11.5px;
  color: var(--ink-3, #8a908c);
  text-align: center;
}

.lc__empty {
  margin: 0;
  padding: 28px;
  font-size: 13px;
  color: var(--ink-3, #8a908c);
  text-align: center;
  border: 1px dashed var(--line, #e4e0d6);
  border-radius: 14px;
}

@media (width <= 960px) {
  .lc {
    padding: 40px var(--gutter, 24px) 72px 20px;
  }

  .lc__bubble {
    max-width: 100%;
  }
}
</style>
