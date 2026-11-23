import { describe, expect, it } from 'vitest'

import { DEFAULT_SETTINGS } from './constants'
import {
  GENG_SIHUA_TABLE,
  MUTAGEN_TABLE,
  SCOPE_STEPS,
  flyStarsOf,
  mutagenEdgesOf,
  mutagensOf,
  natalMutagens,
  toEngineForm,
} from './horoscope'
import type { ZiweiChart, ZiweiPalace, ZiweiStar } from './types'

/**
 * 运限表单映射与飞星四化回归。
 *
 * <p>飞星是纯查表：宫干 → 四化星 → 星所在宫。错一位不会报错，只会让「飞到哪里」
 * 全盘偏移，所以十干表、庚干变体、自化判定都各钉一条。</p>
 */

function star(name: string, mutagen = ''): ZiweiStar {
  return { name, type: 'major', brightness: '', mutagen }
}

function palace(name: string, stem: string, branch: string, stars: ZiweiStar[] = []): ZiweiPalace {
  return {
    name,
    heavenlyStem: stem,
    earthlyBranch: branch,
    isBodyPalace: false,
    majorStars: stars,
    minorStars: [],
    adjectiveStars: [],
    decadalRange: '6-15',
    decadalStem: stem,
    decadalBranch: branch,
  }
}

/** 十二宫（宫干按五虎遁大致给出，飞星只看宫干，不影响其余断言） */
function chartFixture(): ZiweiChart {
  return {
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
      palace('命宫', '丙', '子', [star('廉贞'), star('巨门')]),
      palace('兄弟', '丁', '丑'),
      palace('夫妻', '戊', '寅', [star('太阴')]),
      palace('子女', '己', '卯', [star('贪狼')]),
      palace('财帛', '庚', '辰', [star('武曲'), star('破军')]),
      palace('疾厄', '辛', '巳', [star('天同'), star('文昌')]),
      palace('迁移', '壬', '午', [star('天梁'), star('天机')]),
      palace('仆役', '癸', '未', [star('天相'), star('文曲')]),
      palace('官禄', '甲', '申', [star('太阳')]),
      palace('田宅', '乙', '酉', [star('天府')]),
      palace('福德', '丙', '戌', [star('左辅'), star('右弼')]),
      palace('父母', '丁', '亥', [star('紫微')]),
    ],
    trueSolar: null,
    dst: null,
  }
}

describe('十干四化表', () => {
  it('十干齐全，每干四星', () => {
    expect(Object.keys(MUTAGEN_TABLE)).toHaveLength(10)
    for (const stars of Object.values(MUTAGEN_TABLE)) {
      expect(stars).toHaveLength(4)
    }
  })

  it('庚干走 5 变体表，其余九干固定', () => {
    expect(Object.keys(GENG_SIHUA_TABLE)).toHaveLength(5)
    expect(mutagensOf('庚', 'GYWYT')).toEqual(['太阳', '武曲', '太阴', '天同'])
    expect(mutagensOf('庚', 'GYWFX')).toEqual(['太阳', '武曲', '天府', '天相'])
    expect(mutagensOf('甲', 'GYWFX')).toEqual(['廉贞', '破军', '武曲', '太阳'])
  })

  it('未知天干返回空数组而不是抛错', () => {
    expect(mutagensOf('X', 'GYWYT')).toEqual([])
  })
})

describe('飞星', () => {
  it('宫干四化各自飞到星曜所在宫，自化能标出', () => {
    const chart = chartFixture()
    // 命宫宫干丙 → 天同禄、天机权、文昌科、廉贞忌
    const edges = flyStarsOf(chart, 0, 'GYWYT')
    expect(edges.map((edge) => `${edge.mutagen}${edge.star}`)).toEqual([
      '禄天同',
      '权天机',
      '科文昌',
      '忌廉贞',
    ])
    // 天同在疾厄（5）、天机在迁移（6）、文昌在疾厄（5）
    expect(edges[0]?.toIndex).toBe(5)
    expect(edges[1]?.toIndex).toBe(6)
    // 廉贞在命宫自身 → 自化
    expect(edges[3]?.self).toBe(true)
    expect(edges[3]?.toPalace).toBe('命宫')
  })

  it('庚干变体会改变飞星落宫', () => {
    const chart = chartFixture()
    // 财帛宫干庚：GYWYT 科太阴／忌天同；GYWFX 科天府／忌天相
    const a = flyStarsOf(chart, 4, 'GYWYT')
    const b = flyStarsOf(chart, 4, 'GYWFX')
    expect(a.map((e) => e.star)).toEqual(['太阳', '武曲', '太阴', '天同'])
    expect(b.map((e) => e.star)).toEqual(['太阳', '武曲', '天府', '天相'])
  })

  it('生年四化按年干取表', () => {
    const chart = chartFixture()
    // chineseDate 首柱「庚午」→ 年干庚
    expect(natalMutagens(chart, 'GYWYT')).toEqual(['太阳', '武曲', '太阴', '天同'])
  })

  it('四化星不在盘上时跳过而不是给 null', () => {
    const chart = chartFixture()
    // 甲干四化含破军（在财帛）、武曲（在财帛）、太阳（在官禄）、廉贞（在命宫）
    const edges = mutagenEdgesOf(chart, ['破军', '武曲', '太阳', '廉贞'])
    expect(edges).toHaveLength(4)
    expect(edges.map((edge) => edge.toPalace)).toEqual(['财帛', '财帛', '官禄', '命宫'])
  })
})

describe('时间轴主链', () => {
  it('只含真层级五层，小限不在链上（它与流年是并行体系）', () => {
    expect(SCOPE_STEPS.map((step) => step.scope)).toEqual([
      'decadal',
      'yearly',
      'monthly',
      'daily',
      'hourly',
    ])
    // 用 string[] 比较：scope 的类型本就不含 age，直接比字面量会被 TS 判成「无意义比较」
    const scopes: string[] = SCOPE_STEPS.map((step) => step.scope)
    expect(scopes).not.toContain('age')
  })
})

describe('运限表单映射', () => {
  it('日期与起盘用同一套归一化（补零会被去掉）', () => {
    const engine = toEngineForm({
      name: '',
      gender: '男',
      calendar: 'solar',
      date: '1990-05-20',
      leapMonth: false,
      time: '10:30',
      trueSolar: false,
      settings: DEFAULT_SETTINGS,
    })
    expect(engine.date).toBe('1990-5-20')
  })

  it('trueSolar → useTrueSolarTime，settings 展开成 school + lateZishi + applyDst', () => {
    const engine = toEngineForm({
      name: '张三',
      gender: '女',
      calendar: 'lunar',
      date: '1990-5-20',
      leapMonth: true,
      time: '10:30',
      birthPlace: '杭州',
      longitude: 120.15,
      trueSolar: true,
      settings: { ...DEFAULT_SETTINGS, gengSihua: 'GYWFX', applyDst: true },
    })
    expect(engine.useTrueSolarTime).toBe(true)
    expect(engine.lateZishi).toBe('next-day')
    expect(engine.applyDst).toBe(true)
    expect(engine.school.gengSihua).toBe('GYWFX')
    expect(engine.leapMonth).toBe(true)
    expect(engine.birthPlace).toBe('杭州')
  })

  it('可选字段缺省时不下发空键（避免引擎按空串算真太阳时）', () => {
    const engine = toEngineForm({
      name: '',
      gender: '男',
      calendar: 'solar',
      date: '1990-5-20',
      leapMonth: false,
      time: '10:30',
      trueSolar: false,
      settings: DEFAULT_SETTINGS,
    })
    expect('birthPlace' in engine).toBe(false)
    expect('longitude' in engine).toBe(false)
  })
})
