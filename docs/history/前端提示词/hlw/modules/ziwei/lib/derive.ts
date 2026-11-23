/**
 * 紫微盘面的派生信息（不依赖 iztro，纯查表与筛选）。
 *
 * <p>这些函数回答的是「这张盘上已经有的东西怎么摆」，不是「再算一遍盘」——
 * 后者必须留在引擎里，否则同一张命盘会出现两种结果。</p>
 */

import type { ZiweiChart, ZiweiPalace } from './types'

/** 命宫 */
export function soulPalace(chart: ZiweiChart): ZiweiPalace | undefined {
  return chart.palaces.find((palace) => palace.name === '命宫')
}

/** 命宫三方四正：命宫 + 财帛 + 官禄 + 迁移（iztro 宫名除「命宫」外无「宫」字后缀） */
export function soulTriple(chart: ZiweiChart): ZiweiPalace[] {
  const names = ['命宫', '财帛', '官禄', '迁移']
  return names
    .map((name) => chart.palaces.find((palace) => palace.name === name))
    .filter((palace): palace is ZiweiPalace => palace !== undefined)
}

/** 全盘四化星（生年四化）落宫，顺序按十二宫顺序 */
export function mutagenMap(chart: ZiweiChart): Array<{ star: string; mutagen: string; palace: string }> {
  const out: Array<{ star: string; mutagen: string; palace: string }> = []
  for (const palace of chart.palaces) {
    for (const star of [...palace.majorStars, ...palace.minorStars]) {
      // 必须用真值判断：少数字段缺失时 undefined !== '' 为真，会拼出「左辅undefined入命宫」
      if (star.mutagen) {
        out.push({ star: star.name, mutagen: star.mutagen, palace: palace.name })
      }
    }
  }
  return out
}

/** 某宫是否空宫（无主星）—— 空宫借对宫参断，界面上要标出来 */
export function isEmptyPalace(palace: ZiweiPalace): boolean {
  return palace.majorStars.length === 0
}

/** 对宫（地支相冲的那一宫）：用于「空宫借对宫」提示 */
const OPPOSITE: Readonly<Record<string, string>> = {
  子: '午', 午: '子', 丑: '未', 未: '丑', 寅: '申', 申: '寅',
  卯: '酉', 酉: '卯', 辰: '戌', 戌: '辰', 巳: '亥', 亥: '巳',
}

export function oppositePalace(chart: ZiweiChart, palace: ZiweiPalace): ZiweiPalace | undefined {
  const branch = OPPOSITE[palace.earthlyBranch]
  return branch === undefined ? undefined : chart.palaces.find((item) => item.earthlyBranch === branch)
}

/** 宫位一行摘要（提示词文本用） */
export function palaceBrief(palace: ZiweiPalace): string {
  const major =
    palace.majorStars.length > 0
      ? palace.majorStars
          .map(
            (star) =>
              `${star.name}${star.brightness === '' ? '' : `(${star.brightness})`}${
                star.mutagen === '' ? '' : `[${star.mutagen}]`
              }`,
          )
          .join('、')
      : '空宫'
  const minor = palace.minorStars.map((star) => star.name).join('、')
  return (
    `${palace.name}[${palace.heavenlyStem}${palace.earthlyBranch}]` +
    `${palace.isBodyPalace ? '(身宫)' : ''}：${major}${minor === '' ? '' : ` | ${minor}`} | 大限${palace.decadalRange}`
  )
}

/** 大限条：按起始虚岁排序（含宫下标，便于点选回查） */
export function decadesOf(chart: ZiweiChart): Array<{
  index: number
  range: string
  stemBranch: string
  palaceName: string
  startAge: number
}> {
  return chart.palaces
    .map((palace, index) => {
      const match = /^(\d+)/.exec(palace.decadalRange)
      return {
        index,
        range: palace.decadalRange,
        stemBranch: `${palace.decadalStem}${palace.decadalBranch}`,
        palaceName: palace.name,
        startAge: match === null ? Number.POSITIVE_INFINITY : Number(match[1]),
      }
    })
    .sort((a, b) => a.startAge - b.startAge)
}
