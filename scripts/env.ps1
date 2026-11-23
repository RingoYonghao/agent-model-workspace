# ============================================================================
# 环境配置与公共函数（单一来源）
# ----------------------------------------------------------------------------
# start.ps1 / stop.ps1 / package.ps1 / status.ps1 都会 dot-source 本文件。
# 换机器、换路径、换端口时【只需修改本文件】。
# ============================================================================

# ---------------------------- 工具链绝对路径 ----------------------------
# JDK 25（LTS）：与 agent-platform/pom.xml 的 java.version / maven.compiler.release 保持一致。
# 二者不一致会出现「mvn 用 25 编译、脚本用 21 启动」的错位（class file major version 报错）。
$JavaExe = 'F:\ProgramFiles\Java\jdk-25.0.2\bin\java.exe'
$Java21Exe = 'F:\ProgramFiles\Java\jdk-21\bin\java.exe'
$MvnCmd  = 'F:\maven\maven-3.9.16_agent\bin\mvn.cmd'
$NpmCmd  = 'F:\ProgramFiles\nvm\nodejs\npm.cmd'
# node.exe itself (not npm.cmd): services.conf entries with runtime=node are
# launched directly, so that stop.cmd can match the "node" image column and the
# process does not sit behind an extra cmd.exe/npm.cmd wrapper.
$NodeExe = 'F:\ProgramFiles\nvm\nodejs\node.exe'
$PsqlExe = 'F:\ProgramFiles\PostgreSQL\17\bin\psql.exe'

# ------------------------------ 工程目录 ------------------------------
# 本仓库只承载跨项目脚本、文档和测试编排，业务项目位于其上一级目录。
$WorkspaceRoot = Split-Path -Parent $PSScriptRoot
$RepoRoot      = Split-Path -Parent $WorkspaceRoot
$BackendDir = Join-Path $RepoRoot 'agent-platform'
# 平台控制台：目录叫 agent-ai-web（npm 包名仍是 agent-web@1.0.0）。
$WebDir     = Join-Path $RepoRoot 'agent-ai-web'

# ------------------------------ 构建产物 ------------------------------
$BackendPom = Join-Path $BackendDir 'pom.xml'
$BackendJar = Join-Path $BackendDir 'agent-bootstrap\target\agent-platform.jar'
$WebDistDir = Join-Path $WebDir 'dist'

# ---------------------------- 端口 / Profile ----------------------------
# ⚠️ 端口必须与 agent-platform/agent-bootstrap/src/main/resources/application.yml 的
#    server.port 一致（当前 38083）。曾误设为 8080 —— 那是 Nacos 控制台占用的端口，
#    会导致 start.ps1 起的后端与 Nacos 抢端口而启动失败，status.ps1 的健康检查也会查错地址。
$BackendPort   = 38083
$WebPort       = 3000
# 注意：当前后端实例实际以 --spring.profiles.active=dev,nacos 运行（需注册到 Nacos 时用）。
# 这里仍是 'dev'，即脚本启动的实例不注册 Nacos；如需与线上一致请改为 'dev,nacos'。
$SpringProfile = 'dev'

# ------------------------------ 日志文件 ------------------------------
$BackendOutLog = Join-Path $BackendDir 'backend.out.log'
$BackendErrLog = Join-Path $BackendDir 'backend.err.log'
$WebOutLog     = Join-Path $WebDir 'vite.out.log'
$WebErrLog     = Join-Path $WebDir 'vite.err.log'

# ------------------------------ 运行时地址 ------------------------------
$BackendUrl = "http://localhost:$BackendPort"
$HealthUrl  = "$BackendUrl/actuator/health"
$WebUrl     = "http://localhost:$WebPort"

# ------------------------------ 数据库连接 ------------------------------
$PgHost     = 'localhost'
$PgPort     = 5432
$PgUser     = 'postgres'
$PgPassword = 'postgres'
$PgDatabase = 'agent_platform'

# --------------------------- 依赖服务的端口 ---------------------------
# 仅用于 status.ps1 探测，不由脚本启动
$DependencyPorts = [ordered]@{
    'PostgreSQL' = 5432
    'Redis'      = 6379
    'MinIO'      = 9000
}

# --------------------------- 进程识别特征串 ---------------------------
# 停止时只结束命令行包含这些片段的进程，避免误杀同端口的其它程序
$BackendMarker = 'agent-platform.jar'
$WebMarker     = 'agent-web'

# ============================================================================
# 公共函数
# ============================================================================

function Assert-Path {
    <# 路径不存在时给出明确指引，而不是让后续命令诡异失败 #>
    param([string]$Path, [string]$Name)
    if (-not (Test-Path $Path)) {
        throw "$Name 不存在：$Path`n请检查 scripts\env.ps1 中的配置，或先执行打包。"
    }
}

function Get-PortListeners {
    <# 返回占用指定端口的进程 ID（去重） #>
    param([int]$Port)
    return @(Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction SilentlyContinue |
        Select-Object -ExpandProperty OwningProcess -Unique)
}

function Stop-PortListener {
    <#
      结束占用指定端口的「本工程」进程。
      只有命令行包含 $Marker 的进程才结束；其它程序仅提示不结束，
      除非显式传入 -ForcePort。
    #>
    param(
        [int]$Port,
        [string]$Marker,
        [switch]$ForcePort
    )
    $procIds = Get-PortListeners -Port $Port
    if ($procIds.Count -eq 0) {
        Write-Host "  端口 $Port 未被占用" -ForegroundColor DarkGray
        return
    }
    foreach ($procId in $procIds) {
        if (-not $procId -or $procId -le 0) { continue }
        $proc = Get-CimInstance Win32_Process -Filter "ProcessId=$procId" -ErrorAction SilentlyContinue
        $cmdLine = if ($proc) { [string]$proc.CommandLine } else { '' }
        $isOurs = $ForcePort -or ($cmdLine -and $cmdLine -like "*$Marker*")
        if ($isOurs) {
            Stop-Process -Id $procId -Force -ErrorAction SilentlyContinue
            Write-Host "  已结束 PID=$procId（端口 $Port）" -ForegroundColor DarkGray
        }
        else {
            Write-Host "  [跳过] 端口 $Port 被非本工程进程占用：PID=$procId" -ForegroundColor Yellow
            Write-Host "         $cmdLine" -ForegroundColor DarkGray
            Write-Host "         如确认可结束，请加 -ForcePort" -ForegroundColor DarkGray
        }
    }
}

function Stop-ProcessesByMarker {
    <# 按命令行特征串批量结束进程，用于清理残留的父子进程链 #>
    param([string[]]$MustContain)
    $killed = 0
    foreach ($proc in Get-CimInstance Win32_Process -ErrorAction SilentlyContinue) {
        if (-not $proc.CommandLine) { continue }
        if ($proc.ProcessId -eq $PID) { continue }
        $hit = $true
        foreach ($fragment in $MustContain) {
            if ($proc.CommandLine -notlike "*$fragment*") { $hit = $false; break }
        }
        if ($hit) {
            Stop-Process -Id $proc.ProcessId -Force -ErrorAction SilentlyContinue
            $killed++
        }
    }
    return $killed
}

function Wait-PortOpen {
    <# 轮询等待端口进入监听状态 #>
    param([int]$Port, [int]$TimeoutSec = 90)
    $deadline = (Get-Date).AddSeconds($TimeoutSec)
    while ((Get-Date) -lt $deadline) {
        if (Get-PortListeners -Port $Port) { return $true }
        Start-Sleep -Milliseconds 500
    }
    return $false
}

function Wait-HealthUp {
    <# 轮询等待 actuator/health 返回 UP #>
    param([string]$Url, [int]$TimeoutSec = 150)
    $deadline = (Get-Date).AddSeconds($TimeoutSec)
    while ((Get-Date) -lt $deadline) {
        try {
            $response = Invoke-RestMethod -Uri $Url -TimeoutSec 5 -ErrorAction Stop
            if ($response.status) { return $response.status }
        }
        catch { }
        Start-Sleep -Seconds 2
    }
    return 'TIMEOUT'
}

function Show-LogTail {
    <# 失败时打印日志尾部，省去手动翻文件 #>
    param([string]$Path, [int]$Lines = 25)
    if (-not (Test-Path $Path)) {
        Write-Host "  （无日志文件：$Path）" -ForegroundColor DarkGray
        return
    }
    Write-Host "  ---- $([IO.Path]::GetFileName($Path)) 末尾 $Lines 行 ----" -ForegroundColor DarkGray
    Get-Content $Path -Tail $Lines -ErrorAction SilentlyContinue |
        ForEach-Object { Write-Host "  $_" -ForegroundColor DarkGray }
}

function Get-DirSizeMB {
    <# 目录总大小（MB），目录不存在返回 $null #>
    param([string]$Path)
    if (-not (Test-Path $Path)) { return $null }
    $bytes = (Get-ChildItem $Path -Recurse -File -ErrorAction SilentlyContinue |
        Measure-Object -Property Length -Sum).Sum
    if (-not $bytes) { return 0 }
    return [Math]::Round($bytes / 1MB, 1)
}

# =====================================================================
# JVM 通用选项
#
# -Djava.net.preferIPv4Stack=true
#   火山方舟（ark.cn-beijing.volces.com）等域名同时返回 AAAA 与 A 记录，
#   而本机没有 IPv6 路由 —— JDK 默认优先 IPv6，会先尝试 AAAA 并连接超时
#   （实测 node fetch 直接 ConnectTimeout，切换 IPv4 优先后立即成功）。
#   这里统一对所有 java 服务生效，避免逐个客户端做地址过滤。
#
# 用环境变量而不是命令行参数：services.conf 的 args 只能追加在 -jar 之后，
# 而 JVM 的 -D 参数必须位于 -jar 之前。
# =====================================================================
$env:JAVA_TOOL_OPTIONS = '-Djava.net.preferIPv4Stack=true'
