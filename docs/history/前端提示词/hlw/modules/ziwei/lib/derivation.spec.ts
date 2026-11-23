import { describe, expect, it } from 'vitest'

import {
  DEFAULT_SETTINGS,
  PALACE_CELL,
  brightnessTone,
  decadalStart,
  settingsSummary,
  toCastOptions,
} from './constants'
import { decadesOf, isEmptyPalace, mutagenMap, oppositePalace, palaceBrief, soulTriple } from './derive'
import type { ZiweiChart, ZiweiPalace, ZiweiStar } from './types'

/**
 * 紫微盘面派生与口径回归。
 *
 * <p>方盘定位、四化归集、三方四正、大限排序都是「纯查表」，错一位不会报错、
 * 只会让盘面看起来正常但结论全错 —— 所以每一项都钉一个用例。</p>
 */

function star(name: string, mutagen = '', brightness = '', type = 'major'): ZiweiStar {
  return { name, type, brightness, mutagen }
}

function palace(
  name: string,
  branch: string,
  patch: Partial<ZiweiPalace> = {},
): ZiweiPalace {
  return {
    name,
    heavenlyStem: '辛',
    earthlyBranch: branch,
    isBodyPalace: false,
    majorStars: [],
    minorStars: [],
    adjectiveStars: [],
    decadalRange: '6-15',
    decadalStem: '辛',
    decadalBranch: branch,
    ...patch,
  }
}

const CHART: ZiweiChart = {
  solarDate: '1990-05-20',
  lunarDate: '一九九〇年四月廿六',
  chineseDate: '庚午 辛巳 乙酉 辛巳',
  time: '巳时',
  timeRange: '09:00~11:00',
  gender: '男',
  soulBranch: '子',
  bodyBranch: '戌',
  fiveElementsClass: '火六局',
  palaces: [
    palace('命宫', '子', { majorStars: [star('贪狼', '', '旺')], decadalRange: '6-15' }),
    palace('兄弟', '丑', { decadalRange: '16-25' }),
    palace('夫妻', '寅', { majorStars: [star('太阳', '禄', '庙')], decadalRange: '26-35' }),
    palace('子女', '卯', { decadalRange: '36-45' }),
    palace('财帛', '辰', { majorStars: [star('武曲', '权', '得')], decadalRange: '46-55' }),
    palace('疾厄', '巳', { decadalRange: '56-65' }),
    palace('迁移', '午', { majorStars: [star('天同', '忌', '陷')], decadalRange: '66-75' }),
    palace('仆役', '未', { decadalRange: '76-85' }),
    palace('官禄', '申', { majorStars: [star('太阴', '科', '利')], decadalRange: '86-95' }),
    palace('田宅', '酉', { decadalRange: '96-105' }),
    palace('福德', '戌', { decadalRange: '106-115', isBodyPalace: true }),
    palace('父母', '亥', { decadalRange: '116-125' }),
  ],
  trueSolar: null,
  dst: null,
}

describe('方盘布局', () => {
  it('十二支不重不漏，巳在左上、亥在右下', () => {
    const keys = Object.keys(PALACE_CELL)
    expect(keys).toHaveLength(12)
    expect(new Set(keys).size).toBe(12)
    expect(PALACE_CELL['巳']).toEqual({ row: 1, col: 1 })
    expect(PALACE_CELL['亥']).toEqual({ row: 4, col: 4 })
    // 中宫 2×2 必须空着，否则会有一个宫被压到中宫
    const occupying = Object.values(PALACE_CELL).filter((cell) => cell.row >= 2 && cell.row <= 3 && cell.col >= 2 && cell.col <= 3)
    expect(occupying).toHaveLength(0)
  })
})

describe('derive', () => {
  it('三方四正取命宫/财帛/官禄/迁移', () => {
    expect(soulTriple(CHART).map((item) => item.name)).toEqual(['命宫', '财帛', '官禄', '迁移'])
  })

  it('四化归集按十二宫顺序，主星辅星都收', () => {
    const items = mutagenMap(CHART)
    expect(items).toHaveLength(4)
    expect(items.map((item) => `${item.star}${item.mutagen}`)).toEqual(['太阳禄', '武曲权', '天同忌', '太阴科'])
    expect(items[0]?.palace).toBe('夫妻')
  })

  it('空宫能取到对宫（地支六冲）', () => {
    const brothers = CHART.palaces[1]
    expect(brothers).toBeDefined()
    if (brothers === undefined) return
    expect(isEmptyPalace(brothers)).toBe(true)
    expect(oppositePalace(CHART, brothers)?.earthlyBranch).toBe('未')
  })

  it('宫位摘要带宫干支、身宫标、大限', () => {
    const soul = CHART.palaces[0]
    expect(soul).toBeDefined()
    if (soul === undefined) return
    expect(palaceBrief(soul)).toContain('命宫[辛子]')
    expect(palaceBrief(soul)).toContain('贪狼(旺)')
    expect(palaceBrief(soul)).toContain('大限6-15')
  })

  it('大限条按起始虚岁升序', () => {
    const decades = decadesOf(CHART)
    expect(decades).toHaveLength(12)
    expect(decades[0]?.startAge).toBe(6)
    expect(decades[11]?.startAge).toBe(116)
  })
})

describe('口径', () => {
  it('亮度按三档着色', () => {
    expect(brightnessTone('庙')).toBe('is-bright')
    expect(brightnessTone('旺')).toBe('is-bright')
    expect(brightnessTone('陷')).toBe('is-dim')
    expect(brightnessTone('平')).toBe('')
  })

  it('大限区间解析失败排到末尾', () => {
    expect(decadalStart('6-15')).toBe(6)
    expect(decadalStart('')).toBe(Number.POSITIVE_INFINITY)
  })

  it('options 带 school 四项 + 晚子时 + 夏令时', () => {
    const options = toCastOptions(DEFAULT_SETTINGS)
    expect(options.lateZishi).toBe('next-day')
    expect(options.applyDst).toBe(false)
    expect(options.school).toEqual({
      leapRule: 'next',
      ageBasis: 'nominal',
      minorAgeBasis: 'lunar',
      gengSihua: 'GYWYT',
    })
  })

  it('摘要默认显示「默认口径」，偏离时只列改动项', () => {
    expect(settingsSummary(DEFAULT_SETTINGS)).toBe('默认口径')
    expect(settingsSummary({ ...DEFAULT_SETTINGS, gengSihua: 'GYWFX', applyDst: true })).toBe(
      '庚干阳武府相 · 夏令时已换算',
    )
  })
})
