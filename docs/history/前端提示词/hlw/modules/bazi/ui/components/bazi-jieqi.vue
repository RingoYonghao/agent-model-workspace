<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'

import type { PanSolarTerm } from '../../api/pan'

/**
 * 二十四节气卡。
 *
 * <p><b>为什么值得单独一张卡</b>：八字里换月不是初一换，是「交节」换。
 * 生在节气交接当天的人，时柱与月柱都可能有一柱之差；这类盘最常被质疑「你们算错了」。
 * 把这一年的 24 个节气时刻摆出来，用户能自己核对「我到底生在哪一节气之后」，
 * 不需要信任任何人。</p>
 *
 * <p><b>为什么按四季分组而不是按时间顺序铺成一条</b>：24 个时刻排成 24 格，
 * 要找「立秋」得从头扫；按春夏秋冬各 6 格摆成 4 行，节的顺序就是看到的位置，
 * 也能顺带看出「这个人的月令落在哪一季」。</p>
 */
const props = defineProps<{
  terms: readonly PanSolarTerm[]
  /** 实际用于排盘的时刻（真太阳时修正之后），摘要以它为基准 */
  used: string
}>()

const { t } = useI18n()

const open = ref(false)

/** 四季 × 六节气；「节」标粗（换月看节，不看气） */
const SEASONS: readonly { key: string; names: readonly string[] }[] = [
  { key: 'spring', names: ['立春', '雨水', '惊蛰', '春分', '清明', '谷雨'] },
  { key: 'summer', names: ['立夏', '小满', '芒种', '夏至', '小暑', '大暑'] },
  { key: 'autumn', names: ['立秋', '处暑', '白露', '秋分', '寒露', '霜降'] },
  { key: 'winter', names: ['立冬', '小雪', '大雪', '冬至', '小寒', '大寒'] },
]

/** 十二「节」：月柱按它换，五行之气按「气」分 */
const JIE = new Set(['立春', '惊蛰', '清明', '立夏', '芒种', '小暑', '立秋', '白露', '寒露', '立冬', '大雪', '小寒'])

const SEASON_LABEL: Readonly<Record<string, string>> = {
  spring: 'bazi.seasonSpring',
  summer: 'bazi.seasonSummer',
  autumn: 'bazi.seasonAutumn',
  winter: 'bazi.seasonWinter',
}

/** 节气名 → 时刻；引擎给的是当年 24 个，按名字取比按下标取安全 */
const byName = computed(() => {
  const map = new Map<string, string>()
  for (const term of props.terms) map.set(term.name, term.time)
  return map
})

/** 时间字符串可直接比较（YYYY-MM-DD HH:mm 定长），不必解析成 Date */
const sorted = computed(() => [...props.terms].sort((a, b) => (a.time < b.time ? -1 : 1)))

const passed = computed(() => sorted.value.filter((term) => term.time <= props.used).at(-1) ?? null)

const next = computed(() => sorted.value.find((term) => term.time > props.used) ?? null)

/**
 * 已经过了几天。
 *
 * <p>用「日期部分」相减而不是精确到分钟：用户关心的是「第几天」，不是「第 3 天又 7 小时」。
 * 时间串是 YYYY-MM-DD HH:mm，取前 10 位转 Date 即可，避开各浏览器的解析差异（都按 UTC 零点算）。</p>
 */
const passedDays = computed(() => {
  const from = passed.value
  if (from === null) return null
  const start = Date.parse(`${from.time.slice(0, 10)}T00:00:00Z`)
  const end = Date.parse(`${props.used.slice(0, 10)}T00:00:00Z`)
  if (Number.isNaN(start) || Number.isNaN(end)) return null
  return Math.round((end - start) / 86_400_000)
})

/** 到秒的交接时刻：这一栏是给要精确核对的人看的 */
const passedText = computed(() => (passed.value === null ? '—' : passed.value.time))

const daysText = computed(() =>
  passedDays.value === null ? '—' : t('bazi.jieQiDays', { days: passedDays.value }),
)

function isJie(name: string): boolean {
  return JIE.has(name)
}
</script>

<template>
  <section class="jq">
    <header class="jq__head">
      <h3 class="jq__title">{{ t('bazi.jieQi') }}</h3>
      <button class="jq__toggle" type="button" :aria-expanded="open" @click="open = !open">
        {{ t('bazi.jieQiAll') }}
        <span class="jq__arrow" :class="{ 'is-open': open }">⌄</span>
      </button>
    </header>

    <div class="jq__summary">
      <p class="jq__line">
        {{ passed === null ? '—' : t('bazi.jieQiSince', { name: passed.name }) }}
        <span class="jq__sep">·</span>
        <span class="jq__mono">{{ daysText }}</span>
      </p>
      <p class="jq__line">
        <span class="jq__k">{{ t('bazi.jieQiCross') }}</span>
        <span class="jq__mono">{{ passedText }}</span>
        <template v-if="next !== null">
          <span class="jq__arrow-line">→</span>
          <span class="jq__mono">{{ next.name }} {{ next.time }}</span>
        </template>
      </p>
    </div>

    <div v-show="open" class="jq__grid">
      <div v-for="season in SEASONS" :key="season.key" class="jq__row">
        <span class="jq__season">{{ t(SEASON_LABEL[season.key] ?? '') }}</span>
        <div class="jq__cells">
          <span
            v-for="name in season.names"
            :key="name"
            class="jq__cell"
            :class="{ 'is-jie': isJie(name), 'is-passed': (byName.get(name) ?? '') <= used }"
          >
            <span class="jq__cell-name">{{ name }}</span>
            <span class="jq__cell-time">{{ byName.get(name) ?? '—' }}</span>
          </span>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.jq {
  padding: 18px 0;
  border-top: 1px solid var(--line, #e4e0d6);
}

.jq__head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
}

.jq__title {
  margin: 0;
  font-family: var(--serif, 'Songti SC', 'STSong', 'SimSun', serif);
  font-size: 16px;
  font-weight: 600;
  color: var(--ink, #0b0e0d);
}

.jq__toggle {
  display: inline-flex;
  gap: 6px;
  align-items: center;
  padding: 0;
  font: inherit;
  font-size: 12px;
  color: var(--gold, #c8a24a);
  cursor: pointer;
  background: transparent;
  border: 0;
}

.jq__arrow {
  font-size: 12px;
  transition: transform 160ms ease;
}

.jq__arrow.is-open {
  transform: rotate(180deg);
}

.jq__summary {
  margin-top: 8px;
}

.jq__line {
  margin: 0 0 4px;
  font-size: 12.5px;
  color: var(--ink-2, #454a47);
}

.jq__k {
  margin-right: 6px;
  color: var(--ink-3, #8a908c);
}

.jq__sep {
  margin: 0 6px;
  color: var(--ink-3, #8a908c);
}

.jq__mono {
  font-variant-numeric: tabular-nums;
}

.jq__arrow-line {
  margin: 0 6px;
  color: var(--ink-3, #8a908c);
}

.jq__grid {
  display: flex;
  flex-direction: column;
  gap: 1px;
  margin-top: 12px;
  overflow: hidden;
  background: var(--line-2, #efece3);
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 8px;
}

.jq__row {
  display: flex;
  align-items: stretch;
  background: var(--paper, #fbfaf6);
}

.jq__season {
  display: flex;
  flex: 0 0 40px;
  align-items: center;
  justify-content: center;
  font-size: 11.5px;
  color: var(--ink-3, #8a908c);
  background: var(--paper-2, #f4f1e8);
}

.jq__cells {
  display: grid;
  flex: 1;
  grid-template-columns: repeat(6, minmax(0, 1fr));
}

.jq__cell {
  display: flex;
  flex-direction: column;
  gap: 1px;
  padding: 6px 4px;
  text-align: center;
  border-left: 1px solid var(--line-2, #efece3);
}

.jq__cell-name {
  font-size: 12px;
  color: var(--ink-2, #454a47);
}

.jq__cell-time {
  font-size: 10px;
  color: var(--ink-3, #8a908c);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

/* 「节」加粗换月，比「气」更重要 */
.jq__cell.is-jie .jq__cell-name {
  font-weight: 600;
  color: var(--ink, #0b0e0d);
}

/* 已经过去的节气淡化，当前所处的节气区间自然被高亮 */
.jq__cell.is-passed {
  opacity: 0.55;
}

@media (width <= 640px) {
  .jq__cells {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}
</style>
