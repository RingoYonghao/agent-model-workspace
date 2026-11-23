/**
 * 设备标识与设备指纹。
 *
 * <p><b>为什么需要两个概念</b>：小程序<b>不提供</b>硬件唯一标识（{@code wx.getDeviceInfo}
 * 只有 9 个描述性字段，没有 deviceId / imei / oaid，网上流传的「返回 deviceId」是错的）。
 * 所以只能自己造：</p>
 * <ul>
 *   <li><b>deviceId</b> —— 客户端生成的随机标识，存本地。它是匿名账号的<b>主键</b>，
 *       稳定但有软肋：用户清缓存就没了。</li>
 *   <li><b>fingerprint</b> —— 设备特征的 hash。清缓存后仍在（同一台机器算出来一样），
 *       但区分度低：同型号设备的指纹完全相同。</li>
 * </ul>
 *
 * <p><b>两者定位不能混</b>：指纹只用于「清缓存后缩小候选范围」，服务端还要用 IP、活跃时间
 * 二次确认，且候选必须唯一才认。<b>拿指纹当身份 = 把 A 的档案给 B</b>，那是数据泄露。</p>
 *
 * <p>设计细节见 {@code docs/匿名设备身份与AI配额设计.md} §3.1.5 / §3.2。</p>
 */

/** 本地存储键 */
const DEVICE_KEY = 'device-id'

/**
 * 设备标识格式：{@code d1_<端>_<32位小写hex>}
 *
 * <p>带版本前缀是为了将来换规则时新旧并存（{@code d2_...}），也顺便挡住被写脏的值。</p>
 */
const DEVICE_PATTERN = /^d1_[a-z]{2,4}_[0-9a-f]{32}$/

/** 指纹算法版本：与服务端 {@code member.anonymous.fingerprint-version} 对应，不匹配则不参与找回 */
const FINGERPRINT_VERSION = 1

/** 模块级缓存：同一进程内只解析一次，避免并发首启生成两个 id */
let cached: string | null = null

/** 端标识 */
function platformTag(): string {
  let tag = 'app'
  // #ifdef MP-WEIXIN
  tag = 'mp'
  // #endif
  // #ifdef H5
  tag = 'h5'
  // #endif
  return tag
}

/**
 * 生成 32 位十六进制随机串。
 *
 * <p>优先用基础库 2.15.0+ 的 {@code wx.getRandomValues}（真随机）；不可用时降级为
 * {@code Math.random} 拼接 —— 后者的熵低于 128 bit，但用于「区分设备」已足够，
 * 且不会因某个 API 缺失就让匿名身份完全不可用。</p>
 */
function randomHex32(): string {
  // #ifdef MP-WEIXIN
  try {
    const buffer = new Uint8Array(16)
    // 用 globalThis 取：@dcloudio/types 里没有声明全局 wx，直接写 wx 会 TS2304
    const scope = globalThis as unknown as {
      wx?: { getRandomValues?: (array: Uint8Array) => void }
    }
    scope.wx?.getRandomValues?.(buffer)
    // 全 0 说明 API 存在但没写入（某些模拟环境），按失败处理
    if (buffer.some((byte) => byte !== 0)) {
      return Array.from(buffer, (byte) => byte.toString(16).padStart(2, '0')).join('')
    }
  } catch {
    // 低版本基础库没有该 API，走下面的降级
  }
  // #endif
  let result = ''
  while (result.length < 32) {
    result += Math.random().toString(16).slice(2)
  }
  return result.slice(0, 32)
}

/**
 * 取设备标识（不存在或格式非法时生成并持久化）。
 *
 * <p><b>同步函数 + 模块级缓存</b>：并发首启时如果两次调用各自「读空 → 生成 → 写」，
 * 会生成两个 id，后写的覆盖前写的，而先签发出去的 token 已经绑了被丢弃的那个。
 * 缓存让整个进程内只生成一次。</p>
 */
export function getOrCreateDeviceId(): string {
  if (cached !== null) {
    return cached
  }
  let saved = ''
  try {
    saved = String(uni.getStorageSync(DEVICE_KEY) || '')
  } catch {
    saved = ''
  }
  // 只有格式合法才复用：被写脏、或是旧版本裸 UUID，都按新规则重新生成
  if (DEVICE_PATTERN.test(saved)) {
    cached = saved
    return cached
  }
  const created = `d1_${platformTag()}_${randomHex32()}`
  try {
    uni.setStorageSync(DEVICE_KEY, created)
  } catch {
    // 存储失败不阻断：本次会话内仍可用，只是下次启动会再生成一个
  }
  cached = created
  return cached
}

/**
 * 用服务端返回的设备标识覆盖本地值。
 *
 * <p>指纹找回命中时，服务端返回的是<b>原 deviceId</b>。存下它之后，下次启动就走
 * 「精确匹配」而不是「指纹猜测」—— 一次找回即长期稳定。不调用它的话，用户每清一次缓存
 * 都要依赖一次猜测，误差会累积。</p>
 */
export function applyResolvedDeviceId(resolved?: string | null): void {
  if (!resolved || !DEVICE_PATTERN.test(resolved)) {
    return
  }
  cached = resolved
  try {
    uni.setStorageSync(DEVICE_KEY, resolved)
  } catch {
    // 忽略：缓存里已经是这个值，存储失败只影响下次启动
  }
}

/* ==================== 设备指纹 ==================== */

/** 指纹采集结果 */
export interface DeviceFingerprint {
  /** 主指纹：只含稳定字段，用于「清缓存后找回」 */
  fpStable: string
  /** 副指纹：含系统 / 分辨率等易变字段，用于判断设备漂移程度 */
  fpFull: string
  /** 算法版本 */
  fingerprintVersion: number
  platform: string
  brand: string
  model: string
}

/** 小写去空白 */
function normalize(value?: string | null): string {
  return String(value ?? '').trim().toLowerCase()
}

/**
 * 系统版本只保留主版本号。
 *
 * <p>{@code iOS 17.4.1} → {@code ios17}：小版本升级很频繁，若计入指纹，用户每次
 * 系统更新都会「换一台设备」，找回率会断崖式下降。</p>
 */
function systemMajor(raw?: string | null): string {
  const text = normalize(raw)
  if (!text) {
    return ''
  }
  const matched = text.match(/^([a-z]+)\s*([0-9]+)/)
  return matched ? `${matched[1]}${matched[2]}` : text
}

/**
 * 16 位十六进制 hash（两轮 FNV-1a 变体拼接）。
 *
 * <p><b>为什么不用 SHA-256</b>：小程序没有 {@code crypto.subtle}，引一个 JS 实现要几 KB
 * 且是同步计算。指纹不是安全用途（服务端只用它缩小候选，还会二次确认），
 * 32 位碰撞率对本场景完全够用。</p>
 */
function hash16(input: string): string {
  let h1 = 0x811c9dc5 >>> 0
  let h2 = 0x9e3779b9 >>> 0
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i)
    h1 = Math.imul(h1 ^ code, 0x01000193) >>> 0
    h2 = Math.imul(h2 ^ (code + i + 1), 0x85ebca6b) >>> 0
  }
  return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0')
}

/**
 * 采集设备指纹。
 *
 * @returns 采集失败或处于开发者工具时返回 {@code null}（不参与找回，但匿名身份照常工作）
 */
export function collectFingerprint(): DeviceFingerprint | null {
  let info: UniApp.GetSystemInfoResult
  try {
    info = uni.getSystemInfoSync()
  } catch {
    return null
  }
  const platform = normalize(info.platform)
  /*
   * 开发者工具上所有「设备」的系统信息完全一致，采集出来会让所有开发者共用同一个指纹 ——
   * 一旦有人触发找回，就会命中别人的账号。直接不采集是最安全的处理。
   */
  if (!platform || platform === 'devtools') {
    return null
  }
  const brand = normalize(info.brand)
  const model = normalize(info.model)
  // 新机型刚上市时 model 可能是 unknown，当成特征会把一整批不同机型撞在一起
  const safeModel = model === 'unknown' ? '' : model
  const ratio = String(Math.round((info.pixelRatio || 0) * 100) / 100)
  const screen = `${Math.round(info.screenWidth || 0)}x${Math.round(info.screenHeight || 0)}`

  const stable = [brand, safeModel, platform, ratio].join('|')
  const full = [stable, systemMajor(info.system), screen].join('|')
  return {
    fpStable: hash16(stable),
    fpFull: hash16(full),
    fingerprintVersion: FINGERPRINT_VERSION,
    platform,
    brand,
    model: safeModel
  }
}
