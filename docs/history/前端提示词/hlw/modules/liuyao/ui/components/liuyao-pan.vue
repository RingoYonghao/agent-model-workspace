<script setup lang="ts">
/**
 * 六爻装卦盘（纯展示）。
 *
 * <p><b>为什么用 table 而不是 CSS Grid</b>：六爻盘天然是「六行 × 四列」的对照表
 * （六神 ｜ 本卦 ｜ 世应 ｜ 变卦），用 table 后行列对齐由浏览器保证；
 * 小程序那边用 view 拼是因为不支持 table 的样式控制，PC 端没有这个限制。
 * 屏幕阅读器读取顺序也正确：一行就是一爻。</p>
 *
 * <p>盘面自上而下是<b>上爻 → 初爻</b>（与纸面盘一致），所以渲染前要把
 * chart.rows（初爻在前）反转 —— 这里反转，别让父组件去做。</p>
 */
import { computed } from 'vue'

import type { GuaRow, LiuYaoChart } from '../../lib/types'

const props = defineProps<{
  chart: LiuYaoChart
}>()

/** 上爻在前 */
const displayRows = computed<GuaRow[]>(() => [...props.chart.rows].reverse())

/** 六亲着色：用神所在六亲在盘面上要能被认出来 */
function liuQinClass(name: string | undefined): string {
  const map: Record<string, string> = {
    父母: 'lq-fumu',
    兄弟: 'lq-xiongdi',
    子孙: 'lq-zisun',
    妻财: 'lq-qicai',
    官鬼: 'lq-guanggui',
  }
  return name === undefined ? '' : (map[name] ?? '')
}
</script>

<template>
  <section class="pan" aria-labelledby="pan-title">
    <h2 id="pan-title" class="pan__title">装卦</h2>

    <table class="pan__table">
      <caption class="pan__caption">
        自下而上为初爻至上爻；本卦 → 变卦，动爻以 ○ 标记
      </caption>
      <thead>
        <tr>
          <th scope="col" class="pan__th pan__th--shen">六神</th>
          <th scope="col" class="pan__th">本卦</th>
          <th scope="col" class="pan__th pan__th--shiy">世应</th>
          <th scope="col" class="pan__th">变卦</th>
        </tr>
      </thead>
      <tbody>
        <tr
          v-for="row in displayRows"
          :key="row.position"
          class="pan__row"
          :class="{
            'is-shi': row.shi,
            'is-ying': row.ying,
            'is-moving': row.moving,
          }"
        >
          <td class="pan__shen">{{ row.liuShen }}</td>

          <td class="pan__ben">
            <span v-if="row.fuShen" class="pan__fu" :title="`伏神：${row.fuShen}`">
              伏 {{ row.fuShen }}
            </span>
            <span class="pan__liuqin" :class="liuQinClass(row.benLiuQin)">{{ row.benLiuQin }}</span>
            <span class="pan__ganzhi">{{ row.benGanZhi }}</span>
            <span class="pan__wx">{{ row.benWuXing }}</span>
            <span v-if="row.yuePo" class="pan__po" title="该爻地支冲月建">月破</span>
            <span v-if="row.moving" class="pan__moving" title="动爻">○</span>
          </td>

          <td class="pan__shiy">
            <span v-if="row.shi" class="pan__tag pan__tag--shi">世</span>
            <span v-else-if="row.ying" class="pan__tag pan__tag--ying">应</span>
          </td>

          <td class="pan__bian">
            <template v-if="row.bianGanZhi">
              <span class="pan__liuqin" :class="liuQinClass(row.bianLiuQin)">{{ row.bianLiuQin }}</span>
              <span class="pan__ganzhi">{{ row.bianGanZhi }}</span>
              <span v-if="row.bianShi" class="pan__tag pan__tag--shi pan__tag--mini">世</span>
              <span v-else-if="row.bianYing" class="pan__tag pan__tag--ying pan__tag--mini">应</span>
            </template>
            <span v-else class="pan__none">—</span>
          </td>
        </tr>
      </tbody>
    </table>

    <p class="pan__legend">
      <span class="pan__dot lq-fumu" />父母
      <span class="pan__dot lq-xiongdi" />兄弟
      <span class="pan__dot lq-zisun" />子孙
      <span class="pan__dot lq-qicai" />妻财
      <span class="pan__dot lq-guanggui" />官鬼
      <span class="pan__legend-sep">·</span>
      静爻的变卦位同样列出，便于对照「动爻变出什么」
    </p>
  </section>
</template>

<style scoped>
.pan {
  padding: 24px 26px;
  background: var(--surface, #fff);
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 14px;
}

.pan__title {
  margin: 0 0 4px;
  font-family: var(--serif, 'Songti SC', serif);
  font-size: 17px;
  letter-spacing: 0.08em;
  color: var(--ink, #0b0e0d);
}

.pan__caption {
  caption-side: top;
  padding: 0 0 14px;
  font-size: 12px;
  color: var(--ink-3, #8a908c);
  text-align: left;
}

.pan__table {
  width: 100%;
  border-collapse: collapse;
  font-variant-numeric: tabular-nums;
}

.pan__th {
  padding: 8px 10px;
  font-size: 11.5px;
  font-weight: 500;
  letter-spacing: 0.12em;
  color: var(--ink-3, #8a908c);
  text-align: left;
  border-bottom: 1px solid var(--line, #e4e0d6);
}

.pan__th--shen {
  width: 72px;
}

.pan__th--shiy {
  width: 54px;
  text-align: center;
}

.pan__row td {
  padding: 9px 10px;
  border-bottom: 1px solid color-mix(in srgb, var(--line, #e4e0d6) 45%, transparent);
  font-size: 14px;
}

.pan__row.is-shi td,
.pan__row.is-ying td {
  background: color-mix(in srgb, var(--gold, #c8a24a) 7%, transparent);
}

.pan__row.is-moving td {
  background: color-mix(in srgb, var(--vermilion, #c0453a) 5%, transparent);
}

.pan__shen {
  color: var(--ink-3, #8a908c);
  font-size: 13px;
  letter-spacing: 0.06em;
}

.pan__ben,
.pan__bian {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 6px;
}

.pan__fu {
  padding: 1px 6px;
  font-size: 11.5px;
  color: var(--ink-3, #8a908c);
  background: color-mix(in srgb, var(--ink, #0b0e0d) 4%, transparent);
  border-radius: 4px;
}

.pan__liuqin {
  font-weight: 600;
}

.pan__ganzhi {
  font-family: var(--serif, 'Songti SC', serif);
  letter-spacing: 0.06em;
}

.pan__wx {
  font-size: 11.5px;
  color: var(--ink-3, #8a908c);
}

.pan__po {
  padding: 1px 5px;
  font-size: 11px;
  color: var(--vermilion, #c0453a);
  border: 1px solid color-mix(in srgb, var(--vermilion, #c0453a) 40%, transparent);
  border-radius: 4px;
}

.pan__moving {
  color: var(--vermilion, #c0453a);
  font-weight: 700;
}

.pan__shiy {
  text-align: center;
}

.pan__tag {
  display: inline-block;
  min-width: 20px;
  padding: 1px 5px;
  font-size: 11.5px;
  border-radius: 4px;
  text-align: center;
}

.pan__tag--shi {
  color: #fff;
  background: var(--gold, #c8a24a);
}

.pan__tag--ying {
  /*
   * 不能用 `color-mix(--ink 45%)` 打底：深色主题下 --ink 是近白色，
   * 半透明白底 + 白字等于看不见。改用固定的中灰蓝（--ink-2），两种主题都能读。
   */
  color: var(--paper, #faf9f6);
  background: var(--ink-2, #5c6561);
}

.pan__tag--mini {
  min-width: 16px;
  padding: 0 4px;
  font-size: 10.5px;
}

.pan__none {
  color: var(--ink-3, #8a908c);
}

.pan__legend {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 12px;
  margin: 16px 0 0;
  font-size: 12px;
  color: var(--ink-3, #8a908c);
}

.pan__dot {
  display: inline-block;
  width: 7px;
  height: 7px;
  margin-right: 4px;
  border-radius: 50%;
  background: currentColor;
}

.pan__legend-sep {
  opacity: 0.5;
}

.pan__hint {
  margin: 8px 0 0;
  font-size: 12px;
  color: var(--ink-3, #8a908c);
}

.lq-fumu { color: var(--wx-tu, #9c761f); }
.lq-xiongdi { color: var(--ink-2, #5c6561); }
.lq-zisun { color: var(--wx-mu, #3f7a5e); }
.lq-qicai { color: var(--wx-jin, #6d7480); }
.lq-guanggui { color: var(--wx-huo, #b8453a); }

@media (width <= 640px) {
  .pan {
    padding: 18px 14px;
  }

  .pan__row td {
    padding: 8px 6px;
    font-size: 13px;
  }

  .pan__th--shen {
    width: 56px;
  }
}
</style>
