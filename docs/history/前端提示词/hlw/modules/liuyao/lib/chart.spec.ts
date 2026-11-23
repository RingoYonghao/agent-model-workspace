import { describe, expect, it } from 'vitest'

import { buildLiuYaoChart, pickYongShen } from './chart'
import { YAO, type YaoState } from './types'

/**
 * 装卦回归测试。
 *
 * <p><b>为什么这几个用例必须存在</b>：装卦是纯查表，错了不会报错 —— 卦名、纳甲、六神
 * 看着都对，只有「六亲错一位」这种缺陷会让整份解读偏掉。小程序那边是靠与元亨利贞
 * 逐盘对拍发现的（曾把「水天需」放进兑宫，导致需/谦/比三卦的宫五行与世应全错）。
 * 移植到 PC 后没有对拍环境，至少把「八纯卦 + 若干典型卦」钉死在这里。</p>
 */

const ALL_STATIC: YaoState[] = [YAO.SHAO_YANG, YAO.SHAO_YANG, YAO.SHAO_YANG, YAO.SHAO_YANG, YAO.SHAO_YANG, YAO.SHAO_YANG]
const DATE = '2026-11-03 10:00'

describe('buildLiuYaoChart', () => {
  it('乾为天：纳甲、六亲、世应、卦格都对', () => {
    // 六阳 = 乾为天（八纯卦，世在上爻、应在三爻，六冲）
    const chart = buildLiuYaoChart(ALL_STATIC, 'manual', DATE, '特殊杂占', 'male')

    expect(chart.benGuaName).toBe('乾为天')
    expect(chart.benGongName).toBe('乾')
    expect(chart.gongWuXing).toBe('金')
    expect(chart.shiPosition).toBe(6)
    expect(chart.yingPosition).toBe(3)
    expect(chart.guaGe).toBe('chong')

    // 乾宫内卦甲子/甲寅/甲辰、外卦壬午/壬申/壬戌（乾坤内外异干，别家常错在这里）
    expect(chart.rows.map((row) => row.benGanZhi)).toEqual(['甲子', '甲寅', '甲辰', '壬午', '壬申', '壬戌'])
    // 以乾宫金为「我」：子水子孙、寅木妻财、辰土父母、午火官鬼、申金兄弟、戌土父母
    expect(chart.rows.map((row) => row.benLiuQin)).toEqual(['子孙', '妻财', '父母', '官鬼', '兄弟', '父母'])
    // 六亲齐全 → 无伏神
    expect(chart.rows.filter((row) => row.fuShen !== undefined)).toHaveLength(0)
  })

  it('静卦没有变卦，动爻才有', () => {
    const still = buildLiuYaoChart(ALL_STATIC, 'manual', DATE)
    expect(still.bianGuaName).toBeUndefined()

    // 初爻由少阳改老阳 → 初爻动，乾为天变天风姤
    const moving = buildLiuYaoChart([YAO.LAO_YANG, ...ALL_STATIC.slice(1)], 'manual', DATE)
    expect(moving.bianGuaName).toBe('天风姤')
    expect(moving.rows[0]?.moving).toBe(true)
    expect(moving.rows[1]?.moving).toBe(false)
  })

  it('坤为地：坤宫土、六亲以土为我', () => {
    // 六阴 = 坤为地：乙未/乙巳/乙卯/癸丑/癸亥/癸酉
    const chart = buildLiuYaoChart(
      [YAO.SHAO_YIN, YAO.SHAO_YIN, YAO.SHAO_YIN, YAO.SHAO_YIN, YAO.SHAO_YIN, YAO.SHAO_YIN],
      'manual',
      DATE,
    )
    expect(chart.benGuaName).toBe('坤为地')
    expect(chart.gongWuXing).toBe('土')
    expect(chart.rows.map((row) => row.benGanZhi)).toEqual(['乙未', '乙巳', '乙卯', '癸丑', '癸亥', '癸酉'])
    // 未土兄弟、巳火父母、卯木官鬼、丑土兄弟、亥水妻财、酉金子孙
    expect(chart.rows.map((row) => row.benLiuQin)).toEqual(['兄弟', '父母', '官鬼', '兄弟', '妻财', '子孙'])
  })

  it('六神按日建天干起，且辛日从白虎起（曾把己并进戊导致错一位）', () => {
    const chart = buildLiuYaoChart(ALL_STATIC, 'manual', DATE)
    const start = { 甲: '青龙', 乙: '青龙', 丙: '朱雀', 丁: '朱雀', 戊: '勾陈', 己: '螣蛇', 庚: '白虎', 辛: '白虎', 壬: '玄武', 癸: '玄武' } as const
    const dayGan = chart.dayGanZhi.charAt(0) as keyof typeof start
    const order = ['青龙', '朱雀', '勾陈', '螣蛇', '白虎', '玄武']
    const first = start[dayGan]
    const firstIndex = order.indexOf(first)
    expect(chart.rows.map((row) => row.liuShen)).toEqual(
      order.slice(firstIndex).concat(order.slice(0, firstIndex)),
    )
  })

  it('旬空由日建所在旬决定：隔十天换一对', () => {
    const first = buildLiuYaoChart(ALL_STATIC, 'manual', DATE).xunKong
    const later = buildLiuYaoChart(ALL_STATIC, 'manual', '2026-11-13 10:00').xunKong
    // 甲子旬空戌亥、甲戌旬空申酉……相邻两旬空的地支必然不同
    expect(first).toHaveLength(2)
    expect(later).toHaveLength(2)
    expect(later).not.toBe(first)
  })

  it('用神随占事类型与性别变', () => {
    expect(pickYongShen('情感婚姻', 'male')).toBe('妻财')
    expect(pickYongShen('情感婚姻', 'female')).toBe('官鬼')
    expect(pickYongShen('财运事业')).toBe('妻财')
    expect(pickYongShen('健康家宅')).toBe('子孙')
    expect(pickYongShen('出行寻访')).toBe('父母')
    expect(pickYongShen('特殊杂占')).toBe('兄弟')
    expect(pickYongShen('未知类型')).toBe('官鬼')
  })

  it('神煞给出所临地支而不是「哪一柱命中」', () => {
    const chart = buildLiuYaoChart(ALL_STATIC, 'manual', DATE)
    expect(chart.shenSha?.map((item) => item.name)).toEqual(['驿马', '桃花', '日禄', '贵人'])
  })
})
