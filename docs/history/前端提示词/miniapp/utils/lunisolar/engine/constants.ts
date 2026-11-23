import type { WuXing } from '@/utils/lunisolar/types'

/**
 * 排盘静态表。
 *
 * <p><b>为什么自己建表，不直接用 {@code LunarUtil}</b>：库的数组带前置空串（{@code GAN} 长度 11、
 * {@code ZHI} 长度 13），索引口径与业务代码的"0 = 甲 / 0 = 子"不一致，混用迟早差一位；
 * 而且这些表是千百年不变的常量，自己持有可读性更好、也避免库升级时的隐式变化。</p>
 */

/** 十天干（索引 0 = 甲） */
export const GAN = ['甲', '乙', '丙', '丁', '戊', '己', '庚', '辛', '壬', '癸'] as const

/** 十二地支（索引 0 = 子） */
export const ZHI = ['子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥'] as const

/** 天干五行 */
export const GAN_WU_XING: Record<string, WuXing> = {
  甲: '木', 乙: '木',
  丙: '火', 丁: '火',
  戊: '土', 己: '土',
  庚: '金', 辛: '金',
  壬: '水', 癸: '水'
}

/** 地支五行（土分四季：辰戌丑未） */
export const ZHI_WU_XING: Record<string, WuXing> = {
  子: '水', 丑: '土', 寅: '木', 卯: '木', 辰: '土', 巳: '火',
  午: '火', 未: '土', 申: '金', 酉: '金', 戌: '土', 亥: '水'
}

/** 天干阴阳：甲丙戊庚壬为阳 */
export const GAN_YANG: Record<string, boolean> = {
  甲: true, 乙: false, 丙: true, 丁: false, 戊: true,
  己: false, 庚: true, 辛: false, 壬: true, 癸: false
}

/**
 * 地支藏干（本气在前，余气在后）。
 *
 * <p>顺序即权重顺序：第一位是本气（当令主力），排盘表「藏气」按此顺序从上往下渲。
 * 库的 {@code ZHI_HIDE_GAN} 同序，此处自持一份用于解耦与校验。</p>
 */
export const ZHI_HIDE_GAN: Record<string, string[]> = {
  子: ['癸'],
  丑: ['己', '癸', '辛'],
  寅: ['甲', '丙', '戊'],
  卯: ['乙'],
  辰: ['戊', '乙', '癸'],
  巳: ['丙', '庚', '戊'],
  午: ['丁', '己'],
  未: ['己', '丁', '乙'],
  申: ['庚', '壬', '戊'],
  酉: ['辛'],
  戌: ['戊', '辛', '丁'],
  亥: ['壬', '甲']
}

/** 时辰名（索引 0 = 子时） */
export const ZHI_SHI = [
  '子时', '丑时', '寅时', '卯时', '辰时', '巳时',
  '午时', '未时', '申时', '酉时', '戌时', '亥时'
] as const

/** 十二长生顺序（阳干顺行、阴干逆行，索引即长生位偏移） */
export const CHANG_SHENG = [
  '长生', '沐浴', '冠带', '临官', '帝旺', '衰',
  '病', '死', '墓', '绝', '胎', '养'
] as const

/**
 * 各天干的长生起点。
 *
 * <p>甲亥、乙午、丙戊寅、丁己酉、庚巳、辛子、壬申、癸卯 —— 这是子平法的通行表
 * （与库 {@code EightChar.getDiShi} 的实测输出一致，见 scripts/verify-bazi.cjs 的断言）。</p>
 */
export const CHANG_SHENG_START: Record<string, string> = {
  甲: '亥', 乙: '午', 丙: '寅', 丁: '酉', 戊: '寅',
  己: '酉', 庚: '巳', 辛: '子', 壬: '申', 癸: '卯'
}

/** 五行相生：木→火→土→金→水→木 */
export const WU_XING_SHENG: Record<WuXing, WuXing> = {
  木: '火', 火: '土', 土: '金', 金: '水', 水: '木'
}

/** 五行相克：木→土→水→火→金→木 */
export const WU_XING_KE: Record<WuXing, WuXing> = {
  木: '土', 土: '水', 水: '火', 火: '金', 金: '木'
}

/** 十神名（按"同我 / 我生 / 我克 / 克我 / 生我" × "同阴阳 / 异阴阳"组合） */
export const SHI_SHEN = {
  same: { same: '比肩', diff: '劫财' },
  output: { same: '食神', diff: '伤官' },
  wealth: { same: '偏财', diff: '正财' },
  officer: { same: '七杀', diff: '正官' },
  resource: { same: '偏印', diff: '正印' }
} as const
