import { computed, ref, watch } from 'vue'

import type { ArchiveSaveRequest } from '@hlw/contracts'

import { createArchive } from '@/archive/api'
import { isMemberIdentity, isPreviewIdentity, session } from '@/session'

import {
  SHANGHAI_TZ,
  isDstActive,
  tzOffsetMinutes,
  wallToUtcMs,
  type WallClock,
} from '@/location/timezone'

import type { BaziPanChart, PanCastResponse } from '../api/pan'
import type { BaziPanFormState } from './use-bazi-pan'

/** 八字档案的类型编码：与小程序 `divinationType` 取值一致 */
export const ARCHIVE_TYPE_FATE = 1

/** 时间精确度：1 = 到时辰，2 = 只有日期 */
const PRECISION_HOUR = 1
const PRECISION_DAY = 2

/**
 * 把引擎回报的太阳时刻还原成用户填的墙钟时间。
 *
 * <p><b>为什么不能直接存引擎的 solar</b>：那是换算过真太阳时的时刻 ——
 * 东经 120° 以西每度差 4 分钟，实测上海经度修正后 09:00 会变成 09:16。
 * 而档案的「起卦时间」是用户凭记忆能对上号的那个钟点，存成 09:16 就等于
 * 用户回看时发现自己从来没在 09:16 起过盘。修正量另存 `trueSolarOffset`，随时可复原。</p>
 */
function wallClockOf(
  solar: { year: number; month: number; day: number; hour: number; minute: number },
  offsetMinutes: number,
): Date {
  const wall = new Date(solar.year, solar.month - 1, solar.day, solar.hour, solar.minute, 0, 0)
  if (offsetMinutes !== 0) {
    wall.setMinutes(wall.getMinutes() - offsetMinutes)
  }
  return wall
}

/**
 * 把排盘结果转成档案落库请求。
 *
 * <p><b>`eventTime` 必须是毫秒时间戳，不能传字符串</b>：后端
 * `TimestampLocalDateTimeDeserializer` 对 LocalDateTime 只认 Long，
 * 收到 `"2026-11-01T09:16:00"` 时 `getValueAsLong()` 静默返回 0 ——
 * 请求照样 200，档案却存成 1970-01-01，且没有任何报错提示。</p>
 *
 * <p>毫秒的语义是「按服务器时区解释成墙钟时间」，所以这里用本地时间构造
 * （`new Date(y, m-1, d, h, mi)`）而不是 `Date.UTC(...)`：后者会把 09:00 存成 17:00。
 * 这与小程序 `wallToUtcMs` 的口径一致，两端档案才能互相读懂。</p>
 *
 * <p>`birthInput` 同样写还原后的墙钟，与小程序写入的 `{solar:{...}}` 同构。</p>
 */
export function buildArchivePayload(
  form: BaziPanFormState,
  response: PanCastResponse<BaziPanChart>,
  name: string,
): ArchiveSaveRequest {
  const { chart, detail } = response.chart
  const hourKnown = form.hour !== null
  const offsetMinutes = detail.trueSolar.applied ? detail.trueSolar.offsetMinutes : 0

  /*
   * 存「用户填的那一刻」。
   *
   * 公历：直接用表单墙钟 —— 这才是用户凭记忆能对上号的钟点。
   * 农历：前端没有农历表，只能用引擎换算出的公历日（它按东八区理解）。
   */
  const localClock: WallClock =
    form.calendar === 'solar'
      ? {
          year: form.year,
          month: form.month,
          day: form.day,
          hour: form.hour ?? 0,
          minute: hourKnown ? form.minute : 0,
        }
      : (() => {
          const wall = wallClockOf(chart.solar, offsetMinutes)
          return {
            year: wall.getFullYear(),
            month: wall.getMonth() + 1,
            day: wall.getDate(),
            hour: wall.getHours(),
            minute: wall.getMinutes(),
          }
        })()

  // 农历不做时区平移（前端没有农历表），其余按出生地时区定位瞬间
  const tzId = form.calendar === 'solar' ? form.tzId : SHANGHAI_TZ
  const eventTime = wallToUtcMs(localClock, tzId)
  const utcOffsetMin = tzOffsetMinutes(tzId, eventTime)
  const dstActive = isDstActive(tzId, eventTime)

  const placeName = form.place?.name?.trim() ?? ''
  const placeCode = form.place?.code ?? ''

  return {
    divinationType: ARCHIVE_TYPE_FATE,
    name,
    gender: form.gender === 'male' ? 1 : 2,
    inputMethod: 'time',
    ...(placeName === '' ? {} : { birthPlace: placeName }),
    // 行政区划编码：名称会改（撤县设区），编码不会，跨端按编码才对得上同一个地方
    ...(placeCode === '' ? {} : { birthPlaceCode: placeCode }),
    // 分组按名字传（后端解析并自动建组），标签按 id 全量替换，备注直接存
    ...(form.groupName.trim() === '' ? {} : { groupName: form.groupName.trim() }),
    ...(form.tagIds.length === 0 ? {} : { tagIds: [...form.tagIds] }),
    ...(form.remark.trim() === '' ? {} : { remark: form.remark.trim() }),
    // 公历口径，与小程序一致：换端打开同一份档案不会得到两种解释
    birthInput: JSON.stringify({ solar: localClock }),
    eventTime,
    eventPrecision: hourKnown ? PRECISION_HOUR : PRECISION_DAY,
    trueSolarTime: detail.trueSolar.applied ? 1 : 0,
    trueSolarOffset: offsetMinutes * 60,
    // 这三项是「那一刻在出生地怎么读」的完整描述：档案跨端回看要靠它们
    utcOffsetMin,
    tzId,
    dst: dstActive ? 1 : 0,
    /*
     * 存整个盘面（chart + detail + inputs），回看时原样铺开。
     *
     * 只存 chart/detail 会丢掉 inputs —— 八字页就没法把表单填回出生信息，
     * 用户想「改一个条件再排」得从头输一遍。
     *
     * `savedForm` 是 PC 自己的补充：引擎的 inputs 不含出生地名称/编码/经度
     * （那是请求参数，不进盘面），也不含分组标签备注。回看时想把表单还原成
     * 保存那一刻的样子，只能由保存方自己记一笔。
     */
    outputData: JSON.stringify({
      ...response.chart,
      savedAt: Date.now(),
      savedForm: {
        place: form.place,
        placeMode: form.placeMode,
        tzId,
        dst: dstActive,
        groupName: form.groupName,
        tagIds: [...form.tagIds],
        remark: form.remark,
      },
    }),
  }
}

/**
 * 「保存到档案」的动作状态。
 *
 * <p><b>为什么预览身份下要禁用并说明原因</b>：预览身份没有真实账号，写入必然 401。
 * 让它可点再弹错误，等于用一次失败教用户理解身份模式；
 * 提前说清「登录后可保存」，用户才知道该怎么继续。</p>
 *
 * <p><b>为什么保存成功后要记住 id</b>：同一张盘连点两次会生成两条一模一样的档案，
 * 而档案页没有去重能力。记住 id 后再次点击直接提示「已保存」；
 * 重新排盘（结果对象变化）时自动清空，避免误判成「上次已存过」。</p>
 */
export function useArchiveSave(
  form: BaziPanFormState,
  response: { value: PanCastResponse<BaziPanChart> | null },
) {
  const saving = ref(false)
  const savedId = ref<string | null>(null)
  const error = ref('')

  /** 预览身份、未登录都不能写档案 —— 按钮据此禁用并给出说明 */
  const canSave = computed(
    () => isMemberIdentity && session.isAuthenticated() && !isPreviewIdentity,
  )

  // 换了一张盘就是另一条档案，旧的成功态必须失效
  watch(response, () => {
    savedId.value = null
    error.value = ''
  })

  async function save(name: string): Promise<boolean> {
    const current = response.value
    if (current === null || saving.value) return false
    if (savedId.value !== null) return true

    error.value = ''
    saving.value = true
    try {
      savedId.value = await createArchive(buildArchivePayload(form, current, name))
      return true
    } catch (cause) {
      // 不吞异常信息：后端会说明是名称重复还是输入不合法，自己编一句反而误导
      error.value = cause instanceof Error ? cause.message : ''
      return false
    } finally {
      saving.value = false
    }
  }

  return { saving, savedId, error, canSave, save }
}
