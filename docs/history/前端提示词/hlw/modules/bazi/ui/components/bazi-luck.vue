<script setup lang="ts">
import { ganWuXing, shortShiShen, zhiWuXing, crossRelations } from '@hlw/domain'
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'

import type { PanDaYun, PanPillarDetail, PanYun } from '../../api/pan'

/**
 * 大运卡。
 *
 * <p><b>为什么是「十步一页」而不是一次性铺满</b>：一步大运管十年，一个人的大运通常排八到十步，
 * 加上起运前的空档也就几行；但「全部铺开 + 每步都带流年」会让页面变成几千像素的长条。
 * 十步一页既能把一生看完，也不会让用户滚到忘记自己在看哪一步。</p>
 *
 * <p><b>为什么点一步要「加入上方盘面」</b>：大运与四柱的合冲刑害，必须和八个字并排对照才看得懂。
 * 所以点选不只是一个高亮状态，它把这一柱并进主矩阵的第 5 列 —— 界面上叫「加入盘面」，
 * 而不是「查看详情」，避免用户以为要跳页。</p>
 */
const props = defineProps<{
  yun: PanYun
  /** 四柱，用于计算「运与命局」 */
  pillars: readonly PanPillarDetail[]
  /** 已加入盘面的那一步；由页面持有，本卡只负责显示与上报 */
  selectedIndex: number | null
}>()

const emit = defineEmits<{ select: [index: number | null] }>()

const { t } = useI18n()

/** 每页十步 */
const PAGE_SIZE = 10

const page = ref(0)

const daYun = computed(() => props.yun.daYun)

const pageCount = computed(() => Math.max(1, Math.ceil(daYun.value.length / PAGE_SIZE)))

const pageItems = computed(() =>
  daYun.value.slice(page.value * PAGE_SIZE, page.value * PAGE_SIZE + PAGE_SIZE),
)

/**
 * 当前所在的大运。
 *
 * <p>按公历年落区间判断，不用虚岁：虚岁算法各流派不同（有的过年加一、有的立春加一），
 * 而大运本身就带起止年份，用年份比较没有歧义。</p>
 */
const currentIndex = computed(() => {
  const year = new Date().getFullYear()
  const found = daYun.value.find((item) => item.startYear <= year && year <= item.endYear)
  return found?.index ?? -1
})

/* 首次渲染就停在「当前」那一页，省掉翻页找「我现在在哪」 */
watch(
  currentIndex,
  (index) => {
    if (index < 0) return
    page.value = Math.floor(index / PAGE_SIZE)
  },
  { immediate: true },
)

const selected = computed(() => daYun.value.find((item) => item.index === props.selectedIndex) ?? null)

/** 运与命局的合冲刑害；只输出跨到运的，避免原局关系重复出现 */
const crossItems = computed(() => {
  const step = selected.value
  if (step === null) return []
  return crossRelations(t('bazi.luck'), splitGanZhi(step.ganZhi), props.pillars)
})

function splitGanZhi(ganZhi: string): { gan: string; zhi: string } {
  return { gan: ganZhi.slice(0, 1), zhi: ganZhi.slice(1, 2) }
}

function wxClass(char: string, isGan: boolean): string {
  const wx = isGan ? ganWuXing(char) : zhiWuXing(char)
  switch (wx) {
    case '木':
      return 'lk__wx--mu'
    case '火':
      return 'lk__wx--huo'
    case '土':
      return 'lk__wx--tu'
    case '金':
      return 'lk__wx--jin'
    case '水':
      return 'lk__wx--shui'
    default:
      return ''
  }
}

/** 再点一次同一步就取消：用户的意图是「从盘面上拿掉」，不是再选一遍 */
function toggle(step: PanDaYun): void {
  emit('select', props.selectedIndex === step.index ? null : step.index)
}

function goPage(next: number): void {
  page.value = Math.min(Math.max(next, 0), pageCount.value - 1)
}

/** 十神简写，和盘面的藏气行保持一致 */
function short(name: string): string {
  return shortShiShen(name)
}
</script>

<template>
  <section class="lk">
    <header class="lk__head">
      <h3 class="lk__title">{{ t('bazi.luck') }}</h3>
      <span class="lk__start">{{ yun.start.text }}</span>
    </header>

    <p class="lk__hint">{{ t('bazi.luckHint') }}</p>

    <div class="lk__grid">
      <button
        v-for="step in pageItems"
        :key="step.index"
        class="lk__step"
        :class="{
          'is-current': step.index === currentIndex,
          'is-selected': step.index === selectedIndex,
        }"
        type="button"
        :aria-pressed="step.index === selectedIndex"
        @click="toggle(step)"
      >
        <span class="lk__gz">
          <span :class="wxClass(step.ganZhi.slice(0, 1), true)">{{ step.ganZhi.slice(0, 1) }}</span>
          <span :class="wxClass(step.ganZhi.slice(1, 2), false)">{{ step.ganZhi.slice(1, 2) }}</span>
        </span>
        <span class="lk__age">{{ step.startAge }}–{{ step.endAge }}{{ t('bazi.age') }}</span>
        <span class="lk__year">{{ step.startYear }}</span>
        <span v-if="step.index === currentIndex" class="lk__badge">{{ t('bazi.current') }}</span>
      </button>
    </div>

    <div v-if="pageCount > 1" class="lk__pager">
      <button class="lk__pager-btn" type="button" :disabled="page === 0" @click="goPage(page - 1)">
        ‹
      </button>
      <span class="lk__pager-text">
        {{ t('bazi.pageOf', { page: page + 1, total: pageCount }) }}
      </span>
      <button
        class="lk__pager-btn"
        type="button"
        :disabled="page >= pageCount - 1"
        @click="goPage(page + 1)"
      >
        ›
      </button>
    </div>

    <div v-if="selected !== null" class="lk__detail">
      <div class="lk__block">
        <h4 class="lk__sub">{{ t('bazi.liuNian') }}</h4>
        <div class="lk__years">
          <span
            v-for="year in selected.liuNian"
            :key="year.year"
            class="lk__year-item"
            :class="{ 'is-current': year.year === new Date().getFullYear() }"
          >
            <span class="lk__year-num">{{ year.year }}</span>
            <span class="lk__year-gz">{{ year.ganZhi }}</span>
            <span class="lk__year-shi">{{ short(year.shiShenGan) }}</span>
          </span>
        </div>
      </div>

      <div v-if="selected.xiaoYun.length > 0" class="lk__block">
        <h4 class="lk__sub">{{ t('bazi.xiaoYun') }}</h4>
        <div class="lk__years lk__years--xiao">
          <span v-for="item in selected.xiaoYun" :key="item.year" class="lk__year-item">
            <span class="lk__year-num">{{ item.year }}</span>
            <span class="lk__year-gz">{{ item.ganZhi }}</span>
          </span>
        </div>
      </div>

      <div class="lk__block">
        <h4 class="lk__sub">{{ t('bazi.crossRelations') }}</h4>
        <p v-if="crossItems.length === 0" class="lk__none">{{ t('bazi.noRelations') }}</p>
        <ul v-else class="lk__relations">
          <li
            v-for="(item, index) in crossItems"
            :key="`${item.text}-${index}`"
            class="lk__relation"
            :class="`is-${item.tone}`"
          >
            <span class="lk__relation-text">{{ item.text }}</span>
            <span class="lk__relation-pos">{{ item.positions }}</span>
          </li>
        </ul>
      </div>

      <div class="lk__block">
        <h4 class="lk__sub">{{ t('bazi.void') }}</h4>
        <p class="lk__none">{{ selected.xunKong }}</p>
      </div>
    </div>
  </section>
</template>

<style scoped>
.lk {
  padding: 18px 0;
  border-top: 1px solid var(--line, #e4e0d6);
}

.lk__head {
  display: flex;
  gap: 12px;
  align-items: baseline;
  justify-content: space-between;
}

.lk__title {
  margin: 0;
  font-family: var(--serif, 'Songti SC', 'STSong', 'SimSun', serif);
  font-size: 16px;
  font-weight: 600;
  color: var(--ink, #0b0e0d);
}

.lk__start {
  font-size: 12px;
  color: var(--ink-3, #8a908c);
}

.lk__hint {
  margin: 6px 0 12px;
  font-size: 12px;
  color: var(--ink-3, #8a908c);
}

.lk__grid {
  display: grid;
  grid-template-columns: repeat(10, minmax(0, 1fr));
  gap: 1px;
  overflow: hidden;
  background: var(--line-2, #efece3);
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 8px;
}

.lk__step {
  display: flex;
  flex-direction: column;
  gap: 2px;
  align-items: center;
  padding: 10px 2px;
  font: inherit;
  cursor: pointer;
  background: var(--paper, #fbfaf6);
  border: 0;
}

.lk__step:hover {
  background: var(--paper-2, #f4f1e8);
}

/* 当前大运：底色压深，不加边框 —— 十格里加边框会把网格撑歪 */
.lk__step.is-current {
  background: var(--paper-2, #f4f1e8);
}

.lk__step.is-selected {
  outline: 2px solid var(--gold, #c8a24a);
  outline-offset: -2px;
  background: var(--paper-2, #f4f1e8);
}

.lk__gz {
  font-family: var(--serif, 'Songti SC', 'STSong', 'SimSun', serif);
  font-size: 17px;
  letter-spacing: 0.02em;
}

.lk__age {
  font-size: 10.5px;
  color: var(--ink-3, #8a908c);
  white-space: nowrap;
}

.lk__year {
  font-size: 11px;
  color: var(--ink-2, #454a47);
  font-variant-numeric: tabular-nums;
}

.lk__badge {
  margin-top: 2px;
  padding: 0 4px;
  font-size: 9.5px;
  color: var(--paper, #fbfaf6);
  background: var(--gold, #c8a24a);
  border-radius: 2px;
}

.lk__pager {
  display: flex;
  gap: 10px;
  align-items: center;
  justify-content: center;
  margin-top: 10px;
}

.lk__pager-btn {
  width: 26px;
  height: 26px;
  font: inherit;
  font-size: 15px;
  line-height: 1;
  color: var(--ink-2, #454a47);
  cursor: pointer;
  background: transparent;
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 4px;
}

.lk__pager-btn:disabled {
  color: var(--line, #e4e0d6);
  cursor: default;
}

.lk__pager-text {
  font-size: 12px;
  color: var(--ink-3, #8a908c);
  font-variant-numeric: tabular-nums;
}

.lk__detail {
  margin-top: 16px;
}

.lk__block + .lk__block {
  margin-top: 14px;
}

.lk__sub {
  margin: 0 0 8px;
  font-size: 12px;
  font-weight: 500;
  color: var(--ink-3, #8a908c);
  letter-spacing: 0.04em;
}

.lk__years {
  display: grid;
  grid-template-columns: repeat(10, minmax(0, 1fr));
  gap: 1px;
  overflow: hidden;
  background: var(--line-2, #efece3);
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 6px;
}

.lk__year-item {
  display: flex;
  flex-direction: column;
  gap: 1px;
  align-items: center;
  padding: 6px 2px;
  background: var(--paper, #fbfaf6);
}

.lk__year-item.is-current {
  background: var(--paper-2, #f4f1e8);
  box-shadow: inset 0 -2px 0 var(--gold, #c8a24a);
}

.lk__year-num {
  font-size: 10px;
  color: var(--ink-3, #8a908c);
  font-variant-numeric: tabular-nums;
}

.lk__year-gz {
  font-family: var(--serif, 'Songti SC', 'STSong', 'SimSun', serif);
  font-size: 13px;
  color: var(--ink, #0b0e0d);
}

.lk__year-shi {
  font-size: 10px;
  color: var(--ink-3, #8a908c);
}

.lk__none {
  margin: 0;
  font-size: 12.5px;
  color: var(--ink-3, #8a908c);
}

.lk__relations {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  padding: 0;
  margin: 0;
  list-style: none;
}

.lk__relation {
  display: flex;
  gap: 6px;
  align-items: baseline;
  padding: 3px 8px;
  font-size: 12px;
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 4px;
}

.lk__relation-text {
  color: var(--ink, #0b0e0d);
}

.lk__relation-pos {
  font-size: 10.5px;
  color: var(--ink-3, #8a908c);
}

.lk__relation.is-he {
  border-left: 2px solid var(--jade, #4e8b79);
}

.lk__relation.is-chong,
.lk__relation.is-xing {
  border-left: 2px solid var(--vermilion, #c0453a);
}

.lk__relation.is-hai,
.lk__relation.is-po {
  border-left: 2px solid var(--line, #e4e0d6);
}

.lk__wx--mu {
  color: var(--wx-mu, #3f7a5e);
}

.lk__wx--huo {
  color: var(--wx-huo, #b8453a);
}

.lk__wx--tu {
  color: var(--wx-tu, #9c761f);
}

.lk__wx--jin {
  color: var(--wx-jin, #6d7480);
}

.lk__wx--shui {
  color: var(--wx-shui, #2f5c92);
}

@media (width <= 960px) {
  .lk__grid,
  .lk__years {
    grid-template-columns: repeat(5, minmax(0, 1fr));
  }
}
</style>
