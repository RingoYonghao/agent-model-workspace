# ============================================================================
# 提交前自检：文档结构 + 后端编译/单元测试 + 前端类型检查/构建
# ----------------------------------------------------------------------------
# 示例：
#   .\verify.ps1                  # 后端 + 前端（等价 CI 跑的东西）
#   .\verify.ps1 docs             # 只检查文档结构、链接、元数据和追踪
#   .\verify.ps1 backend          # 只跑后端
#   .\verify.ps1 frontend -Fast   # 前端只做类型检查（秒级，不构建）
#
# 退出码：0 全部通过；1 有失败项 —— 可直接用于 CI 或 git pre-push hook。
#
# 与 package.ps1 的区别：
#   package.ps1 产出可部署产物；本脚本只回答「当前代码是否可提交」，
#   因此默认刻意不跑 package（见 Test-Backend 的注释）。
#
# ⚠️ 本文件必须保存为【UTF-8 with BOM】：
#    PowerShell 5.1 对无 BOM 的文件按 ANSI(GBK) 解码，中文字符串会乱码，
#    且多字节字符会「吞掉」紧随其后的字符（包括 $ 变量名），导致语法被破坏、
#    命令静默不执行。scripts/ 下其它脚本均为带 BOM 的 UTF-8。
# ============================================================================
[CmdletBinding()]
param(
    [ValidateSet('all', 'docs', 'backend', 'frontend')]
    [string]$Target = 'all',

    # 前端只做类型检查，跳过 vite 构建
    [switch]$Fast,

    # 后端连打包一起做（会先停后端；仅在需要产物时用）
    [switch]$WithPackage
)

$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\env.ps1"

$script:Failed = @()

function Test-Docs {
    Write-Host '=== 文档：链接、元数据、索引和需求 ID ===' -ForegroundColor Cyan
    $node = Get-Command node.exe -ErrorAction SilentlyContinue
    if (-not $node) {
        Write-Host '  未找到 node.exe' -ForegroundColor Red
        $script:Failed += '文档'
        return
    }
    Push-Location $RepoRoot
    try {
        $result = Invoke-NativeCaptured -Exe $node.Source -Arguments @('scripts/quality/docs-check.mjs') `
            -Filter 'docs-check|ERROR|WARN' -Tail 30
    }
    finally { Pop-Location }
    if ($result.ExitCode -ne 0) {
        Write-Host '  文档检查失败' -ForegroundColor Red
        $script:Failed += '文档'
        return
    }
    Write-Host '  文档检查通过' -ForegroundColor Green
}

<#
  执行原生命令并同时「实时显示关心的行 + 完整捕获输出」。

  两个 PowerShell 5.1 的坑，都在这里处理：
    ① 原生命令（JVM / maven / npm）的 stderr 在 $ErrorActionPreference='Stop'
       加 2>&1 时会被当成 ErrorRecord，直接终止脚本 —— 而 JVM 的
       "Sharing is only supported for boot loader classes" 告警恰好走 stderr。
       故本函数内临时把偏好降为 Continue。
    ② stderr 行是 ErrorRecord 而非 String，用 "$_" 统一转成字符串，
       否则后续 Select-String / 匹配会得到空结果。
#>
function Invoke-NativeCaptured {
    param(
        [string]$Exe,
        [string[]]$Arguments,
        [string]$Filter,
        [int]$Tail = 25
    )

    $previous = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
        & $Exe @Arguments 2>&1 |
            ForEach-Object { "$_" } |
            Tee-Object -Variable captured |
            Select-String -Pattern $Filter |
            Select-Object -Last $Tail |
            ForEach-Object { Write-Host "  $_" -ForegroundColor DarkGray }
        $code = $LASTEXITCODE
    }
    finally {
        $ErrorActionPreference = $previous
    }
    # Tee 捕获的全量输出（含 stderr）供调用方汇总
    return @{ ExitCode = $code; Output = @($captured) }
}

function Test-Backend {
    Write-Host '=== 后端：编译 + 单元测试 ===' -ForegroundColor Cyan
    Assert-Path $MvnCmd 'Maven'

    $goals = @('test')
    if ($WithPackage) { $goals = @('clean', 'package') }

    # ⚠️ 默认刻意用 test 而不是 package：
    #    ① Windows 下运行中的 JVM 会锁定 target 里的 jar，clean 会直接失败
    #       （package.ps1 为此专门先停后端）；
    #    ② test 已含「全量编译」，足以拦截编译错误；
    #    ③ 自检不应打断正在跑的服务。
    Push-Location $BackendDir
    try {
        if ($WithPackage) {
            if (Get-PortListeners -Port $BackendPort) {
                Write-Host '  后端正在运行，先停止（jar 被占用会导致 clean 失败）...' -ForegroundColor Yellow
                Stop-PortListener -Port $BackendPort -Marker $BackendMarker
                Start-Sleep -Seconds 2
            }
        }

        $mvnArgs = @('-B', '-f', $BackendPom) + $goals
        Write-Host "  mvn $($goals -join ' ')" -ForegroundColor DarkGray

        $result = Invoke-NativeCaptured -Exe $MvnCmd -Arguments $mvnArgs `
            -Filter 'Tests run:|BUILD SUCCESS|BUILD FAILURE|\[ERROR\]|^\[INFO\] Building '
    }
    finally { Pop-Location }

    # 每个模块的汇总行形如「[INFO] Tests run: 17, Failures: 0, ...」，不带 "-- in xxx"
    $aggregates = @($result.Output | Where-Object {
            $_ -match 'Tests run: \d+, Failures: \d+, Errors: \d+, Skipped: \d+' -and $_ -notmatch '-- in '
        })
    if ($aggregates.Count -gt 0) {
        $total = 0; $failed = 0; $errored = 0; $skipped = 0
        foreach ($line in $aggregates) {
            if ($line -match 'Tests run: (\d+), Failures: (\d+), Errors: (\d+), Skipped: (\d+)') {
                $total += [int]$Matches[1]; $failed += [int]$Matches[2]
                $errored += [int]$Matches[3]; $skipped += [int]$Matches[4]
            }
        }
        $color = if (($failed + $errored) -gt 0) { 'Red' } else { 'DarkGray' }
        Write-Host ("  合计用例 {0}，失败 {1}，错误 {2}，跳过 {3}" -f $total, $failed, $errored, $skipped) -ForegroundColor $color
    }
    else {
        Write-Host '  未解析到测试汇总（可能没有测试模块被执行）' -ForegroundColor Yellow
    }

    if ($result.ExitCode -ne 0) {
        Write-Host '  后端自检失败' -ForegroundColor Red
        $script:Failed += '后端'
        return
    }
    Write-Host '  后端自检通过' -ForegroundColor Green
}

function Test-Frontend {
    # build = vue-tsc --noEmit && vite build，已经包含类型检查
    $task = 'build'
    if ($Fast) { $task = 'type-check' }
    Write-Host "=== 前端：npm run $task ===" -ForegroundColor Cyan
    Assert-Path $NpmCmd 'npm.cmd'

    if (-not (Test-Path (Join-Path $WebDir 'node_modules'))) {
        $lockFile = Join-Path $WebDir 'package-lock.json'
        $subCmd = 'install'
        if (Test-Path $lockFile) { $subCmd = 'ci' }
        Write-Host "  未发现 node_modules，执行 npm $subCmd ..." -ForegroundColor Yellow
        Push-Location $WebDir
        try {
            & $NpmCmd $subCmd
            if ($LASTEXITCODE -ne 0) { throw "npm $subCmd 失败" }
        }
        finally { Pop-Location }
    }

    Push-Location $WebDir
    try {
        $result = Invoke-NativeCaptured -Exe $NpmCmd -Arguments @('run', $task) `
            -Filter 'error|Error|ERROR|✓|built in|vue-tsc' -Tail 20
    }
    finally { Pop-Location }

    if ($result.ExitCode -ne 0) {
        Write-Host '  前端自检失败' -ForegroundColor Red
        $script:Failed += '前端'
        return
    }
    Write-Host '  前端自检通过' -ForegroundColor Green
}

<#
  模块解耦检查：术数模块之间不得互相 import（直接引用 + 经共享文件的传递引用）。

  为什么必须放进自检：红线一旦破，A 模块的上下架/重构会连带 B 模块编译失败，
  而这类问题在类型检查与构建里完全看不出来（import 本身是合法的）。
  规则与放行清单见 scripts/_decouple_check.mjs 头部注释；
  加 --audit 可打印「模块 → 共享接触点 / 基础设施 → 模块」的下架影响面。
#>
<#
  紫微盘面布局体检（防「遮盖 / 重叠 / 串台 / 文字被裁」复发）。

  为什么必须进门禁：盘面格子只有 89x156px 却要装 4 层信息，
  前几轮反复出现「宫名被裁一半」「相邻宫的星漂进来」，靠人眼看截图总是晚一步。
  本次根因是 grid 行高写死 220rpx 而格子 min-height 是 280rpx，
  行比格矮 30px，于是每行都叠在下一行上 —— 类型检查和构建都发现不了这个问题。

  检查项见 scripts/check-ziwei-layout.mjs：溢出 / 重叠 / 被裁 / 遮挡 / 串台 / 宫名缺失。
  需要 dist/build/h5，因此 --fast 模式跳过。
#>
function Test-ZiweiLayout {
    Write-Host '=== 紫微盘面布局体检（重叠/溢出/串台/被裁） ===' -ForegroundColor Cyan
    Push-Location $WebDir
    try {
        $result = Invoke-NativeCaptured -Exe $NodeCmd -Arguments @('scripts/check-ziwei-layout.mjs', '--self-test') `
            -Filter '布局体检|✗|✓' -Tail 20
    }
    finally { Pop-Location }

    if ($result.ExitCode -ne 0) {
        Write-Host '  盘面布局体检失败' -ForegroundColor Red
        $script:Failed += '盘面布局'
        return
    }
    Write-Host '  盘面布局体检通过' -ForegroundColor Green
}

function Test-ZiweiTextClip {
    <#
      紫微盘面「文本截断 / 纵向被裁 / 控件越界 / 边框过浅」全量扫描。

      与 Test-ZiweiLayout 的分工：布局体检是**门禁**（少量断言、跑得快、防回归）；
      这两个是**探测**（全组合 + 全选择器），专门抓体检还没覆盖到的同类问题。
      代价是慢（各约 1-3 分钟），所以只在非 -Fast 时跑。

      历史价值：
        · _audit-text-clip 抓出「4rpx 在 320 屏只剩 1.7px，线条断续」→ 改固定 2px
        · _audit-detail-sheet 补上「从没打开过弹层」的盲区
    #>
    Write-Host '=== 紫微盘面文本截断全量扫描（4 视口 × 6 盘 × 3 视图 × 简/全） ===' -ForegroundColor Cyan
    Push-Location $WebDir
    try {
        $r1 = Invoke-NativeCaptured -Exe $NodeCmd -Arguments @('scripts/_audit-text-clip.mjs') `
            -Filter '扫描|✗|✓|未发现' -Tail 15
        $r2 = Invoke-NativeCaptured -Exe $NodeCmd -Arguments @('scripts/_audit-text-clip.mjs', '--wide') `
            -Filter '扫描|✗|✓|未发现' -Tail 15
        $r3 = Invoke-NativeCaptured -Exe $NodeCmd -Arguments @('scripts/_audit-detail-sheet.mjs') `
            -Filter '扫描|✗|✓|不遮' -Tail 15
    }
    finally { Pop-Location }

    if ($r1.ExitCode -ne 0) { Write-Host '  文本截断扫描（手机视口）失败' -ForegroundColor Red; $script:Failed += '文本截断' }
    elseif ($r2.ExitCode -ne 0) { Write-Host '  文本截断扫描（大屏/横屏）失败' -ForegroundColor Red; $script:Failed += '大屏适配' }
    elseif ($r3.ExitCode -ne 0) { Write-Host '  详情弹层扫描失败' -ForegroundColor Red; $script:Failed += '详情弹层' }
    else { Write-Host '  文本截断 / 大屏适配 / 详情弹层 扫描通过' -ForegroundColor Green }
}

function Test-Decoupling {
    Write-Host '=== 解耦检查：模块间零跨引用（直接 + 传递） ===' -ForegroundColor Cyan
    $node = Get-Command node.exe -ErrorAction SilentlyContinue
    $scriptFile = Join-Path $RepoRoot 'scripts\_decouple_check.mjs'
    if (-not $node) {
        Write-Host '  未找到 node.exe，跳过解耦检查' -ForegroundColor Yellow
        $script:Failed += '解耦'
        return
    }
    if (-not (Test-Path $scriptFile)) {
        Write-Host "  未找到 $scriptFile" -ForegroundColor Red
        $script:Failed += '解耦'
        return
    }

    Push-Location $RepoRoot
    try {
        $result = Invoke-NativeCaptured -Exe $node.Source -Arguments @('scripts/_decouple_check.mjs') `
            -Filter 'decouple|违反|引用' -Tail 12
    }
    finally { Pop-Location }

    if ($result.ExitCode -ne 0) {
        Write-Host '  解耦检查失败：存在跨模块引用' -ForegroundColor Red
        $script:Failed += '解耦'
        return
    }
    Write-Host '  解耦检查通过' -ForegroundColor Green

    # 追加：模块隔离体检（静态）。解耦检查保证「没有 A→B 的 import」，
    # 但业务要求更高一层——「任意模块随时可下架，不能波及别的模块」。
    # 这里校验每个模块的【反向引用】为 0（即没有任何非本模块文件依赖它）。
    # 加 --drill <code> 可做动态演练（临时关停该模块并跑其他模块门禁）。
    $isoFile = Join-Path $RepoRoot 'scripts\_module_isolation.mjs'
    if (-not (Test-Path $isoFile)) {
        Write-Host '  未找到 _module_isolation.mjs，跳过隔离体检' -ForegroundColor Yellow
        return
    }
    Push-Location $RepoRoot
    try {
        $iso = Invoke-NativeCaptured -Exe $node.Source -Arguments @('scripts/_module_isolation.mjs') `
            -Filter 'isolation|反向引用' -Tail 12
    }
    finally { Pop-Location }

    if ($iso.ExitCode -ne 0) {
        Write-Host '  隔离体检失败：存在模块被外部引用，无法随时下架' -ForegroundColor Red
        $script:Failed += '模块隔离'
        return
    }
    Write-Host '  模块隔离体检通过（各模块均可随时下架）' -ForegroundColor Green
}

$startedAt = Get-Date
if ($Target -eq 'all' -or $Target -eq 'docs') { Test-Docs }
if ($Target -eq 'all' -or $Target -eq 'backend') { Test-Backend }
if ($Target -eq 'all' -or $Target -eq 'frontend') {
    Test-Frontend
    Test-Decoupling
    # 布局体检依赖构建产物 dist/build/h5；--fast 只做类型检查、不产出，故跳过
    if (-not $Fast) { Test-ZiweiLayout }
    if (-not $Fast) { Test-ZiweiTextClip }
}

$elapsed = [Math]::Round(((Get-Date) - $startedAt).TotalSeconds, 1)
Write-Host ''
if ($script:Failed.Count -gt 0) {
    Write-Host "=== 自检失败：$($script:Failed -join '、')（耗时 ${elapsed}s）===" -ForegroundColor Red
    exit 1
}
Write-Host "=== 全部自检通过（耗时 ${elapsed}s）===" -ForegroundColor Green


