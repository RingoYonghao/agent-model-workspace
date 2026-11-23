# ============================================================================
# 生产打包（后端 jar + 前端 dist）
# ----------------------------------------------------------------------------
# 示例：
#   .\package.ps1                  # 后端 + 前端（后端跳过测试，与 CI 一致）
#   .\package.ps1 backend
#   .\package.ps1 frontend
#   .\package.ps1 backend -WithTests
#
# 产物：
#   agent-platform\agent-bootstrap\target\agent-platform.jar
#   agent-web\dist\
# ============================================================================
[CmdletBinding()]
param(
    [ValidateSet('all', 'backend', 'frontend')]
    [string]$Target = 'all',

    # 后端打包时执行单元测试（默认跳过，与日常构建保持一致）
    [switch]$WithTests,

    # 打包完成后自动把后端重新拉起（仅当打包前它是在运行的）
    [switch]$Restart
)

$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\env.ps1"

$script:Failed = @()
$script:BackendWasRunning = $false

function Build-Backend {
    Write-Host '=== 打包后端 ===' -ForegroundColor Cyan
    Assert-Path $MvnCmd 'Maven'

    # ⚠️ Windows 下运行中的 JVM 会锁定 jar，mvn clean 会直接失败：
    #    "Failed to delete ...\agent-platform.jar 另一个程序正在使用此文件"
    #    故打包前先把后端停掉（若 -Restart 则在打包结束后重新拉起）。
    $script:BackendWasRunning = [bool](Get-PortListeners -Port $BackendPort)
    if ($script:BackendWasRunning) {
        Write-Host '  后端正在运行，先停止（否则 jar 被占用，clean 会失败）...' -ForegroundColor Yellow
        Stop-PortListener -Port $BackendPort -Marker $BackendMarker
        Start-Sleep -Seconds 2
    }

    $mvnArgs = @('-B', '-f', $BackendPom, 'clean', 'package')
    if (-not $WithTests) { $mvnArgs += '-DskipTests' }
    Write-Host "  mvn $($mvnArgs -join ' ')" -ForegroundColor DarkGray

    # ⚠️ PowerShell 5.1 的坑：原生命令（mvn.cmd / npm.cmd）只要往 stderr 写任何内容
    #    （例如 JDK 25 的 "A terminally deprecated method in sun.misc.Unsafe" 警告），
    #    配合 2>&1 会被包装成 NativeCommandError；而本脚本开头设了
    #    $ErrorActionPreference = 'Stop'，于是构建还没跑完就在这一行中止
    #    （现象：只打印上面那行 mvn 命令，完全没有 BUILD SUCCESS/FAILURE 结果）。
    #    PS 7.3+ 可用 $PSNativeCommandUseErrorActionPreference 关掉该行为，5.1 没有，
    #    因此这里临时放宽为 Continue：成败判定完全交给 $LASTEXITCODE，
    #    真实错误文本仍会照常打印（Select-String 的 [ERROR] 分支不受影响）。
    $previousEap = $ErrorActionPreference
    $mvnExit = 1
    try {
        $ErrorActionPreference = 'Continue'
        & $MvnCmd @mvnArgs 2>&1 |
            Select-String -Pattern 'BUILD SUCCESS|BUILD FAILURE|\[ERROR\]' | Select-Object -Last 15
        $mvnExit = $LASTEXITCODE
    }
    finally {
        $ErrorActionPreference = $previousEap
    }

    if ($mvnExit -ne 0) {
        Write-Host '  后端打包失败' -ForegroundColor Red
        $script:Failed += '后端'
        return
    }

    $jar = Get-Item $BackendJar -ErrorAction SilentlyContinue
    Write-Host ("  后端打包成功：{0}  ({1} MB, {2})" -f `
            $jar.FullName, [Math]::Round($jar.Length / 1MB, 1), $jar.LastWriteTime) -ForegroundColor Green
}

function Build-Frontend {
    Write-Host '=== 打包前端 ===' -ForegroundColor Cyan
    Assert-Path $NpmCmd 'npm.cmd'

    $nodeModules = Join-Path $WebDir 'node_modules'
    $lockFile = Join-Path $WebDir 'package-lock.json'
    if (-not (Test-Path $nodeModules)) {
        $subCmd = if (Test-Path $lockFile) { 'ci' } else { 'install' }
        Write-Host "  未发现 node_modules，执行 npm $subCmd ..." -ForegroundColor DarkGray
        Push-Location $WebDir
        try {
            # 与 Build-Backend 同一根因：npm 常向 stderr 写弃用/审计警告，
            # 在 $ErrorActionPreference='Stop' 下会被当成终止性错误
            $previousEap = $ErrorActionPreference
            $ErrorActionPreference = 'Continue'
            & $NpmCmd $subCmd
            $npmExit = $LASTEXITCODE
            $ErrorActionPreference = $previousEap
            if ($npmExit -ne 0) { throw "npm $subCmd 失败" }
        }
        finally { Pop-Location }
    }

    # npm run build = vue-tsc --noEmit && vite build（先类型检查再构建）
    Push-Location $WebDir
    try {
        # 同上：vue-tsc / vite 的告警也走 stderr，需临时放宽错误处理
        $previousEap = $ErrorActionPreference
        $ErrorActionPreference = 'Continue'
        & $NpmCmd run build
        $buildExit = $LASTEXITCODE
        $ErrorActionPreference = $previousEap
    }
    finally { Pop-Location }

    if ($buildExit -ne 0) {
        Write-Host '  前端打包失败' -ForegroundColor Red
        $script:Failed += '前端'
        return
    }

    $sizeMB = Get-DirSizeMB -Path $WebDistDir
    $fileCount = (Get-ChildItem $WebDistDir -Recurse -File -ErrorAction SilentlyContinue).Count
    Write-Host ("  前端打包成功：{0}  ({1} MB, {2} 个文件)" -f `
            $WebDistDir, $sizeMB, $fileCount) -ForegroundColor Green
}

if ($Target -eq 'all' -or $Target -eq 'backend') { Build-Backend }
if ($Target -eq 'all' -or $Target -eq 'frontend') { Build-Frontend }

Write-Host ''
if ($script:Failed.Count -gt 0) {
    Write-Host "=== 失败：$($script:Failed -join '、') ===" -ForegroundColor Red
    if ($script:BackendWasRunning) {
        Write-Host '  后端已停止，修复后请执行：.\scripts\start.ps1 backend' -ForegroundColor Yellow
    }
    exit 1
}

Write-Host '=== 打包完成 ===' -ForegroundColor Green

if ($script:BackendWasRunning) {
    if ($Restart) {
        Write-Host ''
        Write-Host '  重新启动后端 ...' -ForegroundColor Cyan
        & (Join-Path $PSScriptRoot 'start.ps1') -Target backend
    }
    else {
        Write-Host '  提示：后端已在打包前停止，请执行 .\scripts\start.ps1 backend 重新启动' -ForegroundColor Yellow
        Write-Host '        （或下次直接加 -Restart 让本脚本自动拉起）' -ForegroundColor DarkGray
    }
}
