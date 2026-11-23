/**
 * IANA 时区表与「墙钟时间 ↔ UTC」换算。
 *
 * <p><b>为什么从「偏移数字」升级到「时区 ID」</b>：`UTC-5` 可能是美东（有夏令时）、
 * 利马（无夏令时）或波哥大（无夏令时）—— 只有偏移时无法判断夏令时，
 * 也无法知道该时区的历史规则（中国 1986–1991 曾实行夏令时）。
 * IANA ID（`America/New_York`）自带这些信息。</p>
 *
 * <p><b>内置表的定位</b>：这是一份「常用时区」白名单，不是全量 tzdata（那有 400+ 条，
 * 小程序包不值得）。覆盖华人主要分布地区即可；找不到的用户仍可回退到手动选偏移。</p>
 */

/** 一个可选的时区 */
export interface TzOption {
  /** IANA 时区 ID */
  id: string
  /** 展示名，如「中国 · 北京」 */
  name: string
  /** 标准时间偏移（分钟，不含夏令时），如东八区 = 480 */
  offsetMin: number
  /** 地区分组 */
  region: '亚洲' | '欧洲' | '美洲' | '大洋洲' | '非洲' | '其他'
}

export const TZ_OPTIONS: TzOption[] = [
  // 亚洲
  { id: 'Asia/Shanghai', name: '中国 · 北京', offsetMin: 480, region: '亚洲' },
  { id: 'Asia/Hong_Kong', name: '中国 · 香港', offsetMin: 480, region: '亚洲' },
  { id: 'Asia/Macau', name: '中国 · 澳门', offsetMin: 480, region: '亚洲' },
  { id: 'Asia/Taipei', name: '中国 · 台北', offsetMin: 480, region: '亚洲' },
  { id: 'Asia/Tokyo', name: '日本 · 东京', offsetMin: 540, region: '亚洲' },
  { id: 'Asia/Seoul', name: '韩国 · 首尔', offsetMin: 540, region: '亚洲' },
  { id: 'Asia/Singapore', name: '新加坡', offsetMin: 480, region: '亚洲' },
  { id: 'Asia/Kuala_Lumpur', name: '马来西亚 · 吉隆坡', offsetMin: 480, region: '亚洲' },
  { id: 'Asia/Bangkok', name: '泰国 · 曼谷', offsetMin: 420, region: '亚洲' },
  { id: 'Asia/Jakarta', name: '印尼 · 雅加达', offsetMin: 420, region: '亚洲' },
  { id: 'Asia/Manila', name: '菲律宾 · 马尼拉', offsetMin: 480, region: '亚洲' },
  { id: 'Asia/Ho_Chi_Minh', name: '越南 · 胡志明市', offsetMin: 420, region: '亚洲' },
  { id: 'Asia/Kolkata', name: '印度 · 新德里', offsetMin: 330, region: '亚洲' },
  { id: 'Asia/Kathmandu', name: '尼泊尔 · 加德满都', offsetMin: 345, region: '亚洲' },
  { id: 'Asia/Dubai', name: '阿联酋 · 迪拜', offsetMin: 240, region: '亚洲' },
  { id: 'Asia/Riyadh', name: '沙特 · 利雅得', offsetMin: 180, region: '亚洲' },
  // 中亚（经度带兜底依赖这些时区：缺 +5/+6 会让中亚经度被推成 +5.5 印度或 +8 中国）
  { id: 'Asia/Kabul', name: '阿富汗 · 喀布尔', offsetMin: 270, region: '亚洲' },
  { id: 'Asia/Tashkent', name: '乌兹别克斯坦 · 塔什干', offsetMin: 300, region: '亚洲' },
  { id: 'Asia/Ashgabat', name: '土库曼斯坦 · 阿什哈巴德', offsetMin: 300, region: '亚洲' },
  { id: 'Asia/Dushanbe', name: '塔吉克斯坦 · 杜尚别', offsetMin: 300, region: '亚洲' },
  { id: 'Asia/Almaty', name: '哈萨克斯坦 · 阿拉木图', offsetMin: 300, region: '亚洲' },
  { id: 'Asia/Bishkek', name: '吉尔吉斯斯坦 · 比什凯克', offsetMin: 360, region: '亚洲' },

  // 欧洲
  { id: 'Europe/London', name: '英国 · 伦敦', offsetMin: 0, region: '欧洲' },
  { id: 'Europe/Paris', name: '法国 · 巴黎', offsetMin: 60, region: '欧洲' },
  { id: 'Europe/Berlin', name: '德国 · 柏林', offsetMin: 60, region: '欧洲' },
  { id: 'Europe/Madrid', name: '西班牙 · 马德里', offsetMin: 60, region: '欧洲' },
  { id: 'Europe/Rome', name: '意大利 · 罗马', offsetMin: 60, region: '欧洲' },
  { id: 'Europe/Amsterdam', name: '荷兰 · 阿姆斯特丹', offsetMin: 60, region: '欧洲' },
  { id: 'Europe/Moscow', name: '俄罗斯 · 莫斯科', offsetMin: 180, region: '欧洲' },
  { id: 'Europe/Istanbul', name: '土耳其 · 伊斯坦布尔', offsetMin: 180, region: '欧洲' },

  // 美洲
  { id: 'America/New_York', name: '美国 · 纽约（东部）', offsetMin: -300, region: '美洲' },
  { id: 'America/Chicago', name: '美国 · 芝加哥（中部）', offsetMin: -360, region: '美洲' },
  { id: 'America/Denver', name: '美国 · 丹佛（山地）', offsetMin: -420, region: '美洲' },
  { id: 'America/Los_Angeles', name: '美国 · 洛杉矶（太平洋）', offsetMin: -480, region: '美洲' },
  { id: 'America/Vancouver', name: '加拿大 · 温哥华', offsetMin: -480, region: '美洲' },
  { id: 'America/Toronto', name: '加拿大 · 多伦多', offsetMin: -300, region: '美洲' },
  { id: 'America/Mexico_City', name: '墨西哥 · 墨西哥城', offsetMin: -360, region: '美洲' },
  { id: 'America/Sao_Paulo', name: '巴西 · 圣保罗', offsetMin: -180, region: '美洲' },

  // 大洋洲
  { id: 'Australia/Sydney', name: '澳大利亚 · 悉尼', offsetMin: 600, region: '大洋洲' },
  { id: 'Australia/Melbourne', name: '澳大利亚 · 墨尔本', offsetMin: 600, region: '大洋洲' },
  { id: 'Australia/Brisbane', name: '澳大利亚 · 布里斯班（无夏令时）', offsetMin: 600, region: '大洋洲' },
  { id: 'Australia/Perth', name: '澳大利亚 · 珀斯（无夏令时）', offsetMin: 480, region: '大洋洲' },
  { id: 'Pacific/Auckland', name: '新西兰 · 奥克兰', offsetMin: 720, region: '大洋洲' },

  // 非洲
  { id: 'Africa/Cairo', name: '埃及 · 开罗', offsetMin: 120, region: '非洲' },
  { id: 'Africa/Johannesburg', name: '南非 · 约翰内斯堡', offsetMin: 120, region: '非洲' },

  // 其他
  { id: 'UTC', name: '协调世界时（UTC）', offsetMin: 0, region: '其他' }
]

/** 默认时区：中国 */
export const DEFAULT_TZ_ID = 'Asia/Shanghai'

/** 按 ID 查时区；找不到返回 null */
export function findTz(id: string): TzOption | null {
  return TZ_OPTIONS.find((item) => item.id === id) || null
}

/** 偏移（分钟）→ `UTC+8` / `UTC-5` / `UTC+5:30` */
export function formatTzOffset(minutes: number): string {
  const abs = Math.abs(minutes)
  const hour = Math.floor(abs / 60)
  const minute = abs % 60
  return `UTC${minutes < 0 ? '-' : '+'}${hour}${minute ? `:${minute < 10 ? '0' : ''}${minute}` : ''}`
}

/* ---------- Intl 支持情况 ---------- */

/**
 * Intl 时区能力是否可用。
 *
 * <p>微信小程序 iOS（JavaScriptCore）对 {@code timeZone} 选项支持不完整，
 * 构造可能成功但结果退化成 UTC —— 所以第一次调用时用「已知偏移的时区」实测一次，
 * 而不是只看 {@code typeof Intl}。</p>
 */
let intlUsable: boolean | null = null

/** 探测：上海在 2020-01-01 应是 UTC+8（480 分钟） */
export function isIntlTimezoneUsable(): boolean {
  if (intlUsable !== null) {
    return intlUsable
  }
  try {
    const probe = tzOffsetAt('Asia/Shanghai', Date.UTC(2020, 0, 1, 0, 0, 0))
    intlUsable = probe === 480
  } catch {
    intlUsable = false
  }
  return intlUsable
}

/* ---------- 偏移计算 ---------- */

const formatterCache = new Map<string, Intl.DateTimeFormat>()

function formatterOf(tzId: string): Intl.DateTimeFormat {
  let formatter = formatterCache.get(tzId)
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: tzId,
      hour12: false,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    })
    formatterCache.set(tzId, formatter)
  }
  return formatter
}

/**
 * 某时刻在指定时区的实际偏移（分钟，含夏令时）。
 *
 * <p>做法是把「该时区的墙钟表示」当成 UTC 再与真实时刻相减 ——
 * 这是 JS 里取时区偏移的标准手法（`Intl` 没有直接给偏移的 API）。</p>
 *
 * @returns 偏移分钟数；Intl 不可用时返回 null
 */
export function tzOffsetAt(tzId: string, instant: number): number | null {
  try {
    const parts = formatterOf(tzId).formatToParts(new Date(instant))
    const map: Record<string, number> = {}
    for (const part of parts) {
      if (part.type !== 'literal') {
        map[part.type] = Number(part.value)
      }
    }
    if (!map.year || !map.month || !map.day) {
      return null
    }
    // hour 在部分实现里会用 24 表示 0 点
    const hour = map.hour === 24 ? 0 : map.hour
    const asUtc = Date.UTC(map.year, map.month - 1, map.day, hour, map.minute || 0, map.second || 0)
    return Math.round((asUtc - instant) / 60000)
  } catch {
    return null
  }
}

export interface WallClock {
  year: number
  month: number
  day: number
  hour: number
  minute: number
}

/**
 * 「当地墙钟时间」→ UTC 毫秒时间戳。
 *
 * <p>夏令时期间墙钟与 UTC 的关系不是固定偏移，直接 {@code Date.UTC(...) - stdOffset}
 * 会差一小时（边界附近甚至会落在错误的一侧）。这里用「猜测 → 用猜测时刻的真实偏移修正」
 * 迭代两三次，自动收敛到正确结果 —— 也就不需要预先知道是否处于夏令时。</p>
 *
 * @param stdOffsetMin 该时区的标准偏移（不含夏令时）
 * @returns UTC 毫秒；Intl 不可用时返回 null
 */
export function wallToInstant(tzId: string, wall: WallClock, stdOffsetMin: number): number | null {
  const base = Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute)
  let instant = base - stdOffsetMin * 60000
  for (let i = 0; i < 3; i++) {
    const offset = tzOffsetAt(tzId, instant)
    if (offset === null) {
      return null
    }
    const next = base - offset * 60000
    if (next === instant) {
      return instant
    }
    instant = next
  }
  return instant
}
