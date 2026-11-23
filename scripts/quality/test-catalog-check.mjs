#!/usr/bin/env node

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, extname, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const scriptDir = dirname(fileURLToPath(import.meta.url))
const workspaceRoot = resolve(scriptDir, '..', '..')
const repoRoot = resolve(workspaceRoot, '..')
const catalogDir = resolve(workspaceRoot, 'docs/testing/100-catalog')
const catalogPath = resolve(catalogDir, 'test-catalog.json')
const actionPath = resolve(catalogDir, 'action-catalog.json')
const impactPath = resolve(catalogDir, 'impact-map.json')
const requirementPath = resolve(catalogDir, 'requirement-map.json')
const manualPath = resolve(catalogDir, 'manual-prerequisites.json')
const e2eDir = resolve(repoRoot, 'agent-hlw-web/apps/pc/e2e')
const fullstackDir = resolve(repoRoot, 'agent-hlw-web/apps/pc/e2e/fullstack')
const designDir = resolve(workspaceRoot, 'docs/design')
const errors = []

function readJson(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'))
  } catch (error) {
    errors.push(`${displayPath(path)}: ${error.message}`)
    return {}
  }
}

function displayPath(path) {
  return relative(repoRoot, path).replaceAll('\\', '/')
}

function walkFiles(directory) {
  const result = []
  for (const entry of readdirSync(directory)) {
    const fullPath = resolve(directory, entry)
    if (statSync(fullPath).isDirectory()) {
      result.push(...walkFiles(fullPath))
    } else {
      result.push(fullPath)
    }
  }
  return result
}

function featureTags(text) {
  return [...text.matchAll(/@feature:([A-Za-z0-9._-]+)/g)].map((match) => match[1])
}

const catalog = readJson(catalogPath)
const actions = readJson(actionPath)
const impact = readJson(impactPath)
const requirements = readJson(requirementPath)
const manual = readJson(manualPath)
const features = catalog.features ?? {}
const actionMap = actions.actions ?? {}
const mappings = impact.mappings ?? []
const requirementPatterns = requirements.patterns ?? []
const manualScenarios = manual.scenarios ?? {}
const featureIds = new Set(Object.keys(features))
const tagToFeature = new Map()
const testFileTexts = new Map()

for (const [id, feature] of Object.entries(features)) {
  for (const key of ['description', 'criticality']) {
    if (!feature[key]) errors.push(`功能 ${id} 缺少 ${key}`)
  }
  const hasBackendTests = Array.isArray(feature.backendTests) && feature.backendTests.length > 0
  const hasNightlyTests = Array.isArray(feature.nightlyTests) && feature.nightlyTests.length > 0
  const explicitTests = Array.isArray(feature.tests) ? feature.tests : []
  if (explicitTests.length === 0 && !hasBackendTests && !hasNightlyTests) {
    errors.push(`功能 ${id} 没有测试资产`)
  }
  const hasE2ETest = (feature.tests ?? []).some((path) => path.includes('/e2e/'))
  const hasPlaywrightTags =
    Array.isArray(feature.playwrightTags) && feature.playwrightTags.length > 0
  if (
    feature.deterministicE2E !== undefined &&
    typeof feature.deterministicE2E !== 'boolean'
  ) {
    errors.push(`功能 ${id} 的 deterministicE2E 必须是布尔值`)
  }
  if (hasE2ETest && !hasPlaywrightTags) {
    errors.push(`功能 ${id} 有 E2E 测试但没有 Playwright 标签`)
  }
  if (!hasE2ETest && hasPlaywrightTags) {
    errors.push(`功能 ${id} 没有 E2E 测试但声明了 Playwright 标签`)
  }
  for (const route of feature.routes ?? []) {
    if (!route.startsWith('/')) errors.push(`功能 ${id} 的路由必须以 / 开头：${route}`)
  }
  for (const testPath of feature.tests ?? []) {
    if (!existsSync(resolve(repoRoot, testPath))) {
      errors.push(`功能 ${id} 引用了不存在的测试：${testPath}`)
    }
  }
  for (const testPath of feature.fastTests ?? []) {
    if (!existsSync(resolve(repoRoot, testPath))) {
      errors.push(`功能 ${id} 引用了不存在的快速测试：${testPath}`)
    }
    if (testPath.includes('/e2e/')) {
      errors.push(`功能 ${id} 的 fastTests 不能包含全栈 E2E：${testPath}`)
    }
    if (!(feature.tests ?? []).includes(testPath)) {
      errors.push(`功能 ${id} 的快速测试也必须登记在 tests 中：${testPath}`)
    }
  }
  for (const backendTest of feature.backendTests ?? []) {
    if (!backendTest.name || !backendTest.workingDirectory || !backendTest.arguments?.length) {
      errors.push(`功能 ${id} 存在不完整的 backendTests 配置`)
      continue
    }
    if (!existsSync(resolve(repoRoot, backendTest.workingDirectory))) {
      errors.push(`功能 ${id} 的后端测试工作目录不存在：${backendTest.workingDirectory}`)
    }
    if (!backendTest.arguments.includes('test')) {
      errors.push(`功能 ${id} 的后端测试命令 ${backendTest.name} 必须包含 test 阶段`)
    }
  }
  for (const nightlyTest of feature.nightlyTests ?? []) {
    if (!nightlyTest.name || !nightlyTest.workingDirectory || !nightlyTest.tool ||
        !nightlyTest.arguments?.length) {
      errors.push(`功能 ${id} 存在不完整的 nightlyTests 配置`)
      continue
    }
    if (!['npm', 'pnpm', 'maven'].includes(nightlyTest.tool)) {
      errors.push(`功能 ${id} 的 Nightly 工具不受支持：${nightlyTest.tool}`)
    }
    if (!existsSync(resolve(repoRoot, nightlyTest.workingDirectory))) {
      errors.push(
        `功能 ${id} 的 Nightly 工作目录不存在：${nightlyTest.workingDirectory}`,
      )
    }
  }
  for (const tag of feature.playwrightTags ?? []) {
    const match = /^@feature:(.+)$/.exec(tag)
    if (!match) {
      errors.push(`功能 ${id} 的标签格式不正确：${tag}`)
      continue
    }
    if (tagToFeature.has(match[1])) {
      errors.push(`Playwright 功能标签重复：${tag}`)
    }
    tagToFeature.set(match[1], id)
  }
  for (const scenarioId of feature.manualScenarioIds ?? []) {
    if (!manualScenarios[scenarioId]) {
      errors.push(`功能 ${id} 引用了不存在的人工测试场景：${scenarioId}`)
    }
  }
}

for (const [id, scenario] of Object.entries(manualScenarios)) {
  if (!scenario.title || !scenario.description) {
    errors.push(`人工测试场景 ${id} 缺少标题或说明`)
  }
  if (!scenario.playwrightTags?.length) {
    errors.push(`人工测试场景 ${id} 没有 Playwright 标签`)
  }
  if (!scenario.requirements?.length) {
    errors.push(`人工测试场景 ${id} 没有用户输入要求`)
  }
  if (typeof scenario.implemented !== 'boolean') {
    errors.push(`人工测试场景 ${id} 缺少 implemented 布尔值`)
  }
  if (!scenario.runtimePromptMode) {
    errors.push(`人工测试场景 ${id} 缺少 runtimePromptMode`)
  }
  for (const requirement of scenario.requirements ?? []) {
    if (!requirement.key || !requirement.label || !requirement.description) {
      errors.push(`人工测试场景 ${id} 存在不完整的输入要求`)
    }
    if (!['preflight', 'runtime'].includes(requirement.phase)) {
      errors.push(`人工测试场景 ${id} 的要求 ${requirement.key ?? '?'} 缺少 phase=preflight/runtime`)
    }
  }
}

for (const [id, action] of Object.entries(actionMap)) {
  if (!featureIds.has(action.feature)) {
    errors.push(`动作 ${id} 引用了不存在的功能：${action.feature}`)
  }
  if (!action.action || !action.precondition) {
    errors.push(`动作 ${id} 缺少动作或前置条件`)
  }
  if (action.criticality === 'P0' && (!action.testTags || action.testTags.length === 0)) {
    errors.push(`P0 动作 ${id} 没有测试标签`)
  }
  if (![
    'automated',
    'manual-preflight',
    'manual-ready',
    'manual-not-implemented',
    'not-covered'
  ].includes(action.coverageState)) {
    errors.push(`动作 ${id} 的 coverageState 无效：${action.coverageState ?? '(missing)'}`)
  }
  if (!action.coverageReason) {
    errors.push(`动作 ${id} 缺少 coverageReason`)
  }
  if (action.coverageState === 'automated') {
    const actionTag = `@action:${id}`
    if (!action.testTags?.includes(actionTag)) {
      errors.push(`自动化动作 ${id} 的 testTags 必须包含 ${actionTag}`)
    }
  }
  if (action.coverageState?.startsWith('manual-')) {
    if (!action.manualScenarioId || !manualScenarios[action.manualScenarioId]) {
      errors.push(`人工动作 ${id} 引用了不存在的人工场景：${action.manualScenarioId ?? '(missing)'}`)
    }
    if (action.coverageState === 'manual-ready' &&
        action.manualScenarioId &&
        manualScenarios[action.manualScenarioId]?.implemented !== true) {
      errors.push(`人工动作 ${id} 标记为 manual-ready，但场景尚未实现`)
    }
    if (action.coverageState === 'manual-not-implemented' &&
        action.manualScenarioId &&
        manualScenarios[action.manualScenarioId]?.implemented === true) {
      errors.push(`人工动作 ${id} 标记为未实现，但场景已经实现`)
    }
  }
}

for (const mapping of mappings) {
  if (mapping.allFeatures !== true && !mapping.features?.length) {
    errors.push('影响映射必须声明 features 或 allFeatures=true')
  }
  for (const feature of mapping.features ?? []) {
    if (!featureIds.has(feature)) errors.push(`影响映射引用了不存在的功能：${feature}`)
  }
  if (!mapping.pathPrefixes?.length) errors.push('影响映射存在空路径列表')
  for (const prefix of mapping.pathPrefixes ?? []) {
    if (!existsSync(resolve(repoRoot, prefix))) {
      errors.push(`影响映射路径不存在：${prefix}`)
    }
  }
}

for (const mapping of requirementPatterns) {
  if (!mapping.requirementPattern || !mapping.reason) {
    errors.push('需求映射缺少 requirementPattern 或 reason')
  }
  if (mapping.allFeatures !== true && !mapping.features?.length) {
    errors.push(`需求映射 ${mapping.requirementPattern ?? '(missing)'} 没有功能`)
  }
  for (const feature of mapping.features ?? []) {
    if (!featureIds.has(feature)) {
      errors.push(
        `需求映射 ${mapping.requirementPattern ?? '(missing)'} 引用了不存在的功能：${feature}`,
      )
    }
  }
}

function matchesRequirementPattern(id, pattern) {
  return pattern.endsWith('*') ? id.startsWith(pattern.slice(0, -1)) : id === pattern
}

const discoveredRequirements = new Set()
for (const file of walkFiles(designDir).filter((path) => extname(path) === '.md')) {
  const text = readFileSync(file, 'utf8')
  for (const match of text.matchAll(
    /^#{2,6}\s+((?:PRD|AUTH|WEB|MP|ADM|AGT|DIV|BAZI|ZIWEI|LY|QM|DLR|AI|ARC|DATA|UI)-[A-Za-z0-9-]+)\b/gm,
  )) {
    discoveredRequirements.add(match[1])
  }
}
for (const requirementId of discoveredRequirements) {
  const matched = requirementPatterns.some((mapping) =>
    matchesRequirementPattern(requirementId, mapping.requirementPattern),
  )
  if (!matched) {
    errors.push(`需求 ${requirementId} 没有登记到 requirement-map.json`)
  }
}

const fullstackFiles = walkFiles(fullstackDir).filter((path) => extname(path) === '.ts')
const allE2eSpecs = walkFiles(e2eDir).filter((path) => path.endsWith('.spec.ts'))
const usedFeatures = new Set()
for (const file of allE2eSpecs) {
  const text = readFileSync(file, 'utf8')
  if (!text.includes('@feature:')) continue
  for (const feature of featureTags(text)) {
    if (!featureIds.has(feature)) {
      errors.push(`${displayPath(file)} 使用了未登记的功能标签：@feature:${feature}`)
    }
    usedFeatures.add(feature)
  }
}

for (const feature of Object.values(features)) {
  for (const testPath of feature.tests ?? []) {
    const absolutePath = resolve(repoRoot, testPath)
    if (existsSync(absolutePath)) {
      testFileTexts.set(absolutePath, readFileSync(absolutePath, 'utf8'))
    }
  }
}
for (const file of fullstackFiles) {
  testFileTexts.set(file, readFileSync(file, 'utf8'))
}
for (const file of allE2eSpecs) {
  testFileTexts.set(file, readFileSync(file, 'utf8'))
}

for (const [id, action] of Object.entries(actionMap)) {
  if (action.coverageState !== 'automated') continue
  const actionTag = `@action:${id}`
  const hasEvidence = [...testFileTexts.values()].some((text) => text.includes(actionTag))
  if (!hasEvidence) {
    errors.push(`自动化动作 ${id} 声明了 ${actionTag}，但没有任何测试使用该标签`)
  }
}

for (const spec of fullstackFiles.filter((path) => path.endsWith('.spec.ts'))) {
  const text = readFileSync(spec, 'utf8')
  if (!text.includes('@feature:')) {
    errors.push(`${displayPath(spec)} 没有 @feature: 标签`)
  }
  if ((text.includes('async ({ page })') || text.includes('async ({ browser })')) &&
      !text.includes("from './runtime-guard'")) {
    errors.push(`${displayPath(spec)} 使用浏览器页面但未安装 runtime-guard`)
  }
  if (/\btest\.only\s*\(/.test(text)) {
    errors.push(`${displayPath(spec)} 禁止提交 test.only`)
  }
}

const previewFixturePath = resolve(e2eDir, 'preview-test.ts')
const previewFixtureText = existsSync(previewFixturePath)
  ? readFileSync(previewFixturePath, 'utf8')
  : ''
if (!previewFixtureText.includes('installRuntimeGuard')) {
  errors.push('preview-test.ts 必须为全部预览 E2E 自动安装 runtime guard')
}
for (const spec of allE2eSpecs.filter((path) => !displayPath(path).includes('/fullstack/'))) {
  const text = readFileSync(spec, 'utf8')
  if (text.includes("from '@playwright/test'") && !text.includes("from './preview-test'")) {
    errors.push(`${displayPath(spec)} 使用 Playwright 页面时未通过 preview-test 安装运行守卫`)
  }
}
const requestOrderEvidence = allE2eSpecs.some((path) =>
  readFileSync(path, 'utf8').includes('expectRequestOrder('),
)
if (!requestOrderEvidence) {
  errors.push('至少一个页面旅程必须使用 expectRequestOrder 断言请求顺序')
}

for (const feature of featureIds) {
  if (!usedFeatures.has(feature) && features[feature].tests?.some((path) => path.includes('/e2e/'))) {
    errors.push(`功能 ${feature} 有 E2E 测试文件，但没有任何用例使用 @feature:${feature}`)
  }
}

if (errors.length > 0) {
  for (const error of errors) console.error(`ERROR ${error}`)
  console.error(`test-catalog-check failed: ${errors.length} error(s)`)
  process.exit(1)
}

console.log(
  `test-catalog-check OK: ${featureIds.size} features, ${Object.keys(actionMap).length} actions, ` +
    `${mappings.length} impact mappings, ${requirementPatterns.length} requirement mappings, ` +
    `${discoveredRequirements.size} requirements, ${Object.keys(manualScenarios).length} manual scenarios, ` +
    `${usedFeatures.size} E2E feature tags`,
)
