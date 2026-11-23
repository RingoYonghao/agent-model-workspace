import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { describe, expect, it, vi } from 'vitest'

/**
 * 奇门提示词 golden（C1.2）。九宫按 4/9/2 · 3/5/7 · 8/1/6 排布，
 * 每宫的「有什什么写什么」规则最琐碎，逐字比对价值最高。
 */

vi.mock('@/env', () => ({
  insightRouteConfig: () => ({}),
  insightSections: () => ({}),
}))
vi.mock('@/ai/insight-sections', () => ({ sectionsFor: () => [] }))

const { buildQimenPrompt } = await import('./prompt')

const FIXTURE = fileURLToPath(new URL('./__fixtures__/qimen-chart.json', import.meta.url))
const GOLDEN = fileURLToPath(new URL('./__fixtures__/qimen-prompt.golden.txt', import.meta.url))

describe('奇门提示词 golden', () => {
  it('与固化文本逐字一致', () => {
    const chart = JSON.parse(readFileSync(FIXTURE, 'utf8'))
    const prompt = buildQimenPrompt(
      chart,
      { matter: '问合作能否成', matterType: '事业', matterSubType: '合作', name: '示例', gender: 'male', place: '杭州' },
      [{ title: '一句话结论' }, { title: '用神分析' }, { title: '建议' }],
    )

    if (process.env.GOLDEN_UPDATE === '1') {
      writeFileSync(GOLDEN, prompt, 'utf8')
      return
    }
    expect(prompt).toBe(readFileSync(GOLDEN, 'utf8'))
  })
})
