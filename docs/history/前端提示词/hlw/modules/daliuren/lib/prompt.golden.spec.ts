import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { describe, expect, it, vi } from 'vitest'

/**
 * 大六壬提示词 golden（C1.2：搬迁验收用）。
 *
 * <p>更新：{@code GOLDEN_UPDATE=1 pnpm --filter @hlw/pc test prompt.golden}，只在有意改提示词时用。</p>
 */

vi.mock('@/env', () => ({
  insightRouteConfig: () => ({}),
  insightSections: () => ({}),
}))
vi.mock('@/ai/insight-sections', () => ({ sectionsFor: () => [] }))

const { buildDaliurenPrompt } = await import('./prompt')

const FIXTURE = fileURLToPath(new URL('./__fixtures__/dlr-chart.json', import.meta.url))
const GOLDEN = fileURLToPath(new URL('./__fixtures__/dlr-prompt.golden.txt', import.meta.url))

describe('大六壬提示词 golden', () => {
  it('与固化文本逐字一致', () => {
    const chart = JSON.parse(readFileSync(FIXTURE, 'utf8'))
    const prompt = buildDaliurenPrompt(
      chart,
      { matter: '问事业去留', matterType: '事业', matterSubType: '求职', name: '示例', gender: 'male', place: '杭州' },
      [{ title: '课体与气势' }, { title: '事之始终' }, { title: '趋避建议' }],
    )

    if (process.env.GOLDEN_UPDATE === '1') {
      writeFileSync(GOLDEN, prompt, 'utf8')
      return
    }
    expect(prompt).toBe(readFileSync(GOLDEN, 'utf8'))
  })
})
