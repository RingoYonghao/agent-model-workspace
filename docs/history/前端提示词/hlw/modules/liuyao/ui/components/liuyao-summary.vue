<script setup lang="ts">
/**
 * 卦象概要：把「断卦第一眼要看的东西」集中在盘面上方。
 *
 * <p><b>用神可以原地改</b>：用户常常起完卦才发现占事类型选错了。小程序的做法是
 * 在概要卡里给一行「改」，点开五个大类，选完立即重算用神 —— 不重新摇卦。
 * 这里沿用同一交互，父组件收到 {@code change-matter-type} 后用同一组爻重装一次。</p>
 *
 * <p>神煞必须带口径说明：各家神煞表分歧极大，不给口径的话用户和别家排盘对不上时
 * 无法判断是「算错」还是「口径不同」。</p>
 */
import { computed, ref } from 'vue'

import { MATTER_TYPES } from '../../lib/chart'
import type { LiuYaoChart } from '../../lib/types'

const props = defineProps<{
  chart: LiuYaoChart
  matterType: string
  gender: 'male' | 'female'
}>()

const emit = defineEmits<{
  (e: 'change-matter-type', value: string): void
}>()

const editing = ref(false)

const positionName = (position: number): string =>
  ['初爻', '二爻', '三爻', '四爻', '五爻', '上爻'][position - 1] ?? ''

/** 动爻爻位列表（自上而下不排，按盘面习惯自初爻数起） */
const movingPositions = computed(() =>
  props.chart.rows.filter((row) => row.moving).map((row) => row.positionName),
)

/** 月破的爻（地支冲月建） */
const yuePoPositions = computed(() =>
  props.chart.rows.filter((row) => row.yuePo).map((row) => row.positionName),
)

const shenShaText = computed(() =>
  (props.chart.shenSha ?? [])
    .filter((item) => item.zhi.length > 0)
    .map((item) => `${item.name} ${item.zhi.join('、')}`)
    .join('　'),
)

const guaGeText = computed(() => {
  if (props.chart.guaGe === 'chong') return '六冲卦'
  if (props.chart.guaGe === 'he') return '六合卦'
  return ''
})

function pickMatterType(value: string): void {
  editing.value = false
  if (value === props.matterType) return
  emit('change-matter-type', value)
}
</script>

<template>
  <section class="sm" aria-labelledby="sm-title">
    <div class="sm__head">
      <h2 id="sm-title" class="sm__title">
        {{ chart.benGuaName }}
        <span v-if="chart.bianGuaName" class="sm__arrow">→ {{ chart.bianGuaName }}</span>
      </h2>
      <p class="sm__sub">
        <span v-if="chart.benGongName">{{ chart.benGongName }}宫 · {{ chart.gongWuXing }}</span>
        <span v-if="chart.lunarText">· {{ chart.lunarText }}</span>
      </p>
    </div>

    <dl class="sm__grid">
      <div class="sm__cell">
        <dt>用神</dt>
        <dd>
          <b class="sm__yong">{{ chart.yongShen ?? '官鬼' }}</b>
          <span class="sm__matter">{{ matterType }}</span>
          <button v-if="!editing" class="sm__edit" type="button" @click="editing = true">改</button>
        </dd>
      </div>
      <div class="sm__cell">
        <dt>世应</dt>
        <dd>世 {{ positionName(chart.shiPosition) }} · 应 {{ positionName(chart.yingPosition) }}</dd>
      </div>
      <div class="sm__cell">
        <dt>四柱</dt>
        <dd class="sm__pillars">
          {{ chart.gzYear }} {{ chart.gzMonth }} {{ chart.dayGanZhi }} {{ chart.gzHour }}
          <span class="sm__hint">月建 {{ chart.monthZhi }}</span>
        </dd>
      </div>
      <div class="sm__cell">
        <dt>旬空</dt>
        <dd>{{ chart.xunKong }}</dd>
      </div>
      <div class="sm__cell">
        <dt>动爻</dt>
        <dd>{{ movingPositions.length > 0 ? movingPositions.join('、') : '静卦（无动爻）' }}</dd>
      </div>
      <div class="sm__cell">
        <dt>互卦</dt>
        <dd>{{ chart.huGuaName ?? '—' }}</dd>
      </div>
      <div class="sm__cell">
        <dt>卦格</dt>
        <dd>{{ guaGeText || '—' }}</dd>
      </div>
      <div class="sm__cell">
        <dt>卦身</dt>
        <dd>{{ chart.guaShen || '—' }}</dd>
      </div>
      <div class="sm__cell">
        <dt>月破</dt>
        <dd>{{ yuePoPositions.length > 0 ? yuePoPositions.join('、') : '无' }}</dd>
      </div>
    </dl>

    <div v-if="editing" class="sm__picker">
      <p class="sm__picker-label">改选占事类型（用神随之重算，不必重新起卦）</p>
      <div class="sm__chips">
        <button
          v-for="item in MATTER_TYPES"
          :key="item"
          type="button"
          class="sm__chip"
          :class="{ 'is-on': item === matterType }"
          @click="pickMatterType(item)"
        >
          {{ item }}
        </button>
      </div>
    </div>

    <p v-if="shenShaText" class="sm__shensha">
      <b>神煞</b> {{ shenShaText }}
      <span class="sm__note">（驿马桃花按日支三合局、日禄贵人按日干；仅作参看）</span>
    </p>
  </section>
</template>

<style scoped>
.sm {
  padding: 22px 24px;
  background: var(--surface, #fff);
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 14px;
}

.sm__head {
  padding-bottom: 14px;
  border-bottom: 1px solid color-mix(in srgb, var(--line, #e4e0d6) 65%, transparent);
}

.sm__title {
  margin: 0;
  font-family: var(--serif, 'Songti SC', serif);
  font-size: 21px;
  letter-spacing: 0.08em;
  color: var(--ink, #0b0e0d);
}

.sm__arrow {
  font-size: 15px;
  color: var(--ink-2, #5c6561);
}

.sm__sub {
  margin: 6px 0 0;
  font-size: 12.5px;
  color: var(--ink-3, #8a908c);
  letter-spacing: 0.04em;
}

.sm__grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  gap: 14px 20px;
  margin: 18px 0 0;
}

.sm__cell dt {
  margin: 0 0 4px;
  font-size: 11.5px;
  letter-spacing: 0.12em;
  color: var(--ink-3, #8a908c);
}

.sm__cell dd {
  margin: 0;
  font-size: 14px;
  color: var(--ink, #0b0e0d);
}

.sm__yong {
  font-family: var(--serif, 'Songti SC', serif);
  font-size: 17px;
  color: var(--vermilion, #c0453a);
}

.sm__matter {
  margin-left: 8px;
  font-size: 12px;
  color: var(--ink-3, #8a908c);
}

.sm__edit {
  margin-left: 10px;
  padding: 1px 8px;
  font-size: 11.5px;
  color: var(--gold, #c8a24a);
  background: none;
  border: 1px solid color-mix(in srgb, var(--gold, #c8a24a) 45%, transparent);
  border-radius: 999px;
  cursor: pointer;
}

.sm__pillars {
  font-family: var(--serif, 'Songti SC', serif);
  letter-spacing: 0.08em;
}

.sm__hint {
  margin-left: 8px;
  font-family: inherit;
  font-size: 12px;
  color: var(--ink-3, #8a908c);
  letter-spacing: 0;
}

.sm__picker {
  margin-top: 16px;
  padding: 14px 16px;
  background: color-mix(in srgb, var(--gold, #c8a24a) 6%, transparent);
  border-radius: 10px;
}

.sm__picker-label {
  margin: 0 0 10px;
  font-size: 12px;
  color: var(--ink-2, #5c6561);
}

.sm__chips {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.sm__chip {
  padding: 5px 14px;
  font-size: 12.5px;
  color: var(--ink-2, #5c6561);
  background: var(--surface, #fff);
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 999px;
  cursor: pointer;
  transition: 0.16s;
}

.sm__chip:hover {
  border-color: var(--gold, #c8a24a);
}

.sm__chip.is-on {
  color: #fff;
  background: var(--gold, #c8a24a);
  border-color: var(--gold, #c8a24a);
}

.sm__shensha {
  margin: 16px 0 0;
  font-size: 12.5px;
  color: var(--ink-2, #5c6561);
}

.sm__shensha b {
  margin-right: 6px;
  font-weight: 600;
  color: var(--ink, #0b0e0d);
}

.sm__note {
  color: var(--ink-3, #8a908c);
}

@media (width <= 640px) {
  .sm {
    padding: 18px 16px;
  }

  .sm__grid {
    grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
    gap: 12px 14px;
  }
}
</style>
