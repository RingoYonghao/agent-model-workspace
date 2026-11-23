<script setup lang="ts">
/**
 * 奇门九宫盘 + 点宫详情。
 *
 * <p><b>为什么用 CSS Grid 而不是表格</b>：九宫是「方位」概念（上南下北、左东右西），
 * 3×3 宫格与盘面一一对应；用表格会让「中宫」变成普通单元格，看不出它是「寄坤二」的中宫。
 * 每宫三层（宫名+八神 / 九星+天地盘干 / 八门+标记），与纸面盘一致。</p>
 *
 * <p><b>日家要单独分支</b>：日家只排八门，没有九星八神与天地盘干。若照常渲染，
 * 满屏会是空白格与「undefined」—— 这不是「少显示一点」，而是把另一种盘画错了。</p>
 */
import { computed, ref } from 'vue'

import { DISPLAY_GRID, GONG_ZHI } from '../../lib/constants'
import type { KeYing, QimenChart, QimenGong } from '../../lib/types'

const props = defineProps<{
  chart: QimenChart
}>()

/** 传统显示顺序：上离下坎、左震右兑 */
const displayOrder = computed<number[]>(() => DISPLAY_GRID.flatMap((row) => [...row]))

/** 日家：只排八门 */
const isRiJia = computed(() => props.chart.jia === 'ri')

const detailGong = ref<QimenGong | null>(null)

function gongOf(n: number): QimenGong | undefined {
  return props.chart.gongs[n - 1]
}

function zhiText(n: number): string {
  return (GONG_ZHI[n] ?? []).join('')
}

/** 八门吉凶配色：三吉门（休/生/开）绿、三凶门（死/惊/伤）红 */
function menTone(men: string | undefined): string {
  if (men === undefined) return ''
  if (['休门', '生门', '开门'].includes(men)) return 'is-lucky'
  if (['死门', '惊门', '伤门'].includes(men)) return 'is-fierce'
  return ''
}

const RELATION_TEXT: Readonly<Record<KeYing['relation'], string>> = {
  ke: '天盘克地盘',
  beiKe: '地盘克天盘',
  sheng: '天盘生地盘',
  beiSheng: '地盘生天盘',
  he: '天地盘同气',
}

const LUCK_TEXT: Readonly<Record<KeYing['luck'], string>> = {
  ji: '吉',
  xiong: '凶',
  ping: '平',
}

function detailMarks(g: QimenGong): string {
  const marks: string[] = []
  if (g.kongMark) marks.push('日空')
  if (g.shiKong) marks.push('时空')
  if (g.maMark) marks.push('日马')
  return marks.length > 0 ? marks.join('、') : '—'
}

/** 中宫不可点（它没有八门/八神，点开只有一串空行） */
function tapGong(n: number): void {
  if (n === 5) return
  const gong = gongOf(n)
  if (gong !== undefined) detailGong.value = gong
}
</script>

<template>
  <section class="qm" aria-labelledby="qm-title">
    <header class="qm__head">
      <h2 id="qm-title" class="qm__title">九宫盘</h2>
      <p class="qm__hint">传统方位：上离下坎、左震右兑；点任一宫可看十干克应与落宫细节</p>
    </header>

    <div class="qm__grid" :class="{ 'is-rijia': isRiJia }">
      <button
        v-for="n in displayOrder"
        :key="n"
        type="button"
        class="qm__gong"
        :class="{
          'is-center': n === 5,
          'is-zhifu': !isRiJia && n === chart.zhiFuGong,
        }"
        :disabled="n === 5"
        @click="tapGong(n)"
      >
        <span v-if="!isRiJia && n === chart.zhiFuGong" class="qm__zf">值符宫</span>

        <span class="qm__row qm__row--top">
          <span class="qm__name">{{ gongOf(n)?.gongName }}{{ gongOf(n)?.fangwei }}</span>
          <span v-if="!isRiJia" class="qm__shen">{{ gongOf(n)?.shen ?? '' }}</span>
        </span>

        <span v-if="!isRiJia" class="qm__row qm__row--mid">
          <span class="qm__xing">
            {{ gongOf(n)?.xing ?? '' }}
            <span v-if="gongOf(n)?.qinGan" class="qm__qin">{{ gongOf(n)?.qinGan }}</span>
          </span>
          <span class="qm__gans">
            <span class="qm__gan qm__gan--sky">{{ gongOf(n)?.tianGan ?? '' }}</span>
            <span class="qm__gan qm__gan--earth">{{ gongOf(n)?.diGan ?? '' }}</span>
            <span v-if="gongOf(n)?.anGan" class="qm__gan qm__gan--an">{{ gongOf(n)?.anGan }}</span>
          </span>
        </span>

        <span class="qm__row qm__row--foot">
          <span class="qm__men" :class="menTone(gongOf(n)?.men)">{{ gongOf(n)?.men ?? '' }}</span>
          <span class="qm__marks">
            <span v-if="gongOf(n)?.kongMark" class="qm__mark qm__mark--kong">{{ gongOf(n)?.kongMark }}</span>
            <span v-if="gongOf(n)?.maMark" class="qm__mark qm__mark--ma">{{ gongOf(n)?.maMark }}</span>
            <span class="qm__zhi">{{ zhiText(n) }}</span>
          </span>
        </span>
      </button>
    </div>

    <ul class="qm__legend">
      <li><b class="qm__legend-sky">天</b> 天盘干</li>
      <li><b class="qm__legend-earth">地</b> 地盘干</li>
      <li><b class="qm__legend-an">暗</b> 暗干</li>
      <li><b class="qm__mark--kong">O</b> 时空</li>
      <li><b class="qm__mark--ma">马</b> 日马</li>
      <li v-if="!isRiJia"><b class="qm__legend-tag">值符宫</b> 时干落宫</li>
    </ul>

    <!-- 点宫详情 -->
    <div v-if="detailGong !== null" class="qm__mask" @click.self="detailGong = null">
      <div class="qm__detail" role="dialog" aria-modal="true">
        <header class="qm__detail-head">
          <h3 class="qm__detail-title">
            {{ detailGong.gongName }}{{ detailGong.fangwei }} · {{ zhiText(detailGong.gong) }}
          </h3>
          <button class="qm__detail-x" type="button" aria-label="关闭" @click="detailGong = null">×</button>
        </header>

        <dl class="qm__detail-body">
          <div v-if="!isRiJia" class="qm__drow">
            <dt>八神</dt>
            <dd>{{ detailGong.shen ?? '—' }}</dd>
          </div>
          <div v-if="!isRiJia" class="qm__drow">
            <dt>九星</dt>
            <dd>
              {{ detailGong.xing ?? '—' }}
              <span v-if="detailGong.qinGan" class="qm__sub">（天禽寄 {{ detailGong.qinGan }}）</span>
            </dd>
          </div>
          <div v-if="!isRiJia" class="qm__drow">
            <dt>天地盘干</dt>
            <dd>
              天盘 {{ detailGong.tianGan }} 地盘 {{ detailGong.diGan }}
              <span v-if="detailGong.anGan" class="qm__sub"> 暗干 {{ detailGong.anGan }}</span>
            </dd>
          </div>
          <div v-if="!isRiJia" class="qm__drow">
            <dt>十干克应</dt>
            <dd>
              <template v-if="detailGong.keYing">
                <b class="qm__pair">{{ detailGong.keYing.pair }}</b>
                <span v-if="detailGong.keYing.geju" class="qm__geju" :class="`is-${detailGong.keYing.luck}`">
                  {{ detailGong.keYing.geju }}
                </span>
                <span class="qm__sub">
                  {{ RELATION_TEXT[detailGong.keYing.relation] }}
                  <template v-if="detailGong.keYing.geju">
                    · {{ LUCK_TEXT[detailGong.keYing.luck] }}
                  </template>
                </span>
              </template>
              <span v-else>—</span>
            </dd>
          </div>
          <div v-if="!isRiJia && detailGong.keYing?.duanYu" class="qm__drow">
            <dt>古籍断语</dt>
            <dd class="qm__duanyu">{{ detailGong.keYing.duanYu }}</dd>
          </div>
          <div class="qm__drow">
            <dt>八门</dt>
            <dd :class="menTone(detailGong.men)">{{ detailGong.men ?? '—' }}</dd>
          </div>
          <div class="qm__drow">
            <dt>标记</dt>
            <dd>{{ detailMarks(detailGong) }}</dd>
          </div>
        </dl>
      </div>
    </div>
  </section>
</template>

<style scoped>
.qm {
  padding: 22px 24px 20px;
  background: var(--surface, #fff);
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 14px;
}

.qm__head {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 16px;
}

.qm__title {
  margin: 0;
  font-family: var(--serif, 'Songti SC', serif);
  font-size: 17px;
  letter-spacing: 0.08em;
  color: var(--ink, #0b0e0d);
}

.qm__hint {
  margin: 0;
  font-size: 11.5px;
  color: var(--ink-3, #8a908c);
}

.qm__grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}

.qm__gong {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-height: 108px;
  padding: 10px 12px;
  font-family: inherit;
  text-align: left;
  background: color-mix(in srgb, var(--paper, #faf9f6) 55%, transparent);
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 10px;
  cursor: pointer;
  transition: 0.16s;
}

.qm__gong:hover:not(:disabled) {
  border-color: var(--gold, #c8a24a);
}

.qm__gong:disabled {
  cursor: default;
}

.qm__gong.is-center {
  background: color-mix(in srgb, var(--ink, #0b0e0d) 3%, transparent);
}

.qm__gong.is-zhifu {
  border-color: var(--gold, #c8a24a);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--gold, #c8a24a) 28%, transparent);
}

.qm__zf {
  position: absolute;
  top: -8px;
  right: 8px;
  padding: 0 6px;
  font-size: 10px;
  line-height: 16px;
  color: #fff;
  background: var(--gold, #c8a24a);
  border-radius: 4px;
}

.qm__row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 6px;
}

.qm__name {
  font-size: 12px;
  color: var(--ink-3, #8a908c);
  letter-spacing: 0.06em;
}

.qm__shen {
  font-size: 12.5px;
  color: var(--ink-2, #5c6561);
}

.qm__row--mid {
  flex: 1;
  align-items: flex-start;
}

.qm__xing {
  font-family: var(--serif, 'Songti SC', serif);
  font-size: 15px;
  color: var(--ink, #0b0e0d);
}

.qm__qin {
  margin-left: 2px;
  font-size: 11px;
  color: var(--ink-3, #8a908c);
}

.qm__gans {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 1px;
  font-family: var(--serif, 'Songti SC', serif);
  font-size: 14px;
}

.qm__gan--sky {
  color: var(--vermilion, #c0453a);
}

.qm__gan--earth {
  color: var(--ink, #0b0e0d);
}

.qm__gan--an {
  font-size: 11px;
  color: var(--ink-3, #8a908c);
}

.qm__men {
  font-size: 13px;
  color: var(--ink, #0b0e0d);
}

.qm__men.is-lucky {
  color: var(--jade, #4e8b79);
  font-weight: 600;
}

.qm__men.is-fierce {
  color: var(--vermilion, #c0453a);
  font-weight: 600;
}

.qm__marks {
  display: flex;
  align-items: baseline;
  gap: 4px;
}

.qm__mark {
  font-size: 11px;
}

.qm__mark--kong {
  color: var(--vermilion, #c0453a);
}

.qm__mark--ma {
  color: var(--gold, #c8a24a);
}

.qm__zhi {
  font-size: 11px;
  color: var(--ink-3, #8a908c);
}

.qm__legend {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 16px;
  margin: 14px 0 0;
  padding: 0;
  list-style: none;
  font-size: 11.5px;
  color: var(--ink-3, #8a908c);
}

.qm__legend-sky { color: var(--vermilion, #c0453a); }
.qm__legend-earth { color: var(--ink, #0b0e0d); }
.qm__legend-an { color: var(--ink-3, #8a908c); }
.qm__legend-tag { color: var(--gold, #c8a24a); }

.qm__mask {
  position: fixed;
  inset: 0;
  z-index: 60;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  background: rgb(11 14 13 / 42%);
}

.qm__detail {
  width: min(460px, 100%);
  max-height: 80vh;
  overflow-y: auto;
  background: var(--surface, #fff);
  border-radius: 14px;
  box-shadow: 0 24px 64px rgb(0 0 0 / 22%);
}

.qm__detail-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16px 20px 12px;
  border-bottom: 1px solid var(--line, #e4e0d6);
}

.qm__detail-title {
  margin: 0;
  font-family: var(--serif, 'Songti SC', serif);
  font-size: 16px;
  letter-spacing: 0.08em;
  color: var(--ink, #0b0e0d);
}

.qm__detail-x {
  padding: 0 4px;
  font-size: 22px;
  line-height: 1;
  color: var(--ink-3, #8a908c);
  background: none;
  border: 0;
  cursor: pointer;
}

.qm__detail-body {
  margin: 0;
  padding: 8px 20px 20px;
}

.qm__drow {
  display: flex;
  gap: 14px;
  padding: 9px 0;
  border-bottom: 1px solid color-mix(in srgb, var(--line, #e4e0d6) 45%, transparent);
}

.qm__drow:last-child {
  border-bottom: 0;
}

.qm__drow dt {
  flex: 0 0 68px;
  font-size: 12px;
  color: var(--ink-3, #8a908c);
}

.qm__drow dd {
  margin: 0;
  font-size: 13.5px;
  line-height: 1.7;
  color: var(--ink, #0b0e0d);
}

.qm__sub {
  font-size: 12px;
  color: var(--ink-3, #8a908c);
}

.qm__pair {
  margin-right: 8px;
  font-family: var(--serif, 'Songti SC', serif);
}

.qm__geju {
  margin-right: 6px;
  padding: 1px 7px;
  font-size: 12px;
  border-radius: 4px;
}

.qm__geju.is-ji {
  color: var(--jade, #4e8b79);
  background: color-mix(in srgb, var(--jade, #4e8b79) 12%, transparent);
}

.qm__geju.is-xiong {
  color: var(--vermilion, #c0453a);
  background: color-mix(in srgb, var(--vermilion, #c0453a) 12%, transparent);
}

.qm__geju.is-ping {
  color: var(--ink-2, #5c6561);
  background: color-mix(in srgb, var(--ink, #0b0e0d) 6%, transparent);
}

.qm__duanyu {
  color: var(--ink-2, #5c6561);
}

@media (width <= 720px) {
  .qm {
    padding: 16px 12px;
  }

  .qm__gong {
    min-height: 96px;
    padding: 8px 8px;
  }

  .qm__xing {
    font-size: 13px;
  }

  .qm__gans {
    font-size: 12.5px;
  }
}
</style>
