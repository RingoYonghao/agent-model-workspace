import { describe, expect, it } from 'vitest'

import { DEFAULT_SETTINGS, PAN_GRID, settingsSummary, toCastCfg, type DlrSettings } from './constants'

/**
 * 大六壬口径回归。
 *
 * <p>四项口径决定初传，改一个默认值就可能让整盘与参考 App 对不上，
 * 所以「默认值是什么」「传出什么 cfg」「摘要怎么显示」都钉在这里。</p>
 */
function make(patch: Partial<DlrSettings>): DlrSettings {
  return { ...DEFAULT_SETTINGS, ...patch }
}

describe('defaults', () => {
  it('默认口径对齐参考 App', () => {
    expect(DEFAULT_SETTINGS).toEqual({
      shehaiTake: 'depth',
      shehaiJigong: 'none',
      guiren: 'jiawugeng',
      zhouYe: 'auto',
    })
  })
})

describe('toCastCfg', () => {
  it('四项口径全部下发给引擎', () => {
    expect(toCastCfg(DEFAULT_SETTINGS)).toEqual({
      shehaiTake: 'depth',
      shehaiJigong: 'none',
      guiren: 'jiawugeng',
      zhouYe: 'auto',
    })
  })

  it('改了哪一项就传哪一项', () => {
    expect(toCastCfg(make({ guiren: 'jiawujian' })).guiren).toBe('jiawujian')
    expect(toCastCfg(make({ shehaiTake: 'mengzhong' })).shehaiTake).toBe('mengzhong')
  })
})

describe('settingsSummary', () => {
  it('全默认时显示「默认口径」而不是空串', () => {
    expect(settingsSummary(DEFAULT_SETTINGS)).toBe('默认口径')
  })

  it('只列偏离默认的项', () => {
    expect(settingsSummary(make({ guiren: 'jiawujian' }))).toBe('甲戊兼牛羊')
    expect(settingsSummary(make({ zhouYe: 'night', shehaiJigong: 'add' }))).toBe('含寄宫 · 强制夜贵')
  })
})

describe('PAN_GRID', () => {
  it('4×4 环布、中宫 2×2 留空，且十二支不重不漏', () => {
    expect(PAN_GRID).toHaveLength(4)
    const flat = PAN_GRID.flat()
    expect(flat).toHaveLength(16)
    const zhi = flat.filter((cell): cell is string => cell !== null)
    expect(zhi).toHaveLength(12)
    expect(new Set(zhi).size).toBe(12)
    // 传统排法：巳在左上、亥在右下
    expect(PAN_GRID[0]?.[0]).toBe('巳')
    expect(PAN_GRID[3]?.[3]).toBe('亥')
    expect(flat.filter((cell) => cell === null)).toHaveLength(4)
  })
})
