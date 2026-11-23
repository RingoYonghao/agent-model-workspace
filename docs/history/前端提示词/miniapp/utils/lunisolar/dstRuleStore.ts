import { computed, reactive } from 'vue'
import { getDstRules, type DstRuleListResp, type RemoteDstRule } from '@/api/dstRule'
import { BUILTIN_DST_RULES, type DstRule } from '@/utils/lunisolar/dst'

/**
 * 夏令时规则的「远端 + 内置」两层来源。
 *
 * <p><b>为什么远端规则是整体替换而不是增量合并</b>：服务端返回的是全量快照
 * （表里停用 / 下线的规则不会出现在 {@code rules} 里）。如果做成合并，
 * 「停用」就没有表达方式 —— 客户端会永远保留内置的那一条。</p>
 *
 * <p><b>为什么必须保留内置兜底</b>：排盘在本地完成，断网 / 接口挂掉时不能
 * 「判断不出夏令时」—— 那会让出生时间整体偏 1 小时，比不显示这个开关更糟。</p>
 *
 * <p><b>为什么用 {@code initialized} 而不是 {@code rules.length > 0}</b>：</p>
 * <ul>
 *   <li>规则表没初始化（{@code totalRows = 0}）→ 用内置；</li>
 *   <li>规则被全部下线（{@code totalRows > 0} 且 {@code rules} 为空）→ 用空规则集，
 *       判定结果为「无法自动判断」，界面引导手动确认。</li>
 * </ul>
 * 这两种都表现为空数组，只看长度会把「全部下线」误解成「恢复全部规则」。
 */

const STORAGE_KEY = 'app.dst-rules.v2'

const state = reactive<{ rules: DstRule[]; initialized: boolean }>({
  rules: [],
  initialized: false
})

let loaded = false
let inflight: Promise<void> | null = null

/** 单条规则的基本形状：残规则比没有规则更危险（缺 start 会让解析抛错，打断整条判定链） */
function isValidRule(rule: unknown): rule is RemoteDstRule {
  const item = rule as RemoteDstRule
  if (
    !item ||
    typeof item.dstGroupCode !== 'string' ||
    !Array.isArray(item.tzIds) ||
    item.tzIds.length === 0 ||
    !Number.isFinite(item.yearFrom)
  ) {
    return false
  }
  // 「确定无 DST」声明行没有 start/end；DST 周期行两者都必须有
  if (item.kind === 1) {
    return true
  }
  return (
    !!item.start &&
    typeof item.start.month === 'number' &&
    !!item.end &&
    typeof item.end.month === 'number'
  )
}

/**
 * 校验响应。
 *
 * <p>{@code rules} 允许是空数组（全部下线的合法状态），但 {@code totalRows}
 * 必须存在且非负，否则无法区分「未初始化」与「全部下线」，整份响应作废。</p>
 */
function isValidResp(resp: unknown): resp is DstRuleListResp {
  if (!resp || typeof resp !== 'object') {
    return false
  }
  const { rules, totalRows } = resp as DstRuleListResp
  return (
    Number.isFinite(totalRows) &&
    (totalRows as number) >= 0 &&
    Array.isArray(rules) &&
    rules.every(isValidRule)
  )
}

/**
 * 当前生效规则。
 *
 * <p>{@code initialized} 为 true 时以远端为权威（即使为空）；false 时用内置 ——
 * 后者对应「接口失败」与「规则表未初始化」两种情况。</p>
 */
export const activeDstRules = computed<DstRule[]>(() =>
  state.initialized ? state.rules : BUILTIN_DST_RULES
)

/** 规则来源，供界面标注（`remote` / `builtin`） */
export const dstRulesSource = computed<'remote' | 'builtin'>(() =>
  state.initialized ? 'remote' : 'builtin'
)

function readCache(): void {
  try {
    const raw = uni.getStorageSync(STORAGE_KEY) as unknown
    if (isValidResp(raw)) {
      state.rules = raw.rules
      // 缓存里 totalRows 可能为 0（当时表未初始化），此时继续走内置
      state.initialized = raw.totalRows > 0
    }
  } catch {
    // 缓存损坏按「无缓存」处理
  }
}

/**
 * 预热规则。
 *
 * <p>失败时不置 {@code loaded}：下次调用还能重试。规则只有几条，
 * 不做版本协商 —— 每次冷启动拉一次的成本可以忽略。</p>
 */
export function loadDstRules(force = false): Promise<void> {
  if (inflight) {
    return inflight
  }
  if (loaded && !force) {
    return Promise.resolve()
  }
  readCache()
  inflight = (async () => {
    try {
      const resp = await getDstRules()
      if (isValidResp(resp)) {
        state.rules = resp.rules
        state.initialized = resp.totalRows > 0
        try {
          uni.setStorageSync(STORAGE_KEY, resp)
        } catch {
          // 存储写满：内存里的值仍然可用
        }
      }
      loaded = true
    } catch {
      // 网络失败：保持缓存 / 内置规则，不打断用户
    }
  })().finally(() => {
    inflight = null
  })
  return inflight
}

/** 仅供测试 / 调试：清空远端规则、回到内置 */
export function resetDstRules(): void {
  state.rules = []
  state.initialized = false
  loaded = false
  inflight = null
}
