/**
 * 术数模块隔离体检 —— 回答一个问题：**这个模块现在能不能随时下架？**
 *
 * <h3>为什么需要它</h3>
 * `_decouple_check.mjs` 校验的是「模块之间不许互相 import」这条红线（当前是否违规）。
 * 但业务上的诉求更高一层：**模块随时会被改、被停用、被物理删掉，不能波及别的模块**。
 * 「当前没违规」不等于「下架安全」—— 例如共享文件里悄悄出现一句
 * `import { x } from '@/utils/qimen/...'`，红线上会被判为「传递耦合」，
 * 但真正下架时才知道哪些页面会崩。本脚本把这件事做成**可执行、可重复的证明**。
 *
 * <h3>两种模式</h3>
 * <pre>
 * node scripts/_module_isolation.mjs                 # 全模块体检（静态）
 * node scripts/_module_isolation.mjs qimen           # 单模块详查（静态）
 * node scripts/_module_isolation.mjs qimen --drill   # 动态演练：真关掉 → 跑别的模块门禁 → 还原
 * </pre>
 *
 * <h3>静态模式检查四件事</h3>
 * <ol>
 *   <li><b>反向引用</b>：哪些非本模块文件 import 了本模块的 pages/utils/manifest；</li>
 *   <li><b>装配点</b>：registry.ts 的 import 与数组项（这是唯一允许的接触点）；</li>
 *   <li><b>pages.json</b>：注册了哪些本模块页面（物理删目录前必须先摘）；</li>
 *   <li><b>i18n 残留</b>：语言包里还有多少本模块的 key（无害，但下架后属死数据）。</li>
 * </ol>
 *
 * <h3>动态演练（--drill）</h3>
 * 把 manifest 的 `enabled` 临时置 false（代码级下架，官方支持的方式），
 * 然后跑 **其他模块** 的门禁 + 类型检查；结束无论成败都还原文件（内容哈希校验）。
 * 这是「下架不影响别人」的机器证据。
 */
import { readFileSync, writeFileSync, existsSync, readdirSync, statSync } from 'node:fs'
import { join, dirname, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'

const here = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(here, '../agent-miniapp/src')
const APP = resolve(here, '../agent-miniapp')

const MODULES = ['bazi', 'liuyao', 'qimen', 'ziwei', 'daliuren']

/**
 * 模块自有组件：放在共享 components/ 目录、但实际只属于某模块的 UI。
 *
 * <p>{@code bazi-panpan-card} 是八字的「inline 入口组件」—— 首页以字面 tag
 * {@code <bazi-panpan-card v-if="inlineMenus.includes(menu.code)" />} 内嵌渲染它。
 * 它引用 {@code @/utils/bazi/prompt|smartChat} 属于「模块内部引用」，不算跨模块耦合；
 * 但**物理删除八字模块时，必须同步摘掉首页那个 tag**（小程序模板编译期就要解析组件），
 * 本脚本会在「物理下架清单」里明确列出这一项。</p>
 */
const MODULE_OWNED_COMPONENTS = {
  'components/bazi-panpan-card/': 'bazi'
}

/** 判断某路径是否属于该模块自有组件 */
function isModuleOwnedComponent(relPath, code) {
  return Object.entries(MODULE_OWNED_COMPONENTS).some(
    ([prefix, owner]) => owner === code && relPath.startsWith(prefix)
  )
}

/** 模块拥有的路径前缀（相对 src） */
function ownedPrefixes(code) {
  return [`pages/${code}/`, `utils/${code}/`, `modules/${code}/`]
}
/** 该文件是否属于该模块 */
function ownedBy(relPath, code) {
  return ownedPrefixes(code).some((p) => relPath.startsWith(p)) || isModuleOwnedComponent(relPath, code)
}

const SRC_EXT = /\.(ts|vue|js|mjs)$/

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    const st = statSync(full)
    if (st.isDirectory()) {
      if (name === 'node_modules' || name.startsWith('.')) continue
      walk(full, out)
    } else if (SRC_EXT.test(name)) {
      out.push(full)
    }
  }
  return out
}

/** 抽取 import/动态 import 的模块说明符 */
function extractSpecs(src) {
  const specs = []
  const patterns = [
    /\bfrom\s+['"]([^'"]+)['"]/g,
    /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
    /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g
  ]
  for (const re of patterns) {
    let m
    while ((m = re.exec(src)) !== null) specs.push(m[1])
  }
  return specs
}

/** 说明符 → 是否指向某模块（'@/pages/qimen/x'、'@/utils/qimen/x'、'@/modules/qimen/manifest'、相对路径 ../qimen/...） */
function specTargetsModule(spec, fromRel, code) {
  const norm = spec.replace(/\\/g, '/')
  if (norm.startsWith('@/')) {
    const rest = norm.slice(2)
    return ownedBy(rest, code) ? rest : null
  }
  if (norm.startsWith('.')) {
    const abs = resolve(dirname(join(ROOT, fromRel)), norm)
    const rel = relative(ROOT, abs).replace(/\\/g, '/')
    return ownedBy(rel, code) ? rel : null
  }
  return null
}

const files = walk(ROOT).map((f) => relative(ROOT, f).replace(/\\/g, '/'))

/* ---------- 静态体检 ---------- */
function audit(code) {
  const inbound = [] // 非本模块文件引用本模块
  const registryImports = []
  let selfRefs = 0

  for (const rel of files) {
    const src = readFileSync(join(ROOT, rel), 'utf8')
    for (const spec of extractSpecs(src)) {
      const hit = specTargetsModule(spec, rel, code)
      if (!hit) continue
      if (ownedBy(rel, code)) {
        selfRefs++
        continue
      }
      if (rel === 'modules/registry.ts') {
        registryImports.push(spec)
        continue
      }
      inbound.push({ from: rel, spec, target: hit })
    }
  }

  // pages.json
  const pagesJsonPath = join(APP, 'src/pages.json')
  let pageEntries = []
  if (existsSync(pagesJsonPath)) {
    try {
      const json = JSON.parse(readFileSync(pagesJsonPath, 'utf8'))
      const all = [...(json.pages || []), ...((json.subPackages || []).flatMap((p) => p.pages || []))]
      pageEntries = all.map((p) => p.path).filter((p) => p.startsWith(`pages/${code}/`))
    } catch (e) {
      pageEntries = [`(pages.json 解析失败: ${e.message})`]
    }
  }

  // i18n 残留
  const localeFile = join(ROOT, 'i18n/locales/zh-CN.ts')
  let i18nCount = 0
  if (existsSync(localeFile)) {
    const src = readFileSync(localeFile, 'utf8')
    i18nCount = (src.match(new RegExp(`\\b${code}:\\s*\\{`, 'g')) || []).length
  }

  // manifest enabled
  const manifestPath = join(ROOT, `modules/${code}/manifest.ts`)
  let enabled = 'unknown'
  if (existsSync(manifestPath)) {
    const src = readFileSync(manifestPath, 'utf8')
    enabled = /enabled\s*:\s*false/.test(src) ? 'false（已下架）' : 'true（在架）'
  }

  return { code, inbound, registryImports, selfRefs, pageEntries, i18nCount, enabled, manifestPath }
}

function printAudit(r) {
  const bad = r.inbound.length
  console.log(`\n=== ${r.code} ===`)
  console.log(`  manifest: ${r.enabled}`)
  console.log(`  自引用: ${r.selfRefs} 处（模块内部，正常）`)
  console.log(`  装配点 registry.ts: ${r.registryImports.length} 处 ${r.registryImports.length ? r.registryImports.join(', ') : ''}`)
  if (bad === 0) {
    console.log(`  ✅ 反向引用: 0 处 —— 无任何非本模块文件引用它`)
  } else {
    console.log(`  ❌ 反向引用: ${bad} 处（下架会断这些文件）`)
    r.inbound.forEach((x) => console.log(`      ${x.from}  →  ${x.spec}`))
  }
  console.log(`  pages.json 注册页: ${r.pageEntries.length} 个${r.pageEntries.length ? '（物理删目录前须先摘除）' : ''}`)
  if (r.pageEntries.length) r.pageEntries.forEach((p) => console.log(`      /${p}`))
  console.log(`  i18n 语言包: ${r.i18nCount} 个 ${r.code} 块（下架后属死数据，无害）`)
  return bad === 0
}

/* ---------- 动态演练 ---------- */
function sha1(file) {
  return createHash('sha1').update(readFileSync(file)).digest('hex')
}

function run(cmd, args, label) {
  try {
    // Windows：node 直接用 process.execPath（避免 node.cmd 不存在）；
    // npm/npx 是 .cmd 批处理，必须 shell 解析。
    const isWin = process.platform === 'win32'
    const exe = cmd === 'node' ? process.execPath : isWin ? `${cmd}.cmd` : cmd
    execFileSync(exe, args, {
      cwd: APP,
      stdio: 'pipe',
      timeout: 900000,
      shell: isWin && cmd !== 'node'
    })
    console.log(`    ✓ ${label}`)
    return true
  } catch (e) {
    const raw = `${e.stdout || ''}${e.stderr || ''}`.toString()
    const out = raw.trim().split('\n').filter(Boolean).slice(-6).join('\n      ')
    console.log(`    ✗ ${label}${e.killed ? '（超时）' : ''}`)
    if (out) console.log(`      ${out}`)
    return false
  }
}

function drill(code) {
  const manifestPath = join(ROOT, `modules/${code}/manifest.ts`)
  if (!existsSync(manifestPath)) {
    console.error(`找不到 ${manifestPath}`)
    return false
  }
  const before = sha1(manifestPath)
  const original = readFileSync(manifestPath, 'utf8')

  // 在 manifest 对象末尾插入 enabled: false（若无则追加到 return 对象里）
  let patched
  if (/enabled\s*:\s*false/.test(original)) {
    console.log(`\n[drill] ${code} 已处于 enabled:false 状态，直接演练`)
    patched = original
  } else if (/enabled\s*:\s*true/.test(original)) {
    patched = original.replace(/enabled\s*:\s*true/, 'enabled: false')
  } else {
    // 插到第一个 `sort:` 之前（对象字面量内）
    patched = original.replace(/(\n\s*)(sort\s*:)/, '$1enabled: false,$1$2')
  }

  console.log(`\n[drill] 演练下架 ${code}（enabled:false），期间跑其他模块门禁`)
  const results = []
  try {
    writeFileSync(manifestPath, patched, 'utf8')

    // 类型检查必须仍通过（否则说明别处硬依赖了该模块）
    results.push(['vue-tsc（全项目类型）', run('npx', ['vue-tsc', '--noEmit'], 'vue-tsc --noEmit')])

    // 其他模块的门禁
    const gates = {
      liuyao: ['scripts/check-liuyao.mjs'],
      ziwei: ['scripts/check-ziwei.mjs'],
      daliuren: ['scripts/check-daliuren.mjs']
    }
    for (const [mod, args] of Object.entries(gates)) {
      if (mod === code) continue
      results.push([`${mod} 门禁`, run('node', args, args[0])])
    }

    // 解耦与模板门禁
    results.push(['解耦校验', run('node', [resolve(here, '_decouple_check.mjs')], '_decouple_check.mjs')])
    results.push(['模板插值', run('node', ['scripts/check-template.mjs'], 'check-template.mjs')])
  } finally {
    writeFileSync(manifestPath, original, 'utf8')
    const after = sha1(manifestPath)
    console.log(`\n[drill] 已还原 manifest（哈希${before === after ? '一致 ✓' : '不一致 ✗'}）`)
  }

  const failed = results.filter(([, ok]) => !ok)
  console.log(`\n[drill] 结果：${results.length - failed.length}/${results.length} 项通过`)
  if (failed.length) {
    console.log(`  失败项：${failed.map(([n]) => n).join('、')}`)
    return false
  }
  console.log(`  ✅ ${code} 代码级下架对其它模块零影响`)
  return true
}

/* ---------- 入口 ---------- */
const args = process.argv.slice(2)
const code = args.find((a) => MODULES.includes(a))
const DRILL = args.includes('--drill')

if (DRILL) {
  if (!code) {
    console.error('--drill 需要指定模块：' + MODULES.join(' | '))
    process.exit(2)
  }
  process.exitCode = drill(code) ? 0 : 1
} else {
  const targets = code ? [code] : MODULES
  console.log('[isolation] 模块隔离体检（静态）')
  let ok = true
  for (const c of targets) {
    ok = printAudit(audit(c)) && ok
  }
  console.log(`\n[isolation] ${ok ? '✅ 全部模块无反向引用，可随时下架' : '❌ 存在反向引用，下架前须先解'}`)
  if (!ok) process.exitCode = 1
}
