# ============================================================================
# 查看环境状态：端口、健康检查、构建产物、数据库版本
# ----------------------------------------------------------------------------
# 示例：
#   .\status.ps1
#   .\status.ps1 -SkipDatabase    # 跳过数据库查询
# ============================================================================
[CmdletBinding()]
param(
    [switch]$SkipDatabase
)

$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\env.ps1"

function Show-Section {
    param([string]$Title)
    Write-Host ''
    Write-Host "=== $Title ===" -ForegroundColor Cyan
}

function Show-PortRow {
    param([string]$Name, [int]$Port)
    $procIds = Get-PortListeners -Port $Port
    if ($procIds.Count -gt 0) {
        Write-Host ("  {0,-12} {1,-6} 监听中 (PID {2})" -f $Name, $Port, ($procIds -join ',')) -ForegroundColor Green
    }
    else {
        Write-Host ("  {0,-12} {1,-6} 未监听" -f $Name, $Port) -ForegroundColor DarkGray
    }
}

# ------------------------------ 应用端口 ------------------------------
Show-Section '应用端口'
Show-PortRow -Name '后端' -Port $BackendPort
Show-PortRow -Name '前端' -Port $WebPort

# ---------------------------- 依赖服务端口 ----------------------------
Show-Section '依赖服务端口'
foreach ($entry in $DependencyPorts.GetEnumerator()) {
    Show-PortRow -Name $entry.Key -Port $entry.Value
}

# ------------------------------ 健康检查 ------------------------------
Show-Section '健康检查'
try {
    $health = Invoke-RestMethod -Uri $HealthUrl -TimeoutSec 8 -ErrorAction Stop
    $color = if ($health.status -eq 'UP') { 'Green' } else { 'Yellow' }
    Write-Host "  后端 health = $($health.status)" -ForegroundColor $color
}
catch {
    Write-Host '  后端 health = 不可达（服务未启动？）' -ForegroundColor Red
}

$webProbe = Get-PortListeners -Port $WebPort
if ($webProbe.Count -gt 0) {
    try {
        $code = (Invoke-WebRequest -Uri $WebUrl -TimeoutSec 8 -UseBasicParsing -ErrorAction Stop).StatusCode
        Write-Host "  前端 $WebUrl -> HTTP $code" -ForegroundColor Green
    }
    catch {
        Write-Host "  前端 $WebUrl -> 无响应" -ForegroundColor Yellow
    }
}
else {
    Write-Host '  前端未监听，跳过访问检查' -ForegroundColor DarkGray
}

# ------------------------------ 构建产物 ------------------------------
Show-Section '构建产物（加 -Rebuild 或执行 .\package.ps1 可刷新）'
$jar = Get-Item $BackendJar -ErrorAction SilentlyContinue
if ($jar) {
    Write-Host ("  后端 jar  {0} MB  {1}" -f [Math]::Round($jar.Length / 1MB, 1), $jar.LastWriteTime) -ForegroundColor Green
    Write-Host "            $BackendJar" -ForegroundColor DarkGray
}
else {
    Write-Host "  后端 jar  未构建：$BackendJar" -ForegroundColor Yellow
}

$distSize = Get-DirSizeMB -Path $WebDistDir
if ($null -ne $distSize) {
    $distTime = (Get-Item $WebDistDir).LastWriteTime
    Write-Host ("  前端 dist {0} MB  {1}" -f $distSize, $distTime) -ForegroundColor Green
    Write-Host "            $WebDistDir" -ForegroundColor DarkGray
}
else {
    Write-Host "  前端 dist 未构建：$WebDistDir" -ForegroundColor Yellow
}

# -------------------------------- 数据库 --------------------------------
if (-not $SkipDatabase) {
    Show-Section '数据库'
    if (-not (Test-Path $PsqlExe)) {
        Write-Host "  未找到 psql：$PsqlExe" -ForegroundColor DarkGray
    }
    elseif (-not (Get-PortListeners -Port $PgPort)) {
        Write-Host "  PostgreSQL 未监听端口 $PgPort，跳过查询" -ForegroundColor Yellow
    }
    else {
        $env:PGPASSWORD = $PgPassword
        $sql = "SELECT 'flyway=' || COALESCE((SELECT version FROM flyway_schema_history ORDER BY installed_rank DESC LIMIT 1), 'none')" +
        " || ', providers=' || (SELECT COUNT(*) FROM llm_provider WHERE enabled)" +
        " || ', models=' || (SELECT COUNT(*) FROM llm_model WHERE enabled)" +
        " || ', files=' || (SELECT COUNT(*) FROM file_object)" +
        " || ', gen_tasks=' || (SELECT COUNT(*) FROM generation_task);"
        $result = & $PsqlExe -h $PgHost -p $PgPort -U $PgUser -d $PgDatabase -t -A -c $sql 2>&1
        if ($LASTEXITCODE -eq 0) {
            Write-Host "  $($result | Select-Object -First 1)" -ForegroundColor Green
        }
        else {
            Write-Host "  查询失败：$($result | Select-Object -First 1)" -ForegroundColor Yellow
        }
    }
}

Write-Host ''
