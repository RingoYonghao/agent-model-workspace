/**
 * 六爻案例的存档与回看。
 *
 * <p><b>「存档即所见」</b>：存的是当时那张已经装好的盘（`outputData.chart`），
 * 回看时原样还原，不重新算一遍 —— 引擎口径若在两次查看之间变过，
 * 重算会让用户看到「同一卦两种结论」，比不给回看更糟。</p>
 *
 * <p>档案接口是应用级共享能力（`@/archive/api`），八字频道也在用；
 * 本文件只负责把六爻的盘面塞进那个通用信封，以及从信封里认回来。</p>
 */

import type { ArchiveProfile } from '@hlw/contracts'

import { createArchive } from '@/archive/api'

import type { LiuYaoResult } from './context'
import type { LiuYaoChart, QiGuaMethod, YaoState } from './types'

/** 档案门类号：5 = 六爻（与 sidecar 的 divinationType 一致） */
export const DIVINATION_TYPE_LIUYAO = 5

/**
 * `birthInput` 里存的起卦参数。
 *
 * <p>后半段字段是小程序的历史结构（六爻的爻值当时存在 birthInput、大类叫 `category`）。
 * 保留它们是为了让存量档案能回看 —— 只读 `matter`/`matterType` 的话，
 * 库里的老档案会全部报「结构已变化」。</p>
 */
interface ArchivedInput {
  matter?: string
  matterType?: string
  matterSubType?: string
  method?: QiGuaMethod
  date?: string
  name?: string
  gender?: 'male' | 'female'
  /** 小程序结构：六爻爻值 */
  yaos?: YaoState[]
  /** 小程序结构：占事大类 */
  category?: string
  /** 小程序结构：占事小类 */
  subType?: string
}

/** `outputData` 里存的盘面快照 */
interface ArchivedOutput {
  chart: LiuYaoChart
  yaos: YaoState[]
  detail?: string[]
  savedAt: number
}

/**
 * 保存本次案例。
 *
 * <p>`eventTime` 必须传毫秒数：后端对 LocalDateTime 只认 Long，
 * 传 ISO 字符串会静默落到 1970-01-01（接口仍然 200）。</p>
 */
export function saveLiuYaoCase(result: LiuYaoResult): Promise<string> {
  const { form, chart } = result
  const input: ArchivedInput = {
    matter: form.matter,
    matterType: form.matterType,
    ...(form.matterSubType === undefined ? {} : { matterSubType: form.matterSubType }),
    method: form.method,
    date: form.date,
    ...(form.name === '' ? {} : { name: form.name }),
    gender: form.gender,
  }
  const output: ArchivedOutput = {
    chart,
    yaos: result.yaos,
    ...(result.detail === undefined ? {} : { detail: result.detail }),
    savedAt: Date.now(),
  }
  return createArchive({
    divinationType: DIVINATION_TYPE_LIUYAO,
    name: form.name === '' ? chart.benGuaName : form.name,
    gender: form.gender === 'female' ? 2 : 1,
    matter: form.matter,
    inputMethod: form.method,
    birthInput: JSON.stringify(input),
    eventTime: new Date(form.date.replace(' ', 'T')).getTime(),
    eventPrecision: 2,
    outputData: JSON.stringify(output),
    // 标签/分组/备注是「档案管理」维度，不属于盘面：tags 全量替换语义，空数组表示清空
    ...(form.tagIds === undefined ? {} : { tagIds: form.tagIds }),
    ...(form.groupName === undefined || form.groupName === '' ? {} : { groupName: form.groupName }),
    ...(form.remark === undefined || form.remark === '' ? {} : { remark: form.remark }),
  })
}

/**
 * 从档案还原盘面。
 *
 * <p>解析失败返回 null 而不是抛错：档案里可能混着小程序存的旧结构，
 * 「这条打不开」是一种正常情况，列表页应当照常显示其余条目。</p>
 */
export function parseArchivedCase(profile: ArchiveProfile): LiuYaoResult | null {
  const rawOutput = profile.outputData ?? ''
  const rawInput = profile.birthInput ?? ''
  if (rawOutput === '') return null
  try {
    const output = JSON.parse(rawOutput) as Partial<ArchivedOutput>
    const input = rawInput === '' ? null : (JSON.parse(rawInput) as Partial<ArchivedInput>)

    // 爻值：本端存 output.yaos；小程序存在 birthInput.yaos（老档案没有 output.yaos）
    const yaos: YaoState[] | null = Array.isArray(output.yaos)
      ? (output.yaos as YaoState[])
      : Array.isArray(input?.yaos)
        ? input.yaos
        : null
    // 盘面缺失才是真的打不开；其余字段都能从档案行本身兜底
    if (output.chart === undefined || yaos === null) return null

    const subType = input?.matterSubType ?? input?.subType
    return {
      chart: output.chart,
      yaos,
      ...(output.detail === undefined ? {} : { detail: output.detail }),
      form: {
        name: input?.name ?? profile.name ?? '',
        gender: input?.gender ?? (profile.gender === 2 ? 'female' : 'male'),
        matter: input?.matter ?? profile.matter ?? '',
        matterType: input?.matterType ?? input?.category ?? '特殊杂占',
        ...(subType === undefined ? {} : { matterSubType: subType }),
        method: input?.method ?? (profile.inputMethod as QiGuaMethod | undefined) ?? 'manual',
        date: input?.date ?? formatDate(profile.eventTime ?? output.savedAt ?? Date.now()),
      },
    }
  } catch {
    return null
  }
}

/** 毫秒时间戳 → `YYYY-MM-DD HH:mm` */
export function formatDate(timestamp: number): string {
  const date = new Date(timestamp)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}
