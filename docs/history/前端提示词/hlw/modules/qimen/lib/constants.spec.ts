import { describe, expect, it } from 'vitest'

import {
  DEFAULT_SETTINGS,
  dingJuSelectable,
  feiPanSelectable,
  normalizeSettings,
  settingsSummary,
  toCastOptions,
  type QimenSettings,
} from './constants'

/**
 * 口径互斥规则回归测试。
 *
 * <p>这些组合一旦非法，引擎会抛 PAN006（「飞盘仅支持时家」等），用户看到的是技术错误；
 * 而静默纠正又不该无声无息 —— 所以「纠正 + 说明」两件事都要钉在这里。</p>
 */
function make(patch: Partial<QimenSettings>): QimenSettings {
  return { ...DEFAULT_SETTINGS, ...patch }
}

describe('normalizeSettings', () => {
  it('飞盘配非时家 → 切回转盘并说明', () => {
    const { settings, notes } = normalizeSettings(make({ jia: 'ri', pan: 'fei' }))
    expect(settings.pan).toBe('zhuan')
    expect(notes).toContain('飞盘仅支持时家，已切回转盘')
  })

  it('刻家配阳遁 → 强制阴遁（各派固定口径）', () => {
    const { settings, notes } = normalizeSettings(make({ jia: 'ke', dun: 'yang' }))
    expect(settings.dun).toBe('yin')
    expect(notes).toContain('刻家固定阴遁，已改为阴遁')
  })

  it('分家/年家/日家 配阴遁 → 强制阳遁', () => {
    for (const jia of ['fen', 'nian', 'ri'] as const) {
      const { settings } = normalizeSettings(make({ jia, dun: 'yin' }))
      expect(settings.dun).toBe('yang')
    }
  })

  it('定局法在非阳遁时家时回到默认并说明', () => {
    const { settings, notes } = normalizeSettings(make({ dun: 'yin', dingJuFa: 'maoshan' }))
    expect(settings.dingJuFa).toBe('chaibu')
    expect(notes.some((note) => note.includes('定局法'))).toBe(true)
  })

  it('合法组合不产生任何说明', () => {
    const { notes } = normalizeSettings(make({ dun: 'yang', dingJuFa: 'zhirun' }))
    expect(notes).toHaveLength(0)
  })
})

describe('toCastOptions', () => {
  it('默认口径只传 jia，不制造无意义的键', () => {
    expect(toCastOptions(DEFAULT_SETTINGS)).toEqual({ jia: 'shi', dingJuFa: 'chaibu' })
  })

  it('阴遁时不下发定局法（引擎会忽略，但别发）', () => {
    const options = toCastOptions(make({ dun: 'yin' }))
    expect(options.dingJuFa).toBeUndefined()
    expect(options.dun).toBe('yin')
  })

  it('飞盘与手动局数按需下发', () => {
    const options = toCastOptions(make({ pan: 'fei', ju: 3 }))
    expect(options.pan).toBe('fei')
    expect(options.ju).toBe(3)
  })

  it('日家才带流派', () => {
    expect(toCastOptions(make({ jia: 'ri' })).riSchool).toBe('threeDay')
    expect(toCastOptions(make({ jia: 'shi' })).riSchool).toBeUndefined()
  })
})

describe('可选性判断与摘要', () => {
  it('定局法只在阳遁时家可选', () => {
    expect(dingJuSelectable(make({ dun: 'yang' }))).toBe(true)
    expect(dingJuSelectable(make({ dun: 'yin' }))).toBe(false)
    expect(dingJuSelectable(make({ jia: 'ke' }))).toBe(false)
  })

  it('飞盘只在时家可选', () => {
    expect(feiPanSelectable(make({ jia: 'shi' }))).toBe(true)
    expect(feiPanSelectable(make({ jia: 'nie' as never }))).toBe(false)
  })

  it('摘要只列偏离默认的项', () => {
    expect(settingsSummary(DEFAULT_SETTINGS)).toBe('时家')
    expect(settingsSummary(make({ pan: 'fei', ju: 5 }))).toBe('时家 · 飞盘 · 5 局')
  })
})
