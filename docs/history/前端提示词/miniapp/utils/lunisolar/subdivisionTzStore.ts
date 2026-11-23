import { computed, reactive } from 'vue'
import { getSubdivisionTz, type RemoteSubdivisionTz, type SubdivisionTzListResp } from '@/api/subdivisionTz'
import { SUBDIVISION_TZ, toSubdivisionTable, type SubdivisionTzRule } from '@/utils/lunisolar/subdivisionTz'

/**
 * 行政区时区映射的「远端 + 内置」两层来源。
 *
 * <p><b>远端整体替换内置，不做合并</b>：服务端返回的是全量快照，
 * 表里下线的记录不会出现在 {@code items} 里。做成合并的话「下线」就没有表达方式 ——
 * 客户端会永远保留内置的那一条。</p>
 *
 * <p><b>必须保留内置兜底</b>：推断时区发生在选出生地那一刻，断网 / 接口挂掉时
 * 不能「推断不出时区」—— 那会让海外出生的时间轴整体错几小时。
 * 内置表覆盖 72 条，已经能支撑绝大多数场景。</p>
 *
 * <p><b>为什么用 {@code initialized} 而不是 {@code items.length > 0}</b>：</p>
 * <ul>
 *   <li>表从未初始化（{@code totalRows = 0}）→ 用内置；</li>
 *   <li>全部被下线（{@code totalRows > 0} 且 {@code items} 为空）→ 用空表，
 *       所有地区退回经度推断。</li>
 * </ul>
 */

// v2：远端响应的字段名由 areaNodeId 改为 regionCode（统一存 system_region.code）。
// 旧缓存里没有 regionCode，继续读会让编码匹配静默失效，所以换 key 强制重新拉取。
const STORAGE_KEY = 'app.subdivision-tz.v2'

const state = reactive<{ table: Record<string, SubdivisionTzRule>; initialized: boolean }>({
  table: {},
  initialized: false
})

let loaded = false
let inflight: Promise<void> | null = null

/** 单条映射的必备字段；残缺记录会被剔除（缺 tzIds 会导致选点拿到空候选） */
function isValidItem(item: unknown): item is RemoteSubdivisionTz {
  const row = item as RemoteSubdivisionTz
  return (
    !!row &&
    typeof row.countryName === 'string' &&
    typeof row.subdivision === 'string' &&
    Array.isArray(row.tzIds) &&
    row.tzIds.length > 0
  )
}

/**
 * 校验响应。
 *
 * <p>{@code items} 允许为空（全部下线的合法状态），但 {@code totalRows}
 * 必须存在且非负，否则无法区分「未初始化」与「全部下线」，整份响应作废。</p>
 */
function isValidResp(resp: unknown): resp is SubdivisionTzListResp {
  if (!resp || typeof resp !== 'object') {
    return false
  }
  const { items, totalRows } = resp as SubdivisionTzListResp
  return Number.isFinite(totalRows) && (totalRows as number) >= 0 && Array.isArray(items) && items.every(isValidItem)
}

/**
 * 当前生效的行政区映射表。
 *
 * <p>{@code initialized} 为 true 时以远端为权威（即使为空）；false 时用内置 ——
 * 后者对应「接口失败」与「表未初始化」两种情况。</p>
 */
export const activeSubdivisionTz = computed<Record<string, SubdivisionTzRule>>(() =>
  state.initialized ? state.table : SUBDIVISION_TZ
)

/** 映射来源，供排查（`remote` / `builtin`） */
export const subdivisionTzSource = computed<'remote' | 'builtin'>(() =>
  state.initialized ? 'remote' : 'builtin'
)

function readCache(): void {
  try {
    const raw = uni.getStorageSync(STORAGE_KEY) as unknown
    if (isValidResp(raw)) {
      state.table = toSubdivisionTable(raw.items)
      state.initialized = raw.totalRows > 0
    }
  } catch {
    // 缓存损坏按「无缓存」处理
  }
}

/**
 * 预热映射表。
 *
 * <p>失败时不置 {@code loaded}：下次调用还能重试。数据量 < 10KB，
 * 不做版本协商 —— 每次冷启动拉一次的成本可以忽略。</p>
 */
export function loadSubdivisionTz(force = false): Promise<void> {
  if (inflight) {
    return inflight
  }
  if (loaded && !force) {
    return Promise.resolve()
  }
  readCache()
  inflight = (async () => {
    try {
      const resp = await getSubdivisionTz()
      if (isValidResp(resp)) {
        state.table = toSubdivisionTable(resp.items)
        state.initialized = resp.totalRows > 0
        try {
          uni.setStorageSync(STORAGE_KEY, resp)
        } catch {
          // 存储写满：内存里的值仍然可用
        }
      }
      loaded = true
    } catch {
      // 网络失败：保持缓存 / 内置表，不打断用户
    }
  })().finally(() => {
    inflight = null
  })
  return inflight
}

/** 仅供测试 / 调试：清空远端映射、回到内置 */
export function resetSubdivisionTz(): void {
  state.table = {}
  state.initialized = false
  loaded = false
  inflight = null
}
