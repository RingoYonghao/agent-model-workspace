#!/usr/bin/env node

import { execFileSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { createHash } from 'node:crypto'
import { dirname, extname, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const scriptDir = dirname(fileURLToPath(import.meta.url))
const workspaceRoot = resolve(scriptDir, '..', '..')
const repoRoot = resolve(workspaceRoot, '..')
const catalogDir = resolve(workspaceRoot, 'docs/testing/100-catalog')
const defaultOutputRoot = resolve(workspaceRoot, 'artifacts/test-impact')
const defaultBaselinePath = resolve(defaultOutputRoot, 'baseline.json')
const businessRepositories = [
  'agent-platform',
  'agent-cloud-mini',
  'agent-hlw-web',
  'agent-miniapp',
  'agent-ai-web',
  'agent-sys-web',
  'agent-mail-sender',
]
const argv = process.argv.slice(2)

function optionValues(name) {
  const values = []
  for (let index = 0; index < argv.length; index += 1) {
    const current = argv[index]
    if (current === name && argv[index + 1] && !argv[index + 1].startsWith('--')) {
      values.push(argv[index + 1])
      index += 1
      continue
    }
    if (current.startsWith(`${name}=`)) {
      values.push(current.slice(name.length + 1))
    }
  }
  return values.flatMap((value) =>
    value
      .split(/[;,]/)
      .map((item) => item.trim())
      .filter(Boolean),
  )
}

function optionValue(name, fallback = '') {
  return optionValues(name).at(-1) ?? fallback
}

function normalizePath(path) {
  return path.replaceAll('\\', '/').replace(/^\.\/+/, '')
}

function displayPath(path) {
  if (!path) return ''
  const absolute = resolve(repoRoot, normalizePath(path))
  return normalizePath(relative(repoRoot, absolute))
}

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'))
}

function writeJson(path, value) {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
}

function unique(values) {
  return [...new Set(values.filter((value) => typeof value === 'string' && value !== ''))]
}

const config = readJson(resolve(catalogDir, 'change-impact-config.json'))
const catalog = readJson(resolve(catalogDir, 'test-catalog.json'))
const impactMap = readJson(resolve(catalogDir, 'impact-map.json'))
const requirementMap = readJson(resolve(catalogDir, 'requirement-map.json'))
const features = catalog.features ?? {}
const featureIds = new Set(Object.keys(features))

function isIgnored(path) {
  const normalized = normalizePath(path)
  if (config.ignoredPathPrefixes.some((prefix) => normalized.startsWith(prefix))) {
    return true
  }
  const withLeadingSlash = `/${normalized}`
  return config.ignoredPathSegments.some((segment) => withLeadingSlash.includes(segment))
}

function isSupportedSource(path) {
  if (isIgnored(path)) return false
  const normalized = normalizePath(path)
  const extension = extname(normalized).toLowerCase()
  return config.sourceExtensions.includes(extension)
}

function walkFiles(directory) {
  if (!existsSync(directory)) return []
  const result = []
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const absolute = resolve(directory, entry.name)
    const rel = displayPath(absolute)
    if (isIgnored(rel)) continue
    if (entry.isSymbolicLink()) continue
    if (entry.isDirectory()) {
      result.push(...walkFiles(absolute))
    } else if (entry.isFile() && isSupportedSource(rel)) {
      result.push(rel)
    }
  }
  return result
}

function hashFile(path) {
  return createHash('sha256').update(readFileSync(resolve(repoRoot, path))).digest('hex')
}

function createSnapshot() {
  const files = walkFiles(repoRoot)
  const hashes = Object.fromEntries(files.map((path) => [path, hashFile(path)]))
  return {
    version: 1,
    createdAt: new Date().toISOString(),
    root: repoRoot,
    files: hashes,
  }
}

if (argv.includes('--snapshot')) {
  const snapshotPath = resolve(
    repoRoot,
    optionValue('--snapshot-file', defaultBaselinePath),
  )
  const snapshot = createSnapshot()
  writeJson(snapshotPath, snapshot)
  console.log(`change-impact snapshot: ${displayPath(snapshotPath)}`)
  console.log(`snapshot files: ${Object.keys(snapshot.files).length}`)
  process.exit(0)
}

function changedPathsFromBaseline(path) {
  if (!existsSync(path)) return []
  const baseline = readJson(path)
  const before = baseline.files ?? {}
  const afterFiles = walkFiles(repoRoot)
  const after = Object.fromEntries(afterFiles.map((file) => [file, hashFile(file)]))
  return unique([
    ...Object.keys(after).filter((file) => before[file] !== after[file]),
    ...Object.keys(before).filter((file) => !after[file]),
  ])
}

function gitOutput(args) {
  try {
    return execFileSync('git', ['-C', repoRoot, ...args], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    })
  } catch {
    return ''
  }
}

function gitOutputAt(repositoryRoot, args) {
  try {
    return execFileSync('git', ['-C', repositoryRoot, ...args], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    })
  } catch {
    return ''
  }
}

function changedPathsFromRepository(repositoryRoot, prefix = '') {
  if (!existsSync(resolve(repositoryRoot, '.git'))) return []
  const baseCandidates = unique([
    process.env.AGENT_CHANGE_BASE ?? '',
    process.env.GITHUB_BASE_REF ? `origin/${process.env.GITHUB_BASE_REF}` : '',
  ])
  const changed = new Set()
  for (const base of baseCandidates) {
    const output = gitOutputAt(repositoryRoot, [
      'diff',
      '--name-only',
      '--diff-filter=ACMRTD',
      `${base}...HEAD`,
    ])
    if (output) {
      for (const path of output.split(/\r?\n/)) {
        if (path.trim()) changed.add(prefix + normalizePath(path))
      }
      break
    }
  }
  if (process.env.GITHUB_EVENT_NAME === 'push') {
    const output = gitOutputAt(repositoryRoot, [
      'diff',
      '--name-only',
      '--diff-filter=ACMRTD',
      'HEAD^',
      'HEAD',
    ])
    for (const path of output.split(/\r?\n/)) {
      if (path.trim()) changed.add(prefix + normalizePath(path))
    }
  }
  for (const args of [
    ['diff', '--name-only', '--diff-filter=ACMRTD', 'HEAD'],
    ['ls-files', '--others', '--exclude-standard'],
  ]) {
    const output = gitOutputAt(repositoryRoot, args)
    for (const path of output.split(/\r?\n/)) {
      if (path.trim()) changed.add(prefix + normalizePath(path))
    }
  }
  return [...changed]
}

function changedPathsFromGit() {
  const changed = new Set()
  for (const repository of businessRepositories) {
    for (const path of changedPathsFromRepository(resolve(repoRoot, repository), `${repository}/`)) {
      changed.add(path)
    }
  }
  for (const path of changedPathsFromRepository(workspaceRoot, 'agent-model-workspace/')) {
    changed.add(path)
  }
  return [...changed]
}

function readChangedPaths() {
  const explicit = [
    ...optionValues('--changed'),
    ...optionValues('--changed-path'),
  ]
  if (explicit.length > 0) {
    return { source: 'arguments', paths: unique(explicit.map(displayPath)) }
  }

  const files = optionValues('--changed-files')
  if (files.length > 0) {
    const paths = []
    for (const file of files) {
      const absolute = resolve(repoRoot, file)
      if (!existsSync(absolute)) throw new Error(`Changed-files input not found: ${file}`)
      for (const line of readFileSync(absolute, 'utf8').split(/\r?\n/)) {
        if (line.trim()) paths.push(normalizePath(line.trim()))
      }
    }
    return { source: 'changed-files', paths: unique(paths) }
  }

  const environmentPaths = (process.env.AGENT_CHANGED_FILES ?? '')
    .split(/[\r\n;,]/)
    .map((path) => path.trim())
    .filter(Boolean)
  if (environmentPaths.length > 0) {
    return { source: 'environment', paths: unique(environmentPaths.map(displayPath)) }
  }

  const gitPaths = changedPathsFromGit()
  if (gitPaths.length > 0) {
    return { source: 'git', paths: unique(gitPaths.map(displayPath)) }
  }

  const baseline = resolve(repoRoot, optionValue('--baseline', defaultBaselinePath))
  if (existsSync(baseline)) {
    return { source: 'snapshot', paths: changedPathsFromBaseline(baseline) }
  }

  return { source: 'none', paths: [] }
}

function matchesRequirement(requirementId, pattern) {
  if (pattern.endsWith('*')) return requirementId.startsWith(pattern.slice(0, -1))
  return requirementId === pattern
}

function featuresForRequirement(requirementId) {
  const matched = []
  for (const pattern of requirementMap.patterns ?? []) {
    if (!matchesRequirement(requirementId, pattern.requirementPattern)) continue
    if (pattern.allFeatures) {
      matched.push(...featureIds)
    }
    matched.push(...(pattern.features ?? []))
  }
  return unique(matched).filter((feature) => featureIds.has(feature))
}

function extractRequirementIds(text) {
  return unique(
    [...text.matchAll(/\b(?:PRD|AUTH|WEB|MP|ADM|AGT|DIV|BAZI|ZIWEI|LY|QM|DLR|AI|ARC|DATA)-[A-Za-z0-9-]+\b/g)]
      .map((match) => match[0]),
  )
}

function isRequirementDocument(path) {
  const normalized = normalizePath(path)
  return config.requirementDocumentPrefixes.some((prefix) => {
    const normalizedPrefix = normalizePath(prefix)
    return normalized.startsWith(normalizedPrefix) ||
      normalized.startsWith(`agent-model-workspace/${normalizedPrefix}`)
  })
}

function isTestFile(path) {
  const normalized = `/${normalizePath(path)}`
  return config.testFilePatterns.some((pattern) => normalized.includes(pattern))
}

/**
 * 目录自身（test-catalog / impact-map / requirement-map / config）。
 *
 * <p>为什么必须单独判一次：内容匹配会把文件里出现的 API、表名、路由、`@feature:` 标签
 * 全当成「这个文件属于那些功能」。而 test-catalog.json 就是这些字符串的**定义处**，
 * 拿它跟自己比对，等于把全部 23 个功能一次性算作受影响，接着每个功能都缺本轮测试改动
 * ——任何一次目录登记都会让 `pnpm test:changed` 变红，红的原因还指向无关功能。</p>
 */
function isCatalogFile(path) {
  const normalized = normalizePath(path)
  return normalized.startsWith('docs/testing/100-catalog/') ||
    normalized.startsWith('agent-model-workspace/docs/testing/100-catalog/')
}

function isInfrastructure(path) {
  const normalized = normalizePath(path)
  return config.infrastructurePathPrefixes.some((prefix) => normalized.startsWith(prefix))
}

function isProduction(path) {
  const normalized = normalizePath(path)
  return config.productionRoots.some((prefix) => normalized.startsWith(prefix))
}

const featureTests = new Map()
for (const [featureId, feature] of Object.entries(features)) {
  for (const testPath of feature.tests ?? []) {
    const normalized = normalizePath(testPath)
    const mapped = featureTests.get(normalized) ?? []
    mapped.push(featureId)
    featureTests.set(normalized, unique(mapped))
  }
}

function featureTags(text) {
  return [...text.matchAll(/@feature:([A-Za-z0-9._-]+)/g)].map((match) => match[1])
}

function matchPrefixMappings(path) {
  const normalized = normalizePath(path)
  const matched = []
  for (const mapping of impactMap.mappings ?? []) {
    const prefixes = mapping.pathPrefixes ?? []
    if (!prefixes.some((prefix) => normalized.startsWith(normalizePath(prefix)))) continue
    if (mapping.allFeatures) matched.push(...featureIds)
    matched.push(...(mapping.features ?? []))
  }
  return unique(matched).filter((feature) => featureIds.has(feature))
}

function matchContent(path, text) {
  const matched = []
  const reasons = []
  for (const featureId of featureTags(text)) {
    if (featureIds.has(featureId)) {
      matched.push(featureId)
      reasons.push(`${path}: @feature:${featureId}`)
    }
  }
  for (const [featureId, feature] of Object.entries(features)) {
    for (const api of feature.apis ?? []) {
      if (api && text.includes(api)) {
        matched.push(featureId)
        reasons.push(`${path}: API ${api}`)
      }
    }
    for (const table of feature.tables ?? []) {
      if (table && new RegExp(`\\b${table.replaceAll('_', '[_]')}\\b`, 'i').test(text)) {
        matched.push(featureId)
        reasons.push(`${path}: table ${table}`)
      }
    }
    for (const route of feature.routes ?? []) {
      if (route.length <= 1 || route.includes(':pathMatch')) continue
      if (text.includes(`'${route}'`) || text.includes(`"${route}"`)) {
        matched.push(featureId)
        reasons.push(`${path}: route ${route}`)
      }
    }
  }
  return { features: unique(matched), reasons: unique(reasons) }
}

function matchModulePath(path) {
  const match = /agent-hlw-web\/apps\/pc\/src\/modules\/([^/]+)\//.exec(normalizePath(path))
  if (!match) return []
  const featureId = `${match[1]}.core`
  return featureIds.has(featureId) ? [featureId] : []
}

function matchFallbacks(path) {
  const normalized = normalizePath(path)
  const matched = []
  for (const mapping of config.fallbackMappings ?? []) {
    if (!normalized.startsWith(normalizePath(mapping.pathPrefix))) continue
    if (mapping.allFeatures) matched.push(...featureIds)
    matched.push(...(mapping.features ?? []))
  }
  return unique(matched).filter((feature) => featureIds.has(feature))
}

function requiredGates(path) {
  const normalized = normalizePath(path)
  const matched = []
  for (const [prefix, gates] of Object.entries(config.requiredInfrastructureGates ?? {})) {
    if (normalized.startsWith(prefix)) matched.push(...gates)
  }
  return unique(matched)
}

const changed = readChangedPaths()
const changedFiles = changed.paths
const impactedFeatures = new Set()
const changedRequirements = new Set()
const changedTests = new Set()
const gates = new Set()
const gaps = []
const mappingEvidence = []
let productionFileCount = 0

function addFeatures(target, values) {
  for (const value of values) target.add(value)
}

for (const path of changedFiles) {
  const reasonParts = []
  if (isRequirementDocument(path)) {
    const absolute = resolve(repoRoot, path)
    if (existsSync(absolute)) {
      const requirements = extractRequirementIds(readFileSync(absolute, 'utf8'))
      for (const requirementId of requirements) {
        changedRequirements.add(requirementId)
        const mapped = featuresForRequirement(requirementId)
        if (mapped.length === 0) {
          gaps.push({
            type: 'unmapped-requirement',
            path,
            message: `需求 ${requirementId} 没有映射到任何功能`,
          })
        } else {
          addFeatures(impactedFeatures, mapped)
          reasonParts.push(`${requirementId} -> ${mapped.join(',')}`)
        }
      }
      if (
        requirements.length === 0 &&
        (path.startsWith('docs/design/') || path.startsWith('agent-model-workspace/docs/design/'))
      ) {
        gaps.push({
          type: 'requirement-document-without-id',
          path,
          message: '设计文档发生变化，但没有可识别的需求 ID',
        })
      }
    }
  }

  if (isTestFile(path)) {
    changedTests.add(path)
    for (const feature of featureTests.get(path) ?? []) {
      impactedFeatures.add(feature)
      reasonParts.push(`test -> ${feature}`)
    }
    const absoluteTest = resolve(repoRoot, path)
    if (existsSync(absoluteTest)) {
      for (const feature of featureTags(readFileSync(absoluteTest, 'utf8'))) {
        if (featureIds.has(feature)) {
          impactedFeatures.add(feature)
          reasonParts.push(`${path}: @feature:${feature}`)
        }
      }
    }
  }

  const directFeatures = matchPrefixMappings(path)
  if (directFeatures.length > 0) {
    addFeatures(impactedFeatures, directFeatures)
    reasonParts.push(`impact-map -> ${directFeatures.join(',')}`)
  }

  const absolute = resolve(repoRoot, path)
  if (!isTestFile(path) &&
      !isRequirementDocument(path) &&
      !isCatalogFile(path) &&
      existsSync(absolute) &&
      statSync(absolute).isFile() &&
      statSync(absolute).size <= 4_000_000) {
    const text = readFileSync(absolute, 'utf8')
    const contentMatches = matchContent(path, text)
    if (contentMatches.features.length > 0) {
      addFeatures(impactedFeatures, contentMatches.features)
      reasonParts.push(...contentMatches.reasons)
    }
  }

  const moduleFeatures = matchModulePath(path)
  if (moduleFeatures.length > 0) {
    addFeatures(impactedFeatures, moduleFeatures)
    reasonParts.push(`module -> ${moduleFeatures.join(',')}`)
  }

  if (isInfrastructure(path)) {
    for (const gate of requiredGates(path)) gates.add(gate)
    reasonParts.push(`infrastructure -> ${requiredGates(path).join(',') || 'none'}`)
  }

  if (isRequirementDocument(path)) {
    for (const gate of ['docs-check', 'test-catalog-check', 'test-coverage']) gates.add(gate)
    reasonParts.push('requirement-document -> docs-check,test-catalog-check,test-coverage')
  }

  if (isProduction(path) && !isTestFile(path)) {
    productionFileCount += 1
    if (reasonParts.length === 0) {
      const fallback = matchFallbacks(path)
      if (fallback.length > 0) {
        addFeatures(impactedFeatures, fallback)
        reasonParts.push(`conservative fallback -> ${fallback.join(',')}`)
      } else {
        gaps.push({
          type: 'unmapped-file',
          path,
          message: '生产文件发生变化，但没有需求、路径或内容映射',
        })
      }
    }
  }

  if (reasonParts.length > 0) {
    mappingEvidence.push({ path, reasons: unique(reasonParts) })
  }
}

for (const featureId of impactedFeatures) {
  if (!featureIds.has(featureId)) {
    gaps.push({
      type: 'unknown-feature',
      feature: featureId,
      message: `影响分析引用了不存在的功能：${featureId}`,
    })
    continue
  }
  const feature = features[featureId]
  const featureTestPaths = (feature.tests ?? []).map(normalizePath)
  if (featureTestPaths.length === 0 &&
      (feature.backendTests ?? []).length === 0 &&
      (feature.nightlyTests ?? []).length === 0) {
    gaps.push({
      type: 'feature-without-tests',
      feature: featureId,
      message: `受影响功能 ${featureId} 没有测试资产`,
    })
  }
}

let declaration = null
const declarationPath = optionValue('--declaration')
if (declarationPath) {
  const absolute = resolve(repoRoot, declarationPath)
  if (!existsSync(absolute)) throw new Error(`Declaration not found: ${declarationPath}`)
  declaration = readJson(absolute)
  for (const featureId of declaration.affectedFeatures ?? []) {
    if (featureIds.has(featureId)) impactedFeatures.add(featureId)
  }
}

const waivedNoTestChange =
  declaration?.behaviorChanged === false &&
  typeof declaration?.reason === 'string' &&
  declaration.reason.trim() !== '' &&
  typeof declaration?.approvedBy === 'string' &&
  declaration.approvedBy.trim() !== ''

function featureHasChangedTest(featureId) {
  const tests = new Set((features[featureId]?.tests ?? []).map(normalizePath))
  return [...changedTests].some((path) => tests.has(path))
}

if (argv.includes('--require-test-change') && !waivedNoTestChange) {
  for (const featureId of impactedFeatures) {
    if (!featureHasChangedTest(featureId)) {
      gaps.push({
        type: 'missing-test-change',
        feature: featureId,
        message: `功能 ${featureId} 受影响，但本轮没有修改或新增其登记测试`,
      })
    }
  }
}

const testPlan = [...impactedFeatures].sort().map((featureId) => {
  const feature = features[featureId]
  return {
    feature: featureId,
    criticality: feature.criticality,
    changedTest: featureHasChangedTest(featureId),
    routes: feature.routes ?? [],
    tests: feature.tests ?? [],
    fastTests: feature.fastTests ?? [],
    backendTests: feature.backendTests ?? [],
    nightlyTests: feature.nightlyTests ?? [],
    playwrightTags: feature.playwrightTags ?? [],
    relatedRequirements: [...changedRequirements].filter((requirementId) =>
      featuresForRequirement(requirementId).includes(featureId)
    ),
  }
})

const runId = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 17)
const outputRoot = resolve(repoRoot, optionValue('--output-root', defaultOutputRoot))
const report = {
  version: 1,
  runId,
  generatedAt: new Date().toISOString(),
  source: changed.source,
  changedFiles,
  changedRequirements: [...changedRequirements].sort(),
  impactedFeatures: [...impactedFeatures].sort(),
  changedTests: [...changedTests].sort(),
  requiredGates: [...gates].sort(),
  mappingEvidence,
  declaration,
  waivedNoTestChange,
  testPlan,
  gaps,
}

if (argv.includes('--scaffold')) {
  const scaffoldDir = resolve(outputRoot, 'scaffolds')
  mkdirSync(scaffoldDir, { recursive: true })
  report.scaffolds = []
  for (const plan of testPlan.filter((item) => !item.changedTest)) {
    const safeName = plan.feature.replace(/[^A-Za-z0-9._-]/g, '-')
    const requirementTags = plan.relatedRequirements.map((id) => `@requirement:${id}`).join(' ')
    const featureTag = plan.playwrightTags[0] ?? `@feature:${plan.feature}`
    const route = plan.routes[0] ?? '/'
    const scaffoldPath = resolve(scaffoldDir, `${safeName}.todo.spec.ts`)
    const source = [
      "import { test } from '@playwright/test'",
      '',
      "// 该文件位于 artifacts 下，默认不会被 Playwright 收集。",
      '// 确认验收行为后，移动到正式 E2E 目录、补齐断言并登记到 test-catalog.json。',
      `test.describe(${JSON.stringify(`TODO ${plan.feature}`)}, () => {`,
      `  test.fixme(${JSON.stringify(`${featureTag} ${requirementTags} ${route} 待补充验收行为`)}, async () => {`,
      '    // TODO: 根据结构化验收标准补齐页面、API、数据库和对象存储断言。',
      '  })',
      '})',
      '',
    ].join('\n')
    writeFileSync(scaffoldPath, source, 'utf8')
    report.scaffolds.push(displayPath(scaffoldPath))
  }
}

const markdown = [
  '# 变更影响与测试纳入报告',
  '',
  `- Run ID：${report.runId}`,
  `- 变更来源：${report.source}`,
  `- 变更文件：${report.changedFiles.length}`,
  `- 受影响需求：${report.changedRequirements.length}`,
  `- 受影响功能：${report.impactedFeatures.length}`,
  `- 变更测试文件：${report.changedTests.length}`,
  `- 缺口：${report.gaps.length}`,
  '',
  '## 受影响功能',
  '',
  '| 功能 | 优先级 | 测试是否变更 | 变更需求 |',
  '|---|---|---|---|',
  ...testPlan.map((plan) =>
    `| ${plan.feature} | ${plan.criticality} | ${plan.changedTest ? '是' : '否'} | ${plan.relatedRequirements.join(', ') || '-'} |`
  ),
  '',
  '## 映射证据',
  '',
  '| 文件 | 依据 |',
  '|---|---|',
  ...mappingEvidence.map((item) => `| ${item.path} | ${item.reasons.join('<br>')} |`),
  '',
  '## 缺口',
  '',
  ...(gaps.length === 0
    ? ['无。']
    : gaps.map((gap) => `- [${gap.type}] ${gap.message}`)),
  '',
  '## 必跑门禁',
  '',
  ...(report.requiredGates.length === 0
    ? ['无额外基础设施门禁。']
    : report.requiredGates.map((gate) => `- ${gate}`)),
  '',
]

mkdirSync(resolve(outputRoot, 'runs'), { recursive: true })
writeJson(resolve(outputRoot, 'latest.json'), report)
writeJson(resolve(outputRoot, 'runs', `${runId}.json`), report)
writeFileSync(resolve(outputRoot, 'latest.md'), `${markdown.join('\n')}\n`, 'utf8')
writeFileSync(resolve(outputRoot, 'runs', `${runId}.md`), `${markdown.join('\n')}\n`, 'utf8')

console.log(
  `change-impact: ${report.changedFiles.length} changed files, ` +
    `${report.impactedFeatures.length} features, ${report.gaps.length} gaps`,
)
console.log(`report: ${displayPath(resolve(outputRoot, 'latest.md'))}`)
for (const featureId of report.impactedFeatures) console.log(`feature: ${featureId}`)
for (const gap of report.gaps) console.error(`GAP ${gap.type}: ${gap.message}`)

if (argv.includes('--check') && gaps.length > 0) {
  process.exit(1)
}
