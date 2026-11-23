<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'

import { lunarLeapMonth, lunarMonthDays, lunarToSolar, solarMonthDays, solarToLunar } from '@hlw/domain'

import type { AreaSelection } from '@/location/api'
import {
  SHANGHAI_TZ,
  formatDate,
  formatOffset,
  formatTime,
  listTimeZones,
  timeZoneLabel,
  type MomentConversion,
} from '@/location/timezone'
import AreaPicker from '@/ui/components/area-picker/area-picker.vue'

import { ARCHIVE_TYPE_FATE } from '../../composables/use-archive-save'
import {
  HOUR_OPTIONS,
  MINUTE_OPTIONS,
  type ArchiveMetaState,
  type BaziPanFormState,
} from '../../composables/use-bazi-pan'
import ArchiveMetaDialog from './archive-meta-dialog.vue'

/**
 * 八字排盘表单。
 *
 * <p><b>为什么按「基本信息 / 出生信息 / 地点与校准 / 归档」分区</b>：这四段的失败代价不同。
 * 名字写错无所谓，出生时刻错一分钟月柱就可能换月，地点错了真太阳时会整体平移，
 * 归档信息错了只影响以后能不能找到。分区之后，用户知道哪一段值得停下来核对。</p>
 *
 * <p><b>为什么出生地是选择器而不是文本框</b>：经度是排盘参数，让用户手填经纬度等于把
 * 专业门槛推给用户，而且「和平区」有七八种写法，档案就没法按地点归拢。</p>
 */
const props = defineProps<{
  modelValue: BaziPanFormState
  loading: boolean
  error: string
  /** 出生地墙钟换算后的真实瞬间；农历/时辰不确定时为 null */
  moment?: MomentConversion | null
  /** 「AI 解读」进行中（起盘 + 建会话）：与排盘共用 disabled，避免连点发出两次 cast */
  aiLoading?: boolean
}>()

const emit = defineEmits<{
  submit: []
  now: []
  place: [AreaSelection | null]
  tz: [string]
  tzReset: []
  /** 请求「排盘并解读」：排盘与跳转由页面串起来，表单一层不碰 AI */
  ai: []
}>()

const { t } = useI18n()

const model = computed(() => props.modelValue)

const metaOpen = ref(false)

/**
 * 四柱反查面板的展开状态。
 *
 * <p>反查不是「排盘之后还能做的事」，而是「出生日期填不出来时的另一条输入路径」，
 * 因此它属于出生信息这一栏，由表单自己管展开/收起。</p>
 */
const reverseOpen = ref(false)

/**
 * 年份范围：公历 1–2999。
 *
 * <p>下沿从 1900 放到 1，与农历历表的覆盖范围对齐（公元 1 年正月初一 = 公历 0001-02-12）；
 * 上沿 2999 之后历表没有数据，农历那一侧本来就切不过去。</p>
 *
 * <p><b>为什么不用下拉</b>：3000 个选项既不能搜、也不便滚，而用户绝大多数时候只填
 * 近百年里的年份。改成数字输入 + 上下限夹取，冷门年份直接敲，常用年份也不变慢。</p>
 */
const FIRST_YEAR = 1
const LAST_YEAR = 2999

/**
 * 年份输入框的夹取。
 *
 * <p>夹完必须把值写回 `el.value`：用户敲 99999 时，模型里已经是 2999 了，
 * 但输入框还停在 99999，看起来像「系统接受了这个年份」。</p>
 */
function clampYearInput(event: Event): void {
  const el = event.target as HTMLInputElement
  const parsed = Number.parseInt(el.value, 10)
  const year = Number.isFinite(parsed)
    ? Math.min(LAST_YEAR, Math.max(FIRST_YEAR, parsed))
    : model.value.year
  model.value.year = year
  el.value = String(year)
}

/** 十二时辰名：23:00–00:59 为子时，之后每两小时一辰 */
const ZHI = ['子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥'] as const

function hourLabel(hour: number): string {
  const index = Math.floor(((hour + 1) % 24) / 2)
  return `${ZHI[index]}时 · ${String(hour).padStart(2, '0')}:00`
}

/**
 * 当月天数。
 *
 * <p>农历不再一律按 30 天：大小月由历表决定，只有 29 或 30 两种。
 * 勾了闰月就取闰月的天数 —— 闰月也可能是小月。</p>
 */
const dayCount = computed(() => {
  if (model.value.calendar === 'lunar') {
    // 勾了当年不存在的闰月时 lunarMonthDays 返回 0，退回该月常规天数而不是渲染 0 个日选项
    return lunarMonthDays(model.value.year, model.value.month, model.value.leapMonth) || 30
  }
  // 不能用 new Date(year, month, 0).getDate()：年份 0–99 会落到 1900 年代，
  // 且 1582 年之前是儒略历（逢 4 必闰），闰年判定与格里高利历不同
  return solarMonthDays(model.value.year, model.value.month) || 31
})
const DAYS = computed(() => Array.from({ length: dayCount.value }, (_, index) => index + 1))
const MONTHS = Array.from({ length: 12 }, (_, index) => index + 1)

/** 当年该月确实有闰月才允许勾选（例如 2023 只闰二月，勾「闰月」选三月是无效输入） */
const hasLeapMonth = computed(
  () => model.value.calendar === 'lunar' && lunarLeapMonth(model.value.year) === model.value.month,
)

/**
 * 日号被收窄成 `cap` 的留痕（`null` = 没发生）。
 *
 * <p>只在「换算失败后回落」或「换月后当月变短」时出现。正常换算不会收日号 ——
 * 换出来的日期本身合法。</p>
 */
const clampedDay = ref<number | null>(null)

/**
 * 换算失败时被原样保留的日期（`null` = 换算成功）。
 *
 * <p>失败只有三种情况：日期超出历表范围（公元 1 年正月初一之前、2999 年腊月之后），
 * 落在 1582 年 10 月的历法改革缺口里（那 10 天不存在），或者农历那组数字本身不成立
 * （勾了不存在的闰月、小月填了三十）。这时不能装作换算成功 —— 数字不变，
 * 但必须让用户知道它没跟着变。</p>
 */
const unconvertedDate = ref<string | null>(null)

/** 提示里的日期补零到 4 位年份：公元 1 年要显示成 `0001-02-12`，否则读起来像 1 月 2 日 */
function isoDate(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

// 换了年份或月份后，原来勾着的闰月可能就不存在了，静默清掉比提交一个无效的闰月好
watch(hasLeapMonth, (valid) => {
  if (!valid) model.value.leapMonth = false
})

/*
 * 月份或闰月一变，当月天数就可能减少：从 30 天的二月换到 29 天的小月、
 * 或者取消勾选闰月回到小月。日号必须跟着收，否则界面会停在一个不存在的日期上。
 * 这里收并留痕 —— 用户填的是 30，排出来是 29，四柱会变，不能默默改。
 */
watch(dayCount, (cap) => {
  if (model.value.day > cap) {
    model.value.day = cap
    clampedDay.value = cap
    return
  }
  clampedDay.value = null
})

/**
 * 切换历法 —— 真换算，不是换一种读法。
 *
 * <p>公历 2023-11-12 与农历十一月十二是两个相差 42 天的日子。如果切换只改一个标记、
 * 数字原样不动，用户手一滑就排出另一天的盘，而界面上看不出任何异常。
 * 所以这里把年月日换成同一个真实日子在另一种历法下的写法。</p>
 */
function setCalendar(next: BaziPanFormState['calendar']): void {
  if (model.value.calendar === next) return

  const { year, month, day } = model.value

  if (next === 'lunar') {
    const lunar = solarToLunar({ year, month, day })
    if (lunar === null) {
      unconvertedDate.value = isoDate(year, month, day)
      model.value.calendar = 'lunar'
      return
    }
    model.value.year = lunar.year
    model.value.month = lunar.month
    model.value.day = lunar.day
    model.value.leapMonth = lunar.leap
    model.value.calendar = 'lunar'
    unconvertedDate.value = null
    clampedDay.value = null
    return
  }

  const solar = lunarToSolar({ year, month, day, leap: model.value.leapMonth })
  // 农历 2999 年腊月换出来会落到公历 3000 年，超出年份输入框的上界，同样按失败处理
  if (solar === null || solar.year > LAST_YEAR) {
    unconvertedDate.value = isoDate(year, month, day)
    model.value.calendar = 'solar'
    return
  }
  model.value.year = solar.year
  model.value.month = solar.month
  model.value.day = solar.day
  model.value.calendar = 'solar'
  model.value.leapMonth = false
  unconvertedDate.value = null
  clampedDay.value = null
}

/** 弹层只读这三个字段，用派生对象传进去，避免把整个表单状态暴露给它 */
const metaDraft = computed<ArchiveMetaState>(() => ({
  groupName: model.value.groupName,
  tagIds: model.value.tagIds,
  remark: model.value.remark,
}))

function selectPlace(selection: AreaSelection | null): void {
  emit('place', selection)
}

/**
 * 时区候选：浏览器全量清单 + 当前值。
 *
 * <p>必须把当前值并进去 —— 回看一条境外档案时，它的时区可能是浏览器清单里
 * 已废弃的旧名，不在候选里就会显示成空白，用户以为档案坏了。</p>
 */
const tzOptions = computed<string[]>(() => {
  const all = listTimeZones()
  if (all.includes(model.value.tzId)) return all
  return [model.value.tzId, ...all]
})

function onTimeZoneChange(event: Event): void {
  const value = (event.target as HTMLSelectElement).value
  if (value !== '') emit('tz', value)
}

function onDstChange(event: Event): void {
  const value = (event.target as HTMLSelectElement).value
  model.value.dstMode = value === 'on' ? 'on' : value === 'off' ? 'off' : 'auto'
}

/**
 * 换算提示：只在真的跨时区时出现。
 *
 * <p>「当地时间几点 → 北京时间几点」是用户唯一能自查的东西：如果他填的是北京时间，
 * 这里会显示出一个明显不对的结果，比任何说明文字都直接。</p>
 */
const tzHint = computed<string>(() => {
  if (model.value.calendar === 'lunar') return t('bazi.tzLunarHint')
  const moment = props.moment
  if (moment === null || moment === undefined) return ''
  if (model.value.tzId === SHANGHAI_TZ) return ''
  const local = `${formatDate(moment.local)} ${formatTime(moment.local)}`
  const remote = `${formatDate(moment.shanghai)} ${formatTime(moment.shanghai)}`
  const offset = `${formatOffset(moment.offsetMinutes)}${moment.dst ? ` ${t('bazi.dstOnShort')}` : ''}`
  return t('bazi.tzConverted', { local, offset, remote })
})

/** 东八区标准经线：经度差就是相对它算出来的 */
const STANDARD_MERIDIAN = 120

/**
 * 经度的安全值。
 *
 * <p>输入框被清空时 `v-model.number` 会给空串，直接拿去乘 4 会得到 NaN，
 * 界面上就出现「经度差 NaN 分钟」。这里统一退到标准经线。</p>
 */
const safeLongitude = computed<number>(() => {
  const raw = Number(model.value.longitude)
  return Number.isFinite(raw) ? raw : STANDARD_MERIDIAN
})

/**
 * 经度差换算成分钟：每偏东 1° 早 4 分钟。
 *
 * <p><b>只算经度差，不含均时差</b>。均时差要按节气算，引擎自己会做；界面上再算一遍，
 * 只会得到两个对不上的数字。所以文案写的是「经度差」而不是「真太阳时差」。</p>
 */
const solarOffsetMinutes = computed<number>(() =>
  Math.round((safeLongitude.value - STANDARD_MERIDIAN) * 4),
)

/**
 * 经度的来源说明。
 *
 * <p>选地区模式下经度不再是输入框，但用户仍然需要知道「系统用的是多少度」——
 * 少这一行，选完地区就看不到任何经度，会以为真太阳时没生效。</p>
 */
const longitudeText = computed<string>(() => {
  if (model.value.place === null) return t('bazi.longitudeDefault')
  return t('bazi.longitudeDerived', { longitude: safeLongitude.value.toFixed(2) })
})

/**
 * 手动开关真太阳时。
 *
 * <p>标记 `trueSolarTouched` 之后，换出生地不会再自动改写这个开关 ——
 * 与小程序同一套规则：自动逻辑只在用户没表态时兜底。</p>
 */
function toggleTrueSolar(): void {
  model.value.trueSolar = !model.value.trueSolar
  model.value.trueSolarTouched = true
}

/** 开关右侧的状态文案：关就是「按钟表时间」，开就要说清挪了多少 */
const trueSolarText = computed<string>(() => {
  if (!model.value.trueSolar) return t('bazi.trueSolarOff')
  const minutes = solarOffsetMinutes.value
  return t('bazi.trueSolarOffset', {
    minutes: minutes > 0 ? `+${minutes}` : String(minutes),
  })
})

function handleMetaUpdate(next: ArchiveMetaState): void {
  model.value.groupName = next.groupName
  model.value.tagIds = [...next.tagIds]
  model.value.remark = next.remark
}
</script>

<template>
  <form class="bf" @submit.prevent="emit('submit')">
    <section class="bf__block">
      <h2 class="bf__title">{{ t('bazi.basicInfo') }}</h2>
      <div class="bf__grid">
        <label class="bf__field bf__field--6">
          <span class="bf__label">{{ t('bazi.name') }}</span>
          <input
            v-model="model.name"
            class="bf__input"
            type="text"
            maxlength="20"
            :placeholder="t('bazi.namePlaceholder')"
          >
        </label>

        <div class="bf__field bf__field--6">
          <span class="bf__label">{{ t('bazi.gender') }}</span>
          <div class="bf__segment">
            <button
              :class="['bf__seg', { 'is-on': model.gender === 'male' }]"
              type="button"
              @click="model.gender = 'male'"
            >
              {{ t('bazi.male') }}
            </button>
            <button
              :class="['bf__seg', { 'is-on': model.gender === 'female' }]"
              type="button"
              @click="model.gender = 'female'"
            >
              {{ t('bazi.female') }}
            </button>
          </div>
        </div>
      </div>
    </section>

    <section class="bf__block">
      <div class="bf__head-row">
        <h2 class="bf__title">{{ t('bazi.birthInfo') }}</h2>
        <div class="bf__head-actions">
          <!--
            反查只在这一栏有意义：它产出的还是一组出生日期。
            放在表单和结果之间时，既不像表单的一部分，也不像结果的一部分。
          -->
          <button
            v-if="$slots.reverse"
            class="bf__text-btn"
            type="button"
            :aria-expanded="reverseOpen"
            @click="reverseOpen = !reverseOpen"
          >
            {{ reverseOpen ? t('bazi.reverseCollapse') : t('bazi.reverseOpen') }}
          </button>
          <button class="bf__text-btn" type="button" @click="emit('now')">{{ t('bazi.useNow') }}</button>
        </div>
      </div>
      <!-- v-show 而不是 v-if：收起再展开时，已选的干支与已出的候选不该被清掉 -->
      <div v-show="reverseOpen" class="bf__reverse">
        <slot name="reverse" />
      </div>
      <div class="bf__grid">
        <!--
          历法紧贴日期：它是这组日期下拉的渲染参数 —— 决定选项上限（31 天还是 30 天）、
          月份含义（正月还是 January）与要不要闰月勾选。放到「基本信息」里，
          等于让用户改完一件事再下来看结果。
        -->
        <div class="bf__field bf__field--12">
          <span class="bf__label">{{ t('bazi.birthDate') }}</span>
          <div class="bf__inline">
            <div class="bf__segment">
              <button
                :class="['bf__seg', { 'is-on': model.calendar === 'solar' }]"
                type="button"
                @click="setCalendar('solar')"
              >
                {{ t('bazi.solar') }}
              </button>
              <button
                :class="['bf__seg', { 'is-on': model.calendar === 'lunar' }]"
                type="button"
                @click="setCalendar('lunar')"
              >
                {{ t('bazi.lunar') }}
              </button>
            </div>

            <span class="bf__divider" aria-hidden="true" />

            <!--
              年份是数字输入而不是下拉：范围 1–2999 放不进原生 select，
              而改成可搜索的下拉就得自己实现键盘与滚动，收益不成正比。
              min/max 只约束上下按钮，手敲越界由 blur 时的夹取兜住。
            -->
            <input
              :value="model.year"
              class="bf__input bf__select--year"
              type="number"
              inputmode="numeric"
              :min="FIRST_YEAR"
              :max="LAST_YEAR"
              step="1"
              :aria-label="t('bazi.birthDate')"
              @change="clampYearInput"
            >
            <span class="bf__unit">{{ t('bazi.yearUnit') }}</span>

            <select v-model.number="model.month" class="bf__select" :aria-label="t('bazi.birthDate')">
              <option v-for="month in MONTHS" :key="month" :value="month">{{ month }}</option>
            </select>
            <span class="bf__unit">{{ t('bazi.monthUnit') }}</span>

            <select v-model.number="model.day" class="bf__select" :aria-label="t('bazi.birthDate')">
              <option v-for="day in DAYS" :key="day" :value="day">{{ day }}</option>
            </select>
            <span class="bf__unit">{{ t('bazi.dayUnit') }}</span>

            <!--
              当年该月没有闰月时置灰：勾上它等于提交一个不存在的日期，
              引擎要么报错要么自己猜，不如在这里就明确「这个月没有闰月」。
            -->
            <label
              v-if="model.calendar === 'lunar'"
              class="bf__check"
              :class="{ 'is-off': !hasLeapMonth }"
              :title="hasLeapMonth ? undefined : t('bazi.leapMonthNone')"
            >
              <input v-model="model.leapMonth" type="checkbox" :disabled="!hasLeapMonth">
              {{ t('bazi.leapMonth') }}
            </label>
          </div>
          <p v-if="clampedDay !== null" class="bf__note">
            {{ t('bazi.calendarClamped', { day: clampedDay }) }}
          </p>
          <p v-if="unconvertedDate !== null" class="bf__note">
            {{ t('bazi.calendarUnconverted', { date: unconvertedDate }) }}
          </p>
        </div>

        <!--
          时辰占整行（原先 --6，右半留白）。
          不再与日期并排：日期那一行已有历法分段 + 年/月/日三个控件（农历态还要闰月勾选），
          挤成 8 列后两侧都会折行，比留白更乱。整行 + 右侧说明既填满空间，
          也顺便交代了「留空 = 只排三柱」这个不那么显然的规则。
        -->
        <div class="bf__field bf__field--12">
          <span class="bf__label">{{ t('bazi.birthHour') }}</span>
          <div class="bf__inline">
            <select
              :value="model.hour"
              class="bf__select bf__select--hour"
              :aria-label="t('bazi.birthHour')"
              @change="model.hour = ($event.target as HTMLSelectElement).value === '' ? null : Number(($event.target as HTMLSelectElement).value)"
            >
              <option value="">{{ t('bazi.hourUnknown') }}</option>
              <option v-for="hour in HOUR_OPTIONS" :key="hour" :value="hour">{{ hourLabel(hour) }}</option>
            </select>

            <template v-if="model.hour !== null">
              <select v-model.number="model.minute" class="bf__select bf__select--minute" :aria-label="t('bazi.minutes')">
                <option v-for="minute in MINUTE_OPTIONS" :key="minute" :value="minute">
                  {{ String(minute).padStart(2, '0') }}
                </option>
              </select>
              <span class="bf__unit">{{ t('bazi.minuteUnit') }}</span>
            </template>
            <!-- 常驻说明而非条件提示：它同时承担「填满右半行」与「解释留空含义」两个作用 -->
            <span class="bf__inline-hint">{{ t('bazi.hourUnknownHint') }}</span>
          </div>
        </div>

        <!-- 晚子时不常出现，只在 23 点这一小时才占用版面 -->
        <div v-if="model.hour === 23" class="bf__field bf__field--12">
          <span class="bf__label">{{ t('bazi.lateZi') }}</span>
          <div class="bf__inline">
            <div class="bf__segment">
              <button
                :class="['bf__seg', { 'is-on': model.sect === 1 }]"
                type="button"
                @click="model.sect = 1"
              >
                {{ t('bazi.lateZiNext') }}
              </button>
              <button
                :class="['bf__seg', { 'is-on': model.sect === 2 }]"
                type="button"
                @click="model.sect = 2"
              >
                {{ t('bazi.lateZiSame') }}
              </button>
            </div>
          </div>
          <p class="bf__note">{{ t('bazi.lateZiHint') }}</p>
        </div>
      </div>
    </section>

    <section class="bf__block">
      <div class="bf__head-row">
        <h2 class="bf__title">{{ t('bazi.placeBlock') }}</h2>
        <div class="bf__segment bf__segment--sm">
          <button
            :class="['bf__seg', { 'is-on': model.placeMode === 'area' }]"
            type="button"
            @click="model.placeMode = 'area'"
          >
            {{ t('bazi.placeModeArea') }}
          </button>
          <button
            :class="['bf__seg', { 'is-on': model.placeMode === 'longitude' }]"
            type="button"
            @click="model.placeMode = 'longitude'"
          >
            {{ t('bazi.placeModeLongitude') }}
          </button>
        </div>
      </div>
      <div class="bf__grid">
        <!--
          选区与手填经度是互斥的两种录入方式，不能同时出现。
          同时摆着会让人以为「选了地区之后经度还得再填一遍」，
          更糟的是改掉经度后地区名还在，界面上的地点和实际算法用的经度就对不上了。
        -->
        <div v-if="model.placeMode === 'area'" class="bf__field bf__field--6">
          <span class="bf__label">{{ t('bazi.place') }}</span>
          <AreaPicker :model-value="model.place" @update:model-value="selectPlace" />
          <p class="bf__note bf__note--tight">{{ longitudeText }}</p>
        </div>

        <label v-else class="bf__field bf__field--6">
          <span class="bf__label">{{ t('bazi.longitude') }}</span>
          <input
            v-model.number="model.longitude"
            class="bf__input"
            type="number"
            step="0.01"
            min="-180"
            max="180"
          >
        </label>

        <div class="bf__field bf__field--3">
          <span class="bf__label">{{ t('bazi.timeZone') }}</span>
          <div class="bf__tz">
            <select class="bf__select" :value="model.tzId" @change="onTimeZoneChange">
              <option v-for="tz in tzOptions" :key="tz" :value="tz">{{ timeZoneLabel(tz) }}</option>
            </select>
            <button
              v-if="model.tzTouched"
              class="bf__text-btn"
              type="button"
              :title="t('bazi.tzAutoHint')"
              @click="emit('tzReset')"
            >
              {{ t('bazi.tzAuto') }}
            </button>
          </div>
        </div>

        <label class="bf__field bf__field--3">
          <span class="bf__label">{{ t('bazi.dst') }}</span>
          <select class="bf__select" :value="model.dstMode" @change="onDstChange">
            <option value="auto">{{ t('bazi.dstAuto') }}</option>
            <option value="on">{{ t('bazi.dstOn') }}</option>
            <option value="off">{{ t('bazi.dstOff') }}</option>
          </select>
        </label>

        <!--
          真太阳时是开关，不是「打开一个面板」：它只有一个布尔结果，
          用按钮伪装成开关时，用户要点一下才知道按下去是开还是关。
          右侧同时给出「挪了多少分钟」，让这个开关的效果可被自查。
        -->
        <div class="bf__field bf__field--12">
          <div class="bf__switch-row">
            <span class="bf__label">{{ t('bazi.trueSolar') }}</span>
            <span :class="['bf__switch-state', { 'is-on': model.trueSolar }]">{{ trueSolarText }}</span>
            <button
              :class="['bf__switch', { 'is-on': model.trueSolar }]"
              type="button"
              role="switch"
              :aria-checked="model.trueSolar"
              :aria-label="t('bazi.trueSolar')"
              @click="toggleTrueSolar"
            >
              <span class="bf__switch-knob" />
            </button>
          </div>
          <p class="bf__note bf__note--tight">{{ t('bazi.trueSolarHint') }}</p>
        </div>
      </div>
      <p class="bf__note">{{ t('bazi.placeHint') }}</p>
      <p v-if="tzHint !== ''" class="bf__note bf__note--accent">{{ tzHint }}</p>
    </section>

    <section class="bf__block">
      <h2 class="bf__title">{{ t('bazi.archiveInfo') }}</h2>
      <div class="bf__meta">
        <button class="bf__meta-btn" type="button" @click="metaOpen = true">
          <span class="bf__meta-key">{{ t('bazi.group') }}</span>
          <span class="bf__meta-value">{{ model.groupName === '' ? t('bazi.groupNone') : model.groupName }}</span>
        </button>
        <button class="bf__meta-btn" type="button" @click="metaOpen = true">
          <span class="bf__meta-key">{{ t('bazi.tags') }}</span>
          <span class="bf__meta-value">{{ model.tagIds.length === 0 ? t('bazi.tagNone') : model.tagIds.length }}</span>
        </button>
        <button class="bf__meta-btn" type="button" @click="metaOpen = true">
          <span class="bf__meta-key">{{ t('bazi.remark') }}</span>
          <span class="bf__meta-value">{{ model.remark === '' ? t('bazi.remarkNone') : t('bazi.remarkFilled') }}</span>
        </button>
      </div>
      <p class="bf__note">{{ t('bazi.archiveHint') }}</p>
    </section>

    <footer class="bf__actions">
      <p v-if="error !== ''" class="bf__error">{{ error }}</p>
      <p v-else class="bf__foot-note">{{ t('bazi.formHint') }}</p>
      <!--
        AI 解读与排盘并排：它不是「另一个功能」，而是「排盘 + 解读」的另一种收尾方式。
        因此排在主按钮左侧、走描边弱化，默认动作仍是排盘。
      -->
      <button
        class="bf__ai"
        type="button"
        :disabled="loading || aiLoading === true"
        @click="emit('ai')"
      >
        {{ aiLoading === true ? t('bazi.aiOpening') : t('bazi.aiRead') }}
      </button>
      <button class="bf__submit" type="submit" :disabled="loading">
        {{ loading ? t('bazi.casting') : t('bazi.submit') }}
      </button>
    </footer>

    <ArchiveMetaDialog
      :open="metaOpen"
      :model-value="metaDraft"
      :divination-type="ARCHIVE_TYPE_FATE"
      @update:model-value="handleMetaUpdate"
      @close="metaOpen = false"
    />
  </form>
</template>

<style scoped>
.bf {
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: #fff;
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 12px;
}

.bf__block {
  padding: 20px 24px;
  border-bottom: 1px solid var(--line, #e4e0d6);
}

.bf__head-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 14px;
}

.bf__head-row .bf__title {
  margin-bottom: 0;
}

/* 标题行右侧的次级入口：反查与「用此刻」同级，都不会跳走 */
.bf__head-actions {
  display: flex;
  gap: 18px;
  align-items: center;
}

.bf__reverse {
  margin-bottom: 18px;
}

.bf__title {
  display: flex;
  gap: 8px;
  align-items: center;
  margin: 0 0 14px;
  font-size: 11.5px;
  font-weight: 600;
  color: var(--ink-3, #8a908c);
  letter-spacing: 0.14em;
}

.bf__title::before {
  width: 12px;
  height: 1px;
  content: '';
  background: var(--gold, #c8a24a);
}

.bf__grid {
  display: grid;
  grid-template-columns: repeat(12, minmax(0, 1fr));
  gap: 16px 20px;
}

.bf__field {
  display: flex;
  flex-direction: column;
  gap: 7px;
  min-width: 0;
}

.bf__field--3 {
  grid-column: span 3;
}

.bf__field--4 {
  grid-column: span 4;
}

.bf__field--5 {
  grid-column: span 5;
}

.bf__field--6 {
  grid-column: span 6;
}

.bf__field--12 {
  grid-column: span 12;
}

.bf__label {
  font-size: 12px;
  color: var(--ink-2, #3d423f);
}

.bf__input,
.bf__select {
  height: 38px;
  padding: 0 10px;
  font-family: inherit;
  font-size: 14px;
  color: var(--ink, #0b0e0d);
  background: var(--paper, #fbfaf6);
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 8px;
}

.bf__input:focus,
.bf__select:focus {
  border-color: var(--gold, #c8a24a);
  outline: none;
}

.bf__inline {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
}

/* 年份是数字输入框：4 位数 + 上下箭头，88px 会被挤掉箭头 */
.bf__select--year {
  width: 96px;
  text-align: center;
}

.bf__select--hour {
  width: 138px;
}

.bf__select--minute {
  width: 68px;
}

.bf__unit {
  font-size: 12px;
  color: var(--ink-3, #8a908c);
}

/* 行内右侧说明：margin-left:auto 把它推到行尾，窄屏折行后仍靠右，不会与控件粘在一起 */
.bf__inline-hint {
  margin-left: auto;
  font-size: 11.5px;
  line-height: 1.6;
  color: var(--ink-3, #8a908c);
  text-align: right;
}

/* 与下拉之间的竖线：没有它，历法切换会和「年」粘成一个控件 */
.bf__divider {
  width: 1px;
  height: 20px;
  background: var(--line, #e4e0d6);
}

.bf__check {
  display: inline-flex;
  gap: 5px;
  align-items: center;
  margin-left: 6px;
  font-size: 12.5px;
  color: var(--ink-2, #3d423f);
  cursor: pointer;
}

/* 该年该月没有闰月：勾选框置灰，鼠标形状也换掉，别让人以为点了会有反应 */
.bf__check.is-off {
  color: var(--ink-4, #9aa09c);
  cursor: not-allowed;
}

.bf__check.is-off input {
  cursor: not-allowed;
}

.bf__text-btn {
  padding: 0;
  font-size: 12.5px;
  color: var(--gold, #c8a24a);
  cursor: pointer;
  background: transparent;
  border: 0;
  text-decoration: underline;
  text-underline-offset: 3px;
}

.bf__segment {
  display: inline-flex;
  align-self: flex-start;
  gap: 4px;
  padding: 3px;
  background: var(--paper, #fbfaf6);
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 999px;
}

.bf__seg {
  min-width: 56px;
  height: 30px;
  padding: 0 14px;
  font-size: 13px;
  color: var(--ink-2, #3d423f);
  cursor: pointer;
  background: transparent;
  border: 0;
  border-radius: 999px;
  transition: all 0.16s ease;
}

.bf__seg.is-on {
  font-weight: 600;
  color: #fff;
  background: var(--vermilion, #c0453a);
}

/*
 * 小号分段：只出现在区块标题行右侧（出生地 / 经度模式切换）。
 * 那一行没有下拉要对齐，可以收紧一档；此前这个类名写了但没有样式，等于没生效。
 */
.bf__segment--sm {
  padding: 2px;
}

.bf__segment--sm .bf__seg {
  min-width: 46px;
  height: 26px;
  padding: 0 10px;
  font-size: 12px;
}

/*
 * 开关一行：标签在左、状态在中间、开关推到最右。
 * 整行高度与下拉对齐（38px），这样它落在栅格里不会把上面的行顶歪。
 */
.bf__switch-row {
  display: flex;
  gap: 12px;
  align-items: center;
  min-height: 38px;
}

.bf__switch-state {
  font-size: 12.5px;
  color: var(--ink-3, #8a908c);
}

.bf__switch-state.is-on {
  color: var(--gold, #c8a24a);
}

/*
 * 轨道 40×22、圆钮 18：命中区域够大，且与分段控件的圆角语言一致。
 * 用 button + role="switch" 而不是 checkbox：保留键盘 Tab + 空格的默认行为。
 */
.bf__switch {
  position: relative;
  flex-shrink: 0;
  width: 40px;
  height: 22px;
  margin-left: auto;
  padding: 0;
  cursor: pointer;
  background: var(--line, #e4e0d6);
  border: 0;
  border-radius: 999px;
  transition: background-color 0.18s ease;
}

.bf__switch.is-on {
  background: var(--gold, #c8a24a);
}

.bf__switch:focus-visible {
  outline: 2px solid var(--gold, #c8a24a);
  outline-offset: 2px;
}

.bf__switch-knob {
  position: absolute;
  top: 2px;
  left: 2px;
  width: 18px;
  height: 18px;
  background: #fff;
  border-radius: 50%;
  box-shadow: 0 1px 2px rgb(0 0 0 / 18%);
  transition: transform 0.18s ease;
}

.bf__switch.is-on .bf__switch-knob {
  transform: translateX(18px);
}

.bf__note {
  margin: 10px 0 0;
  font-size: 11.5px;
  line-height: 1.75;
  color: var(--ink-3, #8a908c);
}

/* 换算结果要能让用户一眼看到「时间被挪了多少」，所以单独给一点强调色 */
.bf__note--accent {
  color: #7a5c12;
}

/* 紧跟控件的小字说明：默认 10px 的间距在控件内部会显得断开 */
.bf__note--tight {
  margin-top: 4px;
}

.bf__tz {
  display: flex;
  gap: 8px;
  align-items: center;
}

.bf__tz .bf__select {
  flex: 1;
  min-width: 0;
}

.bf__tz .bf__text-btn {
  flex-shrink: 0;
  font-size: 11.5px;
}

.bf__meta {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}

.bf__meta-btn {
  display: inline-flex;
  gap: 8px;
  align-items: center;
  height: 34px;
  padding: 0 14px;
  font-size: 12.5px;
  cursor: pointer;
  background: transparent;
  border: 1px solid var(--line, #e4e0d6);
  border-radius: 999px;
  transition: border-color 0.16s ease;
}

.bf__meta-btn:hover {
  border-color: var(--gold, #c8a24a);
}

.bf__meta-key {
  color: var(--ink-3, #8a908c);
}

.bf__meta-value {
  color: var(--ink, #0b0e0d);
}

.bf__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  align-items: center;
  justify-content: flex-end;
  padding: 18px 24px;
}

.bf__error {
  margin: 0 auto 0 0;
  font-size: 12.5px;
  color: var(--vermilion, #c0453a);
}

.bf__foot-note {
  max-width: 560px;
  margin: 0 auto 0 0;
  font-size: 11.5px;
  line-height: 1.75;
  color: var(--ink-3, #8a908c);
}

.bf__submit {
  height: 38px;
  padding: 0 28px;
  font-size: 13px;
  font-weight: 600;
  color: #fff;
  letter-spacing: 0.1em;
  cursor: pointer;
  background: var(--ink, #0b0e0d);
  border: 1px solid var(--ink, #0b0e0d);
  border-radius: 999px;
}

.bf__submit:disabled {
  cursor: not-allowed;
  opacity: 0.5;
}

/* 副按钮：描边而非填充，与实心的「排盘」形成主次，避免两个同等重量的动作并排 */
.bf__ai {
  height: 38px;
  padding: 0 22px;
  font-family: inherit;
  font-size: 13px;
  color: var(--ink, #0b0e0d);
  letter-spacing: 0.06em;
  cursor: pointer;
  background: transparent;
  border: 1px solid var(--ink, #0b0e0d);
  border-radius: 999px;
}

.bf__ai:disabled {
  cursor: not-allowed;
  opacity: 0.45;
}

@media (width <= 960px) {
  .bf__field--3,
  .bf__field--4,
  .bf__field--5,
  .bf__field--6 {
    grid-column: span 12;
  }
}
</style>
