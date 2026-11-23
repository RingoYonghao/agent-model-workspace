import { describe, expect, it, vi } from 'vitest'

import type { ArchiveProfile } from '@hlw/contracts'

// 档案接口依赖浏览器环境（localStorage / fetch 封装），单测里只关心解析逻辑，整块替换掉
vi.mock('@/archive/api', () => ({ createArchive: vi.fn() }))

import { parseArchivedZiwei } from './archive'
import { DEFAULT_SETTINGS } from './constants'

/**
 * 档案回看兼容性回归。
 *
 * <p>线上存量档案的 `birth_input` 有三代结构：小程序早期只有
 * `{date,time,calendar}`、小程序后期带 `school`、本端带 `settings`。
 * 严格要求 `settings` 会让前两代全部打不开 —— 而盘面其实是好的。</p>
 */

function profileWith(birthInput: unknown, gender = 1): ArchiveProfile {
  return {
    id: 'x',
    divinationType: 4,
    name: 'old',
    gender,
    matter: 'probe',
    inputMethod: 'time',
    birthInput: JSON.stringify(birthInput),
    outputData: JSON.stringify({ chart: { palaces: [], lunarDate: '壬申年正月廿四' }, savedAt: 1 }),
    createTime: 1,
  } as unknown as ArchiveProfile
}

describe('parseArchivedZiwei', () => {
  it('缺 chart 才判不可回看', () => {
    const broken = {
      id: 'x',
      outputData: JSON.stringify({ savedAt: 1 }),
      birthInput: JSON.stringify({ date: '1992-2-27' }),
    } as unknown as ArchiveProfile
    expect(parseArchivedZiwei(broken)).toBeNull()
  })

  it('本端格式（有 settings）原样保留，不标记降级', () => {
    const result = parseArchivedZiwei(
      profileWith({
        date: '1992-2-27',
        time: '08:30',
        calendar: 'solar',
        settings: { ...DEFAULT_SETTINGS, gengSihua: 'GYWFX' },
      }),
    )
    expect(result).not.toBeNull()
    expect(result?.form.settings.gengSihua).toBe('GYWFX')
    expect(result?.degraded).toBeUndefined()
  })

  it('小程序格式（有 school 无 settings）能映射，口径不丢', () => {
    const result = parseArchivedZiwei(
      profileWith({
        name: 'old-archive',
        gender: '女',
        date: '1992-2-27',
        time: '08:30',
        calendar: 'solar',
        school: {
          leapRule: 'current',
          ageBasis: 'birthday',
          minorAgeBasis: 'solar',
          gengSihua: 'GYWFX',
        },
        lateZishi: 'current-day',
        applyDst: true,
        useTrueSolarTime: true,
      }),
    )
    expect(result).not.toBeNull()
    expect(result?.form.settings.leapRule).toBe('current')
    expect(result?.form.settings.gengSihua).toBe('GYWFX')
    expect(result?.form.settings.lateZishi).toBe('current-day')
    expect(result?.form.settings.applyDst).toBe(true)
    // 小程序的 useTrueSolarTime 要映射到本端 trueSolar
    expect(result?.form.trueSolar).toBe(true)
    expect(result?.form.gender).toBe('女')
    expect(result?.degraded).toBeUndefined()
  })

  it('既无 settings 也无 school：按默认口径兜底并标记降级', () => {
    const result = parseArchivedZiwei(profileWith({ date: '1992-2-27', time: '08:30', calendar: 'solar' }, 2))
    expect(result).not.toBeNull()
    expect(result?.form.settings).toEqual(DEFAULT_SETTINGS)
    expect(result?.degraded).toBe(true)
    // 性别从档案行反推
    expect(result?.form.gender).toBe('女')
  })

  it('缺 date 视为无法重建（运限要按生辰重算）', () => {
    expect(parseArchivedZiwei(profileWith({ time: '08:30', calendar: 'solar' }))).toBeNull()
  })
})
