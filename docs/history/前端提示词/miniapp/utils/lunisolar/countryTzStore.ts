import { computed, reactive } from 'vue'
import { getCountryTz, type SystemCountryTz, type SystemCountryTzList } from '@/api/systemArea'

/**
 * 国家 → 时区映射的远端缓存。
 *
 * <p><b>与 {@code subdivisionTzStore} / {@code dstRuleStore} 的关键差别：没有内置兜底</b>。
 * 那两张表都有「断网也能排盘」的硬要求（选出生地时立刻要出结论），而国家时区已经
 * 明确迁入远端表 —— 内置副本删除后，拿不到就退回经度推断。这是有意的取舍：
 * 两份副本靠人肉同步漂移过一次（译名与 id 都出过问题），不如只留一个权威源。</p>
 *
 * <p><b>为什么还要 storage 缓存</b>：回显档案时地区树可能还没加载，此时
 * {@code countryTz} 只能从缓存来。缓存是「上次拿到的快照」，比「什么都没有」更接近真相，
 * 且 60 秒级的数据变更对它没有意义（国家时区十年一变）。</p>
 *
 * <p><b>与地区树 {@code tzIds} 的关系</b>：树节点自带当前值，调用方优先用它；
 * 本 store 是「手上没有节点」时的来源（档案回显、常用出生地反显）。</p>
 */

// v1：字段由「国家中文名做 key」改为 countryCode，旧缓存键结构不同，换 key 强制重拉
const STORAGE_KEY = 'app.country-tz.v1'

const state = reactive<{
  table: Record<string, string[]>
  /** 是否拿到过远端快照：区分「表未初始化」与「全部下线」（后者 table 为空但 initialized=true） */
  initialized: boolean
}>({
  table: {},
  initialized: false
})

let loaded = false
let inflight: Promise<void> | null = null

/** 单条映射的形状校验：缺 countryCode 或数组为空的行直接丢弃 */
function isValidItem(item: unknown): item is SystemCountryTz {
  const row = item as SystemCountryTz
  return (
    !!row &&
    typeof row.countryCode === 'string' &&
    row.countryCode.length > 0 &&
    Array.isArray(row.tzIds) &&
    row.tzIds.length > 0
  )
}

/**
 * 校验响应。
 *
 * <p>{@code items} 允许为空（全部下线的合法状态），但 {@code totalRows} 必须存在，
 * 否则无法区分「未初始化」与「全部下线」，整份响应作废。</p>
 */
function isValidResp(resp: unknown): resp is SystemCountryTzList {
  if (!resp || typeof resp !== 'object') {
    return false
  }
  const { items, totalRows } = resp as SystemCountryTzList
  return Number.isFinite(totalRows) && (totalRows as number) >= 0 && Array.isArray(items)
}

function toTable(items: SystemCountryTz[]): Record<string, string[]> {
  const table: Record<string, string[]> = {}
  for (const item of items) {
    if (isValidItem(item)) {
      table[item.countryCode] = item.tzIds
    }
  }
  return table
}

/** 当前生效的映射表（只读使用，不要在调用方原地改） */
export const activeCountryTz = computed<Record<string, string[]>>(() => state.table)

/** 数据来源，供排查（`remote` / `empty`） */
export const countryTzSource = computed<'remote' | 'empty'>(() => (state.initialized ? 'remote' : 'empty'))

function readCache(): void {
  try {
    const raw = uni.getStorageSync(STORAGE_KEY) as unknown
    if (isValidResp(raw)) {
      state.table = toTable(raw.items)
      state.initialized = raw.totalRows > 0
    }
  } catch {
    // 缓存损坏按「无缓存」处理
  }
}

/**
 * 预热映射表。
 *
 * <p>失败时不置 {@code loaded}：下次调用还能重试。数据量 < 10KB，不做版本协商 ——
 * 每次冷启动拉一次的成本可以忽略。</p>
 */
export function loadCountryTz(force = false): Promise<void> {
  if (inflight) {
    return inflight
  }
  if (loaded && !force) {
    return Promise.resolve()
  }
  readCache()
  inflight = (async () => {
    try {
      const resp = await getCountryTz()
      if (isValidResp(resp)) {
        state.table = toTable(resp.items)
        state.initialized = resp.totalRows > 0
        try {
          uni.setStorageSync(STORAGE_KEY, resp)
        } catch {
          // 存储写满：内存里的值仍然可用
        }
      }
      loaded = true
    } catch {
      // 网络失败：保持缓存 / 空表，调用方退回经度推断
    }
  })().finally(() => {
    inflight = null
  })
  return inflight
}

/** 仅供测试 / 调试：清空缓存 */
export function resetCountryTz(): void {
  state.table = {}
  state.initialized = false
  loaded = false
  inflight = null
}
