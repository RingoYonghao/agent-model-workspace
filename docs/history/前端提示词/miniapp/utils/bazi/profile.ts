import type { BaziProfile } from '@/utils/lunisolar/types'

/**
 * 命例库 —— 八字模块的统一存储层。
 *
 * <p><b>扩展性</b>：起步用本地 storage（uni.setStorageSync），接口保持「可换实现」：
 * 后续接服务端（云同步 / 八字库 / 热门名人八字）时，把本文件内部实现换成 HTTP 调用即可，
 * 页面层不感知存储位置。</p>
 *
 * <p>内建「分组 / 标签备注 / 按称呼搜索」—— 对应参考 App 的「选择分组」与顶部
 * 「搜索八字库」：搜索框将来直接换成调 {@link searchProfiles} 的服务端版本。</p>
 */

const KEY = 'bazi:profiles'

function loadAll(): BaziProfile[] {
  try {
    const raw = uni.getStorageSync(KEY)
    return raw ? (JSON.parse(raw) as BaziProfile[]) : []
  } catch {
    return []
  }
}

function saveAll(list: BaziProfile[]): void {
  uni.setStorageSync(KEY, JSON.stringify(list))
}

let seq = 0

export function listProfiles(): BaziProfile[] {
  // 新的在前
  return loadAll().sort((a, b) => b.createdAt - a.createdAt)
}

export function getProfile(id: string): BaziProfile | undefined {
  return loadAll().find((p) => p.id === id)
}

export function saveProfile(profile: Omit<BaziProfile, 'id' | 'createdAt'>): BaziProfile {
  const list = loadAll()
  const saved: BaziProfile = {
    ...profile,
    id: `bp-${Date.now().toString(36)}-${(seq++).toString(36)}`,
    createdAt: Date.now()
  }
  list.push(saved)
  saveAll(list)
  return saved
}

export function deleteProfile(id: string): void {
  saveAll(loadAll().filter((p) => p.id !== id))
}

/** 按称呼 / 标签 / 分组模糊搜索（大小写不敏感的包含匹配） */
export function searchProfiles(keyword: string): BaziProfile[] {
  const kw = keyword.trim().toLowerCase()
  if (!kw) {
    return listProfiles()
  }
  return listProfiles().filter((p) =>
    [p.name, p.remark, p.group].some((s) => s && s.toLowerCase().includes(kw))
  )
}

/** 所有已用分组（供「选择分组」弹层） */
export function listGroups(): string[] {
  return [...new Set(loadAll().map((p) => p.group).filter(Boolean))]
}
