/**
 * 「以别处选中的时间起盘」的传参通道。
 *
 * <p><b>为什么用 storage 中转</b>：底部「万年历」「首页」都是 tab 页，
 * {@code uni.switchTab} 不支持携带参数（小程序端尤其如此），而事件总线
 * 在页面已存在时又会丢事件 —— storage 是唯一既能跨 tab、又不丢数据的做法
 * （与 {@code utils/bazi/smartChat.ts} 的盘面中转同一思路）。</p>
 *
 * <p>语义是「一次性的」：写入方写，读取方取走即删（{@link takePendingPaipan}），
 * 避免下次进首页又莫名填进一个旧日期。</p>
 */

/** storage 键 */
export const PENDING_PAIPAN_KEY = 'bazi_pending_paipan'

/**
 * 待起盘的公历时间。
 *
 * <p>{@code hour} / {@code minute} 可选：万年历只知道"哪一天"，而「流日流时」页
 * 能给出具体时辰 —— 有时分就按真实时间填，没有则留空由用户补选。</p>
 */
export interface PendingPaipanDate {
  year: number
  month: number
  day: number
  /** 小时（0–23）；缺省表示只知道日期 */
  hour?: number
  /** 分钟（0–59） */
  minute?: number
}

/** 写入待起盘日期 */
export function savePendingPaipan(date: PendingPaipanDate): void {
  try {
    uni.setStorageSync(PENDING_PAIPAN_KEY, date)
  } catch {
    // 写不进去不该阻断跳转：用户仍可到首页手动填
  }
}

/**
 * 待加入盘面的「流日 / 流时」。
 *
 * <p>与起盘通道分开一个键：两者语义不同（一个是"填进表单"，一个是"加一列到盘面"），
 * 混用一个键会导致从流日流时页返回时，首页也被塞进一个待起盘时间。</p>
 */
export interface PendingTransit {
  /** day = 加一列「流日」；hour = 加一列「流时」 */
  kind: 'day' | 'hour'
  /** 该日 / 该时的干支，如「庚辰」 */
  ganZhi: string
  /** 所属日期，便于提示与回溯 */
  date: string
  /** 时辰下标（0=子）；kind=day 时为空 */
  hourIndex?: number
}

/** storage 键（流日 / 流时） */
export const PENDING_TRANSIT_KEY = 'bazi_pending_transit'

/** 写入待加入盘面的流日 / 流时 */
export function savePendingTransit(transit: PendingTransit): void {
  try {
    uni.setStorageSync(PENDING_TRANSIT_KEY, transit)
  } catch {
    // 写不进去不阻断返回：用户仍可在结果页手动操作
  }
}

/** 取出并清除待加入的流日 / 流时 */
export function takePendingTransit(): PendingTransit | null {
  try {
    const raw = uni.getStorageSync(PENDING_TRANSIT_KEY)
    if (!raw || typeof raw !== 'object') {
      return null
    }
    const transit = raw as PendingTransit
    if ((transit.kind !== 'day' && transit.kind !== 'hour') || !transit.ganZhi) {
      return null
    }
    return transit
  } catch {
    return null
  } finally {
    try {
      uni.removeStorageSync(PENDING_TRANSIT_KEY)
    } catch {
      // 清理失败不影响本次加入
    }
  }
}

/**
 * 取出并清除待起盘日期；没有则返回 null。
 */
export function takePendingPaipan(): PendingPaipanDate | null {
  try {
    const raw = uni.getStorageSync(PENDING_PAIPAN_KEY)
    if (!raw || typeof raw !== 'object') {
      return null
    }
    const date = raw as PendingPaipanDate
    if (!date.year || !date.month || !date.day) {
      return null
    }
    return date
  } catch {
    return null
  } finally {
    try {
      uni.removeStorageSync(PENDING_PAIPAN_KEY)
    } catch {
      // 清理失败不影响本次回填
    }
  }
}