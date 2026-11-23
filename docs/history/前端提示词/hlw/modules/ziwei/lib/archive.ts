/**
 * 紫微案例存档与回看（档案门类 4）。
 *
 * <p>与其他术数一致：存「当时那张盘」，回看原样还原 —— 紫微的口径开关（闰月/虚岁/小限/庚干）
 * 会让同一生辰排出不同的盘，重算就会出现「同一案例两种结论」。</p>
 */

import type { ArchiveProfile } from '@hlw/contracts'

import { createArchive } from '@/archive/api'

import { DEFAULT_SETTINGS } from './constants'
import type { ZiweiSettings } from './constants'
import type { ZiweiForm, ZiweiResult } from './context'
import type { ZiweiChart } from './types'

export const DIVINATION_TYPE_ZIWEI = 4

interface ArchivedOutput {
  chart: ZiweiChart
  eventTime: number
  savedAt: number
}

export function saveZiweiCase(result: ZiweiResult): Promise<string> {
  const { form, chart } = result
  const output: ArchivedOutput = {
    chart,
    eventTime: result.eventTime,
    savedAt: Date.now(),
  }
  return createArchive({
    divinationType: DIVINATION_TYPE_ZIWEI,
    name: form.name === '' ? '未留名' : form.name,
    gender: form.gender === '女' ? 2 : 1,
    matter: form.matter,
    inputMethod: 'time',
    birthInput: JSON.stringify(form),
    eventTime: result.eventTime,
    eventPrecision: 1,
    outputData: JSON.stringify(output),
    ...(form.tagIds === undefined ? {} : { tagIds: form.tagIds }),
    ...(form.groupName === undefined || form.groupName === '' ? {} : { groupName: form.groupName }),
    ...(form.remark === undefined || form.remark === '' ? {} : { remark: form.remark }),
  })
}

/**
 * 档案里的 birthInput → 本端表单。
 *
 * <p><b>为什么要做迁移而不是「结构不符就拒」</b>：小程序存的是 `ZiweiForm`（口径平铺在
 * `school` 里，没有 `settings`），格式与本端不同。严格要求 `settings` 的结果是
 * <b>所有存量档案都点不开</b>，而 `output_data` 里的盘面其实完好。</p>
 *
 * <p>信息确实缺失时（既没有 settings 也没有 school），按默认口径兜底并标记 {@code degraded} ——
 * 界面上要告诉用户「这份档案没记口径，按默认显示」，而不是让人以为当年就是这张盘。</p>
 */
function migrateForm(raw: unknown, fallbackGender: '男' | '女'): { form: ZiweiForm; degraded: boolean } | null {
  if (raw === null || typeof raw !== 'object') return null
  const source = raw as Record<string, unknown>
  const readText = (key: string, fallback = ''): string =>
    typeof source[key] === 'string' ? (source[key] as string) : fallback

  const rawSettings = source.settings
  const rawSchool = source.school
  let settings = DEFAULT_SETTINGS
  let degraded = false
  if (rawSettings !== null && typeof rawSettings === 'object') {
    settings = { ...DEFAULT_SETTINGS, ...(rawSettings as Partial<ZiweiSettings>) }
  } else if (rawSchool !== null && typeof rawSchool === 'object') {
    // 小程序的 ZiweiForm：口径在 school，晚子时/夏令时在顶层
    settings = {
      ...DEFAULT_SETTINGS,
      ...(rawSchool as Partial<ZiweiSettings>),
      lateZishi: readText('lateZishi', DEFAULT_SETTINGS.lateZishi) as ZiweiSettings['lateZishi'],
      applyDst: source.applyDst === true,
    }
  } else {
    degraded = true
  }

  const gender = source.gender === '女' ? '女' : source.gender === '男' ? '男' : fallbackGender
  const date = readText('date')
  if (date === '') return null

  const form: ZiweiForm = {
    name: readText('name'),
    gender,
    calendar: readText('calendar') === 'lunar' ? 'lunar' : 'solar',
    date,
    leapMonth: source.leapMonth === true,
    time: readText('time', '00:00'),
    trueSolar: source.trueSolar === true || source.useTrueSolarTime === true,
    matter: readText('matter'),
    settings,
    ...(typeof source.birthPlace === 'string' ? { birthPlace: source.birthPlace } : {}),
    ...(typeof source.longitude === 'number' ? { longitude: source.longitude } : {}),
    ...(Array.isArray(source.tagIds) ? { tagIds: source.tagIds.filter((id): id is string => typeof id === 'string') } : {}),
    ...(Array.isArray(source.tagNames) ? { tagNames: source.tagNames.filter((n): n is string => typeof n === 'string') } : {}),
    ...(typeof source.groupName === 'string' ? { groupName: source.groupName } : {}),
    ...(typeof source.remark === 'string' ? { remark: source.remark } : {}),
  }
  return { form, degraded }
}

export function parseArchivedZiwei(profile: ArchiveProfile): ZiweiResult | null {
  const rawOutput = profile.outputData ?? ''
  if (rawOutput === '') return null
  try {
    const output = JSON.parse(rawOutput) as Partial<ArchivedOutput>
    // 盘面缺失才是真的无法回看；表单可以迁移
    if (output.chart === undefined) return null

    const rawInput = profile.birthInput ?? ''
    const parsedInput: unknown = rawInput === '' ? {} : JSON.parse(rawInput)
    const fallbackGender: '男' | '女' = profile.gender === 2 ? '女' : '男'
    const migrated = migrateForm(parsedInput, fallbackGender)
    if (migrated === null) return null

    return {
      chart: output.chart as ZiweiChart,
      form: migrated.form,
      warnings: [],
      eventTime: output.eventTime ?? profile.eventTime ?? output.savedAt ?? Date.now(),
      ...(migrated.degraded ? { degraded: true } : {}),
    }
  } catch {
    return null
  }
}
