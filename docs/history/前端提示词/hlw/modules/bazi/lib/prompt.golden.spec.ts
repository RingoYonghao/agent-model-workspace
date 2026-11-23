import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { describe, expect, it, vi } from 'vitest'

/**
 * 提示词 golden：把「当前前端实现产出的提示词」固化成文件。
 *
 * <p><b>为什么需要它</b>：提示词即将搬到后端（C1）。搬的过程只要顺序、空格、标点有一处不同，
 * 模型的行为就可能变 —— 而这种差异不会报错，只会让解读风格悄悄漂移。
 * 这份 golden 是搬迁的验收标准：后端生成的文本必须与它<b>逐字相等</b>。</p>
 *
 * <p>更新：{@code GOLDEN_UPDATE=1 pnpm --filter @hlw/pc test prompt.golden} ——
 * 只在<b>有意</b>修改提示词时用，并且要看 diff。</p>
 *
 * <p>两个 mock 是为了避开浏览器环境（{@code @/env} 在模块求值时就会碰 {@code window}）。
 * 真正的 {@code insightStructureRule} 仍是原实现 —— 它只依赖入参，不依赖配置。</p>
 */

vi.mock('@/env', () => ({
  insightRouteConfig: () => ({}),
  insightSections: () => ({}),
}))
vi.mock('@/ai/insight-sections', () => ({
  sectionsFor: () => [],
}))

const { buildBaziPrompt } = await import('./prompt')

const FIXTURE = fileURLToPath(new URL('./__fixtures__/bazi-chart.json', import.meta.url))
const GOLDEN = fileURLToPath(new URL('./__fixtures__/bazi-prompt.golden.txt', import.meta.url))

describe('八字提示词 golden', () => {
  it('与固化文本逐字一致', () => {
    const chart = JSON.parse(readFileSync(FIXTURE, 'utf8'))
    const prompt = buildBaziPrompt(
      chart,
      { name: '示例命主', matter: '事业方向', birthPlace: '杭州', longitude: 120.15 },
      [
        { title: '命局总评' },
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
