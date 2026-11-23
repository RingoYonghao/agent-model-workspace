import { env } from '../../../env'

/**
 * 排盘接口（与 agent-miniapp 共用同一个引擎）。
 *
 * <p><b>为什么不在这里再算一遍</b>：同一张盘在小程序与 PC 上出现两种结果，
 * 是最难排查也最伤信任的缺陷。这里的职责只有一个 —— 把请求发出去、把引擎返回的
 * 结构原样交给界面；干支、十神、神煞、大运全部由引擎计算。</p>
 *
 * <p><b>接口形态</b>：`POST {panApiBaseUrl}/cast`，请求体是「盘面信封」
 * （subject / matter / time / place / options），响应是 `{ chart, engine, warnings, costMs }`。
 * 走网关时外面还包一层 `CommonResult`（`{ code, data, msg }`），这里两种都收。</p>
 *
 * <p><b>模块名放在 body 里</b>：引擎按 `module` 分派，网关则把模块名放在路径上。
 * 两种部署都带 `module` 字段，且网关的请求 VO 会忽略未知字段，因此同一份请求体可以两边通用。</p>
 */

export type PanGender = 'male' | 'female'

/** 历法：公历 / 农历。农历由引擎换算，前端不生搬农历表 */
export type PanCalendar = 'solar' | 'lunar'

export type PanModule = 'bazi' | 'liuyao' | 'qimen' | 'daliuren' | 'ziwei'

export interface PanCastRequest {
  module: PanModule
  subject: {
    name?: string
    gender: PanGender
  }
  matter?: {
    /** 问事类别：八字固定填「命运」，其余术数可由用户选 */
    kind?: string
    text?: string
  }
  time: {
    calendar: PanCalendar
    /** YYYY-MM-DD；农历时为农历日期 */
    date: string
    /** HH:mm；缺省表示时辰不确定，引擎会按「三柱」处理 */
    time?: string
    /** 仅农历有效：该月是否为闰月 */
    leapMonth?: boolean
  }
  place?: {
    name?: string
    /** 出生地经度，东经为正；真太阳时据此修正 */
    longitude?: number
    trueSolar?: boolean
  }
  options?: Record<string, unknown>
}

/** 一柱的完整解读：十神、藏干、纳音、地势、自坐、旬空、神煞 */
export interface PanPillarDetail {
  label: string
  gan: string
  zhi: string
  ganWuXing: string
  zhiWuXing: string
  /** 天干对日主的十神；日柱固定为「日主」 */
  shiShenGan: string
  hideGan: readonly { gan: string; shiShen: string }[]
  naYin: string
  /** 星运（十二长生） */
  diShi: string
  ziZuo: string
  /** 该柱所在旬的空亡两支 */
  xunKong: string
  shenSha: readonly string[]
}

export interface PanLiuNian {
  year: number
  age: number
  ganZhi: string
  shiShenGan: string
}

export interface PanXiaoYun {
  year: number
  age: number
  ganZhi: string
}

export interface PanDaYun {
  index: number
  ganZhi: string
  startYear: number
  endYear: number
  startAge: number
  endAge: number
  xunKong: string
  liuNian: readonly PanLiuNian[]
  xiaoYun: readonly PanXiaoYun[]
}

export interface PanYun {
  start: {
    years: number
    months: number
    days: number
    hours: number
    /** 顺排 / 逆排 */
    forward: boolean
    startDate: string
    /** 引擎给出的整句说明，界面直接展示，不要自己再拼一遍 */
    text: string
  }
  daYun: readonly PanDaYun[]
}

export interface PanSolarTerm {
  name: string
  time: string
}

/** 人元司令：月令当值之干，以及该干主事的已过天数 */
export interface PanRenYuan {
  gan: string
  days: number
  passedDays: number
}

export interface BaziPanDetail {
  engineVersion: string
  /** 流派：1 = 传统子平 */
  sect: number
  trueSolar: {
    applied: boolean
    offsetMinutes: number
    usedSolar: string
  }
  pillars: readonly PanPillarDetail[]
  taiYuan: string
  mingGong: string
  shenGong: string
  yun: PanYun
  jieQi: readonly PanSolarTerm[]
  renYuanSiLing: PanRenYuan
}

/** 引擎对输入的换算结果：农历转公历、真太阳时都落在这里，界面据此说明「算的是哪个时刻」 */
export interface BaziPanInputs {
  calendar: string
  sourceDate: string
  sourceTime: string
  solarUsed: string
  trueSolarOffsetMinutes: number
  sect: number
  gender: PanGender
  daYunCount: number
}

export interface BaziPanChart {
  chart: {
    pillars: readonly { gan: string; zhi: string }[]
    yearGanZhi: string
    animal: string
    lunarText: string
    lunarYearText: string
    zhiShiText: string
    solar: { year: number; month: number; day: number; hour: number; minute: number }
  }
  detail: BaziPanDetail
  inputs: BaziPanInputs
}

export interface PanCastResponse<TChart> {
  chart: TChart
  engine: { kind: string; version: string }
  warnings: readonly string[]
  costMs: number
}

/** 网关的 CommonResult 外壳 */
interface PanEnvelope {
  code?: number
  msg?: string
  data?: unknown
  chart?: unknown
}

function readEnvelope(raw: unknown): unknown {
  if (raw === null || typeof raw !== 'object') return raw
  const envelope = raw as PanEnvelope
  if (envelope.code !== undefined && envelope.code !== 0) {
    throw new Error(envelope.msg === undefined || envelope.msg === '' ? `排盘失败（${envelope.code}）` : envelope.msg)
  }
  return envelope.data ?? raw
}

/**
 * 发起一次排盘。
 *
 * <p>不吞异常：失败要能告诉用户「是网络断了、还是这天没有这个时辰」，
 * 因此错误一律带上引擎给的原话。</p>
 */
export async function castPan<TChart>(
  request: PanCastRequest,
  signal?: AbortSignal,
): Promise<PanCastResponse<TChart>> {
  const response = await fetch(`${env.panApiBaseUrl}/cast`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify(request),
    signal,
  })

  const raw: unknown = await response.json().catch(() => null)

  if (!response.ok) {
    const envelope = (raw ?? {}) as PanEnvelope
    throw new Error(envelope.msg ?? `排盘服务不可用（HTTP ${response.status}）`)
  }

  const body = readEnvelope(raw) as Partial<PanCastResponse<TChart>> | null
  if (body === null || body.chart === undefined) {
    throw new Error('排盘服务返回的数据不完整')
  }

  return {
    chart: body.chart,
    engine: body.engine ?? { kind: 'unknown', version: 'unknown' },
    warnings: body.warnings ?? [],
    costMs: body.costMs ?? 0,
  }
}

/** 排八字：module 固定 bazi，其余字段由表单给 */
export function castBazi(request: Omit<PanCastRequest, 'module'>, signal?: AbortSignal) {
  return castPan<BaziPanChart>({ ...request, module: 'bazi' }, signal)
}
