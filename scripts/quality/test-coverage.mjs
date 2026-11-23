#!/usr/bin/env node

import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { dirname, extname, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const scriptDir = dirname(fileURLToPath(import.meta.url))
const workspaceRoot = resolve(scriptDir, '..', '..')
const repoRoot = resolve(workspaceRoot, '..')
const catalogDir = resolve(workspaceRoot, 'docs/testing/100-catalog')
const outputDir = resolve(workspaceRoot, 'artifacts/test-coverage')
const checkMode = process.argv.includes('--check')

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'))
}

function displayPath(path) {
  return relative(repoRoot, path).replaceAll('\\', '/')
}

function walkFiles(directory) {
  if (!existsSync(directory)) return []
  const result = []
  for (const entry of readdirSync(directory)) {
    const path = resolve(directory, entry)
    if (statSync(path).isDirectory()) result.push(...walkFiles(path))
    else result.push(path)
  }
  return result
}

function unique(values) {
  return [...new Set(values.filter((value) => typeof value === 'string' && value !== ''))]
}

const catalog = readJson(resolve(catalogDir, 'test-catalog.json'))
const actions = readJson(resolve(catalogDir, 'action-catalog.json'))
const manual = readJson(resolve(catalogDir, 'manual-prerequisites.json'))
const features = Object.entries(catalog.features ?? {})
const actionEntries = Object.entries(actions.actions ?? {})
const manualScenarios = manual.scenarios ?? {}

const testFiles = unique(
  features.flatMap(([, feature]) =>
    (feature.tests ?? []).map((path) => resolve(repoRoot, path)).filter(existsSync),
  ),
)
const testTextByFile = new Map(
  testFiles.map((path) => [path, readFileSync(path, 'utf8')]),
)
const allTestText = [...testTextByFile.values()].join('\n')

const featureReports = features.map(([id, feature]) => {
  const tests = (feature.tests ?? []).filter((path) => existsSync(resolve(repoRoot, path)))
  const e2eTests = tests.filter((path) => path.includes('/e2e/'))
  const unitTests = tests.filter((path) => !path.includes('/e2e/'))
  const apiEvidence = (feature.apis ?? []).map((api) => ({
    api,
    referencedByTest: allTestText.includes(api),
  }))
  const tableEvidence = (feature.tables ?? []).map((table) => ({
    table,
    referencedByTest: allTestText.includes(table),
  }))
  return {
    id,
    criticality: feature.criticality,
    routes: feature.routes ?? [],
    tests,
    e2eTests,
    unitTests,
    backendTests: feature.backendTests ?? [],
    nightlyTests: feature.nightlyTests ?? [],
    apiEvidence,
    tableEvidence,
    manualScenarioIds: feature.manualScenarioIds ?? [],
  }
})

const actionReports = actionEntries.map(([id, action]) => {
  const expectedTag = `@action:${id}`
  const evidenceFiles = testFiles
    .filter((path) => readFileSync(path, 'utf8').includes(expectedTag))
    .map(displayPath)
  return {
    id,
    feature: action.feature,
    criticality: action.criticality,
    route: action.route,
    coverageState: action.coverageState ?? 'unclassified',
    coverageReason: action.coverageReason ?? '',
    manualScenarioId: action.manualScenarioId ?? '',
    evidenceFiles,
  }
})

const manualScenarioReports = Object.entries(manualScenarios).map(([id, scenario]) => ({
  id,
  title: scenario.title,
  implemented: scenario.implemented === true,
  runtimePromptMode: scenario.runtimePromptMode,
  requirements: scenario.requirements ?? [],
}))
const unimplementedManualScenarios = manualScenarioReports.filter(
  (scenario) => !scenario.implemented,
)

const manifestFiles = walkFiles(resolve(repoRoot, 'agent-hlw-web/apps/pc/src/modules')).filter(
  (path) => path.endsWith('manifest.ts'),
)
const discoveredRoutes = []
for (const path of manifestFiles) {
  const text = readFileSync(path, 'utf8')
  for (const match of text.matchAll(/path:\s*['"]([^'"]+)['"]/g)) {
    if (match[1] !== '') discoveredRoutes.push(match[1])
  }
}
const routerPath = resolve(repoRoot, 'agent-hlw-web/apps/pc/src/router/index.ts')
if (existsSync(routerPath)) {
  const text = readFileSync(routerPath, 'utf8')
  for (const match of text.matchAll(/path:\s*['"]([^'"]+)['"]/g)) {
    if (match[1] !== '') discoveredRoutes.push(match[1])
  }
}

const registeredRoutes = new Set(features.flatMap(([, feature]) => feature.routes ?? []))
const routeReports = unique(discoveredRoutes)
  .sort()
  .map((route) => ({
    route,
    features: features
      .filter(([, feature]) => (feature.routes ?? []).includes(route))
      .map(([id]) => id),
    mapped: registeredRoutes.has(route),
  }))

const automatedActions = actionReports.filter((action) => action.coverageState === 'automated')
const notCoveredActions = actionReports.filter((action) => action.coverageState === 'not-covered')
const manualReadyActions = actionReports.filter((action) => action.coverageState === 'manual-ready')
const unimplementedManualActions = actionReports.filter(
  (action) => action.coverageState === 'manual-not-implemented',
)
const unclassifiedActions = actionReports.filter(
  (action) => action.coverageState === 'unclassified',
)
const unmappedRoutes = routeReports.filter((route) => !route.mapped)
const featuresWithoutE2E = featureReports.filter((feature) => feature.e2eTests.length === 0)

const structuralErrors = []
for (const action of automatedActions) {
  if (action.evidenceFiles.length === 0) {
    structuralErrors.push(`自动化动作 ${action.id} 没有 @action 标签证据`)
  }
}
for (const action of actionReports) {
  if (action.coverageState === 'unclassified') {
    structuralErrors.push(`动作 ${action.id} 未声明 coverageState`)
  }
  if (!action.coverageReason) {
    structuralErrors.push(`动作 ${action.id} 缺少 coverageReason`)
  }
}
for (const feature of featureReports) {
  if (
    feature.tests.length === 0 &&
    feature.backendTests.length === 0 &&
    feature.nightlyTests.length === 0
  ) {
    structuralErrors.push(`功能 ${feature.id} 没有可执行测试资产`)
  }
}
for (const route of unmappedRoutes) {
  structuralErrors.push(`路由 ${route.route} 未登记到任何功能测试目录`)
}

const report = {
  generatedAt: new Date().toISOString(),
  summary: {
    featureCount: featureReports.length,
    actionCount: actionReports.length,
    automatedActionCount: automatedActions.length,
    notCoveredActionCount: notCoveredActions.length,
    manualReadyActionCount: manualReadyActions.length,
    manualScenarioCount: manualScenarioReports.length,
    implementedManualScenarioCount:
      manualScenarioReports.length - unimplementedManualScenarios.length,
    unimplementedManualActionCount: unimplementedManualActions.length,
    routeCount: routeReports.length,
    mappedRouteCount: routeReports.length - unmappedRoutes.length,
    unmappedRouteCount: unmappedRoutes.length,
    featuresWithoutE2ECount: featuresWithoutE2E.length,
    backendTestCommandCount: featureReports.reduce(
      (count, feature) => count + feature.backendTests.length,
      0,
    ),
    nightlyTestCommandCount: featureReports.reduce(
      (count, feature) => count + feature.nightlyTests.length,
      0,
    ),
    structuralErrorCount: structuralErrors.length,
  },
  features: featureReports,
  actions: actionReports,
  manualScenarios: manualScenarioReports,
  routes: routeReports,
  gaps: {
    notCoveredActions,
    manualReadyActions,
    unimplementedManualActions,
    unimplementedManualScenarios,
    unmappedRoutes,
    featuresWithoutE2E,
    structuralErrors,
  },
}

mkdirSync(outputDir, { recursive: true })
writeFileSync(resolve(outputDir, 'coverage.json'), `${JSON.stringify(report, null, 2)}\n`)

const markdown = []
markdown.push('# 自动化覆盖与缺口报告')
markdown.push('')
markdown.push(`> 自动生成时间：${report.generatedAt}`)
markdown.push('')
markdown.push(
  `功能 ${report.summary.featureCount} 个；动作 ${report.summary.actionCount} 个；` +
    `已自动化动作 ${report.summary.automatedActionCount} 个；` +
    `可人工执行动作 ${report.summary.manualReadyActionCount} 个；` +
    `未覆盖动作 ${report.summary.notCoveredActionCount} 个；` +
    `待人工实现动作 ${report.summary.unimplementedManualActionCount} 个。`,
)
markdown.push('')
markdown.push(
  `发现路由 ${report.summary.routeCount} 个；已登记 ${report.summary.mappedRouteCount} 个；` +
    `未登记 ${report.summary.unmappedRouteCount} 个。`,
)
markdown.push('')
markdown.push('## 动作覆盖')
markdown.push('')
markdown.push('| 动作 | 功能 | 状态 | 证据 | 缺口或限制 |')
markdown.push('|---|---|---|---|---|')
for (const action of actionReports) {
  markdown.push(
    `| ${action.id} | ${action.feature} | ${action.coverageState} | ` +
      `${action.evidenceFiles.join('<br>') || '-'} | ${action.coverageReason} |`,
  )
}
markdown.push('')
markdown.push('## 人工场景')
markdown.push('')
markdown.push('| 场景 | 状态 | 交互方式 |')
markdown.push('|---|---|---|')
for (const scenario of manualScenarioReports) {
  markdown.push(
    `| ${scenario.id} | ${scenario.implemented ? 'implemented' : 'not-implemented'} | ` +
      `${scenario.runtimePromptMode} |`,
  )
}
markdown.push('')
markdown.push('## 后端测试')
markdown.push('')
if (report.summary.backendTestCommandCount === 0) {
  markdown.push('当前没有登记功能级后端测试。')
} else {
  markdown.push('| 功能 | 名称 | 工作目录 | 命令参数 |')
  markdown.push('|---|---|---|---|')
  for (const feature of featureReports) {
    for (const test of feature.backendTests) {
      markdown.push(
        `| ${feature.id} | ${test.name} | ${test.workingDirectory} | ` +
          `${(test.arguments ?? []).join(' ')} |`,
      )
    }
  }
}
markdown.push('')
markdown.push('## Nightly 专项')
markdown.push('')
if (report.summary.nightlyTestCommandCount === 0) {
  markdown.push('当前没有登记功能级 Nightly 测试。')
} else {
  markdown.push('| 功能 | 名称 | 工作目录 | 工具与参数 |')
  markdown.push('|---|---|---|---|')
  for (const feature of featureReports) {
    for (const test of feature.nightlyTests) {
      markdown.push(
        `| ${feature.id} | ${test.name} | ${test.workingDirectory} | ` +
          `${test.tool} ${(test.arguments ?? []).join(' ')} |`,
      )
    }
  }
}
markdown.push('')
markdown.push('## 未登记测试的功能路由')
markdown.push('')
if (unmappedRoutes.length === 0) {
  markdown.push('无。')
} else {
  markdown.push('| 路由 |')
  markdown.push('|---|')
  for (const route of unmappedRoutes) markdown.push(`| ${route.route} |`)
}
markdown.push('')
markdown.push('## 结构性问题')
markdown.push('')
if (structuralErrors.length === 0) {
  markdown.push('无。')
} else {
  for (const error of structuralErrors) markdown.push(`- ${error}`)
}
markdown.push('')
writeFileSync(resolve(outputDir, 'coverage.md'), `${markdown.join('\n')}\n`)

console.log(
  `test-coverage: ${featureReports.length} features, ${actionReports.length} actions, ` +
    `${automatedActions.length} automated actions, ${unmappedRoutes.length} unmapped routes`,
)
console.log(`report: ${displayPath(resolve(outputDir, 'coverage.md'))}`)

if (checkMode && structuralErrors.length > 0) {
  for (const error of structuralErrors) console.error(`ERROR ${error}`)
  process.exit(1)
}
