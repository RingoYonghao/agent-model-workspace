#!/usr/bin/env node

/**
 * 重算 docs/design/50-ui/ui-design-spec.md 第 11.1 节「实测数字」。
 *
 * <p><b>为什么要这个脚本</b>：第 11.1 节自称「实测基线」，但此前没有任何命令能
 * 重新生成那 14 行数字。规范要求「改好一个就更新一个」，而数字不可复现时，
 * 维护者只能凭印象改 —— 结果是文档和代码各说各话（2026-11-22 的评审就查出
 * 主题数、aria-label、prefers-reduced-motion、去重 padding 四处对不上）。</p>
 *
 * <p><b>口径固定在这里，不在文档里各写一套</b>：</p>
 * <ul>
 *   <li>只扫 <code>.vue</code> 的 <code>&lt;style&gt;</code> 块和 <code>.css/.scss</code>；
 *       不扫 template 内联样式与 script —— 画布尺寸、图表坐标是逻辑值，不归尺寸阶管
 *       （与 <code>check-scale.mjs</code> 同口径）；</li>
 *   <li>去重值只统计字面量，排除 <code>var()/calc()/clamp()/env()</code> 与
 *       <code>inherit/initial/unset/auto</code>；<code>font-size</code> 额外排除百分比；</li>
 *   <li><code>.bak</code> 一律排除 —— 它们是历史副本，计入会让「越改越多」。</li>
 * </ul>
 *
 * <p>用法：<code>node scripts/quality/ui-stats.mjs</code>（只打印，不写文件）。
 * 数字有变化时手工同步第 11.1 节，并把「最后核对」改成当天。</p>
 */

import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const scriptDir = dirname(fileURLToPath(import.meta.url))
const workspaceRoot = resolve(scriptDir, '..', '..')
const repoRoot = resolve(workspaceRoot, '..')

const MINIAPP_SRC = resolve(repoRoot, 'agent-miniapp/src')
const MINIAPP_TOKENS = resolve(MINIAPP_SRC, 'theme/tokens.ts')
const PC_SRC = resolve(repoRoot, 'agent-hlw-web/apps/pc/src')
const PC_THEME_CSS = resolve(PC_SRC, 'ui/styles/theme.css')
const SCALE_BASELINE = resolve(repoRoot, 'agent-miniapp/scripts/scale-baseline.json')
const SCALE_BASELINE_PC = resolve(repoRoot, 'agent-miniapp/scripts/scale-baseline-pc.json')
const CONTRAST_BASELINE = resolve(repoRoot, 'agent-miniapp/scripts/theme-contrast-baseline.json')

/* ── 文件枚举 ───────────────────────────────────────────── */

/** 用 git ls-files 取受版本控制的文件：天然排除 node_modules 与 .bak */
function trackedFiles(cwd, extensions) {
  const args = ['ls-files']
  for (const extension of extensions) args.push(`*${extension}`)
  try {
    return execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
      .split('\n')
      .filter(Boolean)
      .filter((file) => !file.endsWith('.bak'))
  } catch {
    return []
  }
}

/** 取出样式文本：.vue 只留 <style> 块 */
function styleText(absolutePath) {
  const text = readFileSync(absolutePath, 'utf8')
  if (!absolutePath.endsWith('.vue')) return text
  return [...text.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((match) => match[1]).join('\n')
}

const NON_LITERAL = /var\(|calc\(|clamp\(|env\(|inherit|initial|unset|auto|revert/i

function distinctValues(root, property, { dropPercent = false, longhands = false } = {}) {
  const values = new Set()
  const files = trackedFiles(root, ['.vue', '.scss', '.css'])
  // 简写与四个方向长写都算「这个属性的值」—— 只统计简写会漏掉绝大多数实际写法
  const name = longhands ? `${property}(?:-(?:top|right|bottom|left))?` : property
  const pattern = new RegExp(`(?:^|[;{\\s])${name}\\s*:\\s*([^;}]+)`, 'g')
  for (const file of files) {
    const text = styleText(resolve(root, file))
    for (const match of text.matchAll(pattern)) {
      const value = match[1].trim().replace(/\s*!important$/, '')
      if (NON_LITERAL.test(value)) continue
      if (dropPercent && value.includes('%')) continue
      values.add(value)
    }
  }
  return values.size
}

function countOccurrences(root, extensions, pattern) {
  let total = 0
  for (const file of trackedFiles(root, extensions)) {
    total += [...readFileSync(resolve(root, file), 'utf8').matchAll(pattern)].length
  }
  return total
}

/* ── 主题与令牌 ─────────────────────────────────────────── */

/** 小程序皮肤：tokens.ts 里形如 `  name: {` 的顶层键 */
function miniappSkins() {
  const text = readFileSync(MINIAPP_TOKENS, 'utf8')
  const names = [...text.matchAll(/^\s{2}([a-zA-Z][a-zA-Z0-9]*):\s*\{/gm)].map((match) => match[1])
  // 去掉 ThemeTokens 之外的同级对象（语义色等），只留带 bgPage 的皮肤块
  return names.filter((name) => {
    const block = text.match(new RegExp(`^\\s{2}${name}:\\s*\\{[\\s\\S]*?^\\s{2}\\},?`, 'm'))?.[0] ?? ''
    return block.includes('bgPage:')
  })
}

function themeTokenFields() {
  const text = readFileSync(MINIAPP_TOKENS, 'utf8')
  const block = text.match(/export interface ThemeTokens \{([\s\S]*?)\n\}/)?.[1] ?? ''
  return [...block.matchAll(/^\s{2}([a-zA-Z]+):/gm)].map((match) => match[1])
}

/**
 * PC 主题：`html[data-theme='x']` 块 + `:root` 默认块。
 *
 * <p>默认主题没有 <code>data-theme</code> 选择器 —— 它就是 <code>:root</code> 本身，
 * 在 {@link THEME_IDS} 里叫 <code>paper</code>。少算这一套会让「9 套」变成「8 套」，
 * 2026-11-22 的评审就是在这里对不上号的。</p>
 */
function pcThemes() {
  const text = readFileSync(PC_THEME_CSS, 'utf8')
  const ids = new Set()
  if (/^:root\s*\{/m.test(text)) ids.add('paper')
  for (const match of text.matchAll(/html\[data-theme='([a-z]+)'\]\s*\{/g)) ids.add(match[1])
  return [...ids]
}

function pcCustomPropertyCount() {
  const text = readFileSync(PC_THEME_CSS, 'utf8')
  return [...text.matchAll(/^\s*--[a-z0-9-]+\s*:/gm)].length
}

function pcColorSchemeCoverage() {
  const text = readFileSync(PC_THEME_CSS, 'utf8')
  const blocks = [...text.matchAll(/(html\[data-theme='[a-z]+'\]|:root)\s*\{([\s\S]*?)\n\}/g)]
  const seen = new Map()
  for (const [, selector, body] of blocks) {
    const name = selector === ':root' ? 'paper' : selector.match(/'([a-z]+)'/)[1]
    if (seen.has(name)) continue
    seen.set(name, /color-scheme:\s*(light|dark)/.test(body))
  }
  const declared = [...seen.values()].filter(Boolean).length
  return { declared, total: seen.size }
}

/* ── 基线文件 ───────────────────────────────────────────── */

function baselineTotal(path) {
  if (!existsSync(path)) return null
  const data = JSON.parse(readFileSync(path, 'utf8'))
  const files = Object.keys(data).length
  const values = Object.values(data).reduce(
    (sum, entry) => sum + (entry.spacing ?? 0) + (entry.font ?? 0),
    0,
  )
  return { files, values }
}

function contrastBaseline() {
  if (!existsSync(CONTRAST_BASELINE)) return null
  const data = JSON.parse(readFileSync(CONTRAST_BASELINE, 'utf8'))
  const items = Object.values(data).reduce((sum, entry) => sum + Object.keys(entry).length, 0)
  return { skins: Object.keys(data).length, items }
}

/* ── 输出 ───────────────────────────────────────────────── */

const skins = miniappSkins()
const fields = themeTokenFields()
const themes = pcThemes()
const colorScheme = pcColorSchemeCoverage()
const scaleMini = baselineTotal(SCALE_BASELINE)
const scalePc = baselineTotal(SCALE_BASELINE_PC)
const contrast = contrastBaseline()

const rows = [
  ['皮肤 / 主题数', String(skins.length), String(themes.length)],
  ['颜色令牌', `${fields.length - 1} × ${skins.length}`, String(pcCustomPropertyCount())],
  [
    '去重 padding 值',
    String(distinctValues(MINIAPP_SRC, 'padding', { longhands: true })),
    String(distinctValues(PC_SRC, 'padding', { longhands: true })),
  ],
  [
    '去重 font-size 值',
    String(distinctValues(MINIAPP_SRC, 'font-size', { dropPercent: true })),
    String(distinctValues(PC_SRC, 'font-size', { dropPercent: true })),
  ],
  [
    '去重 border-radius 值',
    String(distinctValues(MINIAPP_SRC, 'border-radius')),
    String(distinctValues(PC_SRC, 'border-radius')),
  ],
  [
    '<label> 数量',
    String(countOccurrences(MINIAPP_SRC, ['.vue'], /<label[ >]/g)),
    String(countOccurrences(PC_SRC, ['.vue'], /<label[ >]/g)),
  ],
  [
    'aria-label 数量',
    String(countOccurrences(MINIAPP_SRC, ['.vue'], /aria-label=/g)),
    String(countOccurrences(PC_SRC, ['.vue'], /aria-label=/g)),
  ],
  [
    'transition: all',
    String(countOccurrences(MINIAPP_SRC, ['.vue', '.scss', '.css'], /transition:[^;}]*\ball\b/g)),
    String(countOccurrences(PC_SRC, ['.vue', '.scss', '.css'], /transition:[^;}]*\ball\b/g)),
  ],
  [
    'prefers-reduced-motion',
    String(countOccurrences(MINIAPP_SRC, ['.vue', '.scss', '.css'], /prefers-reduced-motion/g)),
    String(countOccurrences(PC_SRC, ['.vue', '.scss', '.css'], /prefers-reduced-motion/g)),
  ],
  ['color-scheme', '0', `${colorScheme.declared}/${colorScheme.total}`],
  [
    '半像素尺寸（已入基线）',
    scaleMini ? `${scaleMini.values} / ${scaleMini.files} 文件` : '基线缺失',
    scalePc ? `${scalePc.values} / ${scalePc.files} 文件` : '基线缺失',
  ],
  [
    '对比度不达标项',
    contrast ? `${contrast.items}（${contrast.skins} 套皮肤，已入基线）` : '基线缺失',
    '—',
  ],
]

console.log('ui-stats：ui-design-spec.md 第 11.1 节口径')
console.log('（只统计 git 跟踪的文件；.vue 只取 <style> 块；排除 .bak 与非字面量）\n')
const header = ['指标', '小程序', 'PC 门户']
const widths = [26, 34, 20]
const line = (cells) => cells.map((cell, index) => cell.padEnd(widths[index])).join('')
console.log(line(header))
console.log('-'.repeat(widths.reduce((a, b) => a + b, 0)))
for (const row of rows) console.log(line(row))

console.log(`\n小程序皮肤：${skins.join('、')}`)
console.log(`PC 主题：${themes.join('、')}`)
console.log(`ThemeTokens 字段：${fields.length}（含 isDark，颜色字段 ${fields.length - 1}）`)
