#!/usr/bin/env node

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, extname, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const scriptDir = dirname(fileURLToPath(import.meta.url))
const workspaceRoot = resolve(scriptDir, '..', '..')
const repoRoot = resolve(workspaceRoot, '..')
const workspaceOwnedPrefixes = [
  '.github/',
  'artifacts/',
  'docs/',
  'scripts/',
  'package.json',
  'package-lock.json',
  'pnpm-lock.yaml',
  'pnpm-workspace.yaml',
  'README.md',
  'AGENT.md',
  'env.md',
  'agent配置手册.md',
  '用户权限安全维护手册.md',
]
const docRoots = [
  resolve(workspaceRoot, 'docs/design'),
  resolve(workspaceRoot, 'docs/testing'),
]
const metadataKeys = ['文档状态', '责任域', '最后核对', '关联需求', '代码证据', '测试映射']
const validStatuses = new Set(['current', 'draft', 'deprecated'])
/**
 * 责任域是封闭集合，逐字取自 documentation-maintenance.md 第 4 节。
 *
 * <p>2026-11-22 评审时实际出现 34 种写法，登记表只有 11 种 —— 「测试工程」「测试架构」
 * 「Web 测试工程」各写各的，按责任域找文档必然漏检。这里把它变成硬校验。</p>
 */
const validDomains = new Set([
  '产品与架构',
  '身份与安全',
  'AI 解读',
  '档案与导出',
  'Web 前端',
  '移动端',
  '管理后台',
  'Agent 平台',
  '前端界面设计',
  '术数算法',
  '后端契约',
  '测试/发布/运维',
  '架构治理',
])
const errors = []
const warnings = []

function walkMarkdown(directory) {
  const result = []
  for (const entry of readdirSync(directory)) {
    const fullPath = resolve(directory, entry)
    if (statSync(fullPath).isDirectory()) {
      result.push(...walkMarkdown(fullPath))
    } else if (extname(entry).toLowerCase() === '.md') {
      result.push(fullPath)
    }
  }
  return result
}

function displayPath(path) {
  return relative(repoRoot, path).replaceAll('\\', '/')
}

function isWorkspaceOwnedPath(path) {
  const normalized = path.replaceAll('\\', '/')
  return workspaceOwnedPrefixes.some((prefix) =>
    prefix.endsWith('/') ? normalized.startsWith(prefix) : normalized === prefix,
  )
}

function resolveEvidencePath(path) {
  return resolve(isWorkspaceOwnedPath(path) ? workspaceRoot : repoRoot, path)
}

function readMarkdown(path) {
  return readFileSync(path, 'utf8')
}

function metadataValue(text, key) {
  return text.match(new RegExp(`^>\\s*${key}：(.+?)\\s*$`, 'm'))?.[1]?.trim()
}

function markdownLinks(text) {
  return [...text.matchAll(/!?\[[^\]]*]\(([^)]+)\)/g)].map((match) => match[1].trim())
}

function normalizedLinkTarget(target) {
  const withoutTitle = target.replace(/\s+["'][^"']*["']\s*$/, '').trim()
  const unwrapped = withoutTitle.startsWith('<') && withoutTitle.endsWith('>')
    ? withoutTitle.slice(1, -1)
    : withoutTitle
  return decodeURIComponent(unwrapped.split('#')[0])
}

function collectRequirementHeadings(files) {
  const headings = new Map()
  const pattern = /^#{2,6}\s+((?:PRD|AUTH|WEB|MP|ADM|AGT|DIV|BAZI|ZIWEI|LY|QM|DLR|AI|ARC|DATA|UI|BILL)-[A-Za-z0-9-]+)\b/gm
  for (const file of files) {
    const text = readMarkdown(file)
    for (const match of text.matchAll(pattern)) {
      const id = match[1]
      const locations = headings.get(id) ?? []
      locations.push(displayPath(file))
      headings.set(id, locations)
    }
  }
  return headings
}

function collectRequirementReferences(text) {
  return new Set(
    [...text.matchAll(/\b(?:PRD|AUTH|WEB|MP|ADM|AGT|DIV|BAZI|ZIWEI|LY|QM|DLR|AI|ARC|DATA|UI|BILL)-[A-Za-z0-9-]+\b/g)]
      .map((match) => match[0]),
  )
}

const filesByRoot = new Map(docRoots.map((root) => [root, walkMarkdown(root)]))
const allFiles = [...filesByRoot.values()].flat()

for (const root of docRoots) {
  for (const file of filesByRoot.get(root)) {
    const rel = displayPath(file)
    const text = readMarkdown(file)
    const filename = file.split(/[\\/]/).at(-1)

    if (filename !== 'README.md') {
      for (const key of metadataKeys) {
        if (!metadataValue(text, key)) {
          errors.push(`${rel}: 缺少元数据“${key}”`)
        }
      }
      const status = metadataValue(text, '文档状态')
      if (status && !validStatuses.has(status)) {
        errors.push(`${rel}: 文档状态必须是 current/draft/deprecated，实际为 ${status}`)
      }
      const domain = metadataValue(text, '责任域')
      if (domain && !validDomains.has(domain)) {
        errors.push(
          `${rel}: 责任域“${domain}”不在登记表中，` +
            `请改用 documentation-maintenance.md 第 4 节的值，或先在那里登记`,
        )
      }
      const reviewed = metadataValue(text, '最后核对')
      if (reviewed && !/^\d{4}-\d{2}-\d{2}$/.test(reviewed)) {
        errors.push(`${rel}: 最后核对必须是 YYYY-MM-DD`)
      } else if (reviewed) {
        const ageDays = (Date.now() - Date.parse(`${reviewed}T00:00:00Z`)) / 86_400_000
        if (ageDays > 365) warnings.push(`${rel}: 已超过一年未核对（${reviewed}）`)
      }
      const evidence = metadataValue(text, '代码证据') ?? ''
      for (const token of [...evidence.matchAll(/`([^`]+)`/g)].map((match) => match[1])) {
        if (!token.includes('/') || token.includes('*') || /^https?:/.test(token)) continue
        if (!existsSync(resolveEvidencePath(token))) {
          errors.push(`${rel}: 代码证据路径不存在：${token}`)
        }
      }
    }

    for (const rawTarget of markdownLinks(text)) {
      const target = normalizedLinkTarget(rawTarget)
      if (!target || /^(https?:|mailto:|#)/.test(target)) continue
      const resolvedTarget = resolve(dirname(file), target)
      if (!existsSync(resolvedTarget)) {
        errors.push(`${rel}: 相对链接不存在：${rawTarget}`)
      }
    }
  }

  const directories = new Set(filesByRoot.get(root).map((file) => dirname(file)))
  for (const directory of directories) {
    if (!existsSync(resolve(directory, 'README.md'))) {
      errors.push(`${displayPath(directory)}: 目录缺少 README.md`)
    }
  }

  const readmePath = resolve(root, 'README.md')
  const readmeText = readMarkdown(readmePath)
  const indexedTargets = new Set(
    markdownLinks(readmeText)
      .map(normalizedLinkTarget)
      .filter(Boolean)
      .map((target) => resolve(root, target)),
  )

  for (const file of filesByRoot.get(root)) {
    if (file === readmePath || file.split(/[\\/]/).at(-1) === 'README.md') continue
    if (!indexedTargets.has(file)) {
      errors.push(`${displayPath(file)}: 未出现在 ${displayPath(readmePath)} 索引中`)
    }
    const status = metadataValue(readMarkdown(file), '文档状态')
    if (status === 'deprecated' && indexedTargets.has(file)) {
      errors.push(`${displayPath(file)}: 已废弃文档不能出现在当前入口索引中`)
    }
  }
}

const designFiles = filesByRoot.get(docRoots[0])
const requirementHeadings = collectRequirementHeadings(designFiles)
for (const [id, locations] of requirementHeadings) {
  if (locations.length > 1) {
    errors.push(`需求 ID 重复：${id}，位置：${locations.join(', ')}`)
  }
}

/**
 * 元数据里的「关联需求」「测试映射」同样要指向真实存在的编号。
 *
 * <p>此前只校验追踪矩阵，导致 `W222`–`W225` 这类前缀不在白名单的编号长期悬空：
 * 正则匹配不到，自然也不报错。现在两个字段都过一遍，且对**疑似编号但未匹配**
 * 的 token 单独提示，避免「换了个前缀就绕过检查」。</p>
 */
const KNOWN_PREFIXES = 'PRD|AUTH|WEB|MP|ADM|AGT|DIV|BAZI|ZIWEI|LY|QM|DLR|AI|ARC|DATA|UI|BILL'
for (const file of allFiles) {
  const rel = displayPath(file)
  const text = readMarkdown(file)
  for (const key of ['关联需求', '测试映射']) {
    const value = metadataValue(text, key)
    if (!value) continue
    for (const id of collectRequirementReferences(value)) {
      if (!requirementHeadings.has(id)) {
        errors.push(`${rel}: ${key}引用了不存在的需求 ID：${id}`)
      }
    }
    // 形如 W222 / FOO-12 的编号：前缀不在白名单时 collectRequirementReferences 抓不到。
    // 前面不能是 `-`，否则 WEB-TAB-001 会被当成 TAB-001 误报。
    for (const token of value.match(/(?<![A-Z-])[A-Z][A-Z0-9]{1,7}-\d+\b/g) ?? []) {
      if (!new RegExp(`^(?:${KNOWN_PREFIXES})-`).test(token)) {
        errors.push(`${rel}: ${key}里的“${token}”不是已登记的需求前缀`)
      }
    }
  }
}

const traceabilityPath = resolve(workspaceRoot, 'docs/testing/99-traceability/requirement-test-map.md')
const traceabilityText = readMarkdown(traceabilityPath)
const traceabilityRefs = collectRequirementReferences(traceabilityText)
for (const id of traceabilityRefs) {
  if (!requirementHeadings.has(id)) {
    errors.push(`测试追踪矩阵引用了不存在的需求 ID：${id}`)
  }
}

/**
 * 反向覆盖：设计文档里定义了、但追踪矩阵从未出现的编号。
 *
 * <p>只告警不阻塞 —— 未覆盖项是长期现状，直接变红会让门禁第一天就废掉。
 * 但必须让它可见：此前 docs-check 只查「矩阵引用的 ID 存在」，方向是反的，
 * 于是六成已定义需求从未进矩阵也没人发现。</p>
 *
 * <p><b>必须展开区间写法</b>：矩阵里大量使用 <code>UI-060–065</code>、
 * <code>AUTH-041/042</code> 这类简写，只按字面匹配会把它们误判为未覆盖。</p>
 */
function expandRequirementRanges(text) {
  const ids = new Set()
  const pattern = new RegExp(`((?:${KNOWN_PREFIXES})-)(\\d+)(?:[–—~-](\\d+))?((?:/\\d+)*)`, 'g')
  for (const match of text.matchAll(pattern)) {
    const [, prefix, first, last, slashList] = match
    const width = first.length
    const start = Number(first)
    const end = last ? Number(last) : start
    for (let value = start; value <= end; value += 1) {
      ids.add(prefix + String(value).padStart(width, '0'))
    }
    for (const extra of slashList.split('/').filter(Boolean)) {
      ids.add(prefix + extra.padStart(width, '0'))
    }
  }
  return ids
}

const traceabilityCoverage = new Set([
  ...traceabilityRefs,
  ...expandRequirementRanges(traceabilityText),
])
const uncovered = [...requirementHeadings.keys()].filter((id) => !traceabilityCoverage.has(id))
if (uncovered.length > 0) {
  warnings.push(
    `${uncovered.length} 个已定义需求未出现在追踪矩阵（设计文档新增需求后请补矩阵）：` +
      uncovered.slice(0, 12).join('、') +
      (uncovered.length > 12 ? ' 等' : ''),
  )
}

for (const warning of warnings) console.warn(`WARN ${warning}`)
for (const error of errors) console.error(`ERROR ${error}`)

if (errors.length > 0) {
  console.error(`docs-check failed: ${errors.length} error(s), ${warnings.length} warning(s)`)
  process.exit(1)
}

const substantive = allFiles.filter((file) => file.split(/[\\/]/).at(-1) !== 'README.md').length
const requirementCount = [...requirementHeadings.keys()].length
console.log(
  `docs-check OK: ${allFiles.length} Markdown files, ${substantive} substantive docs, ` +
  `${requirementCount} unique requirement IDs, ${warnings.length} warning(s)`,
)
