<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

import { ganWuXing } from '@hlw/domain'

import type { PanPillarDetail } from '../../api/pan'
import { pillarsToColumns } from '../../lib/chart-column'
import type { ChartColumn } from '../../lib/chart-column'

/**
 * 排盘的主矩阵。
 *
 * <p><b>为什么干支在同一列里竖着排</b>：一柱的天干与地支是同一个「字」的上下两半，
 * 拆成两行之后，视线要从「天干行」跳到「地支行」才能拼一柱，而且两行的五行色
 * 各自独立，读不出「甲子」是一个整体。竖排也让四柱 + 大运 + 流年并排时列宽稳定。</p>
 *
 * <p><b>为什么明细要能收起</b>：纳音、旬空、星运、自坐、神煞五行是给专业读者看的。
 * 默认只留主星、干支、藏气三行，八个字先立住；要看细节的人再展开，
 * 而不是让所有人先面对一张九行的大表。</p>
 */
const props = withDefaults(
  defineProps<{
    pillars: readonly PanPillarDetail[]
    /** 追加列（大运 / 流年），由父组件在用户点选时传进来 */
    extras?: readonly ChartColumn[]
    /** 明细是否收起；状态由页面持有，三垣与起运区要跟着一起收放 */
    folded: boolean
  }>(),
  { extras: () => [] },
)

const emit = defineEmits<{ toggleFold: [] }>()

const { t } = useI18n()

const columns = computed(() => [...pillarsToColumns(props.pillars), ...props.extras])

/** 行定义的展示顺序；干支与藏气之间的折叠条单独渲染，不占行 */
const ROWS = [
  { key: 'shiShenGan', label: 'bazi.mainStar' },
  { key: 'ganZhi', label: 'bazi.pillar' },
  { key: 'hideGan', label: 'bazi.hiddenStems' },
  { key: 'naYin', label: 'bazi.naYin' },
  { key: 'xunKong', label: 'bazi.void' },
  { key: 'diShi', label: 'bazi.stage' },
  { key: 'ziZuo', label: 'bazi.selfSit' },
  { key: 'shenSha', label: 'bazi.shenSha' },
] as const

type RowKey = (typeof ROWS)[number]['key']

/** 收起时只留前五行里的前三行（主星、干支、藏气） */
const visibleRows = computed(() => (props.folded ? ROWS.slice(0, 3) : ROWS))

const columnsStyle = computed(() => ({ '--pt-cols': String(Math.max(columns.value.length, 1)) }))

const EMPTY = '—'

/** 五行 → 着色类名 */
function wxClass(wx: string): string {
  switch (wx) {
    case '木':
      return 'pt__wx--mu'
    case '火':
      return 'pt__wx--huo'
    case '土':
      return 'pt__wx--tu'
    case '金':
      return 'pt__wx--jin'
    case '水':
      return 'pt__wx--shui'
    default:
      return ''
  }
}

/**
 * 单格文本。
 *
 * <p>简列（大运/流年）没有藏干与神煞，这不影响矩阵对齐 —— 空格显示「—」，
 * 读者一眼就知道「这一列本来就没有这项」，而不是以为数据没加载出来。</p>
 */
function cellText(column: ChartColumn, key: RowKey): string {
  switch (key) {
    case 'shiShenGan':
      return column.compact ? EMPTY : column.shiShenGan || EMPTY
    case 'naYin':
      return column.naYin || EMPTY
    case 'xunKong':
      return column.xunKong || EMPTY
    case 'diShi':
      return column.diShi || EMPTY
    case 'ziZuo':
      return column.ziZuo || EMPTY
    default:
      return EMPTY
  }
}

/** 追加列在四柱右侧，用一条虚线分出「命」与「运」 */
function columnClass(column: ChartColumn): string {
  return column.compact ? 'pt__cell--extra' : ''
}

/**
 * 是否日柱。
 *
 * <p>日干是「日主」，整张盘的主星、十神、旺衰全部以它为参照 —— 读者第一眼要找到的就是
 * 这一列。只靠上方一个「日主」小字标不出来，给整列加一层极浅底色，
 * 视线扫过时能立刻定位。</p>
 */
function isDayMaster(column: ChartColumn): boolean {
  return column.label === '日柱'
}
</script>

<template>
  <section class="pt" :style="columnsStyle">
    <div class="pt__row pt__row--head">
      <span class="pt__label">{{ t('bazi.panTable') }}</span>
      <span
        v-for="(column, index) in columns"
        :key="`h-${index}`"
        class="pt__cell pt__cell--head"
        :class="[columnClass(column), { 'pt__cell--dm': isDayMaster(column) }]"
      >
        {{ column.label }}
      </span>
    </div>

    <template v-for="row in visibleRows" :key="row.key">
      <div
        class="pt__row"
        :class="{ 'pt__row--gz': row.key === 'ganZhi', 'pt__row--star': row.key === 'shiShenGan' }"
      >
        <span class="pt__label">{{ t(row.label) }}</span>
        <div
          v-for="(column, index) in columns"
          :key="`${row.key}-${index}`"
          class="pt__cell"
          :class="[columnClass(column), { 'pt__cell--dm': isDayMaster(column) }]"
        >
          <template v-if="row.key === 'ganZhi'">
            <span class="pt__gz" :class="wxClass(column.ganWuXing)">{{ column.gan }}</span>
            <span class="pt__gz" :class="wxClass(column.zhiWuXing)">{{ column.zhi }}</span>
          </template>

          <template v-else-if="row.key === 'hideGan'">
            <span v-if="column.hideGan.length === 0" class="pt__val pt__val--muted">{{ EMPTY }}</span>
            <template v-else>
              <!-- 藏干的五行看藏干自己，不能借柱天干的色 -->
              <span v-for="hidden in column.hideGan" :key="hidden.gan" class="pt__hidden">
                <span class="pt__hidden-gan" :class="wxClass(ganWuXing(hidden.gan))">{{ hidden.gan }}</span>
                <span class="pt__hidden-shi">{{ hidden.shiShen }}</span>
              </span>
            </template>
          </template>

          <template v-else-if="row.key === 'shenSha'">
            <span v-if="column.shenSha.length === 0" class="pt__val pt__val--muted">{{ EMPTY }}</span>
            <template v-else>
              <span v-for="star in column.shenSha" :key="star" class="pt__star">{{ star }}</span>
            </template>
          </template>

          <span v-else class="pt__val" :class="{ 'pt__val--muted': cellText(column, row.key) === EMPTY }">
            {{ cellText(column, row.key) }}
          </span>
        </div>
      </div>

      <!-- 折叠条插在藏气之后：它是「再往下还有」的分界，不是一行数据 -->
      <button
        v-if="row.key === 'hideGan'"
        class="pt__fold"
        type="button"
        :aria-expanded="!folded"
        @click="emit('toggleFold')"
      >
        <span class="pt__fold-text" :class="{ 'is-primary': folded }">
          {{ folded ? t('bazi.foldOpen') : t('bazi.foldClose') }}
        </span>
        <span class="pt__fold-arrow" :class="{ 'is-open': !folded }">⌄</span>
      </button>
    </template>
  </section>
</template>

<style scoped>
.pt {
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 10px;
}

.pt__row {
  display: grid;
  grid-template-columns: 48px repeat(var(--pt-cols, 4), minmax(0, 1fr));
  border-bottom: 1px solid var(--line-2, #efece3);
}

.pt__row:last-child {
  border-bottom: 0;
}

.pt__row--head {
  background: var(--paper-2, #f4f1e8);
}

.pt__label {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 8px 4px;
  /* 行头是这张表的第二层级：太淡会让整张表失去行分组，读起来只剩一片散格 */
  font-size: 12px;
  font-weight: 500;
  color: var(--ink-2, #4a514d);
  letter-spacing: 0.04em;
  background: var(--paper, #fbfaf6);
  border-right: 1px solid var(--line-2, #efece3);
}

.pt__cell {
  display: flex;
  flex-direction: column;
  gap: 2px;
  align-items: center;
  justify-content: center;
  padding: 8px 4px;
  text-align: center;
  border-left: 1px solid var(--line-2, #efece3);
}

/* 标签列右侧那条线由 .pt__label 自己画，首列格不再重复画左边线 */
.pt__label + .pt__cell {
  border-left: 0;
}

.pt__cell--head {
  padding: 10px 4px;
  font-family: var(--serif, 'Songti SC', 'STSong', 'SimSun', serif);
  font-size: 14px;
  color: var(--ink, #0b0e0d);
}

/* 追加列（大运/流年）用虚线分隔：它是后天叠加的，与四柱不同源 */
.pt__cell--extra {
  border-left: 1px dashed var(--line, #e4e0d6);
}

.pt__gz {
  font-family: var(--serif, 'Songti SC', 'STSong', 'SimSun', serif);
  /* 八个字是这张表的视觉核心：21px 与 14px 的表头只差 7px，压在 12.5px 的明细里显不出来 */
  font-size: 26px;
  font-weight: 500;
  line-height: 1.32;
  letter-spacing: 0.04em;
}

/* 日柱整列浅底：日干是日主，全盘十神旺衰都以它为参照，视线要能立刻定位 */
.pt__cell--dm {
  background: var(--gold-04, rgb(200 162 74 / 6%));
}

/* 主星行（正印 / 食神 / 日主 / 偏财）比明细重要一档，但不能抢干支 */
.pt__row--star .pt__val {
  font-size: 13px;
  font-weight: 500;
  color: var(--ink, #0b0e0d);
}

.pt__val {
  font-size: 12.5px;
  color: var(--ink-2, #454a47);
  word-break: break-all;
}

.pt__val--muted {
  color: var(--ink-3, #8a908c);
}

.pt__hidden {
  display: flex;
  gap: 3px;
  align-items: baseline;
  font-size: 12px;
}

.pt__hidden-gan {
  font-family: var(--serif, 'Songti SC', 'STSong', 'SimSun', serif);
}

.pt__hidden-shi {
  font-size: 10.5px;
  color: var(--ink-3, #8a908c);
}

.pt__star {
  padding: 1px 6px;
  font-size: 11px;
  color: var(--ink-2, #454a47);
  background: var(--paper-2, #f4f1e8);
  border-radius: 3px;
}

.pt__fold {
  display: flex;
  gap: 6px;
  align-items: center;
  justify-content: center;
  width: 100%;
  padding: 7px;
  font: inherit;
  cursor: pointer;
  background: var(--paper-2, #f4f1e8);
  border: 0;
  border-bottom: 1px solid var(--line-2, #efece3);
}

.pt__fold-text {
  font-size: 12px;
  color: var(--ink-3, #8a908c);
}

/* 收起时提示「还有内容」，用主色压住整行的灰 */
.pt__fold-text.is-primary {
  color: var(--gold, #c8a24a);
}

.pt__fold-arrow {
  font-size: 12px;
  color: var(--ink-3, #8a908c);
  transition: transform 160ms ease;
}

.pt__fold-arrow.is-open {
  transform: rotate(180deg);
}

/*
 * 五行色整体加深一档。
 * 原先的金 #6d7480、土 #9c761f 在 26px 字号下笔画仍显发灰 ——
 * 五行色是命盘里唯一的语义色，弱到看不出差别就等于没有。
 */
.pt__wx--mu {
  color: var(--wx-mu, #2f6b4f);
}

.pt__wx--huo {
  color: var(--wx-huo, #a8342a);
}

.pt__wx--tu {
  color: var(--wx-tu, #8a6416);
}

.pt__wx--jin {
  color: var(--wx-jin, #4a5560);
}

.pt__wx--shui {
  color: var(--wx-shui, #24507f);
}

@media (width <= 640px) {
  .pt__row {
    grid-template-columns: 40px repeat(var(--pt-cols, 4), minmax(0, 1fr));
  }

  .pt__gz {
    font-size: 21px;
  }

  .pt__label {
    font-size: 10.5px;
  }
}
</style>
