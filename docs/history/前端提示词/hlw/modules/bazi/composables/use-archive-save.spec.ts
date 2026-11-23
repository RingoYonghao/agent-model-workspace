import { describe, expect, it, vi, beforeEach } from 'vitest'
import { ref } from 'vue'

import type { BaziPanChart, PanCastResponse } from '../api/pan'
import type { BaziPanFormState } from './use-bazi-pan'

const createArchive = vi.fn()
vi.mock('@/archive/api', () => ({
  createArchive: (...args: unknown[]) => createArchive(...args),
}))

const session = { isAuthenticated: () => true }
vi.mock('@/session', () => ({
  session,
  isMemberIdentity: true,
  isPreviewIdentity: false,
}))

const { useArchiveSave } = await import('./use-archive-save')

/** 只造 buildArchivePayload 会读到的字段，其余用不到 */
const FORM = {
  name: '',
  gender: 'male',
  calendar: 'solar',
  year: 1990,
  month: 8,
  day: 15,
  hour: 15,
  minute: 0,
  placeMode: 'area',
  place: { code: '310000', name: '上海市', longitude: 121.47, longitudeSource: 'manual' },
  tzId: 'Asia/Shanghai',
  groupName: '',
  tagIds: [],
  remark: '',
} as unknown as BaziPanFormState

const RESPONSE = {
  chart: {
    chart: { solar: { year: 1990, month: 8, day: 15, hour: 15, minute: 0 } },
    detail: { trueSolar: { applied: false, offsetMinutes: 0 } },
  },
} as unknown as PanCastResponse<BaziPanChart>

/**
 * 「保存到档案」的成功态在本地预览环境无法点出来（预览模式没有登录环节），
 * 所以这里直接测状态机：成功、失败、重复点击、换盘后重置。
 */
describe('保存到档案', () => {
  beforeEach(() => {
    createArchive.mockReset()
  })

  it('成功后记下档案 id，按钮据此显示「已保存」', async () => {
    createArchive.mockResolvedValue('archive-1')
    const { savedId, saving, error, save } = useArchiveSave(FORM, ref(RESPONSE))

    const ok = await save('张三')

    expect(ok).toBe(true)
    expect(savedId.value).toBe('archive-1')
    expect(saving.value).toBe(false)
    expect(error.value).toBe('')
  })

  it('同一张盘再点一次不再发请求 —— 否则档案页会出现两条一模一样的记录', async () => {
    createArchive.mockResolvedValue('archive-1')
    const { save } = useArchiveSave(FORM, ref(RESPONSE))

    await save('张三')
    const ok = await save('张三')

    expect(ok).toBe(true)
    expect(createArchive).toHaveBeenCalledTimes(1)
  })

  it('失败时把后端原话展示出来，且不留成功态', async () => {
    createArchive.mockRejectedValue(new Error('档案名称已存在'))
    const { savedId, saving, error, save } = useArchiveSave(FORM, ref(RESPONSE))

    const ok = await save('张三')

    expect(ok).toBe(false)
    expect(savedId.value).toBeNull()
    expect(saving.value).toBe(false)
    expect(error.value).toBe('档案名称已存在')
  })

  it('换了一张盘，旧的成功态失效，可以再存一次', async () => {
    createArchive.mockResolvedValue('archive-1')
    const response = ref(RESPONSE)
    const { savedId, save } = useArchiveSave(FORM, response)

    await save('张三')
    response.value = { ...RESPONSE }
    await Promise.resolve()
    expect(savedId.value).toBeNull()

    createArchive.mockResolvedValue('archive-2')
    await save('张三')
    expect(savedId.value).toBe('archive-2')
  })

  it('还没排盘时点保存什么都不做', async () => {
    const { save } = useArchiveSave(FORM, ref(null))
    expect(await save('张三')).toBe(false)
    expect(createArchive).not.toHaveBeenCalled()
  })

  it('预览身份下按钮禁用：canSave 为 false', async () => {
    const { canSave } = useArchiveSave(FORM, ref(RESPONSE))
    expect(canSave.value).toBe(true)

    session.isAuthenticated = () => false
    expect(useArchiveSave(FORM, ref(RESPONSE)).canSave.value).toBe(false)
    session.isAuthenticated = () => true
  })

  it('落库的是用户填的墙钟，并按出生当年的实际偏移换算（1990-08 中国在夏令时）', async () => {
    createArchive.mockResolvedValue('archive-1')
    const { save } = useArchiveSave(FORM, ref(RESPONSE))

    await save('张三')

    const payload = createArchive.mock.calls[0]?.[0] as {
      eventTime: number
      birthInput: string
      utcOffsetMin: number
      tzId: string
      dst: number
    }
    // 1990-08-15 15:00 墙钟，当年中国行夏令时（UTC+9）→ 06:00Z
    expect(payload.eventTime).toBe(Date.UTC(1990, 7, 15, 6, 0, 0))
    expect(payload.utcOffsetMin).toBe(540)
    expect(payload.dst).toBe(1)
    expect(payload.birthInput).toBe(
      JSON.stringify({ solar: { year: 1990, month: 8, day: 15, hour: 15, minute: 0 } }),
    )
    expect(payload.tzId).toBe('Asia/Shanghai')
  })
})
