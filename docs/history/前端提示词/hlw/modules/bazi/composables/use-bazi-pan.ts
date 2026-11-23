import { computed, reactive, ref, watch } from 'vue'

import { lunarMonthDays, solarMonthDays } from '@hlw/domain'

import type { AreaSelection } from '@/location/api'
import {
  SHANGHAI_TZ,
  convertMoment,
  formatDate,
  formatTime,
  nearestTimeZone,
  type MomentConversion,
  type WallClock,
} from '@/location/timezone'

import {
  castBazi,
  type BaziPanChart,
  type PanCalendar,
  type PanCastResponse,
  type PanGender,
} from '../api/pan'

/** 时辰下拉：一天二十四个整点，与小程序一致 */
export const HOUR_OPTIONS = Array.from({ length: 24 }, (_, index) => index)

/** 分钟下拉：0–59。交节恰落在某分钟内时，分钟决定月柱归哪个月 */
export const MINUTE_OPTIONS = Array.from({ length: 60 }, (_, index) => index)

/** 东八区标准经度：不填出生地时按它算，真太阳时修正只剩均时差 */
export const DEFAULT_LONGITUDE = 120

/**
 * 晚子时口径。
 *
 * `1` = 23:00 之后算次日（传统子平，引擎默认），`2` = 仍算当日。
 * 只影响 23:00–23:59 这一小时，其余时刻两种口径结果完全相同 ——
 * 但切换会连带改变时干（五鼠遁由日干推），所以不能只当作显示开关。
 */
export type PanSect = 1 | 2

/** 出生地录入方式：选地区（自动带经度与时区）/ 只知道经度 */
export type PlaceMode = 'area' | 'longitude'

/** 夏令时：自动按浏览器时区库判定，或由用户强制开/关 */
export type DstMode = 'auto' | 'on' | 'off'

/**
 * 档案附加信息：分组、标签、备注。
 *
 * <p><b>为什么和排盘条件分开放</b>：这三项不参与计算，只决定「存进去以后怎么找」。
 * 混在表单里会让人误以为改了分组要重新排盘 —— 它们只在保存时随档案一起提交。</p>
 *
 * <p><b>为什么标签用 id 数组</b>：后端保存时对 `tagIds` 是<b>全量替换</b>语义
 * （`null` 不动、`[]` 清空），传名称没法处理重名。</p>
 */
export interface ArchiveMetaState {
  /** 分组名：后端按名字解析并自动建组，空串等于「未分组」 */
  groupName: string
  tagIds: string[]
  /** 命盘情况备注，最长 500 字（与小程序一致） */
  remark: string
}

/**
 * 随盘面一起存进档案的「表单快照」。
 *
 * <p>盘面里的 `inputs` 只有历法、性别、节令这些引擎回报的字段，没有出生地名称、
 * 经度和分组标签 —— 回看时想把表单填回去就会缺一块。这些信息只对 PC 本次保存有意义，
 * 因此不加进引擎的 `inputs`（那是两端共用契约），而是附在 `outputData` 里由 PC 自己读。</p>
 */
export interface SavedBaziForm extends ArchiveMetaState {
  place?: AreaSelection | null
  placeMode?: PlaceMode
  /** 出生地时区；缺省视为东八区 */
  tzId?: string
  /** 换算后的实际夏令时状态 */
  dst?: boolean
}

export interface BaziPanFormState extends ArchiveMetaState {
  name: string
  gender: PanGender
  calendar: PanCalendar
  year: number
  month: number
  day: number
  /** 仅农历有意义：该月是否闰月 */
  leapMonth: boolean
  /** null = 时辰不确定，引擎按三柱排 */
  hour: number | null
  minute: number
  sect: PanSect
  placeMode: PlaceMode
  /** 选中的出生地；null = 未选，此时经度用默认值或手填值 */
  place: AreaSelection | null
  longitude: number
  trueSolar: boolean
  /** 用户手改过真太阳时：之后换出生地不再自动改写，避免把人的选择冲掉 */
  trueSolarTouched: boolean
  /** 出生地时区（IANA）。东八区时无需换算，等价于旧的「直接传墙钟」 */
  tzId: string
  /** 用户手改过时区：之后换出生地不再自动覆盖，避免把人手动选的值悄悄冲掉 */
  tzTouched: boolean
  dstMode: DstMode
}

function today(): WallClock {
  const now = new Date()
  return {
    year: now.getFullYear(),
    month: now.getMonth() + 1,
    day: now.getDate(),
    hour: now.getHours(),
    minute: now.getMinutes(),
  }
}

function pad2(value: number): string {
  return String(value).padStart(2, '0')
}

/**
 * 把档案里存的盘面还原成界面可直接渲染的结果。
 *
 * <p><b>为什么不拿档案重新排一次盘</b>：引擎会升级，节气表、神煞、起运算法都可能变。
 * 档案的意义正是「当时算出来的那张盘」，重排会得到一张略有不同却同样权威的盘，
 * 让用户无法判断哪张才是自己当初存下的。因此档案只做反序列化，不做计算。</p>
 *
 * <p>返回错误话术而不是抛异常：调用方是页面初始化，抛出会中断整个页面的挂载。</p>
 */
export function parseArchivedChart(
  raw: string,
): { chart: BaziPanChart; savedForm?: SavedBaziForm } | { error: string } {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return { error: '档案里的盘面不是合法的 JSON，无法回看' }
  }
  if (parsed === null || typeof parsed !== 'object') {
    return { error: '档案里没有盘面数据' }
  }

  // PC 保存的格式就是 BaziPanChart 本体（chart + detail + inputs），额外带 savedAt / savedForm
  const candidate = parsed as Partial<BaziPanChart> & {
    savedAt?: number
    savedForm?: SavedBaziForm
  }
  if (candidate.chart === undefined || candidate.detail === undefined) {
    return {
      error: '这条档案由小程序保存，盘面结构与 PC 不同，请在小程序端回看',
    }
  }
  if (candidate.inputs === undefined) {
    return { error: '档案缺少排盘输入信息，无法回看' }
  }

  return { chart: candidate as BaziPanChart, ...(candidate.savedForm === undefined ? {} : { savedForm: candidate.savedForm }) }
}

/**
 * 排盘页的状态与请求。
 *
 * <p><b>时区为什么在前端换算</b>：引擎的 `place` 只接受经度与真太阳时开关，
 * 时刻一律按东八区墙钟解释（它内部用「无时区的年月日时」构造瞬间）。这不是缺陷 ——
 * 排盘的输入本来就该是「某个瞬间在东八区墙上显示成几点」，时区属于「把用户说的那一刻
 * 定位成哪个瞬间」。所以换算放在前端：出生地墙钟 → UTC → 东八区墙钟，再交给引擎。
 * 这样引擎一行不用改，跨时区与夏令时都能算对。</p>
 *
 * <p><b>农历为什么不做换算</b>：农历换公历要一张朔望月表，前端没有也不该有第二份。
 * 农历输入按「东八区墙钟」理解，跨时区出生请切公历录入（界面有提示）。</p>
 */
export function useBaziPan() {
  const now = today()

  const form = reactive<BaziPanFormState>({
    name: '',
    gender: 'male',
    calendar: 'solar',
    year: now.year,
    month: now.month,
    day: now.day,
    leapMonth: false,
    hour: now.hour,
    minute: now.minute,
    // 与引擎的 DEFAULT_SECT 保持一致：不切换时结果必须与改造前逐字相同
    sect: 1,
    placeMode: 'area',
    place: null,
    longitude: DEFAULT_LONGITUDE,
    // 与小程序的初始口径一致：填了出生地才「自动开启」，
    // 没填地点时开真太阳时等于用东经 120° 平白平移一段时间
    trueSolar: false,
    trueSolarTouched: false,
    tzId: SHANGHAI_TZ,
    tzTouched: false,
    dstMode: 'auto',
    groupName: '',
    tagIds: [],
    remark: '',
  })

  const result = ref<PanCastResponse<BaziPanChart> | null>(null)
  const loading = ref(false)
  const error = ref('')
  /** 当前展示的是哪条档案（回看模式）；重新排盘后清空 */
  const restoredFrom = ref<string | null>(null)

  /** 公历当月天数；农历按历表取大小月（29 或 30），勾了闰月就取闰月的天数 */
  const dayInMonth = computed(() => {
    if (form.calendar === 'lunar') {
      return lunarMonthDays(form.year, form.month, form.leapMonth) || 30
    }
    // 不用 new Date(year, month, 0).getDate()：0–99 年会落到 1900 年代，
    // 1582 年之前还要按儒略历判闰年（逢 4 必闰）
    return solarMonthDays(form.year, form.month) || 31
  })

  const dateText = computed(
    () => `${form.year}-${pad2(form.month)}-${pad2(form.day)}`,
  )

  function clampDay(): void {
    const max = dayInMonth.value
    if (form.day > max) form.day = max
    if (form.day < 1) form.day = 1
  }

  /*
   * 年/月/历法一变，当月天数就可能变少（3 月 31 日选回 2 月）。
   * 不在这里夹一次，界面会停在一个不存在的日期上，直到用户重新选日才发现。
   */
  watch(() => [form.calendar, form.year, form.month], clampDay)

  /** 夏令时覆盖值：自动判定时传 null，让换算函数按浏览器时区库决定 */
  const dstOverride = computed<boolean | null>(() => {
    if (form.dstMode === 'auto') return null
    return form.dstMode === 'on'
  })

  /**
   * 当前表单对应的真实瞬间。
   *
   * <p>农历与「时辰不确定」两种情况返回 `null`，把填的日期时间原样交给引擎。</p>
   *
   * <p>农历这里<b>刻意</b>不在前端换算：界面上切换历法时的换算（`@hlw/domain` 的历表）
   * 只负责「让用户看到同一在另一种历法下的写法」，一旦拿它来改写提交给引擎的公历日期，
   * 前端历表与引擎朔望表就要对每一天都完全一致 —— 两套历法数据在 1917、1954、2033
   * 这类定朔时刻贴边的年份本来就有分歧。让引擎按 `calendar` 标记自己换算，
   * 排盘结果只受一方的历表影响，不会出现「界面显示的日子」与「实际排盘的日子」不一致。</p>
   */
  const castMoment = computed<MomentConversion | null>(() => {
    if (form.calendar !== 'solar') return null
    if (form.hour === null) return null
    return convertMoment(
      { year: form.year, month: form.month, day: form.day, hour: form.hour, minute: form.minute },
      form.tzId,
      dstOverride.value,
    )
  })

  /** 实际提交给引擎的日期与时刻（东八区墙钟） */
  const castDateTime = computed<{ date: string; time: string | null }>(() => {
    const moment = castMoment.value
    if (moment === null) {
      return {
        date: dateText.value,
        time: form.hour === null ? null : `${pad2(form.hour)}:${pad2(form.minute)}`,
      }
    }
    return { date: formatDate(moment.shanghai), time: formatTime(moment.shanghai) }
  })

  /** 出生地时区是否需要换算（东八区与不填地点都无需换算，界面不必解释） */
  const needsTzConversion = computed(() => form.tzId !== SHANGHAI_TZ)

  function useNow(): void {
    const current = today()
    form.calendar = 'solar'
    form.leapMonth = false
    form.year = current.year
    form.month = current.month
    form.day = current.day
    form.hour = current.hour
    form.minute = current.minute
  }

  /**
   * 选择出生地：地点本身没有经度时（少数只到地级市的节点）保留用户已填的经度，
   * 不要把 120 悄悄写回去 —— 那会让「选了地点反而更不准」。
   */
  function setPlace(place: AreaSelection | null): void {
    form.place = place
    form.placeMode = 'area'
    if (place === null) return
    if (typeof place.longitude === 'number') {
      form.longitude = Number(place.longitude.toFixed(2))
      /*
       * 自动开启真太阳时，但只在用户没表过态时。
       *
       * 与小程序 syncTrueSolar 同一套规则：自动逻辑负责兜底，不负责覆盖。
       * 否则用户特意关掉换算、随后换个出生地，开关又被悄悄打开 —— 排盘结果
       * 变了，而用户只改了一个看似无关的字段。
       */
      if (!form.trueSolarTouched) form.trueSolar = true
    }
    // 时区按国家候选 + 经度挑一个；用户手改过就不再覆盖
    const candidates = place.countryTzIds ?? []
    if (!form.tzTouched && candidates.length > 0) {
      form.tzId = nearestTimeZone(candidates, place.longitude)
    }
  }

  /** 手动指定时区：记住「用户说了算」，换地点也不再自动覆盖 */
  function setTimeZone(tzId: string): void {
    form.tzId = tzId
    form.tzTouched = true
  }

  /** 放弃手动时区，回到「按出生地自动判定」 */
  function resetTimeZone(): void {
    form.tzTouched = false
    const candidates = form.place?.countryTzIds ?? []
    if (candidates.length > 0) {
      form.tzId = nearestTimeZone(candidates, form.longitude)
      return
    }
    form.tzId = SHANGHAI_TZ
  }

  async function submit(): Promise<void> {
    if (loading.value) return
    error.value = ''
    loading.value = true
    // 重新排盘就不是在看档案了，先摘掉回看标记，避免保存按钮误判成「已保存」
    restoredFrom.value = null
    try {
      const moment = castDateTime.value
      const response = await castBazi({
        subject: {
          name: form.name.trim() === '' ? undefined : form.name.trim(),
          gender: form.gender,
        },
        matter: { kind: '命运' },
        time: {
          calendar: form.calendar,
          date: moment.date,
          // 时辰不确定时不传时刻，由引擎按三柱处理；分钟只在有时刻时才有意义
          ...(moment.time === null ? {} : { time: moment.time }),
          ...(form.calendar === 'lunar' ? { leapMonth: form.leapMonth } : {}),
        },
        place: {
          ...(form.place === null ? {} : { name: form.place.name }),
          // 输入框被清空时 v-model.number 会给出空串，不能把 NaN / '' 送到引擎
          longitude: Number.isFinite(Number(form.longitude)) ? Number(form.longitude) : DEFAULT_LONGITUDE,
          trueSolar: form.trueSolar,
        },
        options: { sect: form.sect },
      })
      result.value = response
    } catch (cause) {
      result.value = null
      error.value = cause instanceof Error ? cause.message : '排盘失败'
    } finally {
      loading.value = false
    }
  }

  /**
   * 进入回看模式：把档案里的盘面直接铺到结果区。
   *
   * 同时把表单填回保存时的输入，用户改一个条件再排，就是「以这张盘为基础重算」，
   * 比让他从头再输一遍出生信息顺手。
   */
  function restore(archiveId: string, raw: string | undefined | null): void {
    restoredFrom.value = null
    result.value = null
    if (raw === undefined || raw === null || raw === '') {
      error.value = '这条档案没有保存盘面数据，无法回看'
      return
    }
    const parsed = parseArchivedChart(raw)
    if ('error' in parsed) {
      error.value = parsed.error
      return
    }
    result.value = {
      chart: parsed.chart,
      engine: { kind: 'archive', version: parsed.chart.detail?.engineVersion ?? '归档' },
      warnings: [],
      costMs: 0,
    }
    restoredFrom.value = archiveId
    error.value = ''

    // 表单同步成档案里的输入，便于「改一条件再排」
    const solar = parsed.chart.chart?.solar
    if (solar !== undefined && solar !== null) {
      form.calendar = 'solar'
      form.leapMonth = false
      form.year = solar.year
      form.month = solar.month
      form.day = solar.day
      form.hour = solar.hour
      form.minute = solar.minute ?? 0
    }
    const sect = parsed.chart.detail?.sect
    if (sect === 1 || sect === 2) form.sect = sect

    /*
     * 地点与分组标签来自 PC 自己存的快照。旧档案没有这块，
     * 此时保持表单原样而不是清空 —— 用户可能刚选好地点只是想回看另一条。
     */
    const saved = parsed.savedForm
    if (saved !== undefined) {
      if (saved.place !== undefined && saved.place !== null) {
        form.place = saved.place
        if (typeof saved.place.longitude === 'number') form.longitude = saved.place.longitude
      }
      if (saved.placeMode !== undefined) form.placeMode = saved.placeMode
      if (typeof saved.groupName === 'string') form.groupName = saved.groupName
      if (Array.isArray(saved.tagIds)) form.tagIds = [...saved.tagIds]
      if (typeof saved.remark === 'string') form.remark = saved.remark
      if (typeof saved.tzId === 'string') {
        form.tzId = saved.tzId
        form.tzTouched = true
      }
    }
  }

  return {
    form,
    result,
    loading,
    error,
    restoredFrom,
    dayInMonth,
    dstOverride,
    castMoment,
    castDateTime,
    needsTzConversion,
    clampDay,
    useNow,
    setPlace,
    setTimeZone,
    resetTimeZone,
    submit,
    restore,
  }
}
