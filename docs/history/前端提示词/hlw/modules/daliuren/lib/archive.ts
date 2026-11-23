/**
 * 大六壬案例存档与回看（档案门类 3）。
 *
 * <p>与其他术数一致：存「当时那张盘」，回看原样还原，不重算。</p>
 */

import type { ArchiveProfile } from '@hlw/contracts'

import { createArchive } from '@/archive/api'

import { DEFAULT_SETTINGS } from './constants'
import type { DlrForm, DlrResult } from './context'
import type { DlrChart } from './types'

export const DIVINATION_TYPE_DALIUREN = 3

interface ArchivedOutput {
  chart: DlrChart
  savedAt: number
}

export function saveDlrCase(result: DlrResult): Promise<string> {
  const { form, chart } = result
  const output: ArchivedOutput = { chart, savedAt: Date.now() }
  return createArchive({
    divinationType: DIVINATION_TYPE_DALIUREN,
    name: form.name === '' ? `第 ${chart.ju} 局` : form.name,
    gender: form.gender === 'female' ? 2 : 1,
    matter: form.matter,
    inputMethod: 'time',
    birthInput: JSON.stringify(form),
    eventTime: new Date(form.date.replace(' ', 'T')).getTime(),
    eventPrecision: 2,
    outputData: JSON.stringify(output),
    ...(form.tagIds === undefined ? {} : { tagIds: form.tagIds }),
    ...(form.groupName === undefined || form.groupName === '' ? {} : { groupName: form.groupName }),
    ...(form.remark === undefined || form.remark === '' ? {} : { remark: form.remark }),
  })
}

export function parseArchivedDlr(profile: ArchiveProfile): DlrResult | null {
  const rawOutput = profile.outputData ?? ''
  if (rawOutput === '') return null
  try {
    const output = JSON.parse(rawOutput) as Partial<ArchivedOutput>
    // 盘面缺失才是真的打不开
    if (output.chart === undefined) return null

    const rawInput = profile.birthInput ?? ''
    const parsed: Partial<DlrForm> = rawInput === '' ? {} : (JSON.parse(rawInput) as Partial<DlrForm>)
    // 小程序表单没有 settings（口径字段各不相同），严格要求会让存量档案全部打不开
    const form: DlrForm = {
      name: parsed.name ?? profile.name ?? '',
      gender: parsed.gender ?? (profile.gender === 2 ? 'female' : 'male'),
      matter: parsed.matter ?? profile.matter ?? '',
      matterType: parsed.matterType ?? '特殊杂占',
      ...(parsed.matterSubType === undefined ? {} : { matterSubType: parsed.matterSubType }),
      date: parsed.date ?? formatCastTime(profile.eventTime ?? output.savedAt ?? Date.now()),
      jiang: parsed.jiang ?? '',
      shi: parsed.shi ?? '',
      birthYear: parsed.birthYear ?? 0,
      trueSolar: parsed.trueSolar === true,
      settings: parsed.settings ?? { ...DEFAULT_SETTINGS },
      ...(parsed.place === undefined ? {} : { place: parsed.place }),
      ...(parsed.longitude === undefined ? {} : { longitude: parsed.longitude }),
      ...(parsed.tagIds === undefined ? {} : { tagIds: parsed.tagIds }),
      ...(parsed.tagNames === undefined ? {} : { tagNames: parsed.tagNames }),
      ...(parsed.groupName === undefined ? {} : { groupName: parsed.groupName }),
      ...(parsed.remark === undefined ? {} : { remark: parsed.remark }),
    }
    return { chart: output.chart as DlrChart, form, warnings: [] }
  } catch {
    return null
  }
}

/** 毫秒时间戳 → `YYYY-MM-DD HH:mm`（老档案缺起课时间时用） */
function formatCastTime(timestamp: number): string {
  const date = new Date(timestamp)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}
