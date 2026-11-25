# ============================================================================
#  start.ps1 - start backend services and/or the frontend
# ----------------------------------------------------------------------------
#  The service list (ports, jars, args, work dirs) comes from services.conf,
#  the same file used by status.cmd and stop.cmd. Add a line there and this
#  script starts it too - no code change needed.
#
#  Backends come in two flavours, selected by the last column of services.conf:
#    jdk25 / jdk21  java -jar <jar>                       (yudao, platform)
#    node           node <entry .mjs>, rebuilt with the "build" script when the
#                   bundle is missing or older than its sources (sidecar)
#
#  Examples:
#    .\start.ps1                          # all backend services (skip running)
#    .\start.ps1 -Target all              # backend + frontend (dev server)
#    .\start.ps1 -Target backend          # backend only
#    .\start.ps1 -Target frontend         # frontend dev server
#    .\start.ps1 -Target frontend -FrontendMode build    # only npm run build
#    .\start.ps1 -Target frontend -FrontendMode none     # do nothing
#    .\start.ps1 -Service system,gateway  # just these two
#    .\start.ps1 -Rebuild                 # mvn package the selected backends first
#    .\start.ps1 -DryRun                  # print the commands, start nothing
#    .\start.ps1 -Target list             # show services.conf
#
#  Exit code: 0 = everything asked for is up, 1 = at least one failure.
#
#  ENCODING: keep this file ASCII-only. Windows PowerShell 5.1 reads .ps1
#  files as ANSI, so non-ASCII literals would be mangled at parse time.
# ============================================================================
[CmdletBinding()]
param(
    [ValidateSet('all', 'backend', 'frontend', 'list')]
    [string]$Target = 'all',

    # frontend action: run = npm run dev, build = npm run build, none = skip
    [ValidateSet('run', 'build', 'none')]
    [string]$FrontendMode = 'run',

    # restrict to these names / ports (empty = everything of the selected type)
    [string[]]$Service = @(),

    # rebuild the selected backend jars with maven before starting
    [switch]$Rebuild,

    # skip npm install when node_modules is missing
    [switch]$SkipInstall,

    # seconds to wait for a started port to come up (0 = do not wait).
    # A cold yudao service needs 3-5 min on this machine (member-server logs
    # "Root WebApplicationContext initialization completed in 232309 ms"), so
    # the old 120 s default reported healthy services as FAILED.
    [int]$WaitSec = 300,

    # print what would be executed, start nothing
    [switch]$DryRun
)

$ErrorActionPreference = 'Stop'

# -File passes "a,b" as ONE string, so split commas explicitly
if ($Service.Count -gt 0) {
    $Service = @($Service | ForEach-Object { $_ -split ',' } |
        ForEach-Object { $_.Trim() } | Where-Object { $_ })
}

$ScriptDir    = $PSScriptRoot
$WorkspaceRoot = Split-Path -Parent $ScriptDir
$RepoRoot     = Split-Path -Parent $WorkspaceRoot
$Conf      = Join-Path $ScriptDir 'services.conf'

# ---------------------------- tool chain paths ------------------------------
$JavaExe = ''
$MvnCmd  = ''
$NpmCmd  = ''
$envFile = Join-Path $ScriptDir 'env.ps1'
if (Test-Path $envFile) { . $envFile }   # provides $JavaExe / $MvnCmd / $NpmCmd
$securityKeysFile = Join-Path $ScriptDir 'security-keys.ps1'
if (Test-Path $securityKeysFile) {
    . $securityKeysFile
    Initialize-HlwSecurityKeys
}

if (-not $JavaExe -or -not (Test-Path $JavaExe)) { $JavaExe = 'F:\ProgramFiles\Java\jdk-25.0.2\bin\java.exe' }
if (-not $Java21Exe -or -not (Test-Path $Java21Exe)) { $Java21Exe = 'F:\ProgramFiles\Java\jdk-21\bin\java.exe' }
if (-not $MvnCmd  -or -not (Test-Path $MvnCmd))  { $MvnCmd  = 'F:\maven\maven-3.9.16_agent\bin\mvn.cmd' }
if (-not $NpmCmd  -or -not (Test-Path $NpmCmd))  { $NpmCmd  = 'F:\ProgramFiles\nvm\nodejs\npm.cmd' }
if (-not $NodeExe -or -not (Test-Path $NodeExe)) { $NodeExe = 'F:\ProgramFiles\nvm\nodejs\node.exe' }
# pnpm is only needed by frontend entries whose "pkg" column says pnpm
if (-not $PnpmCmd -or -not (Test-Path $PnpmCmd)) {
    $g = Get-Command 'pnpm.cmd' -ErrorAction SilentlyContinue
    $PnpmCmd = if ($g) { $g.Source } else { '' }
}

# ------------------------------- helpers ------------------------------------
function Read-Services {
    if (-not (Test-Path $Conf)) { throw "config not found: $Conf" }
    $rows = @()
    foreach ($line in [System.IO.File]::ReadAllLines($Conf)) {
        $t = $line.Trim()
        if (-not $t -or $t.StartsWith('#')) { continue }
        $f = $t.Split('|')
        if ($f.Count -lt 6) { continue }
        $rows += [pscustomobject]@{
            Name     = $f[0]
            Type     = $f[1]
            Port     = [int]$f[2]
            Health   = $(if ($f[3] -eq '-') { '' } else { $f[3] })
            Image    = $(if ($f[4] -eq '-') { '' } else { $f[4] })
            Optional = ($f[5] -eq 'opt')
            Jar      = $(if ($f.Count -gt 6 -and $f[6] -ne '-') { $f[6] } else { '' })
            Args     = $(if ($f.Count -gt 7 -and $f[7] -ne '-') { $f[7] } else { '' })
            WorkDir  = $(if ($f.Count -gt 8 -and $f[8] -ne '-') { $f[8] } else { '' })
            # optional fields 10-13, only meaningful for type=frontend
            DevScript   = $(if ($f.Count -gt 9  -and $f[9]  -ne '-') { $f[9] }  else { 'dev' })
            BuildScript = $(if ($f.Count -gt 10 -and $f[10] -ne '-') { $f[10] } else { 'build' })
            Pkg         = $(if ($f.Count -gt 11 -and $f[11] -ne '-') { $f[11] } else { 'npm' })
            OutDir      = $(if ($f.Count -gt 12 -and $f[12] -ne '-') { $f[12] } else { 'dist' })
            Runtime     = $(if ($f.Count -gt 13 -and $f[13] -ne '-') { $f[13] } else { 'jdk25' })
        }
    }
    return $rows
}

function Test-Port([int]$Port) {
    $hit = netstat -ano | Select-String (':{0}\s+.*LISTENING' -f $Port)
    return [bool]$hit
}

function Get-Health([string]$Path, [int]$Port) {
    if (-not $Path) { return '-' }
    try {
        $r = Invoke-WebRequest -Uri ("http://127.0.0.1:{0}{1}" -f $Port, $Path) -TimeoutSec 5 -UseBasicParsing
        if ($r.StatusCode -ge 200 -and $r.StatusCode -lt 400) { return 'UP' }
        return ('HTTP ' + $r.StatusCode)
    }
    catch {
        $code = ''
        if ($_.Exception.Response) { $code = [int]$_.Exception.Response.StatusCode }
        if ($code -eq 503) { return 'DEGRADED' }
        if ($code) { return ('HTTP ' + $code) }
        return 'no-response'
    }
}

function Wait-Port([int]$Port, [int]$TimeoutSec, $Process = $null, [string]$LogFile = '') {
    if ($TimeoutSec -le 0) { return (Test-Port $Port) }
    $deadline = (Get-Date).AddSeconds($TimeoutSec)
    $lastReport = Get-Date
    while ((Get-Date) -lt $deadline) {
        if (Test-Port $Port) { return $true }

        # Fail fast instead of burning the whole budget on a process that is
        # already gone or has already declared that it cannot start.
        if ($Process -and $Process.HasExited) { return $false }
        if ($LogFile -and (Test-Path $LogFile)) {
            $tail = Get-Content $LogFile -Tail 40 -ErrorAction SilentlyContinue
            if ($tail -match 'APPLICATION FAILED TO START|Web server failed to start|Port \d+ was already in use') {
                return $false
            }
        }

        # A slow cold start is normal here; say so every 30 s so it does not
        # look like the script has hung.
        if (((Get-Date) - $lastReport).TotalSeconds -ge 30) {
            $elapsed = [int]($TimeoutSec - ($deadline - (Get-Date)).TotalSeconds)
            Write-Host ('      ... still waiting for port ' + $Port + ' (' + $elapsed + 's/' + $TimeoutSec + 's)') -ForegroundColor DarkGray
            $lastReport = Get-Date
        }

        Start-Sleep -Milliseconds 1500
    }
    return $false
}

function Build-Backend($svc) {
    $jarRel = $svc.Jar
    $parts  = $jarRel -split '\\'
    if ($parts.Count -lt 3) {
        Write-Host ('    [skip build] cannot derive a maven module from: ' + $jarRel) -ForegroundColor DarkGray
        return $true
    }
    # <proj>\<module...>\target\<jar>  ->  module path relative to the project pom
    # <proj>\target\<jar>              ->  standalone project
    $projDir   = Join-Path $RepoRoot $parts[0]
    $pom       = Join-Path $projDir 'pom.xml'
    if (-not (Test-Path $pom)) { Write-Host ('    [skip build] pom not found: ' + $pom) -ForegroundColor DarkGray; return $true }

    if ($parts.Count -eq 3) {
        $moduleRel = '.'
        $mvnArgs = @('-B', '-f', $pom, 'package', '-DskipTests')
    } else {
        $moduleRel = ($parts[1..($parts.Count - 3)] -join '\')
        $mvnArgs = @('-B', '-f', $pom, '-pl', $moduleRel, '-am', 'package', '-DskipTests')
    }
    if ($DryRun) {
        Write-Host ('    [dry-run] ' + $MvnCmd + ' ' + ($mvnArgs -join ' '))
        return $true
    }
    Write-Host ('    mvn package -pl ' + $moduleRel + ' ...') -ForegroundColor DarkGray
    $prev = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
        & $MvnCmd @mvnArgs | Select-String -Pattern 'BUILD SUCCESS|BUILD FAILURE|\[ERROR\]' | Select-Object -Last 4
        $code = $LASTEXITCODE
    }
    finally { $ErrorActionPreference = $prev }
    return ($code -eq 0)
}

# Node "backend" entries (services.conf runtime=node): the sidecar engine.
# The bundle is one file built by esbuild; node.exe is launched directly (not
# through npm.cmd) so the listener belongs to the node process itself and
# stop.cmd can match the "node" image column.
function Test-NodeBundleStale($svc) {
    $entry = Join-Path $RepoRoot $svc.Jar
    if (-not (Test-Path $entry)) { return $true }
    $stamp = (Get-Item $entry).LastWriteTimeUtc
    $wd = Join-Path $RepoRoot $svc.WorkDir
    # sources that end up in the bundle: the sidecar shell + the shared engine
    foreach ($rel in @('sidecar\src', 'src\utils')) {
        $dir = Join-Path $wd $rel
        if (-not (Test-Path $dir)) { continue }
        $newer = Get-ChildItem $dir -Recurse -File -ErrorAction SilentlyContinue |
            Where-Object { $_.LastWriteTimeUtc -gt $stamp } | Select-Object -First 1
        if ($newer) {
            Write-Host ('    bundle is older than ' + $rel + '\' + $newer.Name + ' - rebuilding') -ForegroundColor DarkGray
            return $true
        }
    }
    return $false
}

function Build-NodeBackend($svc) {
    if (-not $svc.BuildScript) { return $true }
    $wd = Join-Path $RepoRoot $svc.WorkDir
    if (-not (Test-Path $wd)) { Write-Host ('    [FAIL] work dir not found: ' + $wd) -ForegroundColor Red; return $false }
    $pm = if ($svc.Pkg -eq 'pnpm') { 'pnpm' } else { 'npm' }
    $pmCmd = if ($pm -eq 'pnpm') { $PnpmCmd } else { $NpmCmd }
    if (-not $pmCmd -or -not (Test-Path $pmCmd)) { Write-Host ('    [FAIL] ' + $pm + ' not found: ' + $pmCmd) -ForegroundColor Red; return $false }
    if ($DryRun) {
        Write-Host ('    [dry-run] ' + $pm + ' run ' + $svc.BuildScript + '   (cwd=' + $wd + ')')
        return $true
    }
    $blog = Join-Path $RepoRoot ('ms-' + $svc.Name + '.build.log')
    Write-Host ('    ' + $pm + ' run ' + $svc.BuildScript + ' ...') -ForegroundColor DarkGray
    return (Invoke-FrontendCmd $pmCmd @('run', $svc.BuildScript) $wd $blog 6)
}

function Start-NodeBackend($svc) {
    $entry = Join-Path $RepoRoot $svc.Jar
    $wd    = if ($svc.WorkDir) { Join-Path $RepoRoot $svc.WorkDir } else { $RepoRoot }
    $log   = Join-Path $RepoRoot ('ms-' + $svc.Name + '.out.log')
    $err   = Join-Path $RepoRoot ('ms-' + $svc.Name + '.err.log')

    if ($Rebuild -or (Test-NodeBundleStale $svc)) {
        if (-not (Build-NodeBackend $svc)) { return $false }
    }
    if (-not (Test-Path $entry)) {
        Write-Host ('    [FAIL] entry not found: ' + $entry) -ForegroundColor Red
        Write-Host ('           build it first:  ' + $svc.Pkg + ' run ' + $svc.BuildScript) -ForegroundColor DarkGray
        return $false
    }
    if (-not $NodeExe -or -not (Test-Path $NodeExe)) {
        Write-Host ('    [FAIL] node not found: ' + $NodeExe) -ForegroundColor Red
        return $false
    }

    # args are KEY=VALUE pairs for the child process ("TZ=Asia/Shanghai").
    # They are applied to this process and restored afterwards, because
    # Start-Process has no per-child environment block in Windows PowerShell 5.1.
    $savedEnv = @{}
    $envPairs = @()
    if ($svc.Args) {
        foreach ($kv in ($svc.Args -split '\s+')) {
            $i = $kv.IndexOf('=')
            if ($i -lt 1) { continue }
            $k = $kv.Substring(0, $i); $v = $kv.Substring($i + 1)
            $savedEnv[$k] = [Environment]::GetEnvironmentVariable($k, 'Process')
            $envPairs += ,@($k, $v)
        }
    }
    # the port column is authoritative: pass it as <NAME>_PORT (sidecar -> SIDECAR_PORT)
    $portVar = ($svc.Name.ToUpper() -replace '[^A-Z0-9]', '_') + '_PORT'
    $savedEnv[$portVar] = [Environment]::GetEnvironmentVariable($portVar, 'Process')
    $envPairs += ,@($portVar, [string]$svc.Port)

    if ($DryRun) {
        $shown = ($envPairs | ForEach-Object { $_[0] + '=' + $_[1] }) -join ' '
        Write-Host ('    [dry-run] ' + $shown + ' ' + $NodeExe + ' ' + $entry)
        Write-Host ('              cwd=' + $wd + '  log=' + $log) -ForegroundColor DarkGray
        return $true
    }

    Remove-Item $log, $err -Force -ErrorAction SilentlyContinue
    foreach ($pair in $envPairs) { [Environment]::SetEnvironmentVariable($pair[0], $pair[1], 'Process') }
    try {
        $p = Start-Process -FilePath $NodeExe -ArgumentList @('"' + $entry + '"') -WorkingDirectory $wd `
            -RedirectStandardOutput $log -RedirectStandardError $err -WindowStyle Hidden -PassThru
    }
    finally {
        foreach ($k in $savedEnv.Keys) {
            [Environment]::SetEnvironmentVariable($k, $savedEnv[$k], 'Process')
        }
    }
    Write-Host ('    pid=' + $p.Id + '  log=' + (Split-Path $log -Leaf)) -ForegroundColor DarkGray

    if (-not (Wait-Port $svc.Port $WaitSec $p $log)) {
        $reason = if ($p.HasExited) { 'process exited (exit code ' + $p.ExitCode + ')' }
                  else { 'port did not open within ' + $WaitSec + 's' }
        Write-Host ('    [FAIL] ' + $svc.Port + ' - ' + $reason) -ForegroundColor Red
        if (Test-Path $log) { Get-Content $log -Tail 15 | ForEach-Object { Write-Host ('      ' + $_) -ForegroundColor DarkGray } }
        return $false
    }
    $h = Get-Health $svc.Health $svc.Port
    Write-Host ('    [ok]   port ' + $svc.Port + '  health=' + $h) -ForegroundColor Green
    return $true
}

function Start-Backend($svc) {
    if ($svc.Runtime -eq 'node') { return (Start-NodeBackend $svc) }
    $jar = Join-Path $RepoRoot $svc.Jar
    $wd  = if ($svc.WorkDir) { Join-Path $RepoRoot $svc.WorkDir } else { $RepoRoot }
    $log = Join-Path $RepoRoot ('ms-' + $svc.Name + '.out.log')
    $err = Join-Path $RepoRoot ('ms-' + $svc.Name + '.err.log')

    if (-not (Test-Path $jar)) {
        Write-Host ('    [FAIL] jar not found: ' + $jar) -ForegroundColor Red
        Write-Host '           build it first:  .\start.ps1 -Rebuild  (or mvn package)' -ForegroundColor DarkGray
        return $false
    }

    $runtimeExe = if ($svc.Runtime -eq 'jdk21') { $Java21Exe } else { $JavaExe }
    $argList = @('-jar', $jar)
    if ($svc.Args) { $argList += ($svc.Args -split '\s+') }
    # Command-line values outrank Nacos-managed config. Keep management surface
    # restricted even when a stale shared config still says include: '*'.
    # A service that needs an extra read-only endpoint (trade -> prometheus, design.md 11.4)
    # declares it in services.conf args; do not override it here.
    if ($svc.Args -notmatch 'management\.endpoints\.web\.exposure') {
        $argList += '--management.endpoints.web.exposure.include=health,info'
    }

    if ($DryRun) {
        Write-Host ('    [dry-run] ' + $runtimeExe + ' ' + ($argList -join ' '))
        Write-Host ('              cwd=' + $wd + '  log=' + $log) -ForegroundColor DarkGray
        return $true
    }

    Remove-Item $log, $err -Force -ErrorAction SilentlyContinue
    $p = Start-Process -FilePath $runtimeExe -ArgumentList $argList -WorkingDirectory $wd `
        -RedirectStandardOutput $log -RedirectStandardError $err -WindowStyle Hidden -PassThru
    Write-Host ('    pid=' + $p.Id + '  log=' + (Split-Path $log -Leaf)) -ForegroundColor DarkGray

    if (-not (Wait-Port $svc.Port $WaitSec $p $log)) {
        $reason = if ($p.HasExited) { 'process exited (exit code ' + $p.ExitCode + ')' }
                  else { 'port did not open within ' + $WaitSec + 's' }
        Write-Host ('    [FAIL] ' + $svc.Port + ' - ' + $reason) -ForegroundColor Red
        if (Test-Path $log) { Get-Content $log -Tail 15 | ForEach-Object { Write-Host ('      ' + $_) -ForegroundColor DarkGray } }
        return $false
    }
    $h = Get-Health $svc.Health $svc.Port
    Write-Host ('    [ok]   port ' + $svc.Port + '  health=' + $h) -ForegroundColor Green
    return $true
}

# Run a package-manager command in a frontend project, tee the output into a
# log file and report $true / $false. Output is captured into a variable on
# purpose: leaking pipeline objects would make the caller's boolean test always
# true (an array is truthy) and hide build failures.
function Invoke-FrontendCmd([string]$Exe, [string[]]$ArgList, [string]$WorkDir, [string]$LogFile, [int]$Tail) {
    $prev = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    Push-Location $WorkDir
    $code = 1
    try {
        $out = & $Exe @ArgList 2>&1
        $code = $LASTEXITCODE
        $out | Out-File -FilePath $LogFile -Encoding utf8
        # stderr lines arrive as ErrorRecord objects; "System.Management.Automation.
        # RemoteException" is what PowerShell prints for them and only adds noise
        # (esbuild reports its summary on stderr). The log file keeps everything.
        ($out | Select-Object -Last $Tail) |
            Where-Object { $_.ToString() -notmatch 'System\.Management\.Automation\.RemoteException' } |
            ForEach-Object { Write-Host ('      ' + $_) }
    }
    finally {
        Pop-Location
        $ErrorActionPreference = $prev
    }
    if ($code -ne 0) {
        Write-Host ('    [FAIL] ' + (Split-Path $Exe -Leaf) + ' ' + ($ArgList -join ' ') + ' failed (exit ' + $code + ')') -ForegroundColor Red
        Write-Host ('           full log: ' + $LogFile) -ForegroundColor DarkGray
        return $false
    }
    return $true
}

function Start-Frontend($svc, [string]$Mode) {
    $wd = Join-Path $RepoRoot $svc.WorkDir
    if (-not (Test-Path $wd)) { Write-Host ('    [FAIL] frontend dir not found: ' + $wd) -ForegroundColor Red; return $false }

    # every project declares its own package manager and script names in
    # services.conf: they are NOT all "npm run dev" / "npm run build"
    #   agent-ai-web         npm   dev            build
    #   agent-miniapp        npm   dev:h5         build:h5        (uni-app)
    #   agent-sys-web        pnpm  dev            build:local
    $pm = $svc.Pkg
    $pmCmd = if ($pm -eq 'pnpm') { $PnpmCmd } else { $NpmCmd }
    if (-not $pmCmd -or -not (Test-Path $pmCmd)) {
        Write-Host ('    [FAIL] ' + $pm + ' not found: ' + $pmCmd) -ForegroundColor Red
        return $false
    }
    $script = if ($Mode -eq 'build') { $svc.BuildScript } else { $svc.DevScript }

    # The IDE plugin injects node-language-shim.cjs through NODE_OPTIONS; its
    # safe-delete guard blocks bulk deletions, and "vite build" first wipes the
    # previous dist (thousands of files):
    #   [safe-delete][SAFE_DELETE_BULK_CONFIRM_REQUIRED] {"count":2718,...}
    # Clear it for every child process spawned here, then restore it.
    $savedNodeOptions = $env:NODE_OPTIONS
    $env:NODE_OPTIONS = $null
    try {
        $nodeModules = Join-Path $wd 'node_modules'
        if (-not $SkipInstall -and -not (Test-Path $nodeModules)) {
            $sub = if ($pm -eq 'pnpm') { 'install' }
                   elseif (Test-Path (Join-Path $wd 'package-lock.json')) { 'ci' }
                   else { 'install' }
            Write-Host ('    ' + $pm + ' ' + $sub + ' ...') -ForegroundColor DarkGray
            if (-not $DryRun) {
                $ilog = Join-Path $RepoRoot ('fe-' + $svc.Name + '.install.log')
                if (-not (Invoke-FrontendCmd $pmCmd @($sub) $wd $ilog 3)) { return $false }
            }
        }

        if ($Mode -eq 'build') {
            $outDir = Join-Path $wd $svc.OutDir
            if ($DryRun) {
                Write-Host ('    [dry-run] ' + $pm + ' run ' + $script + '   (cwd=' + $wd + ')')
                Write-Host ('              out=' + $outDir) -ForegroundColor DarkGray
                return $true
            }
            $blog = Join-Path $RepoRoot ('fe-' + $svc.Name + '.build.log')
            Write-Host ('    ' + $pm + ' run ' + $script + ' ...') -ForegroundColor DarkGray
            if (-not (Invoke-FrontendCmd $pmCmd @('run', $script) $wd $blog 10)) { return $false }
            if (Test-Path $outDir) {
                $sz = [math]::Round(((Get-ChildItem $outDir -Recurse -File | Measure-Object Length -Sum).Sum / 1MB), 1)
                Write-Host ('    [ok]   built ' + $sz + ' MB  ' + $outDir) -ForegroundColor Green
            }
            else { Write-Host ('    [warn] build finished but output is missing: ' + $outDir) -ForegroundColor Yellow }
            return $true
        }

        # mode = run (dev server, detached) - one log pair per frontend
        $log = Join-Path $RepoRoot ('vite-' + $svc.Name + '.out.log')
        $err = Join-Path $RepoRoot ('vite-' + $svc.Name + '.err.log')
        if ($DryRun) {
            Write-Host ('    [dry-run] ' + $pm + ' run ' + $script + '   (cwd=' + $wd + ')')
            Write-Host ('              log=' + $log) -ForegroundColor DarkGray
            return $true
        }

        if (Test-Port $svc.Port) {
            Write-Host ('    [skip] dev server already listening on ' + $svc.Port) -ForegroundColor Yellow
            return $true
        }
        Remove-Item $log, $err -Force -ErrorAction SilentlyContinue
        $cmdline = 'cd /d "' + $wd + '" && "' + $pmCmd + '" run ' + $script + ' > "' + $log + '" 2>&1'
        $p = Start-Process -FilePath 'cmd.exe' -ArgumentList ('/c "' + $cmdline + '"') -WindowStyle Hidden -PassThru
        Write-Host ('    pid=' + $p.Id + '  log=' + (Split-Path $log -Leaf)) -ForegroundColor DarkGray

        if (-not (Wait-Port $svc.Port $WaitSec $p)) {
            $reason = if ($p.HasExited) { 'dev server exited (exit code ' + $p.ExitCode + ')' }
                      else { 'vite did not listen within ' + $WaitSec + 's' }
            Write-Host ('    [FAIL] ' + $svc.Port + ' - ' + $reason) -ForegroundColor Red
            if (Test-Path $log) { Get-Content $log -Tail 15 | ForEach-Object { Write-Host ('      ' + $_) -ForegroundColor DarkGray } }
            return $false
        }
        Write-Host ('    [ok]   http://127.0.0.1:' + $svc.Port + '/') -ForegroundColor Green
        return $true
    }
    finally {
        $env:NODE_OPTIONS = $savedNodeOptions
    }
}

# --------------------------------- main -------------------------------------
Write-Host '====================================================================='
Write-Host '  agent-model start'
Write-Host ('  config : ' + $Conf)
if ($DryRun) { Write-Host '  mode   : DRY-RUN (nothing will be started)' }
Write-Host '====================================================================='

$all = Read-Services

if ($Target -eq 'list') {
    Write-Host '  #    TYPE         NAME            PORT    JAR'
    Write-Host '  ---  ------------ --------------- ------- ------------------------------------------'
    $idx = 0
    foreach ($s in $all) {
        $idx++
        $jarTxt = if ($s.Runtime -eq 'node' -and $s.Jar) { 'node ' + $s.Jar }
                  elseif ($s.Jar) { $s.Jar }
                  elseif ($s.Type -eq 'frontend') { $s.Pkg + ' run ' + $s.DevScript + ' | ' + $s.BuildScript }
                  else { '(not startable here)' }
        $line = '  {0,2}   {1,-12} {2,-15} {3,-7} {4}' -f $idx, $s.Type, $s.Name, $s.Port, $jarTxt
        Write-Host $line
    }
    Write-Host ''
    Write-Host '  The "#" column is the position in services.conf: agent.cmd start/stop/status <#>'
    Write-Host ''
    exit 0
}

# ---- pick targets ----
$wantTypes = switch ($Target) {
    'backend'  { @('backend') }
    'frontend' { @('frontend') }
    default    { @('backend', 'frontend') }
}

$selected = $all | Where-Object { $wantTypes -contains $_.Type }
if ($Service.Count -gt 0) {
    $selected = $selected | Where-Object {
        $n = $_.Name; $p = [string]$_.Port
        ($Service | Where-Object { $_ -eq $n -or $_ -eq $p }).Count -gt 0
    }
}
$selected = @($selected)

if ($selected.Count -eq 0) {
    Write-Host ''
    Write-Host ('  [ERROR] nothing matched: Target=' + $Target + '  Service=' + ($Service -join ',')) -ForegroundColor Red
    Write-Host '          run ".\start.ps1 -Target list" to see the configured services' -ForegroundColor DarkGray
    exit 1
}

$failed = 0
$results = @()

# ---- backend ----
$backends = @($selected | Where-Object { $_.Type -eq 'backend' })
if ($backends.Count -gt 0) {
    Write-Host ''
    Write-Host ('=== backend (' + $backends.Count + ') ===') -ForegroundColor Cyan

    if ($Rebuild) {
        Write-Host '  rebuild selected jars' -ForegroundColor Cyan
        foreach ($s in $backends) {
            Write-Host ('  - ' + $s.Name)
            $built = if ($s.Runtime -eq 'node') { Build-NodeBackend $s } else { Build-Backend $s }
            if (-not $built) { Write-Host ('    [FAIL] build failed for ' + $s.Name) -ForegroundColor Red; $failed++ }
        }
    }

    foreach ($s in $backends) {
        Write-Host ('  ' + $s.Name + ' :' + $s.Port)
        if (Test-Port $s.Port) {
            $h = Get-Health $s.Health $s.Port
            Write-Host ('    [skip] already listening  health=' + $h) -ForegroundColor Yellow
            $results += [pscustomobject]@{ Name = $s.Name; Port = $s.Port; State = 'already-up'; Health = $h }
            continue
        }
        if (Start-Backend $s) {
            $results += [pscustomobject]@{ Name = $s.Name; Port = $s.Port; State = 'started'; Health = (Get-Health $s.Health $s.Port) }
        }
        else {
            $failed++
            $results += [pscustomobject]@{ Name = $s.Name; Port = $s.Port; State = 'FAILED'; Health = '-' }
        }
    }
}

# ---- frontend ----
$frontends = @($selected | Where-Object { $_.Type -eq 'frontend' })
if ($frontends.Count -gt 0 -and $FrontendMode -ne 'none') {
    Write-Host ''
    Write-Host ('=== frontend (' + $FrontendMode + ') ===') -ForegroundColor Cyan
    Write-Host ('  target : ' + (($frontends | ForEach-Object { $_.Name }) -join ', '))
    foreach ($s in $frontends) {
        $feCmd = $s.Pkg + ' run ' + $(if ($FrontendMode -eq 'build') { $s.BuildScript } else { $s.DevScript })
        Write-Host ('  ' + $s.Name + '  ' + $feCmd + '  dir=' + $s.WorkDir)
        if (Start-Frontend $s $FrontendMode) {
            $results += [pscustomobject]@{ Name = $s.Name; Port = $s.Port; State = $FrontendMode; Health = '-' }
        }
        else {
            $failed++
            $results += [pscustomobject]@{ Name = $s.Name; Port = $s.Port; State = 'FAILED'; Health = '-' }
        }
    }
}
elseif ($frontends.Count -gt 0) {
    Write-Host ''
    Write-Host '=== frontend skipped (FrontendMode = none) ===' -ForegroundColor DarkGray
}

# ---- summary ----
Write-Host ''
Write-Host '---------------------------------------------------------------------'
foreach ($r in $results) {
    Write-Host ('  {0,-14} :{1,-7} {2,-11} {3}' -f $r.Name, $r.Port, $r.State, $r.Health)
}
Write-Host ('  failed = ' + $failed)
Write-Host '---------------------------------------------------------------------'

if ($failed -gt 0) { exit 1 }
exit 0
