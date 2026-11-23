<script setup lang="ts">
import { matchByPillars, type PillarMatch } from '@hlw/domain'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'

/**
 * 四柱反查面板：「只记得八字，不记得生日」时用。
 *
 * <p><b>为什么返回候选列表而不是「算出的生日」</b>：干支是周期性的，日柱六十天一轮、
 * 年柱六十年一轮，单靠干支永远得不到唯一日期。硬给一个答案等于编造；
 * 列出一组候选让用户自己回忆核对，才是这件事能诚实地做到的极限。</p>
 *
 * <p><b>为什么不调后端</b>：这是纯历法反算，没有业务状态也没有历史数据。
 * 前端一次算完省一次往返，也保证离线可用。</p>
 *
 * <p><b>为什么按东八区墙钟算</b>：干支由「当地墙钟」决定，而跨时区需要用户提供时区；
 * 反查的输入里没有时区，只能约定一个默认口径。界面会写明，
 * 应用候选时也会把时区重置为东八区 —— 否则一条东八区算出来的候选
 * 会在国外时区下被再次平移，得到一张对不上的盘。</p>
 */
const emit = defineEmits<{
  apply: [PillarMatch]
}>()

const { t } = useI18n()

const HEAVENLY_STEMS = '甲乙丙丁戊己庚辛壬癸'
const EARTHLY_BRANCHES = '子丑寅卯辰巳午未申酉戌亥'

/**
 * 六十甲子。
 *
 * <p>用下拉而不是自由输入：用户口述的干支可能写成「丙午年」，也可能打错成
 * 六十甲子里不存在的组合（甲丑）。下拉从源头消灭这类错误，
 * 也省掉「输入一半时的校验提示」这一整类交互。</p>
 */
const PILLARS: string[] = (() => {
  const list: string[] = []
  for (let index = 0; index < 60; index += 1) {
    const stem = HEAVENLY_STEMS[index % 10] ?? ''
    const branch = EARTHLY_BRANCHES[index % 12] ?? ''
    list.push(`${stem}${branch}`)
  }
  return list
})()

const LIMIT = 24
/** 回溯年数：再往前历法与今不同，且一百二十年已覆盖几乎所有在世者的出生年 */
const SPAN_YEARS = 120

const yearPillar = ref('')
const monthPillar = ref('')
const dayPillar = ref('')
const hourPillar = ref('')

const searching = ref(false)
const searched = ref(false)
const errorText = ref('')
const matches = ref<PillarMatch[]>([])

const hasCondition = computed(
  () =>
    yearPillar.value !== '' ||
    monthPillar.value !== '' ||
    dayPillar.value !== '' ||
    hourPillar.value !== '',
)

const resultHint = computed(() => {
  if (!searched.value) return ''
  if (matches.value.length === 0) return t('bazi.reverseEmpty')
  return t('bazi.reverseCount', { count: matches.value.length, limit: LIMIT })
})

function pad2(value: number): string {
  return String(value).padStart(2, '0')
}

function dateText(match: PillarMatch): string {
  return `${match.year}-${pad2(match.month)}-${pad2(match.day)}`
}

function hourText(match: PillarMatch): string {
  if (match.hour === null) return t('bazi.reverseHourUnknown')
  return `${pad2(match.hour)}:00`
}

function pillarText(match: PillarMatch): string {
  const { year, month, day, hour } = match.pillars
  return [year.text, month.text, day.text, hour?.text ?? ''].filter((item) => item !== '').join(' ')
}

function reset(): void {
  searched.value = false
  errorText.value = ''
  matches.value = []
}

async function search(): Promise<void> {
  if (searching.value || !hasCondition.value) return
  searching.value = true
  errorText.value = ''
  /*
   * 先让「查找中」这一帧渲染出来再开始算：反查要遍历十多万天，
   * 同步执行会占满主线程，页面在这期间连状态文字都刷不出来，用户以为按钮没反应。
   */
  await new Promise<void>((resolve) => {
    requestAnimationFrame(() => resolve())
  })
  try {
    matches.value = matchByPillars(
      {
        year: yearPillar.value,
        month: monthPillar.value,
        day: dayPillar.value,
        hour: hourPillar.value,
      },
      { limit: LIMIT, from: new Date().getFullYear() - SPAN_YEARS },
    )
    searched.value = true
  } catch (cause) {
    matches.value = []
    searched.value = true
    errorText.value = cause instanceof Error ? cause.message : t('bazi.reverseFailed')
  } finally {
    searching.value = false
  }
}

function apply(match: PillarMatch): void {
  emit('apply', match)
}
</script>

<template>
  <section class="pr">
    <header class="pr__head">
      <h2 class="pr__title">{{ t('bazi.reverseTitle') }}</h2>
      <p class="pr__lead">{{ t('bazi.reverseLead') }}</p>
    </header>

    <div class="pr__fields">
      <label class="pr__field">
        <span>{{ t('bazi.reverseYearPillar') }}</span>
        <select v-model="yearPillar" class="pr__select" @change="reset">
          <option value="">{{ t('bazi.reverseAny') }}</option>
          <option v-for="item in PILLARS" :key="item" :value="item">{{ item }}</option>
        </select>
      </label>
      <label class="pr__field">
        <span>{{ t('bazi.reverseMonthPillar') }}</span>
        <select v-model="monthPillar" class="pr__select" @change="reset">
          <option value="">{{ t('bazi.reverseAny') }}</option>
          <option v-for="item in PILLARS" :key="item" :value="item">{{ item }}</option>
        </select>
      </label>
      <label class="pr__field">
        <span>{{ t('bazi.reverseDayPillar') }}</span>
        <select v-model="dayPillar" class="pr__select" @change="reset">
          <option value="">{{ t('bazi.reverseAny') }}</option>
          <option v-for="item in PILLARS" :key="item" :value="item">{{ item }}</option>
        </select>
      </label>
      <label class="pr__field">
        <span>{{ t('bazi.reverseHourPillar') }}</span>
        <select v-model="hourPillar" class="pr__select" @change="reset">
          <option value="">{{ t('bazi.reverseAny') }}</option>
          <option v-for="item in PILLARS" :key="item" :value="item">{{ item }}</option>
        </select>
      </label>
    </div>

    <div class="pr__actions">
      <button
        class="pr__search"
        type="button"
        :disabled="searching || !hasCondition"
        @click="search"
      >
        {{ searching ? t('bazi.reverseSearching') : t('bazi.reverseSearch') }}
      </button>
      <span class="pr__hint">{{ t('bazi.reverseHint') }}</span>
    </div>

    <p v-if="errorText !== ''" class="pr__error">{{ errorText }}</p>

    <template v-if="searched && errorText === ''">
      <p class="pr__summary">{{ resultHint }}</p>
      <ul v-if="matches.length > 0" class="pr__list">
        <li v-for="match in matches" :key="`${match.year}-${match.month}-${match.day}-${match.hour}`" class="pr__item">
          <div class="pr__item-main">
            <span class="pr__date">{{ dateText(match) }}</span>
            <span class="pr__hour">{{ hourText(match) }}</span>
            <span class="pr__pillars">{{ pillarText(match) }}</span>
          </div>
          <button class="pr__use" type="button" @click="apply(match)">
            {{ t('bazi.reverseUse') }}
          </button>
        </li>
      </ul>
    </template>
  </section>
</template>

<style scoped>
.pr {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 20px 22px;
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 10px;
}

.pr__head {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.pr__title {
  margin: 0;
  font-family: var(--serif, 'Songti SC', 'STSong', 'SimSun', serif);
  font-size: 16px;
  font-weight: 600;
  color: var(--ink, #0b0e0d);
  letter-spacing: 0.04em;
}

.pr__lead {
  max-width: 680px;
  margin: 0;
  font-size: 12.5px;
  line-height: 1.85;
  color: var(--ink-3, #8a908c);
}

.pr__fields {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
  gap: 10px 14px;
}

.pr__field {
  display: flex;
  flex-direction: column;
  gap: 5px;
  font-size: 11.5px;
  color: var(--ink-3, #8a908c);
}

.pr__select {
  height: 34px;
  padding: 0 8px;
  font-family: var(--serif, 'Songti SC', 'STSong', 'SimSun', serif);
  font-size: 14px;
  color: var(--ink, #0b0e0d);
  background: var(--paper, #fbfaf6);
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 8px;
}

.pr__select:focus {
  border-color: var(--gold, #c8a24a);
  outline: none;
}

.pr__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px 14px;
  align-items: center;
}

.pr__search {
  padding: 8px 18px;
  font: inherit;
  font-size: 12.5px;
  color: #fff;
  cursor: pointer;
  background: var(--ink, #0b0e0d);
  border: 1px solid var(--ink, #0b0e0d);
  border-radius: 999px;
}

.pr__search:disabled {
  cursor: not-allowed;
  opacity: 0.45;
}

.pr__hint,
.pr__summary {
  margin: 0;
  font-size: 11.5px;
  color: var(--ink-3, #8a908c);
}

.pr__error {
  margin: 0;
  font-size: 12.5px;
  color: var(--vermilion, #c0453a);
}

.pr__list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 0;
  margin: 0;
  list-style: none;
}

.pr__item {
  display: flex;
  gap: 12px;
  align-items: center;
  justify-content: space-between;
  padding: 8px 12px;
  background: var(--paper, #fbfaf6);
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 8px;
}

.pr__item-main {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 14px;
  align-items: baseline;
}

.pr__date {
  font-family: var(--serif, 'Songti SC', 'STSong', 'SimSun', serif);
  font-size: 14px;
  font-weight: 600;
  color: var(--ink, #0b0e0d);
  letter-spacing: 0.04em;
}

.pr__hour {
  font-size: 12px;
  color: var(--ink-3, #8a908c);
}

.pr__pillars {
  font-family: var(--serif, 'Songti SC', 'STSong', 'SimSun', serif);
  font-size: 13px;
  color: var(--ink-2, #3d423f);
  letter-spacing: 0.1em;
}

.pr__use {
  flex: 0 0 auto;
  padding: 5px 12px;
  font-size: 12px;
  color: var(--ink, #0b0e0d);
  cursor: pointer;
  background: transparent;
  border: 1px solid var(--gold, #c8a24a);
  border-radius: 999px;
}

.pr__use:hover {
  background: var(--gold-06, rgb(200 162 74 / 8%));
}
</style>
