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
import { dirname, extname, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const scriptDir = dirname(fileURLToPath(import.meta.url))
const workspaceRoot = resolve(scriptDir, '..', '..')
const repoRoot = resolve(workspaceRoot, '..')
const catalog = JSON.parse(
  readFileSync(resolve(workspaceRoot, 'docs/testing/100-catalog/test-catalog.json'), 'utf8'),
)
const features = catalog.features ?? {}
const outputRoot = resolve(workspaceRoot, 'artifacts/test-inventory')
const checkMode = process.argv.includes('--check')
const databaseMode = process.argv.includes('--database')
const errors = []

function walk(directory) {
  if (!existsSync(directory)) return []
  const result = []
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const absolute = resolve(directory, entry.name)
    if (entry.isSymbolicLink()) continue
    if (entry.isDirectory()) {
      if (['node_modules', 'dist', 'dist-e2e', 'target', 'coverage'].includes(entry.name)) {
        continue
      }
      result.push(...walk(absolute))
    } else if (entry.isFile()) {
      result.push(absolute)
    }
  }
  return result
}

function displayPath(path) {
  return relative(repoRoot, path).replaceAll('\\', '/')
}

function unique(values) {
  return [...new Set(values.filter(Boolean))].sort()
}

function normalizeEndpoint(path) {
  const withoutQuery = path.split('?')[0].replace(/\/+$/, '')
  return withoutQuery === '' ? '/' : withoutQuery
}

const pcRoot = resolve(repoRoot, 'agent-hlw-web/apps/pc/src')
const frontendFiles = walk(pcRoot).filter((path) =>
  ['.ts', '.vue', '.js'].includes(extname(path)),
)

const routes = new Map()
for (const path of frontendFiles) {
  const rel = displayPath(path)
  if (!rel.endsWith('/manifest.ts') && !rel.endsWith('/router/index.ts')) continue
  const text = readFileSync(path, 'utf8')
  for (const match of text.matchAll(/path:\s*['"]([^'"]+)['"]/g)) {
    if (match[1] === '' || match[1].includes('pathMatch')) continue
    const route = match[1].startsWith('/') ? match[1] : `/${match[1]}`
    const source = routes.get(route) ?? []
    source.push(rel)
    routes.set(route, source)
  }
}

const frontendApis = new Map()
const apiPattern = /['"`]((?:\/app-api|\/admin-api|\/open|\/pan-api)[^'"`\s]*)['"`]/g
for (const path of frontendFiles) {
  const rel = displayPath(path)
  if (rel.includes('/e2e/')) continue
  const text = readFileSync(path, 'utf8')
  for (const match of text.matchAll(apiPattern)) {
    const endpoint = normalizeEndpoint(match[1].replace(/\$\{[^}]+\}/g, ':param'))
    const sources = frontendApis.get(endpoint) ?? []
    sources.push(rel)
    frontendApis.set(endpoint, sources)
  }
}

const backendApis = new Map()
const javaControllers = [
  ...walk(resolve(repoRoot, 'agent-cloud-mini')),
  ...walk(resolve(repoRoot, 'agent-platform')),
].filter((path) => path.endsWith('Controller.java'))
for (const path of javaControllers) {
  const rel = displayPath(path)
  if (!rel.includes('/src/main/java/')) continue
  const text = readFileSync(path, 'utf8')
  const classMapping = /@RequestMapping\s*\(\s*(?:value\s*=\s*)?["']([^"']+)["']/.exec(text)
  const base = classMapping?.[1] ?? ''
  for (const match of text.matchAll(
    /@(?:Get|Post|Put|Delete|Patch|Request)Mapping\s*(?:\(\s*(?:value\s*=\s*)?["']([^"']*)["'])?/g,
  )) {
    const suffix = match[1] ?? ''
    const endpoint = normalizeEndpoint(`${base}/${suffix}`.replace(/\/+/g, '/'))
    const sources = backendApis.get(endpoint) ?? []
    sources.push(rel)
    backendApis.set(endpoint, sources)
  }
}

const menus = new Map()
const moduleInventory = []
const manifests = walk(resolve(repoRoot, 'agent-hlw-web/apps/pc/src/modules')).filter(
  (path) => path.endsWith('manifest.ts'),
)
for (const path of manifests) {
  const rel = displayPath(path)
  const moduleName = rel.split('/').at(-2)
  const text = readFileSync(path, 'utf8')
  const moduleRoutes = [...text.matchAll(/path:\s*['"](\/[^'"]+)['"]/g)].map(
    (match) => match[1],
  )
  const accessCodes = [...text.matchAll(/accessCode:\s*['"]([^'"]+)['"]/g)].map(
    (match) => match[1],
  )
  moduleInventory.push({
    module: moduleName,
    source: rel,
    routes: unique(moduleRoutes),
    accessCodes: unique(accessCodes),
    portal: text.includes('portal: true'),
    portalNav: text.includes('portalNav: true'),
  })
  for (const match of text.matchAll(/accessCode:\s*['"]([^'"]+)['"]/g)) {
    const current = menus.get(match[1]) ?? { code: match[1], modules: [], routes: [] }
    current.modules = unique([...current.modules, moduleName])
    menus.set(match[1], current)
  }
  for (const match of text.matchAll(/path:\s*['"](\/[^'"]+)['"]/g)) {
    const route = match[1]
    const source = [...menus.values()].find((menu) => menu.modules.includes(moduleName))
    if (source) source.routes = unique([...source.routes, route])
  }
}

let databaseMenus = []
if (databaseMode) {
  const psql = process.env.AGENT_PSQL ?? 'F:\\ProgramFiles\\PostgreSQL\\17\\bin\\psql.exe'
  if (!existsSync(psql)) {
    errors.push(`psql not found for database inventory: ${psql}`)
  } else {
    try {
      const output = execFileSync(
        psql,
        [
          '-h',
          process.env.PGHOST ?? '127.0.0.1',
          '-p',
          process.env.PGPORT ?? '5432',
          '-U',
          process.env.PGUSER ?? 'postgres',
          '-d',
          process.env.PGDATABASE ?? 'agent-sys',
          '-At',
          '-F',
          '\t',
          '-c',
          `SELECT id, name, platform, COALESCE(code, ''), COALESCE(path, ''),
                  COALESCE(anonymous_visible::text, ''), COALESCE(status::text, ''),
                  COALESCE(visible::text, '')
             FROM system_menu
            WHERE deleted = 0
            ORDER BY platform, parent_id, sort, id`,
        ],
        {
          encoding: 'utf8',
          env: { ...process.env, PGPASSWORD: process.env.PGPASSWORD ?? 'postgres' },
        },
      )
      databaseMenus = output
        .split(/\r?\n/)
        .filter(Boolean)
        .map((line) => {
          const [id, name, platform, code, path, anonymousVisible, status, visible] =
            line.split('\t')
          return { id, name, platform, code, path, anonymousVisible, status, visible }
        })
    } catch (error) {
      errors.push(`database menu inventory failed: ${error.message}`)
    }
  }
}

const registeredRoutes = new Set(
  Object.values(features).flatMap((feature) => feature.routes ?? []),
)
const catalogApis = unique(Object.values(features).flatMap((feature) => feature.apis ?? []))
const discoveredApis = unique([...frontendApis.keys(), ...backendApis.keys()])
function endpointMatches(discovered, registered) {
  const aliases = (value) => {
    const normalized = normalizeEndpoint(value)
    return unique([
      normalized,
      normalized.replace(/^\/(?:admin-api|app-api)/, ''),
      `/${normalized}`,
    ])
  }
  return aliases(discovered).some((discoveredAlias) => {
    const left = discoveredAlias.split('/')
    return aliases(registered).some((registeredAlias) => {
      const right = registeredAlias.split('/')
      if (left.length !== right.length) return false
      return left.every((segment, index) => {
        const expected = right[index]
        return (
          segment === expected ||
          segment.startsWith('{') ||
          segment.startsWith(':') ||
          expected.startsWith('{') ||
          expected.startsWith(':')
        )
      })
    })
  })
}
const unmappedRoutes = [...routes.keys()].filter((route) => !registeredRoutes.has(route))
const missingCatalogApis = catalogApis.filter(
  (api) => !discoveredApis.some((discovered) => endpointMatches(discovered, api)),
)
const unregisteredApis = discoveredApis.filter(
  (api) => !catalogApis.some((registered) => endpointMatches(api, registered)),
)

if (unmappedRoutes.length > 0) {
  for (const route of unmappedRoutes) errors.push(`route not registered in test catalog: ${route}`)
}
if (missingCatalogApis.length > 0) {
  for (const api of missingCatalogApis) errors.push(`catalog API not found in code: ${api}`)
}
if (menus.size === 0) errors.push('no frontend menu access code was discovered')

const report = {
  version: 1,
  generatedAt: new Date().toISOString(),
  summary: {
    routeCount: routes.size,
    frontendApiCount: frontendApis.size,
    backendApiCount: backendApis.size,
    menuCodeCount: menus.size,
    moduleCount: moduleInventory.length,
    databaseMenuCount: databaseMenus.length,
    unmappedRouteCount: unmappedRoutes.length,
    missingCatalogApiCount: missingCatalogApis.length,
    unregisteredApiCount: unregisteredApis.length,
    errorCount: errors.length,
  },
  routes: [...routes].map(([route, sources]) => ({ route, sources: unique(sources) })),
  apis: {
    frontend: [...frontendApis].map(([api, sources]) => ({ api, sources: unique(sources) })),
    backend: [...backendApis].map(([api, sources]) => ({ api, sources: unique(sources) })),
    unregistered: unregisteredApis,
  },
  menus: {
    modules: moduleInventory.sort((a, b) => a.module.localeCompare(b.module)),
    code: [...menus.values()],
    database: databaseMenus,
  },
  gaps: {
    unmappedRoutes,
    missingCatalogApis,
    unregisteredApis,
  },
  errors,
}

mkdirSync(outputRoot, { recursive: true })
writeFileSync(
  resolve(outputRoot, 'inventory.json'),
  `${JSON.stringify(report, null, 2)}\n`,
  'utf8',
)

const markdown = [
  '# Web 路由、API 与菜单清单',
  '',
  `- 生成时间：${report.generatedAt}`,
  `- 路由：${routes.size}`,
  `- 前端 API：${frontendApis.size}`,
  `- 后端 API：${backendApis.size}`,
  `- 前端菜单码：${menus.size}`,
  `- 前端模块：${moduleInventory.length}`,
  `- 数据库菜单：${databaseMenus.length || '未启用数据库扫描'}`,
  `- 未登记路由：${unmappedRoutes.length}`,
  `- 目录引用但代码中未找到的 API：${missingCatalogApis.length}`,
  `- 代码中发现但尚未登记的 API：${unregisteredApis.length}`,
  '',
  '## 路由',
  '',
  '| 路由 | 来源 |',
  '|---|---|',
  ...report.routes.map((item) => `| ${item.route} | ${item.sources.join('<br>')} |`),
  '',
  '## 前端 API',
  '',
  '| API | 来源 |',
  '|---|---|',
  ...report.apis.frontend.map((item) => `| ${item.api} | ${item.sources.join('<br>')} |`),
  '',
  '## 菜单码',
  '',
  '| 菜单码 | 模块 | 路由 |',
  '|---|---|---|',
  ...report.menus.code.map(
    (item) => `| ${item.code} | ${item.modules.join(',')} | ${item.routes.join('<br>')} |`,
  ),
  '',
  '## 前端模块',
  '',
  '| 模块 | 路由 | 菜单码 |',
  '|---|---|---|',
  ...report.menus.modules.map(
    (item) =>
      `| ${item.module} | ${item.routes.join('<br>') || '-'} | ${item.accessCodes.join(',') || '-'} |`,
  ),
  '',
  '## 缺口',
  '',
  ...(unmappedRoutes.length === 0 ? ['- 无未登记路由。'] : unmappedRoutes.map((item) => `- 未登记路由：${item}`)),
  ...missingCatalogApis.map((item) => `- 目录 API 未在代码中找到：${item}`),
  ...unregisteredApis.map((item) => `- 代码 API 尚未登记：${item}`),
  '',
]
writeFileSync(resolve(outputRoot, 'inventory.md'), `${markdown.join('\n')}\n`, 'utf8')

console.log(
  `inventory: ${routes.size} routes, ${frontendApis.size + backendApis.size} APIs, ` +
    `${menus.size} menu codes, ${errors.length} errors`,
)
console.log(`report: ${displayPath(resolve(outputRoot, 'inventory.md'))}`)
for (const error of errors) console.error(`ERROR ${error}`)

if (checkMode && errors.length > 0) process.exit(1)
