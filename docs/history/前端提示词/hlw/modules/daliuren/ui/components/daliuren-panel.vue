<script setup lang="ts">
/**
 * 大六壬盘面：四柱 → 时间基准 → 三传 → 四课 → 天地盘。
 *
 * <p><b>顺序为什么固定成这五段</b>：六壬断课的实际读盘顺序就是「先看四柱定时空 →
 * 看月将占时定盘 → 读三传定事之始终 → 四课定亲疏 → 天地盘查落宫」。打乱顺序，
 * 用户就得在盘面上来回找。</p>
 *
 * <p><b>天地盘用 4×4 环布而不是 12 列</b>：十二支在地盘上是方位（子北午南），
 * 线性排成一列会丢掉「对宫相冲」这一层肉眼可见的信息。中宫 2×2 放局数与月将占时。</p>
 */
import { computed } from 'vue'

import { JIANG_NAME, KONG_CHAR, PAN_GRID, ZHI } from '../../lib/constants'
import type { DlrChart, DlrChuan } from '../../lib/types'

const props = defineProps<{
  chart: DlrChart
}>()

/** 地盘支 → { 天盘支, 天将 } */
const panOf = computed(() => {
  const map = new Map<string, { tian: string; jiang: string }>()
  for (const gong of props.chart.pan) {
    map.set(gong.gong, { tian: gong.tian, jiang: gong.jiang })
  }
  return map
})

/** 三传所临地盘宫 → 序号（1/2/3），用于在方盘上打角标 */
const chuanAt = computed(() => {
  const map = new Map<string, { index: number; label: string }>()
  const labels = ['初', '中', '末']
  props.chart.sanChuan.forEach((chuan, index) => {
    map.set(chuan.gong, { index: index + 1, label: labels[index] ?? '' })
  })
  return map
})

/** 四柱竖排：柱名 / 干 / 支 */
const pillars = computed(() =>
  props.chart.pillars.map((text, index) => ({
    label: ['年', '月', '日', '时'][index] ?? '',
    gan: text.charAt(0),
    zhi: text.charAt(1),
    isDay: index === 2,
  })),
)

/** 五行着色（干支同表，六壬盘上讲五行关系比讲字面更重要） */
const WUXING_OF: Readonly<Record<string, string>> = {
  甲: 'mu', 乙: 'mu', 寅: 'mu', 卯: 'mu',
  丙: 'huo', 丁: 'huo', 巳: 'huo', 午: 'huo',
  戊: 'tu', 己: 'tu', 辰: 'tu', 未: 'tu', 戌: 'tu', 丑: 'tu',
  庚: 'jin', 辛: 'jin', 申: 'jin', 酉: 'jin',
  壬: 'shui', 癸: 'shui', 子: 'shui', 亥: 'shui',
}

function wx(char: string): string {
  return WUXING_OF[char] ?? ''
}

/** 该支是否旬空 */
function isKong(zhi: string): boolean {
  return props.chart.shenSha.kong.includes(zhi)
}

/** 该支是否三传所临 */
function chuanLabelOf(zhi: string): string {
  return chuanAt.value.get(zhi)?.label ?? ''
}

function chuanDun(chuan: DlrChuan): string {
  return chuan.kong ? KONG_CHAR : chuan.dun
}

const KE_TYPE_TEXT: Readonly<Record<string, string>> = {
  克: '上克下',
  贼: '下克上',
  比: '比和',
}

/** 方盘外圈 12 格（中宫单独渲染，不参与自动流） */
interface OuterCell {
  zhi: string
  tian: string
  jiang: string
  chuanLabel: string
  kong: boolean
  /** 显式定位：1-based 行/列，避开被中宫占掉的 2×2 */
  row: number
  col: number
}

const outerCells = computed<OuterCell[]>(() => {
  const cells: OuterCell[] = []
  PAN_GRID.forEach((row, rowIndex) => {
    row.forEach((zhi, colIndex) => {
      if (zhi === null) return
      const pan = panOf.value.get(zhi)
      cells.push({
        zhi,
        tian: pan?.tian ?? '',
        jiang: pan?.jiang ?? '',
        chuanLabel: chuanLabelOf(zhi),
        kong: pan === undefined ? false : isKong(pan.tian),
        row: rowIndex + 1,
        col: colIndex + 1,
      })
    })
  })
  return cells
})

/** 中宫信息 */
const centerInfo = computed(() => ({
  ju: props.chart.ju,
  jiang: `${props.chart.jiang}（${JIANG_NAME[props.chart.jiang] ?? props.chart.jiangName}）`,
  shi: `${props.chart.shi}（${props.chart.shiName}）`,
  zhouYe: props.chart.zhouYe,
  guiRen: props.chart.guiRen,
}))

/** 十二支顺序的地盘盘序（供图例/校验） */
const zhiOrder = ZHI.join('')
</script>

<template>
  <section class="dlr" aria-labelledby="dlr-title">
    <h2 id="dlr-title" class="dlr__title">课盘</h2>

    <!-- 四柱 -->
    <div class="dlr__pillars">
      <div
        v-for="pillar in pillars"
        :key="pillar.label"
        class="dlr__pillar"
        :class="{ 'is-day': pillar.isDay }"
      >
        <span class="dlr__pillar-label">{{ pillar.label }}</span>
        <span class="dlr__pillar-char" :class="`wx-${wx(pillar.gan)}`">{{ pillar.gan }}</span>
        <span class="dlr__pillar-char" :class="`wx-${wx(pillar.zhi)}`">{{ pillar.zhi }}</span>
      </div>
      <p class="dlr__pillars-note">日柱高亮（日干为我、日支为事）</p>
    </div>

    <!-- 时间基准 -->
    <dl class="dlr__base">
      <div>
        <dt>起课</dt>
        <dd>{{ chart.solarText }}</dd>
      </div>
      <div>
        <dt>农历</dt>
        <dd>{{ chart.lunarText }}</dd>
      </div>
      <div>
        <dt>月将</dt>
        <dd>{{ centerInfo.jiang }}</dd>
      </div>
      <div>
        <dt>占时</dt>
        <dd>{{ centerInfo.shi }}</dd>
      </div>
      <div>
        <dt>昼夜 · 贵人</dt>
        <dd>{{ chart.zhouYe }}占 · 贵人临 {{ chart.guiRen }}</dd>
      </div>
      <div>
        <dt>旬 · 空亡</dt>
        <dd>{{ chart.xunShou }}旬 · {{ chart.xunKong }}</dd>
      </div>
      <div>
        <dt>驿马 · 丁马</dt>
        <dd>{{ chart.shenSha.yiMa }}{{ chart.shenSha.dingMa ? ` · ${chart.shenSha.dingMa}` : '' }}</dd>
      </div>
      <div v-if="chart.benMing || chart.xingNian">
        <dt>本命 · 行年</dt>
        <dd>{{ chart.benMing || '—' }} · {{ chart.xingNian || '—' }}（虚岁 {{ chart.xuSui }}）</dd>
      </div>
      <div v-if="chart.trueSolarOffset">
        <dt>真太阳时</dt>
        <dd>{{ chart.trueSolarOffset > 0 ? '+' : '' }}{{ chart.trueSolarOffset }} 分钟</dd>
      </div>
    </dl>

    <!-- 三传 -->
    <section class="dlr__block">
      <header class="dlr__block-head">
        <h3 class="dlr__block-title">三传</h3>
        <span class="dlr__block-meta">{{ chart.keti }} · {{ chart.method }}</span>
      </header>
      <ol class="dlr__chuan">
        <li v-for="(chuan, index) in chart.sanChuan" :key="index" class="dlr__chuan-item">
          <span class="dlr__chuan-name">{{ ['初传', '中传', '末传'][index] }}</span>
          <span class="dlr__chuan-zhi" :class="`wx-${wx(chuan.zhi)}`">
            <span class="dlr__dun">{{ chuanDun(chuan) }}</span>{{ chuan.zhi }}
          </span>
          <span class="dlr__chuan-cell">{{ chuan.jiang }}</span>
          <span class="dlr__chuan-cell">{{ chuan.liuQin }}</span>
          <span class="dlr__chuan-cell">临 {{ chuan.gong }} 宫</span>
          <span v-if="chuan.kong" class="dlr__chuan-kong">空亡</span>
        </li>
      </ol>
    </section>

    <!-- 四课 -->
    <section class="dlr__block">
      <header class="dlr__block-head">
        <h3 class="dlr__block-title">四课</h3>
        <span class="dlr__block-meta">上神／下神 · 天将 · 克贼</span>
      </header>
      <div class="dlr__ke-list">
        <div v-for="(ke, index) in chart.siKe" :key="index" class="dlr__ke">
          <span class="dlr__ke-index">{{ ['一', '二', '三', '四'][index] }}课</span>
          <span class="dlr__ke-up" :class="`wx-${wx(ke.up)}`">{{ ke.up }}</span>
          <span class="dlr__ke-sep">/</span>
          <span class="dlr__ke-low" :class="`wx-${wx(ke.low)}`">{{ ke.low }}</span>
          <span class="dlr__ke-jiang">{{ ke.jiang }}</span>
          <span class="dlr__ke-type" :class="`is-${ke.type === '比' ? 'bi' : 'ke'}`">{{ KE_TYPE_TEXT[ke.type] }}</span>
        </div>
      </div>
    </section>

    <!-- 天地盘 -->
    <section class="dlr__block">
      <header class="dlr__block-head">
        <h3 class="dlr__block-title">天地盘</h3>
        <span class="dlr__block-meta">外圈为地盘，内层大字为天盘，小字为天将</span>
      </header>
      <div class="dlr__pan">
        <!-- 中宫 2×2：显式 grid-area，不靠自动流（null 格会把它挤偏） -->
        <div class="dlr__center">
          <span class="dlr__center-ju">第 {{ centerInfo.ju }} 局</span>
          <span class="dlr__center-line">{{ centerInfo.jiang }}</span>
          <span class="dlr__center-line">{{ centerInfo.shi }}</span>
          <span class="dlr__center-line dlr__center-line--muted">
            {{ centerInfo.zhouYe }}占 · 贵人 {{ centerInfo.guiRen }}
          </span>
        </div>

        <div
          v-for="(cell, index) in outerCells"
          :key="index"
          class="dlr__cell"
          :class="{ 'has-chuan': cell.chuanLabel !== '' }"
          :style="{ gridRow: cell.row, gridColumn: cell.col }"
        >
          <span v-if="cell.chuanLabel" class="dlr__cell-badge">{{ cell.chuanLabel }}</span>
          <span class="dlr__cell-tian" :class="`wx-${wx(cell.tian)}`">{{ cell.tian }}</span>
          <span class="dlr__cell-jiang">{{ cell.jiang }}</span>
          <span class="dlr__cell-di" :class="[`wx-${wx(cell.zhi ?? '')}`, { 'is-kong': cell.kong }]">
            {{ cell.zhi }}
          </span>
        </div>
      </div>
      <p class="dlr__pan-note">
        地盘序：{{ zhiOrder }}；空亡之支以虚线圈示。中宫为局数、月将与占时。
      </p>
    </section>
  </section>
</template>

<style scoped>
.dlr {
  display: flex;
  flex-direction: column;
  gap: 22px;
  padding: 22px 24px 24px;
  background: var(--surface, #fff);
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 14px;
}

.dlr__title {
  margin: 0;
  font-family: var(--serif, 'Songti SC', serif);
  font-size: 17px;
  letter-spacing: 0.08em;
  color: var(--ink, #0b0e0d);
}

/* 四柱 */
.dlr__pillars {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 14px;
}

.dlr__pillar {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  min-width: 46px;
  padding: 8px 10px;
  background: color-mix(in srgb, var(--paper, #faf9f6) 60%, transparent);
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 8px;
}

.dlr__pillar.is-day {
  border-color: var(--gold, #c8a24a);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--gold, #c8a24a) 22%, transparent);
}

.dlr__pillar-label {
  font-size: 11px;
  color: var(--ink-3, #8a908c);
}

.dlr__pillar-char {
  font-family: var(--serif, 'Songti SC', serif);
  font-size: 17px;
  line-height: 1.3;
}

.dlr__pillars-note {
  margin: 0 0 4px;
  font-size: 11.5px;
  color: var(--ink-3, #8a908c);
}

/* 基准 */
.dlr__base {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
  gap: 12px 20px;
  margin: 0;
  padding: 14px 16px;
  background: color-mix(in srgb, var(--paper, #faf9f6) 50%, transparent);
  border-radius: 10px;
}

.dlr__base dt {
  margin: 0 0 3px;
  font-size: 11px;
  letter-spacing: 0.1em;
  color: var(--ink-3, #8a908c);
}

.dlr__base dd {
  margin: 0;
  font-size: 13px;
  line-height: 1.6;
  color: var(--ink, #0b0e0d);
}

/* 区块 */
.dlr__block {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.dlr__block-head {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  padding-bottom: 8px;
  border-bottom: 1px solid color-mix(in srgb, var(--line, #e4e0d6) 55%, transparent);
}

.dlr__block-title {
  margin: 0;
  font-family: var(--serif, 'Songti SC', serif);
  font-size: 15px;
  letter-spacing: 0.08em;
  color: var(--ink, #0b0e0d);
}

.dlr__block-meta {
  font-size: 11.5px;
  color: var(--ink-3, #8a908c);
}

/* 三传 */
.dlr__chuan {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.dlr__chuan-item {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 10px;
  padding: 8px 12px;
  background: color-mix(in srgb, var(--gold, #c8a24a) 5%, transparent);
  border-radius: 8px;
}

.dlr__chuan-name {
  flex: 0 0 42px;
  font-size: 11.5px;
  color: var(--ink-3, #8a908c);
}

.dlr__chuan-zhi {
  font-family: var(--serif, 'Songti SC', serif);
  font-size: 19px;
  letter-spacing: 0.06em;
}

.dlr__dun {
  font-size: 12px;
  color: var(--ink-3, #8a908c);
}

.dlr__chuan-cell {
  font-size: 12.5px;
  color: var(--ink-2, #5c6561);
}

.dlr__chuan-kong {
  padding: 0 6px;
  font-size: 11px;
  color: var(--vermilion, #c0453a);
  border: 1px solid color-mix(in srgb, var(--vermilion, #c0453a) 40%, transparent);
  border-radius: 4px;
}

/* 四课 */
.dlr__ke-list {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
  gap: 8px;
}

.dlr__ke {
  display: flex;
  align-items: baseline;
  gap: 6px;
  padding: 9px 12px;
  background: color-mix(in srgb, var(--paper, #faf9f6) 55%, transparent);
  border-radius: 8px;
}

.dlr__ke-index {
  font-size: 11px;
  color: var(--ink-3, #8a908c);
}

.dlr__ke-up {
  font-family: var(--serif, 'Songti SC', serif);
  font-size: 16px;
}

.dlr__ke-sep {
  color: var(--ink-3, #8a908c);
}

.dlr__ke-low {
  font-family: var(--serif, 'Songti SC', serif);
  font-size: 16px;
}

.dlr__ke-jiang {
  margin-left: auto;
  font-size: 12px;
  color: var(--ink-2, #5c6561);
}

.dlr__ke-type {
  font-size: 11px;
  color: var(--ink-3, #8a908c);
}

.dlr__ke-type.is-ke {
  color: var(--vermilion, #c0453a);
}

/* 天地盘 */
.dlr__pan {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 6px;
  max-width: 520px;
}

.dlr__cell {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 1px;
  aspect-ratio: 1;
  padding: 6px;
  background: color-mix(in srgb, var(--paper, #faf9f6) 55%, transparent);
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 8px;
}

.dlr__cell--empty {
  background: none;
  border: 0;
}

.dlr__cell.has-chuan {
  border-color: var(--gold, #c8a24a);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--gold, #c8a24a) 22%, transparent);
}

.dlr__cell-badge {
  position: absolute;
  top: -7px;
  left: 50%;
  transform: translateX(-50%);
  padding: 0 6px;
  font-size: 10px;
  line-height: 15px;
  color: var(--paper, #faf9f6);
  background: var(--gold, #c8a24a);
  border-radius: 4px;
}

.dlr__cell-tian {
  font-family: var(--serif, 'Songti SC', serif);
  font-size: 19px;
  line-height: 1.1;
}

.dlr__cell-jiang {
  font-size: 11px;
  color: var(--ink-2, #5c6561);
}

.dlr__cell-di {
  font-size: 11.5px;
  color: var(--ink-3, #8a908c);
}

.dlr__cell-di.is-kong {
  padding: 0 3px;
  border: 1px dashed color-mix(in srgb, var(--vermilion, #c0453a) 55%, transparent);
  border-radius: 3px;
}

.dlr__center {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 3px;
  /* 第 2 行第 2 列起，跨 2 行 2 列 */
  grid-area: 2 / 2 / 4 / 4;
  border-radius: 8px;
  background: color-mix(in srgb, var(--ink, #0b0e0d) 3%, transparent);
}

.dlr__center-ju {
  font-family: var(--serif, 'Songti SC', serif);
  font-size: 17px;
  letter-spacing: 0.06em;
  color: var(--ink, #0b0e0d);
}

.dlr__center-line {
  font-size: 11.5px;
  color: var(--ink-2, #5c6561);
}

.dlr__center-line--muted {
  color: var(--ink-3, #8a908c);
}

.dlr__pan-note {
  margin: 8px 0 0;
  font-size: 11.5px;
  color: var(--ink-3, #8a908c);
}

/* 五行着色 */
.wx-mu { color: var(--wx-mu, #3f7a5e); }
.wx-huo { color: var(--wx-huo, #b8453a); }
.wx-tu { color: var(--wx-tu, #9c761f); }
.wx-jin { color: var(--wx-jin, #6d7480); }
.wx-shui { color: var(--wx-shui, #2f5c92); }

@media (width <= 720px) {
  .dlr {
    padding: 16px 14px;
  }

  .dlr__pan {
    max-width: none;
  }
}
</style>
