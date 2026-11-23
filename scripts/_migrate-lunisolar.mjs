/**
 * 一次性迁移：把「历法基础层」从 bazi 模块私有目录抽到中性共享目录 utils/lunisolar/。
 *
 * <h3>为什么</h3>
 * 体检发现 `utils/bazi/` 被 47 处反向引用，其中 `pages/qimen/index.vue`、
 * `utils/qimen/engine.ts`、`utils/liuyao/liuyao.ts`、`utils/ziwei/chart.ts`、
 * `shared/engine/index.ts` 都在 import 它 —— 等于「历法/干支/节气/时区」这套**全项目基础能力
 * 寄生在八字模块里**。结果是：八字模块一改（甚至只是重构目录），奇门/六爻/紫微/大六壬全断；
 * 八字模块一旦下架，四个模块直接编译不过。这与「模块可随时上下架」的架构目标冲突。
 *
 * <h3>做法</h3>
 * 1. 把 `<bazi>/` 下的**基础计算文件**与整个 `engine/` 搬到 `utils/lunisolar/`；
 * 2. 全项目把 `@/utils/bazi/<基础>` 重写为 `@/utils/lunisolar/<基础>`；
 * 3. 留在 `<bazi>/` 的只有 `profile / prompt / smartChat`（八字业务），
 *    它们的相对 import 一并改写为新路径；
 * 4. `engine/` 整棵子树一起搬 → 内部相对 import 全部保持有效（无需逐条重写）。
 *
 * 用法：
 *   node scripts/_migrate-lunisolar.mjs --dry     # 只打印计划
 *   node scripts/_migrate-lunisolar.mjs           # 执行
 */
import { readdirSync, readFileSync, writeFileSync, mkdirSync, renameSync, existsSync, statSync } from 'node:fs'
import { join, dirname, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const SRC = resolve(here, '../agent-miniapp/src')
const FROM = join(SRC, 'utils/bazi')
const TO = join(SRC, 'utils/lunisolar')

const DRY = process.argv.includes('--dry')

/** 留在 bazi 模块的八字业务文件（其余基础计算全部搬走） */
const KEEP_IN_BAZI = new Set(['profile.ts', 'prompt.ts', 'smartChat.ts'])

/** 整个搬走的子目录 */
const MOVE_DIRS = ['engine']

if (!existsSync(FROM)) {
  console.error(`源目录不存在：${FROM}`)
  process.exit(1)
}

/* ---------- 1. 规划 ---------- */
const rootFiles = readdirSync(FROM).filter((n) => n.endsWith('.ts'))
const moveRoot = rootFiles.filter((n) => !KEEP_IN_BAZI.has(n))
const keepRoot = rootFiles.filter((n) => KEEP_IN_BAZI.has(n))

/** 被搬走的模块名（不含扩展名），用于 import 重写 */
const movedNames = new Set(moveRoot.map((n) => n.replace(/\.ts$/, '')))
MOVE_DIRS.forEach((d) => movedNames.add(d))

console.log('[migrate] 计划')
console.log(`  搬到 utils/lunisolar/: ${moveRoot.length} 个根文件 + 目录 [${MOVE_DIRS.join(', ')}]`)
console.log(`  留在 utils/bazi/:     ${keepRoot.join(', ')}`)
console.log(`  重写 import 依据: @/utils/bazi/{${[...movedNames].sort().join('|')},...}`)

/** 相对 import 可能不带扩展名，做前缀匹配 */
function isMovedSpec(rest) {
  if (!rest) return false
  for (const name of movedNames) {
    if (rest === name || rest.startsWith(name + '/')) return true
  }
  return false
}

/* ---------- 2. 扫描需要重写的文件 ---------- */
function walk(dir, out = []) {
  for (const n of readdirSync(dir)) {
    const f = join(dir, n)
    const st = statSync(f)
    if (st.isDirectory()) {
      if (n === 'node_modules' || n.startsWith('.')) continue
      walk(f, out)
    } else if (/\.(ts|vue)$/.test(n)) {
      out.push(f)
    }
  }
  return out
}

const allFiles = walk(SRC)
const rewrites = [] // { file, before, after, count }
let totalHits = 0

for (const file of allFiles) {
  const src = readFileSync(file, 'utf8')
  let out = src
  let hits = 0

  // ① alias 形式：@/utils/bazi/<moved>
  out = out.replace(/@\/utils\/bazi\/([A-Za-z0-9_./-]+)/g, (whole, rest) => {
    if (!isMovedSpec(rest)) return whole
    hits++
    return '@/utils/lunisolar/' + rest
  })

  // ② 留在 bazi 的文件里，相对 import 指向被搬走的文件 → 改成 alias
  const rel = relative(SRC, file).replace(/\\/g, '/')
  if (rel.startsWith('utils/bazi/')) {
    out = out.replace(/(['"])(\.\.?\/[A-Za-z0-9_./-]+)\1/g, (whole, q, spec) => {
      const abs = resolve(dirname(file), spec)
      const absRel = relative(SRC, abs).replace(/\\/g, '/')
      const m = absRel.match(/^utils\/bazi\/(.+)$/)
      if (!m) return whole
      if (!isMovedSpec(m[1])) return whole
      hits++
      return q + '@/utils/lunisolar/' + m[1] + q
    })
  }

  if (hits > 0 && out !== src) {
    rewrites.push({ file: rel, count: hits })
    totalHits += hits
    if (!DRY) writeFileSync(file, out, 'utf8')
  }
}

console.log(`\n[migrate] 需重写 import 的文件：${rewrites.length} 个，共 ${totalHits} 处`)
rewrites.slice(0, 12).forEach((r) => console.log(`  ${r.file}  (${r.count} 处)`))
if (rewrites.length > 12) console.log(`  ... 其余 ${rewrites.length - 12} 个`)

if (DRY) {
  console.log('\n[migrate] dry-run 结束，未改动任何文件')
  process.exit(0)
}

/* ---------- 3. 移动文件 ---------- */
mkdirSync(TO, { recursive: true })
let moved = 0
for (const name of moveRoot) {
  renameSync(join(FROM, name), join(TO, name))
  moved++
}
for (const dir of MOVE_DIRS) {
  const from = join(FROM, dir)
  const to = join(TO, dir)
  if (!existsSync(from)) continue
  if (existsSync(to)) {
    console.error(`目标已存在，拒绝覆盖：${to}`)
    process.exit(1)
  }
  renameSync(from, to)
  moved++
}
console.log(`\n[migrate] 已移动 ${moved} 项到 utils/lunisolar/`)
console.log(`[migrate] 请执行：npx vue-tsc --noEmit 验证，然后重跑门禁`)
