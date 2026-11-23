/**
 * 大六壬引擎出口（barrel）。页面层只 import 本文件，不深入内部模块。
 */

export type {
  DlrChart,
  DlrChuan,
  DlrConfig,
  DlrDateInput,
  DlrForm,
  DlrGong,
  DlrKe,
  DlrOptions,
  DlrResult,
  DlrReview,
  DlrShenSha,
  GuirenSchool,
  ShehaiTake,
  ZhouYeMode
} from './types'

export {
  G,
  GAN,
  GUI_DAY,
  GUI_NIGHT,
  GUI_SCHOOLS,
  JIANG_FULL,
  JIANG_NAME,
  JIGONG,
  KETI_CLASS,
  KONG_CHAR,
  SHI_NAME,
  WX,
  XING,
  YIMA,
  Z,
  ZHI
} from './constants'

export {
  DEFAULT_CFG,
  DLR_ENGINE_VERSION,
  dunText,
  ganIdx,
  ganZhiOf,
  guiRenOf,
  isDayTime,
  jiaZiIndex,
  jiangMapOf,
  jiangOfSolar,
  juOf,
  liuQinOf,
  paiPan,
  sanChuanOf,
  xingNianOf,
  xunInfo,
  zhiIdx,
  zhouYeOf
} from './engine'

export { buildDaliurenPrompt, PAN_GRID } from './prompt'
export {
  DLR_FORM_KEY,
  DLR_RESULT_KEY,
  DLR_REVIEW_KEY,
  readDaliurenForm,
  readDaliurenResult,
  readDaliurenReview,
  writeDaliurenForm,
  writeDaliurenResult,
  writeDaliurenReview
} from './context'
