/**
 * 奇门引擎出口。页面层只 import 本文件，不深入内部模块。
 */

export type {
  GongNumber,
  KeInfo,
  KeYing,
  QimenBadge,
  QimenChart,
  QimenDateInput,
  QimenGong,
  QimenPillar
} from './types'

export {
  GONGS,
  GONG_FANGWEI,
  GONG_NAME,
  GONG_ZHI,
  RING,
  XING_HOME,
  MEN_HOME,
  SHEN_ORDER
} from './constants'
export { GAN_KE_YING, GAN_KE_YING_ALIAS, keYingOf } from './keYing'
export { GAN_KE_YING_DUAN_YU } from './keYingDuanYu'
export {
  dingJu, dingJuChaiBu, dingJuFen, dingJuKe, dingJuMaoShan, dingJuNian, riJiaOf, riJiaDoors, ganZhiOfYear, dingJuZhiRun, diPan, dunOf,
  currentJieQi, currentJieQiName, fenGanZhiOf, keGanZhiOf, layout, paiPan, xunShouOf, maOf,
  zhiRunAnchorOf
} from './engine'
export type { LayoutParams, LayoutResult, ChaiBuInfo, FenJuInfo, MaoShanInfo } from './engine'
// 飞盘（独立布盘体系）
export { FEI_XING, FEI_MEN, FEI_SHEN, layoutFeiPan } from './feipan'
export type { FeiPanParams, FeiPanResult } from './feipan'
