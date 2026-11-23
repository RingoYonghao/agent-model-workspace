<script setup lang="ts">
/**
 * 起卦方式面板：手工指定 / 铜钱摇卦 / 数理起卦 / 时间起卦。
 *
 * <p><b>为什么四种方式合在一个组件里</b>：小程序那边是四个独立页面，页面间靠
 * storage 传表单快照；PC 端没有「页面切换成本」，而且用户改主意换方式时
 * 不应该丢掉已经填好的问事内容 —— 一个组件内 v-if 切换，状态自然保留。</p>
 *
 * <p>四种方式都通过 {@code v-model:yaos} 向上交出六爻，父组件只管「拿到六爻就去装卦」。
 * 推导过程（时间起卦的算式、报数的余数）通过 {@code v-model:detail} 交出，
 * 结果页的「起卦规则」直接展示 —— 不给推导过程，用户会怀疑卦是随机出的。</p>
 */
import { computed, ref, watch } from 'vue'

import { qiguaByNumber, qiguaByTime, shakeCoins, yaoByCoins, type QiguaCalendar } from '../../lib/qigua'
import { YAO, isMoving, isYang, type QiGuaMethod, type YaoState } from '../../lib/types'
import { BA_GUA, findGua } from '../../lib/gua64'
import { YAO_OPTIONS } from '../../lib/chart'

const props = defineProps<{
  method: QiGuaMethod
}>()

const yaos = defineModel<YaoState[]>('yaos', { required: true })
const detail = defineModel<string[]>('detail', { required: true })

const POSITION_NAMES = ['初爻', '二爻', '三爻', '四爻', '五爻', '上爻'] as const

/** 六个静少阳：手工指定与摇卦的初始态，也是「空盘」的占位值 */
const EMPTY_YAOS: YaoState[] = [
  YAO.SHAO_YANG,
  YAO.SHAO_YANG,
  YAO.SHAO_YANG,
  YAO.SHAO_YANG,
  YAO.SHAO_YANG,
  YAO.SHAO_YANG,
]

/** 改某一爻（模板里不要直接给 defineModel 赋值，改成具名函数更不容易写错下标） */
function setYao(index: number, value: YaoState): void {
  yaos.value = yaos.value.map((item, i) => (i === index ? value : item))
}

/** 手工指定：默认全少阳（用户只改需要变的爻即可） */
function resetManual(): void {
  yaos.value = [...EMPTY_YAOS]
  detail.value = []
}

/* ---------------- 铜钱摇卦 ---------------- */
/** 每一爻的三枚铜钱（true = 背面），未摇为 null */
const coinRows = ref<Array<boolean[] | null>>([null, null, null, null, null, null])
/** 刚摇出的一爻，用于「这一次」的即时反馈 */
const lastShake = ref<{ index: number; coins: boolean[]; yao: YaoState } | null>(null)

const nextCoinIndex = computed(() => coinRows.value.findIndex((row) => row === null))

function shakeAt(index: number): void {
  const { coins, backs } = shakeCoins()
  const yao = yaoByCoins(backs)
  const rows = [...coinRows.value]
  rows[index] = coins
  coinRows.value = rows
  lastShake.value = { index, coins, yao }
  yaos.value = rows.map((row) => (row === null ? YAO.SHAO_YANG : yaoByCoins(row.filter(Boolean).length)))
  detail.value = [`已摇 ${rows.filter((row) => row !== null).length} 爻（自初爻起）`]
}

function resetCoins(): void {
  coinRows.value = [null, null, null, null, null, null]
  lastShake.value = null
  yaos.value = [...EMPTY_YAOS]
  detail.value = []
}

function yaoName(yao: YaoState): string {
  return YAO_OPTIONS.find((item) => item.value === yao)?.label ?? ''
}

/* ---------------- 数理起卦 ---------------- */
const numbers = ref<string[]>(['', '', ''])
const numberValidationError = computed(() => {
  for (const raw of numbers.value) {
    if (raw.trim() === '') continue
    const n = Number(raw)
    if (!Number.isInteger(n) || n < 1 || n > 9999) return '三个数都必须是 1–9999 的整数'
  }
  return ''
})

const numberSum = computed(() => {
  const list = numbers.value.map((raw) => Number(raw))
  if (list.some((n) => !Number.isInteger(n) || n < 1 || n > 9999)) return 0
  return list.reduce((acc, n) => acc + n, 0)
})

function applyNumber(): void {
  if (numberSum.value <= 0) return
  const result = qiguaByNumber(new Date(), numberSum.value)
  yaos.value = result.yaos
  detail.value = result.detail
}

/* ---------------- 时间起卦 ---------------- */
const calendar = ref<QiguaCalendar>('lunar')
const timeText = ref(currentMinuteText())

function currentMinuteText(): string {
  const now = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(now.getHours())}:${pad(now.getMinutes())}`
}

function useNow(): void {
  timeText.value = currentMinuteText()
  applyTime()
}

function applyTime(): void {
  const date = new Date(timeText.value)
  if (Number.isNaN(date.getTime())) return
  try {
    const result = qiguaByTime(date, calendar.value)
    yaos.value = result.yaos
    detail.value = result.detail
  } catch (error) {
    detail.value = [error instanceof Error ? error.message : '起卦失败']
  }
}

/* ---------------- 实时卦象预览 ---------------- */
const preview = computed(() => {
  const gua = findGua(yaos.value.map(isYang))
  if (!gua) return null
  const moving = yaos.value.filter(isMoving).length
  return {
    name: gua.name,
    upper: BA_GUA[gua.upper].name,
    lower: BA_GUA[gua.lower].name,
    moving,
  }
})

/** 切到某一种方式时清掉上一种方式的残留：不清理会让「手工选的爻」跟着摇卦走 */
watch(
  () => props.method,
  (method) => {
    if (method === 'manual') resetManual()
    else if (method === 'coins') resetCoins()
    else if (method === 'number') {
      numbers.value = ['', '', '']
      detail.value = []
    } else if (method === 'time') applyTime()
  },
  { immediate: true },
)
</script>

<template>
  <div class="qp">
    <!-- 手工指定 -->
    <div v-if="method === 'manual'" class="qp__manual">
      <p class="qp__tip">自初爻（最下）起，逐爻选择；选「老阴」「老阳」即为动爻。</p>
      <div v-for="index in 6" :key="index" class="qp__row">
        <span class="qp__pos">{{ POSITION_NAMES[index - 1] }}</span>
        <div class="qp__opts">
          <button
            v-for="option in YAO_OPTIONS"
            :key="option.value"
            type="button"
            class="qp__opt"
            :class="{ 'is-on': yaos[index - 1] === option.value }"
            @click="setYao(index - 1, option.value)"
          >
            <span class="qp__opt-name">{{ option.label }}</span>
            <span class="qp__opt-alias">{{ option.alias }}</span>
          </button>
        </div>
      </div>
    </div>

    <!-- 铜钱摇卦 -->
    <div v-else-if="method === 'coins'" class="qp__coins">
      <p class="qp__tip">
        三枚铜钱摇六次，自初爻起。三背为老阳（动）、两背为少阳、一背为少阴、三字为老阴（动）。
      </p>
      <div class="qp__coin-grid">
        <button
          v-for="(row, index) in coinRows"
          :key="index"
          type="button"
          class="qp__coin-cell"
          :class="{ 'is-done': row !== null, 'is-next': index === nextCoinIndex }"
          :disabled="row === null && index !== nextCoinIndex"
          @click="shakeAt(index)"
        >
          <span class="qp__pos">{{ POSITION_NAMES[index] }}</span>
          <span v-if="row === null" class="qp__coin-empty">{{ index === nextCoinIndex ? '点击摇卦' : '待摇' }}</span>
          <span v-else class="qp__coin-coins">
            <span v-for="(back, ci) in row" :key="ci" class="qp__coin" :class="{ 'is-back': back }">
              {{ back ? '背' : '字' }}
            </span>
          </span>
          <span v-if="row !== null" class="qp__coin-yao">{{ yaoName(yaos[index] ?? YAO.SHAO_YANG) }}</span>
        </button>
      </div>
      <div class="qp__coin-foot">
        <p v-if="lastShake" class="qp__tip">
          第 {{ lastShake.index + 1 }} 爻：{{ lastShake.coins.map((c) => (c ? '背' : '字')).join(' ') }}
          → {{ yaoName(lastShake.yao) }}
        </p>
        <button type="button" class="qp__link" @click="resetCoins">重摇全部</button>
      </div>
    </div>

    <!-- 数理起卦 -->
    <div v-else-if="method === 'number'" class="qp__number">
      <p class="qp__tip">
        报三个 1–9999 的数（心中默想所问之事）。以当前时间起卦得本卦，三数之和定动爻。
      </p>
      <div class="qp__number-row">
        <label v-for="(_, index) in numbers" :key="index" class="qp__number-cell">
          <span>第 {{ index + 1 }} 数</span>
          <input
            v-model="numbers[index]"
            type="number"
            min="1"
            max="9999"
            inputmode="numeric"
            placeholder="1-9999"
            @change="applyNumber"
          />
        </label>
      </div>
      <p v-if="numberValidationError" class="qp__error">{{ numberValidationError }}</p>
      <p class="qp__tip">合计：{{ numberSum || '—' }} 动爻：{{ numberSum ? ((numberSum - 1) % 6) + 1 : '—' }}</p>
    </div>

    <!-- 时间起卦 -->
    <div v-else class="qp__time">
      <p class="qp__tip">
        六爻传统「年月日时起卦」：农历口径按年支 + 农历月 + 农历日取上卦，再加时支取下卦与动爻。
      </p>
      <div class="qp__time-row">
        <label class="qp__time-cell">
          <span>起卦时刻</span>
          <input v-model="timeText" type="datetime-local" @change="applyTime" />
        </label>
        <button type="button" class="qp__now" @click="useNow">此刻</button>
      </div>
      <div class="qp__cal">
        <span class="qp__cal-label">历法口径</span>
        <button
          type="button"
          class="qp__chip"
          :class="{ 'is-on': calendar === 'lunar' }"
          @click="calendar = 'lunar'; applyTime()"
        >
          农历（默认）
        </button>
        <button
          type="button"
          class="qp__chip"
          :class="{ 'is-on': calendar === 'solar' }"
          @click="calendar = 'solar'; applyTime()"
        >
          公历数字直加
        </button>
      </div>
    </div>

    <!-- 实时预览 + 推导过程 -->
    <div class="qp__preview">
      <p v-if="preview" class="qp__preview-line">
        当前卦象：<b>{{ preview.name }}</b>
        <span class="qp__preview-meta">
          {{ preview.upper }}上 {{ preview.lower }}下 · 动爻 {{ preview.moving }} 个
        </span>
      </p>
      <p v-else class="qp__preview-line qp__preview-line--empty">尚未成卦</p>
      <ul v-if="detail.length > 0" class="qp__detail">
        <li v-for="(line, index) in detail" :key="index">{{ line }}</li>
      </ul>
    </div>
  </div>
</template>

<style scoped>
.qp {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.qp__tip {
  margin: 0;
  font-size: 12.5px;
  line-height: 1.7;
  color: var(--ink-3, #8a908c);
}

.qp__error {
  margin: 0;
  font-size: 12.5px;
  color: var(--vermilion, #c0453a);
}

/* 手工指定 */
.qp__manual {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.qp__row {
  display: flex;
  align-items: center;
  gap: 14px;
}

.qp__pos {
  flex: 0 0 42px;
  font-size: 12px;
  color: var(--ink-3, #8a908c);
  letter-spacing: 0.06em;
}

.qp__opts {
  display: flex;
  flex: 1;
  flex-wrap: wrap;
  gap: 8px;
}

.qp__opt {
  display: flex;
  align-items: baseline;
  gap: 6px;
  min-width: 92px;
  padding: 7px 12px;
  font-size: 13px;
  color: var(--ink-2, #5c6561);
  background: var(--surface, #fff);
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 8px;
  cursor: pointer;
  transition: 0.16s;
}

.qp__opt:hover {
  border-color: var(--gold, #c8a24a);
}

.qp__opt.is-on {
  color: var(--paper, #faf9f6);
  background: var(--ink, #0b0e0d);
  border-color: var(--ink, #0b0e0d);
}

.qp__opt-alias {
  font-family: var(--serif, 'Songti SC', serif);
  opacity: 0.7;
}

/* 铜钱 */
.qp__coin-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px;
}

.qp__coin-cell {
  display: flex;
  flex-direction: column;
  gap: 6px;
  align-items: flex-start;
  padding: 12px 14px;
  text-align: left;
  background: color-mix(in srgb, var(--paper, #faf9f6) 60%, #fff);
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 10px;
  cursor: pointer;
  transition: 0.16s;
}

.qp__coin-cell:disabled {
  cursor: default;
  opacity: 0.75;
}

.qp__coin-cell.is-done {
  background: #fff;
}

.qp__coin-cell.is-next {
  border-color: var(--gold, #c8a24a);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--gold, #c8a24a) 16%, transparent);
}

.qp__coin-empty {
  font-size: 12.5px;
  color: var(--ink-3, #8a908c);
}

.qp__coin-coins {
  display: flex;
  gap: 6px;
}

.qp__coin {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  font-size: 11.5px;
  color: var(--ink-2, #5c6561);
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 50%;
}

.qp__coin.is-back {
  color: var(--paper, #faf9f6);
  background: var(--ink, #0b0e0d);
  border-color: var(--ink, #0b0e0d);
}

.qp__coin-yao {
  font-size: 12px;
  color: var(--ink, #0b0e0d);
}

.qp__coin-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.qp__link {
  padding: 0;
  font-size: 12.5px;
  color: var(--ink-3, #8a908c);
  background: none;
  border: 0;
  border-bottom: 1px solid currentColor;
  cursor: pointer;
}

/* 数理 */
.qp__number-row {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
}

.qp__number-cell {
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 12px;
  color: var(--ink-3, #8a908c);
}

.qp__number-cell input {
  padding: 9px 12px;
  font-size: 14px;
  color: var(--ink, #0b0e0d);
  background: var(--surface, #fff);
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 8px;
  outline: none;
}

.qp__number-cell input:focus {
  border-color: var(--gold, #c8a24a);
}

/* 时间 */
.qp__time-row {
  display: flex;
  align-items: flex-end;
  gap: 12px;
}

.qp__time-cell {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 6px;
  font-size: 12px;
  color: var(--ink-3, #8a908c);
}

.qp__time-cell input {
  padding: 9px 12px;
  font-size: 14px;
  color: var(--ink, #0b0e0d);
  background: var(--surface, #fff);
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 8px;
  outline: none;
}

.qp__now {
  padding: 9px 16px;
  font-size: 13px;
  color: var(--ink, #0b0e0d);
  background: color-mix(in srgb, var(--gold, #c8a24a) 14%, transparent);
  border: 1px solid color-mix(in srgb, var(--gold, #c8a24a) 40%, transparent);
  border-radius: 8px;
  cursor: pointer;
}

.qp__cal {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-top: 12px;
}

.qp__cal-label {
  font-size: 12px;
  color: var(--ink-3, #8a908c);
}

.qp__chip {
  padding: 5px 13px;
  font-size: 12.5px;
  color: var(--ink-2, #5c6561);
  background: var(--surface, #fff);
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 999px;
  cursor: pointer;
}

.qp__chip.is-on {
  color: #fff;
  background: var(--gold, #c8a24a);
  border-color: var(--gold, #c8a24a);
}

/* 预览 */
.qp__preview {
  padding: 14px 16px;
  background: color-mix(in srgb, var(--gold, #c8a24a) 5%, transparent);
  border-radius: 10px;
}

.qp__preview-line {
  margin: 0;
  font-size: 13.5px;
  color: var(--ink, #0b0e0d);
}

.qp__preview-line--empty {
  color: var(--ink-3, #8a908c);
}

.qp__preview-meta {
  margin-left: 10px;
  font-size: 12px;
  color: var(--ink-3, #8a908c);
}

.qp__detail {
  margin: 8px 0 0;
  padding-left: 1.1em;
  font-size: 12px;
  line-height: 1.85;
  color: var(--ink-2, #5c6561);
}

@media (width <= 720px) {
  .qp__coin-grid,
  .qp__number-row {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .qp__row {
    flex-direction: column;
    align-items: flex-start;
    gap: 6px;
  }
}
</style>
