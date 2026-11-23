import { reactive } from 'vue'
import { getMiniappConfig } from '@/api/config'

/**
 * 小程序远端配置的客户端读取层。
 *
 * <p><b>三层兜底，任何一层挂了都不能影响功能</b>：</p>
 * <ol>
 *   <li>远端配置（后台可改，无需发版）；</li>
 *   <li>本地 storage 缓存（弱网 / 冷启动时先用上次的值）；</li>
 *   <li>代码里的 {@link DEFAULTS}（必须与表里的 default_value 一致）。</li>
 * </ol>
 *
 * <p><b>读取是同步的</b>：界面渲染时不该为了一个开关去 await。
 * 所以启动时调用一次 {@link loadAppConfig} 预热，之后全部走 {@link getAppConfig} 同步读。</p>
 */

const STORAGE_KEY = 'app.remote-config.v2'

/** 缓存新鲜期：这段时间内直接信任本地缓存，不发请求 */
const FRESH_MS = 5 * 60 * 1000

/** 失败重试间隔（指数退避）；用完就放弃本次会话，等下次冷启动 */
const RETRY_DELAYS = [5000, 20000]

/** 代码内置默认值：与 miniapp_config.default_value 保持一致 */
const DEFAULTS: Record<string, string | number | boolean> = {
  'dst.strategy': 'mixed',
  'dst.overridable': true
}

/**
 * 当前生效值（远端 + 本地缓存 + 默认值合并后的结果）。
 *
 * <p><b>必须是响应式的</b>：界面里的 computed（如夏令时判定）依赖这些配置，
 * 配置异步到达后要能自动重算。用普通对象会导致「配置已更新、界面还是旧值」——
 * 这类问题在弱网下很难复现，排查成本极高。</p>
 */
const state = reactive<Record<string, string | number | boolean>>({ ...DEFAULTS })

/** 是否已经拿到过可信数据（远端成功或新鲜缓存） */
let loaded = false
/** 连续失败次数，用于退避；成功后归零 */
let retryCount = 0
/**
 * 正在进行中的请求。
 *
 * <p>页面里可能有多个组件同时调 {@link loadAppConfig}（卡片、启动预热…），
 * 没有这个锁的话每个调用都会发一次请求，而且后返回的那个会覆盖先返回的结果 ——
 * 弱网下响应顺序不确定，等于随机选一份配置。同一时刻只允许一个请求在飞。</p>
 */
let inflight: Promise<void> | null = null

/** 本地缓存结构 */
interface ConfigCache {
  version?: number
  fetchedAt?: number
  items?: Record<string, string | number | boolean>
}

/** 用新值整体替换（先清空旧键，避免远端删掉的配置残留在本地） */
function replaceAll(items: Record<string, string | number | boolean>): void {
  for (const key of Object.keys(state)) {
    delete state[key]
  }
  Object.assign(state, DEFAULTS, items)
}

/** 当前端标识，与后端 miniapp_config.client 的取值对齐 */
function detectClient(): string {
  let client = 'all'
  // #ifdef MP-WEIXIN
  client = 'mp-weixin'
  // #endif
  // #ifdef H5
  client = 'h5'
  // #endif
  // #ifdef APP-PLUS
  client = 'app'
  // #endif
  return client
}

function readCache(): ConfigCache | null {
  try {
    const raw = uni.getStorageSync(STORAGE_KEY) as ConfigCache | ''
    if (raw && typeof raw === 'object' && raw.items && typeof raw.items === 'object') {
      return raw
    }
  } catch {
    // 缓存损坏按「无缓存」处理
  }
  return null
}

function writeCache(version: number | undefined, items: Record<string, string | number | boolean>): void {
  try {
    uni.setStorageSync(STORAGE_KEY, { version, fetchedAt: Date.now(), items })
  } catch {
    // 存储写满 / 隐私模式：忽略，内存里的值仍然可用
  }
}

/** 拉取远端配置；`sinceVersion` 有值时服务端可只回版本号（不传 items） */
async function fetchConfig(sinceVersion?: number): Promise<void> {
  try {
    const resp = await getMiniappConfig(detectClient(), sinceVersion)
    if (resp.notModified) {
      // 服务端版本未变：沿用本地 items，只刷新时间戳，避免下次又请求
      const cached = readCache()
      writeCache(resp.version, cached?.items || {})
    } else {
      const items = resp.items || {}
      replaceAll(items)
      writeCache(resp.version, items)
    }
    loaded = true
    retryCount = 0
  } catch {
    // 失败不置 loaded：让下次调用还能重试；同时按退避安排一次自动重试
    scheduleRetry()
  }
}

function scheduleRetry(): void {
  if (retryCount >= RETRY_DELAYS.length) {
    return
  }
  const delay = RETRY_DELAYS[retryCount]
  retryCount += 1
  setTimeout(() => {
    void fetchConfig(lastKnownVersion())
  }, delay)
}

/** 本地缓存里的版本号（没有则 undefined，表示拉全量） */
let cachedVersion: number | undefined

function lastKnownVersion(): number | undefined {
  return cachedVersion
}

/**
 * 预热配置。
 *
 * @param force 为 true 时忽略「缓存新鲜期」，强制请求（后台改完想立刻看到效果时用）
 */
export function loadAppConfig(force = false): Promise<void> {
  // 已有请求在飞：直接复用，不再发第二次
  if (inflight) {
    return inflight
  }
  inflight = doLoad(force).finally(() => {
    inflight = null
  })
  return inflight
}

async function doLoad(force: boolean): Promise<void> {
  if (loaded && !force) {
    return
  }
  const cached = readCache()
  if (cached?.items) {
    replaceAll(cached.items)
    cachedVersion = cached.version
  }

  // 缓存还新鲜且非强制：直接用，不发请求
  if (!force && cached?.fetchedAt && Date.now() - cached.fetchedAt < FRESH_MS) {
    loaded = true
    return
  }

  await fetchConfig(cached?.version)
}

/** 同步读配置值（在 computed 中调用会自动建立响应式依赖） */
export function getAppConfig<T extends string | number | boolean>(key: string, fallback: T): T {
  const value = state[key]
  return (value === undefined || value === null ? fallback : value) as T
}

/** 读布尔配置（字符串 'false' 也按 false 处理，防止后台手填成字符串） */
export function getAppConfigBool(key: string, fallback: boolean): boolean {
  const value = state[key]
  if (typeof value === 'boolean') {
    return value
  }
  if (typeof value === 'string') {
    return value.trim().toLowerCase() !== 'false' && value.trim() !== '0'
  }
  if (typeof value === 'number') {
    return value !== 0
  }
  return fallback
}

/** 仅供测试 / 调试：重置到默认值 */
export function resetAppConfig(): void {
  replaceAll({})
  loaded = false
  retryCount = 0
  cachedVersion = undefined
}
