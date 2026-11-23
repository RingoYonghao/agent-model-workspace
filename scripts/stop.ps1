# ============================================================================
# 停止后端 / 前端服务
# ----------------------------------------------------------------------------
# 示例：
#   .\stop.ps1                  # 停止前后端
#   .\stop.ps1 backend
#   .\stop.ps1 all -ForcePort   # 端口被非本工程进程占用时也强制结束
#
# 默认只结束命令行匹配本工程特征的进程（后端 agent-platform.jar、
# 前端 agent-web），避免误杀恰好占用同端口的其它程序。
# ============================================================================
[CmdletBinding()]
param(
    [ValidateSet('all', 'backend', 'frontend')]
    [string]$Target = 'all',

    # 端口被非本工程进程占用时，也一并结束
    [switch]$ForcePort
)

$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\env.ps1"

if ($Target -eq 'all' -or $Target -eq 'backend') {
    Write-Host '=== 停止后端 ===' -ForegroundColor Cyan
    Stop-PortListener -Port $BackendPort -Marker $BackendMarker -ForcePort:$ForcePort
    # 清理可能残留的旧实例（例如换端口启动的历史进程）
    $extra = Stop-ProcessesByMarker -MustContain @($BackendMarker)
    if ($extra -gt 0) { Write-Host "  另清理残留进程 $extra 个" -ForegroundColor DarkGray }
    if (-not (Get-PortListeners -Port $BackendPort)) {
        Write-Host "  后端已停止（端口 $BackendPort 已释放）" -ForegroundColor Green
    }
    else {
        Write-Host "  后端仍在监听端口 $BackendPort" -ForegroundColor Yellow
    }
}

if ($Target -eq 'all' -or $Target -eq 'frontend') {
    Write-Host '=== 停止前端 ===' -ForegroundColor Cyan
    Stop-PortListener -Port $WebPort -Marker $WebMarker -ForcePort:$ForcePort
    # npm run dev 会派生 npm -> node -> vite 的进程链，需按特征串一并清理
    $extra = Stop-ProcessesByMarker -MustContain @($WebMarker, 'vite')
    $extra += Stop-ProcessesByMarker -MustContain @($WebMarker, 'npm-cli')
    if ($extra -gt 0) { Write-Host "  另清理派生进程 $extra 个" -ForegroundColor DarkGray }
    if (-not (Get-PortListeners -Port $WebPort)) {
        Write-Host "  前端已停止（端口 $WebPort 已释放）" -ForegroundColor Green
    }
    else {
        Write-Host "  前端仍在监听端口 $WebPort" -ForegroundColor Yellow
    }
}

Write-Host ''
Write-Host '完成。' -ForegroundColor Green
