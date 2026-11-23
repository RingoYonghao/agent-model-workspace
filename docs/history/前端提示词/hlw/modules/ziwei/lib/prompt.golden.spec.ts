import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { describe, expect, it, vi } from 'vitest'

/**
 * 紫微提示词 golden（C1.2）。
 *
 * <p>它同时覆盖 `./derive` 的三个派生函数（宫位摘要 / 四化落宫 / 三方四正）——
 * 搬迁时这些派生逻辑要和提示词一起搬，否则文本对不上。</p>
 */

vi.mock('@/env', () => ({
  insightRouteConfig: () => ({}),
  insightSections: () => ({}),
}))
vi.mock('@/ai/insight-sections', () => ({ sectionsFor: () => [] }))

const { buildZiweiPrompt } = await import('./prompt')

const FIXTURE = fileURLToPath(new URL('./__fixtures__/ziwei-chart.json', import.meta.url))
const GOLDEN = fileURLToPath(new URL('./__fixtures__/ziwei-prompt.golden.txt', import.meta.url))

describe('紫微提示词 golden', () => {
  it('与固化文本逐字一致', () => {
    const chart = JSON.parse(readFileSync(FIXTURE, 'utf8'))
    const prompt = buildZiweiPrompt(
      chart,
      { name: '示例命主', matter: '事业方向', birthPlace: '杭州' },
      [
        { title: '命格总评' },
        { title: '分专题解读', children: [{ title: '事业' }, { title: '财运' }] },
        { title: '综合建议' },
      ],
    )

    if (process.env.GOLDEN_UPDATE === '1') {
      writeFileSync(GOLDEN, prompt, 'utf8')
      return
    }
    expect(prompt).toBe(readFileSync(GOLDEN, 'utf8'))
  })
})
