import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { describe, expect, it, vi } from 'vitest'

/**
 * 六爻提示词 golden（C1.2：搬迁验收用）。
 *
 * <p>六爻的排版最琐碎（世应/动爻/伏神/月破/变卦位/爻序反转），逐字比对的价值最高。</p>
 */

vi.mock('@/env', () => ({
  insightRouteConfig: () => ({}),
  insightSections: () => ({}),
}))
vi.mock('@/ai/insight-sections', () => ({ sectionsFor: () => [] }))

const { buildLiuYaoPrompt } = await import('./prompt')

const FIXTURE = fileURLToPath(new URL('./__fixtures__/liuyao-chart.json', import.meta.url))
const GOLDEN = fileURLToPath(new URL('./__fixtures__/liuyao-prompt.golden.txt', import.meta.url))

describe('六爻提示词 golden', () => {
  it('与固化文本逐字一致', () => {
    const chart = JSON.parse(readFileSync(FIXTURE, 'utf8'))
    const prompt = buildLiuYaoPrompt(
      chart,
      {
        matter: '问跳槽时机',
        matterType: '事业',
        matterSubType: '求职',
        name: '示例',
        gender: 'female',
        date: '2026-11-05 09:20',
        method: 'coins',
      },
      [{ title: '一句话结论' }, { title: '盘面要点' }, { title: '建议' }],
    )

    if (process.env.GOLDEN_UPDATE === '1') {
      writeFileSync(GOLDEN, prompt, 'utf8')
      return
    }
    expect(prompt).toBe(readFileSync(GOLDEN, 'utf8'))
  })
})
