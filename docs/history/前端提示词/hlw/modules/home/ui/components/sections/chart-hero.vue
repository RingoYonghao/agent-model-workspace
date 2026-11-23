<script setup lang="ts">
import {
  HOUR_BRANCH_LABELS,
  type BaziChart,
  type FiveElement,
  readAlmanac,
  readBaziChart,
  stemElement,
} from '@hlw/domain'
import { computed, ref } from 'vue'

/**
 * 首屏排盘区。
 *
 * 示例盘与用户自排盘走同一个用例（readBaziChart），示例也是算出来的，
 * 因此不存在「示例一套口径、真实一套口径」的偏差。
 *
 * 尚未实现、页面上也不宣称的：十神、旺衰、用神、大运；真太阳时（需经度）。
 */

/** 时辰选项：'' 表示不确定；子时取 0 点（23 点属晚子时，归次日日柱） */
const hourOptions = HOUR_BRANCH_LABELS.map((label, index) => ({
  label,
  value: index === 0 ? '0' : String(index * 2 - 1),
}))

const birthDate = ref('1994-01-28')
const birthHour = ref('')
const chart = ref<BaziChart | null>(null)
const formError = ref('')
const dateInput = ref<HTMLInputElement | null>(null)

/** 示例盘同样由算法得出，不维护第二份写死的数据 */
const sampleChart = readBaziChart({ year: 1994, month: 1, day: 28, hour: 14 })

const shownChart = computed<BaziChart>(() => chart.value ?? sampleChart)
const isSample = computed(() => chart.value === null)
const shownYear = computed(() => parseDate(birthDate.value)?.year ?? 1994)
const currentYearPillar = readAlmanac(new Date()).pillars.year.text

/** 与排盘表单、农历历表同一段：公元 1–2999 年 */
const FIRST_YEAR = 1
const LAST_YEAR = 2999

function parseDate(value: string): { year: number; month: number; day: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (match === null) return null
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  if (year < FIRST_YEAR || year > LAST_YEAR) return null
  if (month < 1 || month > 12 || day < 1 || day > 31) return null
  return { year, month, day }
}

function handleChart(): void {
  const parsed = parseDate(birthDate.value)
  if (parsed === null) {
    formError.value = `请选择 ${FIRST_YEAR}–${LAST_YEAR} 年之间的出生日期`
    return
  }
  formError.value = ''
  chart.value = readBaziChart({
    ...parsed,
    hour: birthHour.value === '' ? null : Number(birthHour.value),
  })
}

/** 「时辰不确定？先按日柱推一张」：只排三柱 */
function handleDayOnly(): void {
  birthHour.value = ''
  handleChart()
}

function resetToSample(): void {
  chart.value = null
  formError.value = ''
}

function focusDate(): void {
  dateInput.value?.focus()
}

defineExpose({ focusDate })

const pillarCells = computed(() => {
  const pillars = shownChart.value.pillars
  return [
    { label: '年', text: pillars.year.text, highlight: false },
    { label: '月', text: pillars.month.text, highlight: false },
    { label: '日', text: pillars.day.text, highlight: true },
    { label: '时', text: pillars.hour?.text ?? '—', highlight: false },
  ]
})

const ELEMENT_ORDER: readonly FiveElement[] = ['木', '火', '土', '金', '水']

const elementRows = computed(() => {
  const counts = shownChart.value.fiveElements
  const max = Math.max(...ELEMENT_ORDER.map((name) => counts[name]), 1)
  return ELEMENT_ORDER.map((name) => ({
    name,
    count: counts[name],
    percent: Math.round((counts[name] / max) * 100),
  }))
})

const dayMasterText = computed(() => {
  const master = shownChart.value.dayMaster
  const element = stemElement(master)
  return element === null ? `${master}日主` : `${master}${element}日主`
})

const fiveElementsText = computed(() =>
  ELEMENT_ORDER.map((name) => `${name}${shownChart.value.fiveElements[name]}`).join(' '),
)
</script>

<template>
  <div class="hero">
    <div class="hero__intro">
      <p class="hero__kicker">✦ 子平术 · 四柱推命</p>
      <h1 class="hero__title">生辰落定，<br />一张盘的干支就排齐了。</h1>
      <p class="hero__lede">月柱按节气换，时柱按真太阳时定。</p>
      <p class="hero__note">
        输入出生日期与时辰，四柱、五行、节气当场排出。不用登录，不用付费，也不用信 —— 每一步都能自己复算。
      </p>

      <form class="bgrp" @submit.prevent="handleChart">
        <label class="bgrp__cell">
          <span class="bgrp__label">出生日期 · 公历</span>
          <input
            ref="dateInput"
            v-model="birthDate"
            class="bgrp__control"
            type="date"
            max="2999-12-31"
            min="0001-01-01"
          />
        </label>
        <label class="bgrp__cell">
          <span class="bgrp__label">出生时辰</span>
          <select v-model="birthHour" class="bgrp__control">
            <option value="">不确定</option>
            <option v-for="option in hourOptions" :key="option.value" :value="option.value">
              {{ option.label }}
            </option>
          </select>
        </label>
        <button class="bgrp__submit" type="submit">免费排盘</button>
      </form>

      <p v-if="formError !== ''" class="hero__error">{{ formError }}</p>

      <button class="hero__hint" type="button" @click="handleDayOnly">
        时辰不确定？先按日柱排一张 →
      </button>

      <ul class="hero__micro">
        <li>算法公开可查</li>
        <li>基础解读免费</li>
        <li>生辰不外传</li>
      </ul>
    </div>

    <aside class="demo">
      <div class="demo__head">
        <span class="demo__pill">{{ isSample ? '示例' : '已排盘' }}</span>
        <span class="demo__title">{{ dayMasterText }} · {{ shownYear }} 年生</span>
        <span class="demo__year">{{ currentYearPillar }}</span>
      </div>

      <div class="pillars">
        <div
          v-for="cell in pillarCells"
          :key="cell.label"
          class="pillars__cell"
          :class="{ 'is-day': cell.highlight }"
        >
          <span class="pillars__text">{{ cell.text }}</span>
          <span class="pillars__label">{{ cell.label }}柱</span>
        </div>
      </div>

      <div class="elements">
        <div v-for="row in elementRows" :key="row.name" class="elements__row">
          <span class="elements__name">{{ row.name }}</span>
          <span class="elements__track" :class="{ 'is-zero': row.count === 0 }">
            <span
              v-if="row.count > 0"
              class="elements__fill"
              :style="{ width: `max(4px, ${row.percent}%)` }"
            />
          </span>
          <span class="elements__count">{{ row.count }}</span>
        </div>
      </div>

      <div class="demo__foot">
        <span class="demo__note">{{ fiveElementsText }}</span>
        <button v-if="!isSample" class="demo__link" type="button" @click="resetToSample">
          回到示例 →
        </button>
        <span v-else class="demo__note demo__note--dim">本地算法即时排出</span>
      </div>
    </aside>
  </div>
</template>

<style scoped>
.hero {
  display: grid;
  grid-template-columns: 1fr 424px;
  gap: 48px;
  align-items: center;
  max-width: var(--wrap);
  padding: 56px var(--gutter) 40px;
  margin: 0 auto;
}

.hero__kicker {
  margin: 0 0 18px;
  font-size: 11.5px;
  color: var(--gold);
  letter-spacing: 1.6px;
}

.hero__title {
  margin: 0;
  font-family: var(--serif);
  font-size: clamp(30px, 3.6vw, 46px);
  font-weight: 700;
  line-height: 1.32;
  color: var(--ink);
  letter-spacing: 0.5px;
}

.hero__lede {
  margin: 14px 0 0;
  font-family: var(--serif);
  font-size: clamp(17px, 1.9vw, 25px);
  color: var(--vermilion);
  letter-spacing: 0.5px;
}

.hero__note {
  max-width: 520px;
  margin: 14px 0 0;
  font-size: 13px;
  line-height: 1.9;
  color: var(--ink-2);
}

.hero__error {
  margin: 10px 0 0;
  font-size: 12.5px;
  color: var(--vermilion);
}

.bgrp {
  display: grid;
  grid-template-columns: 1.15fr 1fr auto;
  align-items: stretch;
  max-width: 610px;
  margin-top: 24px;
  overflow: hidden;
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: var(--r-md);
  box-shadow: var(--shadow-card);
}

.bgrp__cell {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 10px 16px;
  border-right: 1px solid var(--line);
}

.bgrp__label {
  font-size: 10.5px;
  color: var(--ink-3);
}

.bgrp__control {
  width: 100%;
  padding: 3px 0;
  font-family: inherit;
  font-size: 14.5px;
  color: var(--ink);
  background: transparent;
  border: none;
  outline: none;
}

.bgrp__submit {
  padding: 0 24px;
  font-family: inherit;
  font-size: 14px;
  color: var(--paper);
  cursor: pointer;
  background: var(--vermilion);
  border: none;
  transition: filter 0.15s ease;
}

.bgrp__submit:hover {
  filter: brightness(1.07);
}

.hero__hint {
  padding: 0;
  margin: 12px 0 0;
  font-family: inherit;
  font-size: 11.5px;
  color: var(--ink-3);
  cursor: pointer;
  background: none;
  border: none;
}

.hero__hint:hover {
  color: var(--vermilion);
}

.hero__micro {
  display: flex;
  gap: 20px;
  padding: 0;
  margin: 22px 0 0;
  font-size: 11.5px;
  color: var(--ink-3);
  list-style: none;
}

.hero__micro li {
  position: relative;
  padding-left: 11px;
}

.hero__micro li::before {
  position: absolute;
  top: 6px;
  left: 0;
  width: 4px;
  height: 4px;
  content: '';
  background: var(--gold);
  border-radius: 50%;
}

.demo {
  padding: 22px 24px 18px;
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: var(--r-lg);
  box-shadow: var(--shadow-float);
}

.demo__head {
  display: flex;
  gap: 10px;
  align-items: center;
  padding-bottom: 14px;
  border-bottom: 1px dashed var(--line);
}

.demo__pill {
  padding: 2px 7px;
  font-size: 10.5px;
  color: var(--ink-2);
  background: var(--gold-06);
  border-radius: var(--r-sm);
}

.demo__title {
  font-family: var(--serif);
  font-size: 13.5px;
  font-weight: 600;
  color: var(--ink);
}

.demo__year {
  padding: 2px 9px;
  margin-left: auto;
  font-size: 10.5px;
  color: var(--gold);
  border: 1px solid color-mix(in srgb, var(--gold) 40%, transparent);
  border-radius: var(--r-pill);
}

.pillars {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 9px;
  margin-top: 16px;
}

.pillars__cell {
  display: flex;
  flex-direction: column;
  gap: 5px;
  align-items: center;
  padding: 13px 0 9px;
  background: var(--gold-05);
  border: 1px solid var(--line);
  border-radius: var(--r-sm);
}

.pillars__cell.is-day {
  background: color-mix(in srgb, var(--vermilion) 6%, var(--surface));
  border-color: color-mix(in srgb, var(--vermilion) 26%, var(--line));
}

.pillars__text {
  font-family: var(--serif);
  font-size: 20px;
  color: var(--ink);
  letter-spacing: 1.5px;
}

.pillars__cell.is-day .pillars__text {
  color: var(--vermilion);
}

.pillars__label {
  font-size: 10.5px;
  color: var(--ink-3);
}

.elements {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin-top: 16px;
}

.elements__row {
  display: grid;
  grid-template-columns: 16px 1fr 14px;
  gap: 10px;
  align-items: center;
  font-size: 11.5px;
  color: var(--ink-2);
}

.elements__track {
  height: 6px;
  overflow: hidden;
  background: var(--gold-05);
  border-radius: 3px;
}

/* 0 值：设计稿用虚线表示「有这一行，但一个都没有」，不画成实心块 */
.elements__track.is-zero {
  background: repeating-linear-gradient(
    90deg,
    var(--line) 0 4px,
    transparent 4px 8px
  );
}

.elements__fill {
  display: block;
  height: 100%;
  background: linear-gradient(90deg, color-mix(in srgb, var(--gold) 55%, var(--surface)), var(--gold));
  border-radius: 3px;
  transition: width 0.3s ease;
}

.elements__count {
  font-variant-numeric: tabular-nums;
  text-align: right;
}

.demo__foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-top: 13px;
  margin-top: 16px;
  font-size: 11.5px;
  color: var(--ink-2);
  border-top: 1px dashed var(--line);
}

.demo__note--dim {
  color: var(--ink-3);
}

.demo__link {
  padding: 0;
  font-family: inherit;
  font-size: 11.5px;
  color: var(--vermilion);
  cursor: pointer;
  background: none;
  border: none;
}

@media (width <= 1024px) {
  .hero {
    grid-template-columns: 1fr;
    gap: 30px;
    padding: 34px 16px 28px;
  }

  .bgrp {
    grid-template-columns: 1fr;
  }

  .bgrp__cell {
    border-right: none;
    border-bottom: 1px solid var(--line);
  }

  .bgrp__submit {
    padding: 12px 0;
  }

  .hero__micro {
    flex-wrap: wrap;
    gap: 10px 18px;
  }
}
</style>
