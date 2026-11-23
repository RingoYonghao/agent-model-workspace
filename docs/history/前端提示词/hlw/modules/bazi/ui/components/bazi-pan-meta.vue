<script setup lang="ts">
import type { BaziPanChart } from '../../api/pan'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

/**
 * 盘面元信息：胎元、命宫、身宫、节气、人元司令、真太阳时。
 *
 * <p><b>为什么把真太阳时单列</b>：它决定了「算的是钟表时间还是太阳时间」。
 * 用户拿别家的盘来对时，最常见的一句就是「我用的是真太阳时」——
 * 这一行要能直接回答偏移了多少分钟、最终用了哪个时刻。</p>
 */
const props = defineProps<{ chart: BaziPanChart }>()

const { t } = useI18n()

const detail = computed(() => props.chart.detail)

const trueSolarText = computed(() => {
  const info = detail.value.trueSolar
  if (!info.applied) return t('bazi.trueSolarOffText')
  const sign = info.offsetMinutes >= 0 ? '+' : ''
  return `${info.usedSolar}（${sign}${info.offsetMinutes} ${t('bazi.minutes')}）`
})
</script>

<template>
  <section class="bm">
    <div class="bm__item">
      <span class="bm__k">{{ t('bazi.taiYuan') }}</span>
      <span class="bm__v">{{ detail.taiYuan }}</span>
    </div>
    <div class="bm__item">
      <span class="bm__k">{{ t('bazi.mingGong') }}</span>
      <span class="bm__v">{{ detail.mingGong }}</span>
    </div>
    <div class="bm__item">
      <span class="bm__k">{{ t('bazi.shenGong') }}</span>
      <span class="bm__v">{{ detail.shenGong }}</span>
    </div>
    <div class="bm__item bm__item--wide">
      <span class="bm__k">{{ t('bazi.trueSolarUsed') }}</span>
      <span class="bm__v bm__v--mono">{{ trueSolarText }}</span>
    </div>
    <!-- 节气从这里挪到了独立的节气卡：这一栏只留「盘面怎么来的」 -->
    <div class="bm__item">
      <span class="bm__k">{{ t('bazi.renYuan') }}</span>
      <span class="bm__v">
        {{ detail.renYuanSiLing.gan }}（{{ t('bazi.renYuanText', {
          passed: detail.renYuanSiLing.passedDays,
          total: detail.renYuanSiLing.days,
        }) }}）
      </span>
    </div>
  </section>
</template>

<style scoped>
.bm {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 1px;
  overflow: hidden;
  background: var(--line, #e4e0d6);
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 8px;
}

.bm__item {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 12px 14px;
  background: var(--paper, #fbfaf6);
}

.bm__item--wide {
  grid-column: span 2;
}

.bm__k {
  font-size: 11.5px;
  color: var(--ink-3, #8a908c);
  letter-spacing: 0.04em;
}

.bm__v {
  font-family: var(--serif, 'Songti SC', 'STSong', 'SimSun', serif);
  font-size: 15px;
  color: var(--ink, #0b0e0d);
}

.bm__v--mono {
  font-family: var(--sans, inherit);
  font-size: 13px;
  font-variant-numeric: tabular-nums;
}

@media (width <= 960px) {
  .bm {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  .bm__item--wide {
    grid-column: span 3;
  }
}
</style>
