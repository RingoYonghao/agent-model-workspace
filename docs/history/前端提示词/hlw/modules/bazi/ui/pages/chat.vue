<script setup lang="ts">
/**
 * 八字 AI 解读。
 *
 * <p>进入即把整盘提示词发出去（`buildBaziPrompt` 已含四柱、藏干十神、神煞、大运与
 * 解读要求），用户看到的第一屏是判断而不是空输入框 —— 与紫微 / 奇门 / 大六壬同一套交互。</p>
 *
 * <p>盘面从本地快照读，不重新排盘：解读的对象必须是「用户刚才看到的那张盘」，
 * 重排会得到一张略有不同却同样权威的盘，而 AI 说的每一条都对不上屏幕。</p>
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
import { createArchive } from '@/archive/api'

import { patchBaziConversationId, patchBaziProfileId, readBaziChat } from '../../lib/chat-context'
import { buildBaziPrompt } from '../../lib/prompt'

const router = useRouter()
const { t } = useI18n()

/** 未登录不能用 AI 解读（解读结果会写进档案，必须先有身份） */
const loggedIn = isLoggedIn()

/** agent-platform 侧配置的 skill key；与小程序同一套引擎规则 */
const snapshot = readBaziChat()

const messages = ref<ChatMessage[]>([])
const input = ref('')
const sending = ref(false)

/**
 * 等待态：骨架 + 阶段文案 + 已等秒数。
 *
 * <p>八字整盘解读的首字延迟可达 25 秒以上（模型要先读完盘面再查典籍），
 * 这期间界面必须持续说明「还在做什么」，否则用户无法区分「在算」和「卡了」。</p>
 */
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

const conversationId = snapshot?.conversationId ?? `bazi-${Date.now().toString(16)}`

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
      'bazi',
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
    patchBaziConversationId(conversationId)
  }
}

function stop(): void {
  // 先落终态再断流：abort 之后流会以异常结束，先落能让结果与事件先后无关
  updateLast({ type: 'aborted' })
  controller?.abort()
}

function retry(): void {
  const lastUser = [...messages.value].reverse().find((item) => item.role === 'user')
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
  getProfileId: () => snapshot?.profileId ?? '',
  setProfileId: (id) => patchBaziProfileId(id),
  createProfile: () => {
    if (snapshot === null) return Promise.reject(new Error('没有可保存的盘面'))
    return createArchive(snapshot.saveRequest)
  },
  getTitle: () => snapshot?.summary ?? '',
    getSkill: () => usedSkill.value,
})

/** 模板按「消息」调用，composable 按「正文 + 下标」，这里只做转接（导出前自动保存要用返回值） */
function saveInsight(message: ChatMessage, index: number): Promise<string> {
  return save(turnText(message), index, noteGenMeta(message))
}

onMounted(() => {
  // 未登录不发起解读：既省一次必然失败的请求，也不会留下半个会话
  if (!loggedIn) return
  if (snapshot === null || started) return
  started = true
  messages.value = [{ role: 'user', text: snapshot.summary }]
  void send((target) => buildBaziPrompt(snapshot.chart, {
      ...(snapshot.form.name === undefined ? {} : { name: snapshot.form.name }),
      ...(snapshot.form.matter === undefined ? {} : { matter: snapshot.form.matter }),
      ...(snapshot.form.birthPlace === undefined ? {} : { birthPlace: snapshot.form.birthPlace }),
      ...(snapshot.form.longitude === undefined ? {} : { longitude: snapshot.form.longitude }),
    }, target.sections),
    { silentUser: true },
  )
})

onBeforeUnmount(() => {
  controller?.abort()
})
</script>

<template>
  <section class="mc">
    <header class="mc__head">
      <button class="mc__back" type="button" @click="router.back()">← 返回盘面</button>
      <h1 class="mc__title">八字 · AI 解读</h1>
    </header>

    <LoginGate v-if="!loggedIn" />

    <p v-else-if="snapshot === null" class="mc__empty">
      没有可解读的盘面。请先在八字页排盘，再点「AI 解读」。
    </p>

    <template v-else>
      <div class="mc__list">
        <article
          v-for="(message, index) in messages"
          :key="index"
          class="mc__msg"
          :class="`is-${message.role}`"
        >
          <p class="mc__role">{{ message.role === 'user' ? '你' : 'AI' }}</p>
          <!-- 首个正文字符到达前：骨架 + 「正在做什么」，而不是一个只有光标的空框 -->
          <ChatWaiting
            v-if="isStreaming(message) && turnText(message) === ''"
            :label="waitingLabel"
            :seconds="waitingSeconds"
          />
          <p v-else class="mc__text">{{ turnText(message) }}<span v-if="isStreaming(message)" class="mc__caret">▍</span></p>
          <p v-if="errorText(message, t) !== ''" class="mc__error">
            {{ errorText(message, t) }}
            <button class="mc__link" type="button" @click="retry">重试</button>
          </p>
          <!-- 截断不是失败：正文能读、能存，但必须说清它不完整 -->
          <p v-if="truncationText(message, t)" class="mc__truncated">{{ truncationText(message, t) }}</p>
          <!-- 只给「答完且没出错」的 assistant 消息挂保存/导出：流式中的是半句话，断流或报错的是残稿 -->
          <div v-if="canAttachActions(message)" class="mc__msg-actions">
            <span v-if="!canSave" class="mc__save-hint">{{ t('common.insightNeedLogin') }}</span>
            <InsightActions
              v-else
              title="八字解读"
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

      <form class="mc__compose" @submit.prevent="submitInput">
        <input v-model="input" class="mc__input" type="text" placeholder="继续追问，例如「这两年适合换工作吗」">
        <button v-if="sending" class="mc__stop" type="button" @click="stop">停止</button>
        <button v-else class="mc__send" type="submit" :disabled="input.trim() === ''">发送</button>
      </form>
    </template>
  </section>
</template>

<style scoped>
.mc {
  display: flex;
  flex-direction: column;
  gap: 18px;
  max-width: 860px;
  padding: 40px var(--gutter, 48px) 96px 32px;
}

.mc__head {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding-bottom: 16px;
  border-bottom: 1px solid var(--line, #e4e0d6);
}

.mc__back {
  align-self: flex-start;
  padding: 0;
  font-size: 12.5px;
  color: var(--ink-3, #8a908c);
  cursor: pointer;
  background: transparent;
  border: 0;
}

.mc__title {
  margin: 0;
  font-family: var(--serif, 'Songti SC', 'STSong', 'SimSun', serif);
  font-size: 22px;
  letter-spacing: 0.06em;
}

.mc__empty {
  font-size: 13.5px;
  color: var(--ink-3, #8a908c);
}

.mc__list {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.mc__msg {
  padding: 14px 16px;
  background: #fff;
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 10px;
}

.mc__msg.is-user {
  background: var(--gold-04, rgb(200 162 74 / 4%));
}

.mc__role {
  margin: 0 0 6px;
  font-size: 11.5px;
  color: var(--ink-3, #8a908c);
  letter-spacing: 0.12em;
}

.mc__text {
  margin: 0;
  font-size: 14px;
  line-height: 1.9;
  white-space: pre-wrap;
}

.mc__caret {
  animation: mc-blink 1s steps(2) infinite;
}

@keyframes mc-blink {
  50% {
    opacity: 0;
  }
}

.mc__error {
  margin: 8px 0 0;
  font-size: 12.5px;
  color: var(--vermilion, #c0453a);
}

/* 截断用金色描边而不是红色：内容是能用的，只是不完整 */
.mc__truncated {
  margin: 8px 0 0;
  padding-left: 8px;
  font-size: 12.5px;
  line-height: 1.7;
  color: var(--gold, #c8a24a);
  border-left: 2px solid var(--gold, #c8a24a);
}

.mc__link {
  padding: 0;
  margin-left: 6px;
  font-size: 12.5px;
  color: var(--gold, #c8a24a);
  cursor: pointer;
  background: transparent;
  border: 0;
  text-decoration: underline;
}

/* 保存按钮靠右贴在回答末尾：读到哪里想留档，手就在哪里 */
.mc__msg-actions {
  display: flex;
  justify-content: flex-end;
  margin-top: 12px;
}

/* 保存/导出按钮的样式在 @/ai/insight-actions.vue 内，这里只留「未登录」提示 */
.mc__save-hint {
  font-size: 12px;
  color: var(--ink-3, #8a908c);
}

.mc__compose {
  display: flex;
  gap: 10px;
  padding-top: 8px;
}

.mc__input {
  flex: 1;
  height: 40px;
  padding: 0 14px;
  font-family: inherit;
  font-size: 13.5px;
  background: var(--paper, #fbfaf6);
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 999px;
}

.mc__input:focus {
  border-color: var(--gold, #c8a24a);
  outline: none;
}

.mc__send,
.mc__stop {
  height: 40px;
  padding: 0 22px;
  font-family: inherit;
  font-size: 13px;
  cursor: pointer;
  border-radius: 999px;
}

.mc__send {
  color: #fff;
  background: var(--ink, #0b0e0d);
  border: 1px solid var(--ink, #0b0e0d);
}

.mc__send:disabled {
  cursor: not-allowed;
  opacity: 0.45;
}

.mc__stop {
  color: var(--ink, #0b0e0d);
  background: transparent;
  border: 1px solid var(--line, #e4e0d6);
}
</style>
