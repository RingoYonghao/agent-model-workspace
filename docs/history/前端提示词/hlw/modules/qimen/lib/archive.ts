/**
 * 奇门案例的存档与回看（档案门类 2）。
 *
 * <p>与六爻同构：存「当时那张盘」，回看原样还原，不重算 —— 引擎口径变过时，
 * 重算会让同一局出现两种结论。</p>
 */

import type { ArchiveProfile } from '@hlw/contracts'

import { createArchive } from '@/archive/api'

import { DEFAULT_SETTINGS } from './constants'
import type { QimenForm, QimenResult } from './context'
import type { QimenChart } from './types'

/** 档案门类号：2 = 奇门（与 sidecar divinationType 一致） */
export const DIVINATION_TYPE_QIMEN = 2

interface ArchivedOutput {
  chart: QimenChart
  savedAt: number
}

export function saveQimenCase(result: QimenResult): Promise<string> {
  const { form, chart } = result
  const output: ArchivedOutput = { chart, savedAt: Date.now() }
  return createArchive({
    divinationType: DIVINATION_TYPE_QIMEN,
    name: form.name === '' ? chart.juText : form.name,
    gender: form.gender === 'female' ? 2 : 1,
    matter: form.matter,
    inputMethod: form.settings.jia === 'shi' ? 'time' : form.settings.jia,
    birthInput: JSON.stringify(form),
    // eventTime 必须是毫秒数：后端对 LocalDateTime 只认 Long
    eventTime: new Date(form.date.replace(' ', 'T')).getTime(),
    eventPrecision: 2,
    outputData: JSON.stringify(output),
    ...(form.tagIds === undefined ? {} : { tagIds: form.tagIds }),
    ...(form.groupName === undefined || form.groupName === '' ? {} : { groupName: form.groupName }),
    ...(form.remark === undefined || form.remark === '' ? {} : { remark: form.remark }),
  })
}

/** 从档案还原；结构不符返回 null（档案里可能混着小程序存的旧结构） */
export function parseArchivedQimen(profile: ArchiveProfile): QimenResult | null {
  const rawOutput = profile.outputData ?? ''
  if (rawOutput === '') return null
  try {
    const output = JSON.parse(rawOutput) as Partial<ArchivedOutput>
    // 盘面缺失才是真的打不开
    if (output.chart === undefined) return null

    const rawInput = profile.birthInput ?? ''
    const parsed: Partial<QimenForm> = rawInput === '' ? {} : (JSON.parse(rawInput) as Partial<QimenForm>)
    // 小程序存的表单没有 settings（口径在它自己的一套字段里）——
    // 严格要求 settings 会让所有存量档案都打不开，而盘面其实完好。
    const form: QimenForm = {
      name: parsed.name ?? profile.name ?? '',
      gender: parsed.gender ?? (profile.gender === 2 ? 'female' : 'male'),
      matter: parsed.matter ?? profile.matter ?? '',
      matterType: parsed.matterType ?? '特殊杂占',
      ...(parsed.matterSubType === undefined ? {} : { matterSubType: parsed.matterSubType }),
      date: parsed.date ?? formatCastTime(profile.eventTime ?? output.savedAt ?? Date.now()),
      trueSolar: parsed.trueSolar === true,
      settings: parsed.settings ?? { ...DEFAULT_SETTINGS },
      ...(parsed.place === undefined ? {} : { place: parsed.place }),
      ...(parsed.longitude === undefined ? {} : { longitude: parsed.longitude }),
      ...(parsed.tagIds === undefined ? {} : { tagIds: parsed.tagIds }),
      ...(parsed.tagNames === undefined ? {} : { tagNames: parsed.tagNames }),
      ...(parsed.groupName === undefined ? {} : { groupName: parsed.groupName }),
      ...(parsed.remark === undefined ? {} : { remark: parsed.remark }),
    }
    return { chart: output.chart as QimenChart, form, notes: [] }
  } catch {
    return null
  }
}

/** 毫秒时间戳 → `YYYY-MM-DD HH:mm`（老档案缺起局时间时用） */
function formatCastTime(timestamp: number): string {
  const date = new Date(timestamp)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}
