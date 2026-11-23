<script setup lang="ts">
/**
 * 紫微十二宫盘 + 宫位详情。
 *
 * <p><b>方盘位置由地支决定</b>：以「巳午未申」为首行逆时针排，所以每个宫用
 * `earthlyBranch` 定位，不用引擎给的数组下标 —— 下标与盘面方位一旦错位，
 * 整张盘会「看起来正常但宫位全错」，这是紫微最容易出的错。</p>
 *
 * <p><b>两种视图</b>：三合看星曜本身（主星庙旺 + 四化色块）、四化看四化落宫分布。
 * 飞星与五层时间轴需要引擎的运限/飞化接口（`capabilities.gaps` 写明按需现算），
 * 本版不渲染 —— 宁可少展示，不做一张看起来像、实际口径不明的盘。</p>
 */
import { computed, ref } from 'vue'

import { MUTAGEN_CLASS, PALACE_CELL, brightnessTone } from '../../lib/constants'
import { isEmptyPalace, oppositePalace } from '../../lib/derive'
import { flyStarsOf, starPalaceIndexOf, type ZiweiMutagenEdge } from '../../lib/horoscope'
import { hasStarMeaning, starMeaningOf } from '../../lib/star-meaning'
import type { ZiweiChart, ZiweiPalace, ZiweiStar } from '../../lib/types'

const props = defineProps<{
  chart: ZiweiChart
  /** 命主姓名（中宫展示） */
  name?: string
  /** 视图：三合 / 四化 / 飞星 */
  view: 'sanhe' | 'sihua' | 'feixing'
  /** 密度：简（杂曜只显示数量）/ 全 */
  density: 'simple' | 'full'
  /** 庚干四化变体（飞星按它取四化表，与本盘口径一致） */
  gengSihua: string
  /**
   * 当前选中的运限层（大限/流年/…）。给了就在每宫叠加「该层宫名 + 流耀」，
   * 并高亮该层的命宫 —— 运限的意义就是「同一张本命盘换一套宫名看」，
   * 不叠加就等于只显示本命盘。
   */
  layer?: {
    name: string
    index: number
    heavenlyStem: string
    earthlyBranch: string
    mutagen: readonly string[]
    palaceNames: readonly string[]
    stars: readonly ZiweiStar[][]
  }
  /**
   * 次要高亮宫（小限落宫）。
   *
   * <p>小限与流年是并行体系，不能同时作为「盘面叠加层」，否则每宫要摆两套宫名 + 两套流耀。
   * 用小限宫画一圈虚线框，既不抢流年的金框，也不会让人以为「今年只看流年」。</p>
   */
  secondaryIndex?: number
  /** 是否叠加运限流耀（飞星视图信息已很密，默认关） */
  showFlow?: boolean
}>()

const detailPalace = ref<ZiweiPalace | null>(null)
/** 详情里展开释义的星名 */
const meaningOf = ref('')

/** 地支 → 宫（方盘定位用） */
const palaceByBranch = computed(() => {
  const map = new Map<string, ZiweiPalace>()
  for (const palace of props.chart.palaces) {
    map.set(palace.earthlyBranch, palace)
  }
  return map
})

/** 十二宫按方盘顺序展开（含中宫占位）；`index` 是本命 palaces 的下标，飞星要用它 */
const cells = computed(() => {
  const out: Array<{ palace: ZiweiPalace | undefined; row: number; col: number; branch: string; index: number }> = []
  for (const [branch, cell] of Object.entries(PALACE_CELL)) {
    const palace = palaceByBranch.value.get(branch)
    out.push({
      palace,
      row: cell.row,
      col: cell.col,
      branch,
      index: palace === undefined ? -1 : props.chart.palaces.indexOf(palace),
    })
  }
  return out.sort((a, b) => a.row - b.row || a.col - b.col)
})

/** 星→宫索引：算一次给所有飞化查询复用（否则每宫每帧重建一遍全盘星曜表） */
const starIndex = computed(() => starPalaceIndexOf(props.chart))

/** 某宫飞出去的四条（禄权科忌） */
function flyOf(index: number): ZiweiMutagenEdge[] {
  return index < 0 ? [] : flyStarsOf(props.chart, index, props.gengSihua, starIndex.value)
}

/** 哪些宫飞进本宫（飞星盘点宫时的反向查询，连线在 PC 上容易糊成一团，用列表更清楚） */
function flyInto(index: number): Array<{ from: string; edge: ZiweiMutagenEdge }> {
  if (index < 0) return []
  const out: Array<{ from: string; edge: ZiweiMutagenEdge }> = []
  props.chart.palaces.forEach((palace, i) => {
    if (i === index) return
    for (const edge of flyStarsOf(props.chart, i, props.gengSihua, starIndex.value)) {
      if (edge.toIndex === index) out.push({ from: palace.name, edge })
    }
  })
  return out
}

/** 简模式下每宫铺开几颗辅星 */
const MINOR_LIMIT = 4
/** 全模式下铺开几颗杂曜 */
const ADJECTIVE_LIMIT = 8

function minorShown(palace: ZiweiPalace): ZiweiStar[] {
  return props.density === 'full' ? palace.minorStars : palace.minorStars.slice(0, MINOR_LIMIT)
}

function minorExtra(palace: ZiweiPalace): number {
  return props.density === 'full' ? 0 : Math.max(0, palace.minorStars.length - MINOR_LIMIT)
}

function adjectiveShown(palace: ZiweiPalace): ZiweiStar[] {
  return props.density === 'full' ? palace.adjectiveStars.slice(0, ADJECTIVE_LIMIT) : []
}

/** 空宫借对宫：界面上要能一眼看出这颗星不是本宫的 */
function borrowNote(palace: ZiweiPalace): string {
  if (!isEmptyPalace(palace)) return ''
  const opposite = oppositePalace(props.chart, palace)
  if (opposite === undefined) return ''
  const names = opposite.majorStars.map((star) => star.name).join('、')
  return names === '' ? '' : `借对宫 ${names}`
}

function openDetail(palace: ZiweiPalace | undefined): void {
  if (palace === undefined) return
  detailPalace.value = palace
  meaningOf.value = ''
}

function toggleMeaning(name: string): void {
  meaningOf.value = meaningOf.value === name ? '' : name
}

const detailMeaning = computed(() => (meaningOf.value === '' ? undefined : starMeaningOf(meaningOf.value)))

/** 详情弹层当前宫的 palaces 下标（飞星要按它查） */
const detailIndex = computed(() =>
  detailPalace.value === null ? -1 : props.chart.palaces.indexOf(detailPalace.value),
)

/** 该宫是否在当前视图下「有内容」：四化视图里无四化的宫要变淡 */
function hasMutagen(palace: ZiweiPalace): boolean {
  return [...palace.majorStars, ...palace.minorStars].some((star) => star.mutagen !== '')
}

/** 中宫信息 */
const center = computed(() => ({
  name: props.name ?? '',
  gender: props.chart.gender,
  lunar: props.chart.lunarDate,
  pillars: props.chart.baziPillars ?? props.chart.chineseDate,
  time: `${props.chart.time}（${props.chart.timeRange}）`,
  fiveElements: props.chart.fiveElementsClass,
  soul: props.chart.soulBranch,
  body: props.chart.bodyBranch,
  soulStar: props.chart.soulStar ?? '',
  bodyStar: props.chart.bodyStar ?? '',
  jieQi: props.chart.jieQi ?? '',
  trueSolar: props.chart.trueSolar ?? null,
  dst: props.chart.dst ?? null,
}))
</script>

<template>
  <section class="zw" aria-labelledby="zw-title">
    <header class="zw__head">
      <h2 id="zw-title" class="zw__title">十二宫盘</h2>
      <p class="zw__hint">
        {{ view === 'sanhe' ? '三合视图：主星庙旺与四化色块' : '四化视图：各宫落下的禄权科忌' }}
        · 点宫看星曜明细
      </p>
    </header>

    <div class="zw__grid">
      <!-- 中宫 2×2 -->
      <div class="zw__center">
        <p v-if="center.name" class="zw__center-name">{{ center.name }}</p>
        <p class="zw__center-line zw__center-line--strong">
          {{ center.gender }}命 · {{ center.fiveElements }}
        </p>
        <p class="zw__center-line">{{ center.lunar }}</p>
        <p class="zw__center-line">{{ center.pillars }}</p>
        <p class="zw__center-line">{{ center.time }}</p>
        <p class="zw__center-line">
          命宫 {{ center.soul }} · 身宫 {{ center.body }}
        </p>
        <p v-if="center.soulStar || center.bodyStar" class="zw__center-line zw__center-line--muted">
          命主 {{ center.soulStar }} · 身主 {{ center.bodyStar }}
        </p>
        <p v-if="center.jieQi" class="zw__center-line zw__center-line--muted">节气 {{ center.jieQi }}</p>
        <p v-if="center.trueSolar" class="zw__center-line zw__center-line--muted">
          真太阳 {{ center.trueSolar.clock }}（{{ center.trueSolar.offsetText }}）
        </p>
        <p v-if="center.dst?.applied" class="zw__center-line zw__center-line--muted">
          夏令时已换算 {{ center.dst.offsetMinutes }} 分钟
        </p>
      </div>

      <!-- 外圈十二宫 -->
      <div
        v-for="cell in cells"
        :key="cell.branch"
        class="zw__cell"
        :class="{
          'is-dimmed': view === 'sihua' && cell.palace !== undefined && !hasMutagen(cell.palace),
          'is-body': cell.palace?.isBodyPalace === true,
          'is-layer': layer !== undefined && cell.index === layer.index,
          'is-secondary': secondaryIndex !== undefined && cell.index === secondaryIndex,
        }"
        :style="{ gridRow: cell.row, gridColumn: cell.col }"
        @click="openDetail(cell.palace)"
      >
        <template v-if="cell.palace !== undefined">
          <div class="zw__cell-head">
            <span class="zw__cell-name">
              {{ cell.palace.name }}<span v-if="cell.palace.isBodyPalace" class="zw__body-tag">身</span>
            </span>
            <span class="zw__cell-gz">{{ cell.palace.heavenlyStem }}{{ cell.palace.earthlyBranch }}</span>
          </div>
          <!-- 运限层：该宫在这一层的宫名（同一格，两套宫名并存） -->
          <p v-if="layer !== undefined" class="zw__layer-name">
            {{ layer.palaceNames[cell.index] ?? '' }}
            <span v-if="cell.index === layer.index" class="zw__layer-tag">{{ layer.name }}</span>
          </p>

          <div class="zw__stars">
            <!-- 三合视图：主星 + 辅星 + 杂曜 -->
            <template v-if="view === 'sanhe'">
              <span
                v-for="star in cell.palace.majorStars"
                :key="`mj-${star.name}`"
                class="zw__star zw__star--major"
                :class="brightnessTone(star.brightness)"
              >
                {{ star.name }}
                <em v-if="star.brightness" class="zw__bright">{{ star.brightness }}</em>
                <em v-if="star.mutagen" class="zw__mut" :class="MUTAGEN_CLASS[star.mutagen]">{{ star.mutagen }}</em>
              </span>
              <span v-for="star in minorShown(cell.palace)" :key="`mn-${star.name}`" class="zw__star zw__star--minor">
                {{ star.name }}
                <em v-if="star.mutagen" class="zw__mut" :class="MUTAGEN_CLASS[star.mutagen]">{{ star.mutagen }}</em>
              </span>
              <span v-if="minorExtra(cell.palace) > 0" class="zw__more">+{{ minorExtra(cell.palace) }}</span>
              <span v-for="star in adjectiveShown(cell.palace)" :key="`aj-${star.name}`" class="zw__star zw__star--adj">
                {{ star.name }}
              </span>
              <span v-if="density === 'simple' && cell.palace.adjectiveStars.length > 0" class="zw__badge">
                杂 {{ cell.palace.adjectiveStars.length }}
              </span>
              <span v-if="cell.palace.majorStars.length === 0" class="zw__empty-borrow">
                {{ borrowNote(cell.palace) || '空宫' }}
              </span>
            </template>

            <!-- 四化视图：只列四化 -->
            <template v-else-if="view === 'sihua'">
              <span
                v-for="star in [...cell.palace.majorStars, ...cell.palace.minorStars].filter((s) => s.mutagen !== '')"
                :key="`mu-${star.name}`"
                class="zw__hua"
                :class="MUTAGEN_CLASS[star.mutagen]"
              >
                {{ star.name }}<em>{{ star.mutagen }}</em>
              </span>
              <span
                v-if="!hasMutagen(cell.palace)"
                class="zw__no-hua"
              >无四化</span>
            </template>

            <!-- 飞星视图：本宫宫干飞出的四条 -->
            <template v-else>
              <span
                v-for="edge in flyOf(cell.index)"
                :key="`fly-${edge.mutagen}-${edge.star}`"
                class="zw__fly"
                :class="MUTAGEN_CLASS[edge.mutagen]"
              >
                {{ edge.mutagen }} {{ edge.star }}
                <em>{{ edge.self ? '自化' : `→${edge.toPalace}` }}</em>
              </span>
              <span v-if="flyOf(cell.index).length === 0" class="zw__no-hua">无飞化</span>
            </template>
          </div>

          <!-- 运限层流耀（该宫在此层的额外星曜，与本命星曜区分显示） -->
          <p
            v-if="layer !== undefined && showFlow !== false && (layer.stars[cell.index]?.length ?? 0) > 0"
            class="zw__flow-stars"
          >
            <span
              v-for="star in layer.stars[cell.index] ?? []"
              :key="`flow-${star.name}`"
              class="zw__flow-star"
            >
              {{ star.name }}
              <em v-if="star.mutagen" class="zw__mut" :class="MUTAGEN_CLASS[star.mutagen]">{{ star.mutagen }}</em>
            </span>
          </p>

          <div class="zw__cell-foot">
            <span class="zw__decadal">{{ cell.palace.decadalRange }}</span>
            <span class="zw__decadal-gz">{{ cell.palace.decadalStem }}{{ cell.palace.decadalBranch }}</span>
          </div>
        </template>
      </div>
    </div>

    <!-- 宫位详情 -->
    <div v-if="detailPalace !== null" class="zw__mask" @click.self="detailPalace = null">
      <div class="zw__detail" role="dialog" aria-modal="true">
        <header class="zw__detail-head">
          <h3 class="zw__detail-title">
            {{ detailPalace.name }} · {{ detailPalace.heavenlyStem }}{{ detailPalace.earthlyBranch }}
            <span v-if="detailPalace.isBodyPalace" class="zw__body-tag">身宫</span>
          </h3>
          <button class="zw__detail-x" type="button" aria-label="关闭" @click="detailPalace = null">×</button>
        </header>

        <div class="zw__detail-body">
          <section v-for="group in [
            { key: 'major', title: '主星', stars: detailPalace.majorStars },
            { key: 'minor', title: '辅星', stars: detailPalace.minorStars },
            { key: 'adj', title: '杂曜', stars: detailPalace.adjectiveStars },
          ]" :key="group.key" class="zw__group">
            <p class="zw__group-title">
              {{ group.title }}
              <span class="zw__group-count">{{ group.stars.length }}</span>
            </p>
            <div class="zw__group-stars">
              <button
                v-for="star in group.stars"
                :key="star.name"
                type="button"
                class="zw__chip"
                :class="{ 'is-static': !hasStarMeaning(star.name), 'is-on': meaningOf === star.name }"
                @click="hasStarMeaning(star.name) && toggleMeaning(star.name)"
              >
                {{ star.name }}
                <em v-if="star.brightness" class="zw__chip-b">{{ star.brightness }}</em>
                <em v-if="star.mutagen" class="zw__mut" :class="MUTAGEN_CLASS[star.mutagen]">{{ star.mutagen }}</em>
              </button>
              <span v-if="group.stars.length === 0" class="zw__group-empty">—</span>
            </div>
          </section>

          <p v-if="detailMeaning" class="zw__meaning">
            <b>{{ detailMeaning.name }}</b>{{ detailMeaning.text }}
          </p>

          <!-- 飞星：本宫飞出（含自化）与飞入本宫 -->
          <template v-if="view === 'feixing'">
            <section class="zw__group">
              <p class="zw__group-title">
                本宫飞星
                <span class="zw__group-count">{{ flyOf(detailIndex).length }}</span>
              </p>
              <div class="zw__group-stars">
                <span
                  v-for="edge in flyOf(detailIndex)"
                  :key="`df-${edge.mutagen}-${edge.star}`"
                  class="zw__fly"
                  :class="MUTAGEN_CLASS[edge.mutagen]"
                >
                  {{ edge.mutagen }} {{ edge.star }}
                  <em>{{ edge.self ? '自化（本宫）' : `→ ${edge.toPalace}` }}</em>
                </span>
                <span v-if="flyOf(detailIndex).length === 0" class="zw__group-empty">—</span>
              </div>
            </section>

            <section v-if="flyInto(detailIndex).length > 0" class="zw__group">
              <p class="zw__group-title">
                飞入本宫
                <span class="zw__group-count">{{ flyInto(detailIndex).length }}</span>
              </p>
              <div class="zw__group-stars">
                <span
                  v-for="item in flyInto(detailIndex)"
                  :key="`di-${item.from}-${item.edge.mutagen}`"
                  class="zw__fly"
                  :class="MUTAGEN_CLASS[item.edge.mutagen]"
                >
                  {{ item.from }} <em>{{ item.edge.mutagen }} {{ item.edge.star }}</em>
                </span>
              </div>
            </section>
          </template>

          <p class="zw__meta">
            大限 {{ detailPalace.decadalRange }}（{{ detailPalace.decadalStem }}{{ detailPalace.decadalBranch }}）
            <template v-if="detailPalace.ages !== undefined && detailPalace.ages.length > 0">
              · 小限岁数 {{ detailPalace.ages.join('、') }}
            </template>
          </p>
          <p class="zw__meta">
            星曜释义仅给本义与注意事项，不作吉凶断语；断局请用「AI 断局」。
          </p>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.zw {
  padding: 22px 24px 24px;
  background: var(--surface, #fff);
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 14px;
}

.zw__head {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 14px;
}

.zw__title {
  margin: 0;
  font-family: var(--serif, 'Songti SC', serif);
  font-size: 17px;
  letter-spacing: 0.08em;
  color: var(--ink, #0b0e0d);
}

.zw__hint {
  margin: 0;
  font-size: 11.5px;
  color: var(--ink-3, #8a908c);
}

.zw__grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 6px;
}

.zw__center {
  grid-area: 2 / 2 / 4 / 4;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  padding: 12px;
  text-align: center;
  border-radius: 10px;
  background: color-mix(in srgb, var(--ink, #0b0e0d) 3%, transparent);
}

.zw__center-name {
  margin: 0 0 2px;
  font-family: var(--serif, 'Songti SC', serif);
  font-size: 17px;
  letter-spacing: 0.06em;
  color: var(--ink, #0b0e0d);
}

.zw__center-line {
  margin: 0;
  font-size: 11.5px;
  line-height: 1.6;
  color: var(--ink-2, #5c6561);
}

.zw__center-line--strong {
  color: var(--gold, #c8a24a);
}

.zw__center-line--muted {
  color: var(--ink-3, #8a908c);
}

.zw__cell {
  display: flex;
  flex-direction: column;
  gap: 5px;
  min-height: 132px;
  padding: 8px 10px;
  background: color-mix(in srgb, var(--paper, #faf9f6) 55%, transparent);
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 8px;
  cursor: pointer;
  transition: 0.16s;
}

.zw__cell:hover {
  border-color: var(--gold, #c8a24a);
}

.zw__cell.is-dimmed {
  opacity: 0.45;
}

.zw__cell.is-body {
  background: color-mix(in srgb, var(--gold, #c8a24a) 6%, transparent);
}

.zw__cell-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 6px;
}

.zw__cell-name {
  font-size: 12px;
  letter-spacing: 0.06em;
  color: var(--ink, #0b0e0d);
}

.zw__body-tag {
  margin-left: 3px;
  padding: 0 3px;
  font-size: 9.5px;
  color: var(--paper, #faf9f6);
  background: var(--gold, #c8a24a);
  border-radius: 3px;
}

.zw__cell-gz {
  font-family: var(--serif, 'Songti SC', serif);
  font-size: 11.5px;
  color: var(--ink-3, #8a908c);
}

.zw__stars {
  display: flex;
  flex: 1;
  flex-wrap: wrap;
  align-content: flex-start;
  gap: 3px 6px;
}

.zw__star {
  font-size: 12.5px;
  line-height: 1.5;
  color: var(--ink, #0b0e0d);
}

.zw__star--major {
  font-family: var(--serif, 'Songti SC', serif);
  font-size: 13.5px;
}

.zw__star--major.is-bright {
  color: var(--vermilion, #c0453a);
}

.zw__star--major.is-dim {
  color: var(--ink-3, #8a908c);
}

.zw__star--minor {
  color: var(--ink-2, #5c6561);
}

.zw__star--adj {
  font-size: 11px;
  color: var(--ink-3, #8a908c);
}

.zw__bright {
  margin-left: 1px;
  font-size: 10px;
  font-style: normal;
  color: var(--ink-3, #8a908c);
}

.zw__mut {
  margin-left: 2px;
  padding: 0 3px;
  font-size: 9.5px;
  font-style: normal;
  border-radius: 3px;
  color: #fff;
}

.mu-lu { background: #3f7a5e; }
.mu-quan { background: #7a5f8c; }
.mu-ke { background: #2f5c92; }
.mu-ji { background: #b8453a; }

.zw__more {
  font-size: 11px;
  color: var(--ink-3, #8a908c);
}

.zw__badge {
  padding: 0 4px;
  font-size: 10px;
  color: var(--ink-3, #8a908c);
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 3px;
}

.zw__empty-borrow {
  font-size: 11px;
  color: var(--ink-3, #8a908c);
}

.zw__hua {
  padding: 1px 6px;
  font-size: 11.5px;
  border-radius: 4px;
  color: #fff;
}

.zw__hua em {
  margin-left: 2px;
  font-style: normal;
  opacity: 0.85;
}

.zw__no-hua {
  font-size: 11px;
  color: var(--ink-3, #8a908c);
}

.zw__fly {
  padding: 1px 6px;
  font-size: 11px;
  border-radius: 4px;
  color: #fff;
}

.zw__fly em {
  margin-left: 3px;
  font-style: normal;
  opacity: 0.88;
}

.zw__cell.is-layer {
  border-color: var(--gold, #c8a24a);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--gold, #c8a24a) 30%, transparent);
}

.zw__cell.is-secondary {
  border-style: dashed;
  border-color: var(--ink-3, #8a908c);
}

.zw__layer-name {
  margin: 0;
  font-size: 11px;
  color: var(--gold, #c8a24a);
}

.zw__layer-tag {
  margin-left: 3px;
  padding: 0 4px;
  font-size: 9.5px;
  color: var(--paper, #faf9f6);
  background: var(--gold, #c8a24a);
  border-radius: 3px;
}

.zw__flow-stars {
  display: flex;
  flex-wrap: wrap;
  gap: 2px 5px;
  margin: 0;
  padding-top: 2px;
}

.zw__flow-star {
  font-size: 10.5px;
  color: var(--ink-2, #5c6561);
}

.zw__cell-foot {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 6px;
  padding-top: 4px;
  border-top: 1px solid color-mix(in srgb, var(--line, #e4e0d6) 45%, transparent);
}

.zw__decadal {
  font-size: 11px;
  color: var(--gold, #c8a24a);
}

.zw__decadal-gz {
  font-size: 10.5px;
  color: var(--ink-3, #8a908c);
}

/* 详情 */
.zw__mask {
  position: fixed;
  inset: 0;
  z-index: 60;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  background: rgb(11 14 13 / 42%);
}

.zw__detail {
  width: min(560px, 100%);
  max-height: 82vh;
  overflow-y: auto;
  background: var(--surface, #fff);
  border-radius: 14px;
  box-shadow: 0 24px 64px rgb(0 0 0 / 22%);
}

.zw__detail-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16px 20px 12px;
  border-bottom: 1px solid var(--line, #e4e0d6);
}

.zw__detail-title {
  margin: 0;
  font-family: var(--serif, 'Songti SC', serif);
  font-size: 16px;
  letter-spacing: 0.08em;
  color: var(--ink, #0b0e0d);
}

.zw__detail-x {
  padding: 0 4px;
  font-size: 22px;
  line-height: 1;
  color: var(--ink-3, #8a908c);
  background: none;
  border: 0;
  cursor: pointer;
}

.zw__detail-body {
  padding: 8px 20px 18px;
}

.zw__group {
  padding: 10px 0;
  border-bottom: 1px solid color-mix(in srgb, var(--line, #e4e0d6) 45%, transparent);
}

.zw__group-title {
  display: flex;
  align-items: baseline;
  gap: 6px;
  margin: 0 0 8px;
  font-size: 11.5px;
  letter-spacing: 0.12em;
  color: var(--ink-3, #8a908c);
}

.zw__group-count {
  font-size: 11px;
}

.zw__group-stars {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.zw__chip {
  padding: 3px 10px;
  font-family: inherit;
  font-size: 12.5px;
  color: var(--ink, #0b0e0d);
  background: var(--paper, #faf9f6);
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 999px;
  cursor: pointer;
  transition: 0.16s;
}

.zw__chip.is-static {
  cursor: default;
  color: var(--ink-2, #5c6561);
}

.zw__chip.is-on {
  border-color: var(--gold, #c8a24a);
  color: var(--gold, #c8a24a);
}

.zw__chip-b {
  margin-left: 3px;
  font-size: 10.5px;
  font-style: normal;
  color: var(--ink-3, #8a908c);
}

.zw__group-empty {
  font-size: 12px;
  color: var(--ink-3, #8a908c);
}

.zw__meaning {
  margin: 12px 0 0;
  padding: 12px 14px;
  font-size: 13px;
  line-height: 1.85;
  color: var(--ink-2, #5c6561);
  background: color-mix(in srgb, var(--gold, #c8a24a) 6%, transparent);
  border-radius: 8px;
}

.zw__meaning b {
  margin-right: 6px;
  color: var(--ink, #0b0e0d);
}

.zw__meta {
  margin: 10px 0 0;
  font-size: 11.5px;
  color: var(--ink-3, #8a908c);
}

@media (width <= 960px) {
  .zw {
    padding: 16px 12px;
  }

  .zw__cell {
    min-height: 112px;
    padding: 6px 7px;
  }

  .zw__star {
    font-size: 11.5px;
  }

  .zw__star--major {
    font-size: 12.5px;
  }
}
</style>
