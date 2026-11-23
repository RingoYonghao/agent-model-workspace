#!/usr/bin/env node
/**
 * 解耦红线校验：扫描 src 下 TS/VUE 的 import，禁止模块间跨引用（含传递引用）。
 *
 * <p>规则（见 docs/history/术数模块解耦架构设计.md 第 3 节）：</p>
 * <ul>
 *   <li>模块目录（与 modules/registry 对齐）：pages/{bazi,liuyao,qimen,ziwei,daliuren}/、
 *       utils/{bazi,liuyao,qimen,ziwei,daliuren}/</li>
 *   <li>红线一（直接）：模块目录中的文件不得引用<b>另一个</b>模块的 pages/utils 目录</li>
 *   <li>红线二（传递，2026-10-25 补）：被 2 个以上模块用到的<b>共享文件</b>
 *       （组件 / stores / api / shared）不得引用某模块的私有 utils ——
 *       否则「共享组件 → A 模块私有能力」，会让 B 模块的上下架取决于 A</li>
 *   <li>放行一：共享能力 —— utils/bazi/engine/**（历法四柱）、utils/bazi/types、
 *       utils/bazi/{solarTime,placeTimeZone,subdivisionTz,dst,timezone,lunarDate,calendar,
 *       pendingDate,almanac} 与 utils/{authGuard,memberSilentLogin,request,sse,...} 等单文件基础设施</li>
 *   <li>放行二：基础设施页面（pages/index、pages/archive、pages/login、pages/community…）
 *       不是术数模块页面，引用模块能力（如今日一卦用六爻引擎）属存量既定设计
 *       —— 它们不是模块可达的种子，不参与红线二；下架对应模块时需同步处理（见 --audit）</li>
 * </ul>
 *
 * <p>退出码：0 = 无违规；1 = 有违规（列出文件与行号）。纳入 scripts/verify.ps1。</p>
 *
 * <p>{@code --audit}：额外打印「模块 → 共享组件 / 反向依赖」审计表，
 * 用于评估某模块下架的影响面（不改变退出码）。</p>
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)), 'agent-miniapp/src')

/** 术数模块目录名（与 modules/registry 的模块一一对应；占位模块无页面） */
const MODULE_DIRS = new Set(['bazi', 'liuyao', 'qimen', 'ziwei', 'daliuren'])

/** utils 下的共享单文件（基础设施，任何模块可用） */
const SHARED_UTILS = new Set([
  'request.ts', 'sse.ts', 'authGuard.ts', 'memberSilentLogin.ts', 'memberAuth.ts',
  'anonymousAuth.ts', 'terminology.ts', 'pageTitle.ts', 'layout.ts', 'upload.ts',
  'voiceRecorder.ts', 'utf8.ts', 'almanac.ts', 'area.ts', 'launchQuery.ts',
  'markdown.ts', 'deviceId.ts'
])

/**
 * 共享基础层前缀。
 *
 * <p><b>2026-10-25 架构调整</b>：原先历法/时区/干支这套「全项目基础能力」寄居在
 * {@code utils/bazi/} 里，导致八字模块被 47 处反向引用 —— 八字一改，
 * 奇门/六爻/紫微/大六壬全断；八字一下架，四个模块编译不过。
 * 已抽到中性的 {@code utils/lunisolar/}（历法基础层，不属于任何术数模块）。
 * 现在 {@code utils/bazi/} 只剩 {@code profile / prompt / smartChat} 三个八字业务文件。</p>
 */
const SHARED_PREFIXES = [
  // 历法基础层（干支 / 节气 / 四柱 / 时区 / 真太阳时 / 六曜…）
  '@/utils/lunisolar/',
  // 兼容期保留：上述文件的历史路径别名（迁移后应逐步清零）
  '@/utils/bazi/engine/',
  '@/utils/bazi/types',
  '@/utils/bazi/solarTime',
  '@/utils/bazi/placeTimeZone',
  '@/utils/bazi/subdivisionTz',
  '@/utils/bazi/dst',
  '@/utils/bazi/timezone',
  '@/utils/bazi/lunarDate',
  '@/utils/bazi/calendar',
  '@/utils/bazi/pendingDate',
  '@/utils/bazi/almanac',
  '@/utils/bazi/pillarRules'
]

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    const st = statSync(full)
    if (st.isDirectory()) {
      if (name === 'node_modules' || name.startsWith('.')) continue
      walk(full, out)
    } else if (/\.(ts|vue)$/.test(name)) {
      out.push(full)
    }
  }
  return out
}

/** 从 import/export 语句提取 '@/...' 或相对路径引用 */
function extractImports(source) {
  const out = []
  const lines = source.split(/\r?\n/)
  const pattern = /(?:import|export)\s+[^'"]*?from\s+['"]([^'"]+)['"]/g
  const dynamicPattern = /import\(\s*['"]([^'"]+)['"]\s*\)/g
  lines.forEach((text, index) => {
    let m
    pattern.lastIndex = 0
    while ((m = pattern.exec(text)) !== null) {
      out.push({ path: m[1], line: index + 1 })
    }
    dynamicPattern.lastIndex = 0
    while ((m = dynamicPattern.exec(text)) !== null) {
      out.push({ path: m[1], line: index + 1 })
    }
  })
  return out
}

/** 引用目标是否共享能力（返回 true = 放行） */
function isSharedSpec(spec) {
  if (SHARED_PREFIXES.some((prefix) => spec.startsWith(prefix))) return true
  const m = spec.match(/^@\/utils\/([^/]+)$/)
  if (m && SHARED_UTILS.has(m[1] + '.ts')) return true
  return false
}

/** 引用目标属于哪个模块（返回模块名或 null=共享/基础设施/非模块路径） */
function moduleOf(spec) {
  const m = spec.match(/^@\/(pages|utils)\/([^/]+)/)
  if (!m) return null
  const [, , name] = m
  return MODULE_DIRS.has(name) ? name : null
}

/** 文件自身归属的模块（返回模块名或 null=非模块文件） */
function ownerModuleOf(file) {
  const rel = relative(ROOT, file).replace(/\\/g, '/')
  const m = rel.match(/^(pages|utils)\/([^/]+)/)
  if (!m) return null
  const [, dir, name] = m
  if (!MODULE_DIRS.has(name)) return null
  if (dir === 'utils' && SHARED_UTILS.has(name + '.ts')) return null
  return name
}

const files = walk(ROOT)

/** import 路径解析到磁盘文件（'@/' 与相对路径；第三方包返回 null） */
function resolveSpec(spec, fromFile) {
  let base
  if (spec.startsWith('@/')) {
    base = join(ROOT, spec.slice(2))
  } else if (spec.startsWith('.')) {
    base = resolve(dirname(fromFile), spec)
  } else {
    return null
  }
  for (const candidate of [base + '.ts', base + '.vue', join(base, 'index.ts'), join(base, 'index.vue'), base]) {
    try {
      if (statSync(candidate).isFile()) return candidate
    } catch {
      // 不存在就试下一个后缀
    }
  }
  return null
}

/* ---------- 建图：文件 → 依赖文件 ---------- */
const importsOf = new Map()
const graph = new Map()
for (const file of files) {
  const list = extractImports(readFileSync(file, 'utf8'))
  importsOf.set(file, list)
  const deps = []
  for (const { path } of list) {
    const target = resolveSpec(path, file)
    if (target) deps.push(target)
  }
  graph.set(file, deps)
}

/* ---------- 各模块可达集合（页面/引擎为种子，穿过组件、stores、api…） ---------- */
const reachedBy = new Map()
for (const module of MODULE_DIRS) {
  const seeds = files.filter((file) => ownerModuleOf(file) === module)
  const seen = new Set(seeds)
  const queue = [...seeds]
  while (queue.length > 0) {
    const file = queue.pop()
    if (!reachedBy.has(file)) reachedBy.set(file, new Set())
    reachedBy.get(file).add(module)
    for (const dep of graph.get(file) ?? []) {
      if (!seen.has(dep)) {
        seen.add(dep)
        queue.push(dep)
      }
    }
  }
}

/* ---------- 红线判定：直接 + 传递 ---------- */
const violations = []
for (const [file, modules] of reachedBy) {
  const rel = relative(ROOT, file).replace(/\\/g, '/')
  const owner = ownerModuleOf(file)
  for (const { path: spec, line } of importsOf.get(file) ?? []) {
    if (isSharedSpec(spec)) continue
    const target = moduleOf(spec)
    if (!target) continue
    const outsiders = [...modules].filter((module) => module !== target)
    if (outsiders.length === 0) continue
    violations.push(
      owner
        ? `${rel}:${line} → ${spec}（模块 ${owner} 直接引用模块 ${target}，违反解耦红线）`
        : `${rel}:${line} → ${spec}（共享文件被 ${outsiders.join('/')} 使用，却引用模块 ${target} 私有能力，违反解耦红线）`
    )
  }
}

/* ---------- --audit：下架影响面审计（仅信息，不改变退出码） ---------- */
if (process.argv.includes('--audit')) {
  console.log('=== 模块 → 共享接触点（被 2+ 模块可达的非模块文件） ===')
  const touchpoints = [...reachedBy.entries()]
    .filter(([file, modules]) => modules.size >= 2 && !ownerModuleOf(file))
    .map(([file, modules]) => `${relative(ROOT, file).replace(/\\/g, '/')} ← ${[...modules].sort().join(',')}`)
  touchpoints.sort().forEach((line) => console.log('  ' + line))

  console.log('')
  console.log('=== 基础设施 → 模块（下架对应模块前需同步处理） ===')
  for (const file of files) {
    const owner = ownerModuleOf(file)
    const rel = relative(ROOT, file).replace(/\\/g, '/')
    if (owner || rel.startsWith('components/') || rel.startsWith('utils/') || rel.startsWith('shared/')) continue
    for (const { path: spec, line } of importsOf.get(file) ?? []) {
      if (isSharedSpec(spec)) continue
      const target = moduleOf(spec)
      if (!target) continue
      // 模块自己的 manifest 实现自己的 archiveReview/dailyPreview（动态 import 自己的 utils）：
      // 这是「模块自备能力」的落地方式，不是基础设施反向依赖，不计入
      if (rel.startsWith(`modules/${target}/`)) continue
      console.log(`  ${rel}:${line} → ${spec}`)
    }
  }
  console.log('')
}

if (violations.length > 0) {
  console.error(`[decouple] 发现 ${violations.length} 处跨模块引用：`)
  for (const v of violations) console.error('  ' + v)
  console.error('[decouple] 规则见 docs/history/术数模块解耦架构设计.md 第 3 节；共享能力请经 shared/ 出口或登记进本脚本放行清单')
  process.exit(1)
}
const sharedCount = [...reachedBy.values()].filter((modules) => modules.size >= 2).length
console.log(
  `[decouple] OK —— ${files.length} 个文件扫描完成，无跨模块引用（无直接引用，也无共享文件传递引用；` +
    `${sharedCount} 个文件被 2+ 模块共用且依赖全部落在放行清单）`
)
