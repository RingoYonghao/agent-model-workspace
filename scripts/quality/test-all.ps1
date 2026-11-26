[CmdletBinding()]
param(
    [ValidateSet('pr', 'merge', 'nightly')]
    [string]$Profile = 'pr',

    [string[]]$OnlyStep = @(),
    [string]$FromStep = '',
    [string]$RunRoot = '',

    [switch]$ListSteps,
    [switch]$SkipInstall,
    [switch]$KeepData,
    [switch]$ContinueOnError,
    [string]$TestHookFailStep = ''
)

$ErrorActionPreference = 'Stop'

$OnlyStep = @($OnlyStep | ForEach-Object { $_ -split ',' } | ForEach-Object { $_.Trim() } | Where-Object { $_ })

$workspaceRoot = Resolve-Path (Join-Path $PSScriptRoot '..\..')
$repoRoot = Split-Path -Parent $workspaceRoot
$runsRoot = if ([string]::IsNullOrWhiteSpace($RunRoot)) {
    Join-Path $workspaceRoot 'artifacts\test-runs'
} else {
    $RunRoot
}
$runsRoot = [System.IO.Path]::GetFullPath($runsRoot)
if (-not [string]::IsNullOrWhiteSpace($TestHookFailStep) -and
    $env:AGENT_ALLOW_TEST_HOOKS -ne '1') {
    throw 'TestHookFailStep is only available when AGENT_ALLOW_TEST_HOOKS=1.'
}
$prSteps = @(
    'test-framework-check',
    'docs-check',
    'test-catalog-check',
    'change-impact-check',
    'test-coverage',
    'test-inventory',
    'hlw-web-lint',
    'hlw-web-boundary',
    'hlw-web-typecheck',
    'hlw-web-unit',
    'miniapp-typecheck',
    'miniapp-i18n',
    'miniapp-template',
    'miniapp-theme',
    'miniapp-contrast',
    'miniapp-scale',
    'hlw-web-scale',
    'miniapp-ai-note',
    'miniapp-prompt-drift',
    'miniapp-liuyao',
    'miniapp-ziwei',
    'miniapp-daliuren',
    'miniapp-h5-build',
    'miniapp-ziwei-layout',
    'miniapp-server-tests',
    'agent-platform-tests'
)
$mergeSteps = @(
    'hlw-web-build',
    'hlw-web-size',
    'hlw-web-preview-e2e',
    'agent-cloud-full-reactor',
    'services-backend',
    'services-hlw-web',
    'seed-fullstack-data',
    'fullstack-e2e-deterministic',
    'cleanup-fullstack-data'
)
$nightlySteps = @(
    'fullstack-e2e-production',
    'hlw-web-quality-e2e',
    'fullstack-e2e-with-real-llm',
    'miniapp-weixin-build',
    'sidecar-verify',
    'agent-ai-web-typecheck',
    'agent-ai-web-build',
    'admin-web-icons',
    'admin-web-typecheck',
    'admin-web-lint',
    'admin-web-build',
    'services-agent-platform',
    'services-agent-web',
    'agent-web-e2e-real-llm'
)
$profileSteps = switch ($Profile) {
    'pr' { $prSteps }
    'merge' { @($prSteps + $mergeSteps) }
    'nightly' { @($prSteps + $mergeSteps + $nightlySteps) }
}
$stepAliases = @{
    'fullstack-e2e' = 'fullstack-e2e-deterministic'
    'real-llm' = 'fullstack-e2e-with-real-llm'
}

function Resolve-StepName([string]$Name) {
    $trimmed = $Name.Trim()
    if ($stepAliases.ContainsKey($trimmed)) {
        return $stepAliases[$trimmed]
    }
    $trimmed
}

if ($ListSteps) {
    Write-Output "Profile: $Profile"
    for ($index = 0; $index -lt $profileSteps.Count; $index += 1) {
        Write-Output ("{0,2}. {1}" -f ($index + 1), $profileSteps[$index])
    }
    Write-Output ''
    Write-Output 'Aliases: fullstack-e2e -> fullstack-e2e-deterministic; real-llm -> fullstack-e2e-with-real-llm'
    return
}

if ($OnlyStep.Count -gt 0 -and -not [string]::IsNullOrWhiteSpace($FromStep)) {
    throw 'OnlyStep and FromStep cannot be used together.'
}

$selectedStepSet = [System.Collections.Generic.HashSet[string]]::new(
    [System.StringComparer]::OrdinalIgnoreCase
)
$selectionMode = if ($OnlyStep.Count -gt 0) {
    'only'
} elseif (-not [string]::IsNullOrWhiteSpace($FromStep)) {
    'from'
} else {
    'full'
}

if ($selectionMode -eq 'only') {
    foreach ($rawName in $OnlyStep) {
        $name = Resolve-StepName $rawName
        if ($profileSteps -notcontains $name) {
            throw "Step '$rawName' is not available in profile '$Profile'. Available steps: $($profileSteps -join ', ')"
        }
        [void]$selectedStepSet.Add($name)
    }
} elseif ($selectionMode -eq 'from') {
    $startName = Resolve-StepName $FromStep
    $startIndex = -1
    for ($index = 0; $index -lt $profileSteps.Count; $index += 1) {
        if ($profileSteps[$index] -ieq $startName) {
            $startIndex = $index
            break
        }
    }
    if ($startIndex -lt 0) {
        throw "Step '$FromStep' is not available in profile '$Profile'. Available steps: $($profileSteps -join ', ')"
    }
    for ($index = $startIndex; $index -lt $profileSteps.Count; $index += 1) {
        [void]$selectedStepSet.Add($profileSteps[$index])
    }
} else {
    foreach ($name in $profileSteps) {
        [void]$selectedStepSet.Add($name)
    }
}

$selectedSteps = @($profileSteps | Where-Object { $selectedStepSet.Contains($_) })
$skippedSteps = @($profileSteps | Where-Object { -not $selectedStepSet.Contains($_) })

function Test-StepEnabled([string]$Name) {
    $selectedStepSet.Contains($Name)
}

$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$runDir = Join-Path $runsRoot "$stamp-$Profile"
New-Item -ItemType Directory -Path $runDir -Force | Out-Null

$env:AGENT_PSQL = if ($env:AGENT_PSQL) {
    $env:AGENT_PSQL
} else {
    'F:\ProgramFiles\PostgreSQL\17\bin\psql.exe'
}
$env:E2E_FULLSTACK_BASE_URL = if ($env:E2E_FULLSTACK_BASE_URL) {
    $env:E2E_FULLSTACK_BASE_URL
} else {
    'http://e2e-auth.hlw.test:3100'
}
$env:AGENT_PLATFORM_URL = if ($env:AGENT_PLATFORM_URL) {
    $env:AGENT_PLATFORM_URL
} else {
    'http://127.0.0.1:38083'
}
$mavenCommand = if ($env:AGENT_MAVEN_CMD) {
    $env:AGENT_MAVEN_CMD
} else {
    'F:\maven\maven-3.9.16_agent\bin\mvn.cmd'
}

$steps = [System.Collections.Generic.List[object]]::new()
$seeded = $false
$fullstackEnvironmentReady = $false
$agentWebEnvironmentReady = $false
$failure = $null
$firstStepFailure = $null

function Write-EnvironmentSnapshot {
    $snapshot = [ordered]@{
        profile = $Profile
        selectionMode = $selectionMode
        requestedOnlySteps = @($OnlyStep)
        requestedFromStep = $FromStep
        selectedSteps = @($selectedSteps)
        skippedSteps = @($skippedSteps)
        startedAt = (Get-Date).ToString('o')
        cwd = [string]$repoRoot
        powershell = $PSVersionTable.PSVersion.ToString()
        node = ((& node --version 2>$null) | ForEach-Object { [string]$_ } | Select-Object -First 1)
        npm = ((& npm --version 2>$null) | ForEach-Object { [string]$_ } | Select-Object -First 1)
        pnpm = ((& pnpm --version 2>$null) | ForEach-Object { [string]$_ } | Select-Object -First 1)
        # java -version 和部分 .cmd 启动器会把正常版本输出写到 stderr。
        # 经 cmd.exe 合并输出可避免 Windows PowerShell 5 在 Stop 模式下把版本信息误判为异常。
        java = ((cmd.exe /d /c 'java -version 2>&1' | ForEach-Object { [string]$_ }) | Select-Object -First 1)
        maven = ((& $mavenCommand --version 2>&1 | ForEach-Object { [string]$_ }) | Select-Object -First 1)
        postgresHost = $env:PGHOST
        postgresDatabase = if ($env:PGDATABASE) { $env:PGDATABASE } else { 'agent-sys' }
    }
    if (Test-Path -LiteralPath (Join-Path $workspaceRoot '.git')) {
        $snapshot.gitCommit = (& git -C $workspaceRoot rev-parse HEAD)
        $snapshot.gitStatus = @(& git -C $workspaceRoot status --short | ForEach-Object { [string]$_ })
    }
    $snapshot | ConvertTo-Json -Depth 10 | Set-Content -LiteralPath (Join-Path $runDir 'environment.json') -Encoding utf8
}

function Invoke-Step {
    param(
        [string]$Name,
        [string]$WorkingDirectory,
        [scriptblock]$Action,
        [switch]$Dependency
    )

    if (-not $Dependency -and -not (Test-StepEnabled $Name)) {
        Write-Host "  [skip] $Name (not selected)" -ForegroundColor DarkGray
        return
    }

    $logPath = Join-Path $runDir (($steps.Count + 1).ToString('00') + '-' + ($Name -replace '[^a-zA-Z0-9._-]', '-') + '.log')
    Write-Host "`n=== $Name ===" -ForegroundColor Cyan
    $startedAt = Get-Date
    $exitCode = 0
    $previousErrorActionPreference = $ErrorActionPreference
    Push-Location $WorkingDirectory
    try {
        if (-not [string]::IsNullOrWhiteSpace($TestHookFailStep) -and $Name -eq $TestHookFailStep) {
            "Intentional framework-check failure for step '$Name'." |
                Tee-Object -FilePath $logPath
            $exitCode = 1
        } else {
            # npm/pnpm、Maven 和浏览器工具常把正常诊断写入 stderr。
            # 门禁以外部命令退出码为准，避免 Windows PowerShell 5 把 stderr 误当异常。
            $ErrorActionPreference = 'Continue'
            & $Action 2>&1 | Tee-Object -FilePath $logPath
            $exitCode = $LASTEXITCODE
            if ($null -eq $exitCode) {
                $exitCode = 0
            }
        }
    } catch {
        $exitCode = 1
        $_ | Out-String | Tee-Object -FilePath $logPath -Append
    } finally {
        $ErrorActionPreference = $previousErrorActionPreference
        Pop-Location
    }
    $finishedAt = Get-Date
    $step = [ordered]@{
        name = $Name
        workingDirectory = $WorkingDirectory
        startedAt = $startedAt.ToString('o')
        finishedAt = $finishedAt.ToString('o')
        durationSeconds = [math]::Round(($finishedAt - $startedAt).TotalSeconds, 2)
        exitCode = $exitCode
        dependency = [bool]$Dependency
        log = $logPath
    }
    $steps.Add([pscustomobject]$step)
    if ($exitCode -ne 0) {
        if (-not $firstStepFailure) {
            $script:firstStepFailure = "Step failed: $Name"
        }
        if ($ContinueOnError) {
            Write-Warning "Step failed but execution continues: $Name"
            return
        }
        throw "Step failed: $Name"
    }
}

function Start-RequiredServices {
    param([switch]$AsDependency)

    Invoke-Step 'services-backend' $repoRoot {
        & (Join-Path $workspaceRoot 'scripts\start.ps1') -Target backend -Service gateway,system,member,miniapp,platform,mail-sender -SkipInstall -WaitSec 120
    } -Dependency:$AsDependency
    Invoke-Step 'services-hlw-web' $repoRoot {
        & (Join-Path $workspaceRoot 'scripts\start.ps1') -Target frontend -Service hlw-web -SkipInstall -WaitSec 120
    } -Dependency:$AsDependency
}

function Ensure-FullstackEnvironment {
    param([switch]$AsDependency)

    if ($script:fullstackEnvironmentReady) {
        return
    }
    Start-RequiredServices -AsDependency:$AsDependency
    if (-not $script:seeded) {
        Invoke-Step 'seed-fullstack-data' $repoRoot {
            & (Join-Path $workspaceRoot 'scripts\quality\e2e-data.ps1') -Action seed
        } -Dependency:$AsDependency
        $script:seeded = $true
    }
    $script:fullstackEnvironmentReady = $true
}

function Ensure-AgentWebEnvironment {
    param([switch]$AsDependency)

    if ($script:agentWebEnvironmentReady) {
        return
    }
    Invoke-Step 'services-agent-platform' $repoRoot {
        & (Join-Path $workspaceRoot 'scripts\start.ps1') -Target backend -Service platform -SkipInstall -WaitSec 120
    } -Dependency:$AsDependency
    Invoke-Step 'services-agent-web' $repoRoot {
        & (Join-Path $workspaceRoot 'scripts\start.ps1') -Target frontend -Service ai-web -SkipInstall -WaitSec 120
    } -Dependency:$AsDependency
    $script:agentWebEnvironmentReady = $true
}

function Get-ConfiguredBackendServices {
    foreach ($line in [System.IO.File]::ReadAllLines((Join-Path $workspaceRoot 'scripts\services.conf'))) {
        $text = $line.Trim()
        if (-not $text -or $text.StartsWith('#')) {
            continue
        }
        $fields = $text.Split('|')
        if ($fields.Count -lt 3 -or $fields[1] -ne 'backend') {
            continue
        }
        [pscustomobject]@{
            Name = $fields[0]
            Port = [int]$fields[2]
            Jar = if ($fields.Count -gt 6 -and $fields[6] -ne '-') { $fields[6] } else { '' }
        }
    }
}

function Get-ConfiguredBackendProcesses {
    $javaProcesses = @(Get-CimInstance Win32_Process -Filter "Name = 'java.exe'" -ErrorAction SilentlyContinue)
    foreach ($service in Get-ConfiguredBackendServices) {
        if (-not $service.Jar) {
            continue
        }
        $jarPath = Join-Path $repoRoot $service.Jar
        foreach ($process in $javaProcesses) {
            if ($process.CommandLine -and $process.CommandLine.IndexOf($jarPath, [StringComparison]::OrdinalIgnoreCase) -ge 0) {
                [pscustomobject]@{
                    Name = $service.Name
                    ProcessId = [int]$process.ProcessId
                    JarPath = $jarPath
                }
            }
        }
    }
}

function Stop-ConfiguredBackendProcesses {
    $seen = @{}
    foreach ($process in Get-ConfiguredBackendProcesses) {
        if ($seen.ContainsKey($process.ProcessId)) {
            continue
        }
        Write-Host "  stop orphan/stale process: $($process.Name) PID=$($process.ProcessId)"
        Stop-Process -Id $process.ProcessId -Force -ErrorAction Stop
        $seen[$process.ProcessId] = $true
    }
}

function Get-RunningBackendServiceNames {
    $configuredProcesses = @(Get-ConfiguredBackendProcesses)
    foreach ($service in Get-ConfiguredBackendServices) {
        $listener = Get-NetTCPConnection -LocalPort $service.Port -State Listen -ErrorAction SilentlyContinue |
            Select-Object -First 1
        if ($listener -or ($configuredProcesses | Where-Object Name -eq $service.Name)) {
            $service.Name
        }
    }
}

function Invoke-AgentCloudFullReactorTests {
    if (-not (Test-StepEnabled 'agent-cloud-full-reactor')) {
        return
    }

    $runningBefore = @(Get-RunningBackendServiceNames)
    $requiredAfter = @('gateway', 'system', 'member', 'miniapp', 'platform')
    $restoreServices = @($runningBefore + $requiredAfter | Select-Object -Unique)
    $primaryFailure = $null

    try {
        Invoke-Step 'stop-backend-before-clean-reactor' $repoRoot {
            & (Join-Path $workspaceRoot 'scripts\agent.cmd') stop backend
            Stop-ConfiguredBackendProcesses
        } -Dependency
        Invoke-Step 'agent-cloud-full-reactor' (Join-Path $repoRoot 'agent-cloud-mini') {
            # 模式代码和依赖必须从干净状态编译。增量 target 可能混入旧 JDK
            # 或旧依赖生成的类，表现为源码未见错误却出现 Unresolved compilation problem。
            & $mavenCommand -B clean test
            if ($LASTEXITCODE -ne 0) {
                return
            }
            # clean 会删除可执行 JAR；重新打包后再恢复服务，避免留下无法启动的 target。
            & $mavenCommand -B package -DskipTests
        }
    } catch {
        $primaryFailure = $_
    }

    try {
        Invoke-Step 'restore-backend-after-clean-reactor' $repoRoot {
            $restoreArgs = @{
                Target = 'backend'
                Service = $restoreServices
                SkipInstall = $true
                WaitSec = 120
            }
            if ($primaryFailure) {
                # 测试失败时 clean 已删除 JAR，只能先重建再恢复。
                $restoreArgs.Rebuild = $true
            }
            & (Join-Path $workspaceRoot 'scripts\start.ps1') @restoreArgs
        } -Dependency
    } catch {
        if (-not $primaryFailure) {
            $primaryFailure = $_
        } else {
            Write-Warning "Backend restore also failed: $($_.Exception.Message)"
        }
    }

    if ($primaryFailure) {
        throw $primaryFailure
    }
}

function Invoke-AgentPlatformTests {
    if (-not (Test-StepEnabled 'agent-platform-tests')) {
        return
    }

    $listener = Get-NetTCPConnection -LocalPort 38083 -State Listen -ErrorAction SilentlyContinue |
        Select-Object -First 1
    $wasRunning = $null -ne $listener
    if ($wasRunning) {
        $process = Get-CimInstance Win32_Process -Filter "ProcessId = $($listener.OwningProcess)"
        if ($process.CommandLine -notmatch 'agent-platform\.jar') {
            throw 'Port 38083 is owned by a non-agent-platform process; refusing to stop it'
        }
        Stop-Process -Id $listener.OwningProcess -Force
        Start-Sleep -Seconds 2
    }
    try {
        Invoke-Step 'agent-platform-tests' (Join-Path $repoRoot 'agent-platform') {
            & $mavenCommand -B clean test
            if ($LASTEXITCODE -ne 0) {
                return
            }
            # clean 会移除可执行 JAR；无论测试前是否运行平台，都必须重新打包，
            # 否则后续全栈 E2E 无法通过统一启动脚本恢复平台服务。
            & $mavenCommand -B package -DskipTests
        }
    } finally {
        if ($wasRunning) {
            Invoke-Step 'restart-agent-platform' $repoRoot {
                & (Join-Path $workspaceRoot 'scripts\start.ps1') -Target backend -Service platform -SkipInstall -Rebuild -WaitSec 120
            } -Dependency
        }
    }
}

function Invoke-PrGate {
    # 门禁自身的自检：验证「改一个文件会选对测试」这类机制没坏。
    # 此前它只作为 CI 的独立 step 存在（verify.yml），本地 pnpm test:pr 跑不到，
    # 于是「本地绿了但 CI 红」多出一个原因。现在两边一致。
    Invoke-Step 'test-framework-check' $workspaceRoot {
        & pwsh -NoProfile -File scripts\quality\test-framework-check.ps1
    }
    Invoke-Step 'docs-check' $workspaceRoot { pnpm docs:check }
    Invoke-Step 'test-catalog-check' $workspaceRoot { pnpm quality:catalog }
    Invoke-Step 'change-impact-check' $workspaceRoot { pnpm quality:impact -- --check }
    Invoke-Step 'test-coverage' $workspaceRoot { pnpm quality:coverage -- --check }
    Invoke-Step 'test-inventory' $workspaceRoot { pnpm quality:inventory -- --check }

    Invoke-Step 'hlw-web-lint' (Join-Path $repoRoot 'agent-hlw-web') { pnpm lint }
    Invoke-Step 'hlw-web-boundary' (Join-Path $repoRoot 'agent-hlw-web') { pnpm boundary }
    Invoke-Step 'hlw-web-typecheck' (Join-Path $repoRoot 'agent-hlw-web') { pnpm typecheck }
    Invoke-Step 'hlw-web-unit' (Join-Path $repoRoot 'agent-hlw-web') { pnpm test }

    $miniapp = Join-Path $repoRoot 'agent-miniapp'
    Invoke-Step 'miniapp-typecheck' $miniapp { npm run type-check }
    Invoke-Step 'miniapp-i18n' $miniapp { npm run i18n:check }
    Invoke-Step 'miniapp-template' $miniapp { npm run tpl:check }
    Invoke-Step 'miniapp-theme' $miniapp { npm run theme:check }
    Invoke-Step 'miniapp-contrast' $miniapp { npm run theme:contrast }
    Invoke-Step 'miniapp-scale' $miniapp { npm run scale:check }
    # PC 门户的尺寸阶守卫复用同一脚本（--target=pc 扫 agent-hlw-web/apps/pc/src）
    Invoke-Step 'hlw-web-scale' $miniapp { npm run scale:check:pc }
    Invoke-Step 'miniapp-ai-note' $miniapp { npm run aiNote:check }
    Invoke-Step 'miniapp-prompt-drift' $miniapp { npm run prompt:drift }
    Invoke-Step 'miniapp-liuyao' $miniapp { npm run liuyao:check }
    Invoke-Step 'miniapp-ziwei' $miniapp { npm run ziwei:check }
    Invoke-Step 'miniapp-daliuren' $miniapp { npm run dlr:check }
    Invoke-Step 'miniapp-h5-build' $miniapp { npm run build:h5 }
    # 紫微盘面的几何体检（UI-081~083）：依赖上一步的 dist/build/h5，必须排在 build 之后。
    # 采样已改为「等覆盖层消失 + 布局稳定」，不再用固定 sleep，否则 toast 的透明 mask 会造出 96 条假阳性。
    Invoke-Step 'miniapp-ziwei-layout' $miniapp { npm run ziwei:layout }

    Invoke-Step 'miniapp-server-tests' (Join-Path $repoRoot 'agent-cloud-mini') {
        & $mavenCommand -B -pl yudao-module-miniapp/yudao-module-miniapp-server -am test
    }
    Invoke-AgentPlatformTests
}

function Invoke-MergeGate {
    Invoke-Step 'hlw-web-build' (Join-Path $repoRoot 'agent-hlw-web') { pnpm build }
    Invoke-Step 'hlw-web-size' (Join-Path $repoRoot 'agent-hlw-web') { pnpm size }
    Invoke-Step 'hlw-web-preview-e2e' (Join-Path $repoRoot 'agent-hlw-web') { pnpm e2e }
    Invoke-AgentCloudFullReactorTests

    if (Test-StepEnabled 'fullstack-e2e-deterministic') {
        Ensure-FullstackEnvironment -AsDependency:($selectionMode -ne 'full')
    } else {
        # 服务步骤也可单独选择；未选择的步骤由 Invoke-Step 自行跳过。
        Start-RequiredServices
        Invoke-Step 'seed-fullstack-data' $repoRoot {
            & (Join-Path $workspaceRoot 'scripts\quality\e2e-data.ps1') -Action seed
        }
        if (Test-StepEnabled 'seed-fullstack-data') {
            $script:seeded = $true
        }
    }
    Invoke-Step 'fullstack-e2e-deterministic' (Join-Path $repoRoot 'agent-hlw-web') {
        $playwrightArguments = @()
        if ($env:E2E_FULLSTACK_GREP) {
            $playwrightArguments += @('--grep', $env:E2E_FULLSTACK_GREP)
        }
        if ($env:E2E_FULLSTACK_GREP_INVERT) {
            $playwrightArguments += @('--grep-invert', $env:E2E_FULLSTACK_GREP_INVERT)
        }
        if ($playwrightArguments.Count -gt 0) {
            pnpm --filter @hlw/pc e2e:fullstack -- @playwrightArguments
        } else {
            pnpm --filter @hlw/pc e2e:fullstack -- --grep-invert "@real-llm"
        }
    }
}

function Invoke-NightlyGate {
    if (Test-StepEnabled 'fullstack-e2e-production') {
        Ensure-FullstackEnvironment -AsDependency:($selectionMode -ne 'full')
        # 开发服务器全栈测试已经消费一次性验证码；生产制品全栈必须从干净 QA fixture 开始。
        Invoke-Step 'seed-fullstack-data-production' $repoRoot {
            & (Join-Path $workspaceRoot 'scripts\quality\e2e-data.ps1') -Action seed
        } -Dependency
    }
    Invoke-Step 'fullstack-e2e-production' (Join-Path $repoRoot 'agent-hlw-web') {
        pnpm --filter @hlw/pc e2e:fullstack:prod -- --grep-invert "@manual|@real-llm"
    }
    Invoke-Step 'hlw-web-quality-e2e' (Join-Path $repoRoot 'agent-hlw-web') {
        pnpm --filter @hlw/pc e2e:quality
    }
    if (Test-StepEnabled 'fullstack-e2e-with-real-llm') {
        Ensure-FullstackEnvironment -AsDependency:($selectionMode -ne 'full')
    }
    Invoke-Step 'fullstack-e2e-with-real-llm' (Join-Path $repoRoot 'agent-hlw-web') {
        # 完整功能 E2E 已由 fullstack-e2e-deterministic 执行。本步骤只补充真实模型用例，
        # 避免把会消费一次性验证码等状态夹具的整套 E2E 再执行一遍。
        pnpm --filter @hlw/pc e2e:fullstack -- --grep "@real-llm"
    }
    Invoke-Step 'miniapp-weixin-build' (Join-Path $repoRoot 'agent-miniapp') { npm run build:mp-weixin }
    Invoke-Step 'sidecar-verify' (Join-Path $repoRoot 'agent-miniapp') { npm run sidecar:verify }

    Invoke-Step 'agent-ai-web-typecheck' (Join-Path $repoRoot 'agent-ai-web') { npm run type-check }
    Invoke-Step 'agent-ai-web-build' (Join-Path $repoRoot 'agent-ai-web') { npm run build }
    Invoke-Step 'admin-web-icons' (Join-Path $repoRoot 'agent-sys-web') { pnpm icons:check }
    Invoke-Step 'admin-web-typecheck' (Join-Path $repoRoot 'agent-sys-web') { pnpm ts:check }
    Invoke-Step 'admin-web-lint' (Join-Path $repoRoot 'agent-sys-web') { pnpm lint }
    Invoke-Step 'admin-web-build' (Join-Path $repoRoot 'agent-sys-web') { pnpm build:local }

    if (Test-StepEnabled 'agent-web-e2e-real-llm') {
        Ensure-AgentWebEnvironment -AsDependency:($selectionMode -ne 'full')
    } else {
        Invoke-Step 'services-agent-platform' $repoRoot {
            & (Join-Path $workspaceRoot 'scripts\start.ps1') -Target backend -Service platform -SkipInstall -WaitSec 120
        }
        Invoke-Step 'services-agent-web' $repoRoot {
            & (Join-Path $workspaceRoot 'scripts\start.ps1') -Target frontend -Service ai-web -SkipInstall -WaitSec 120
        }
    }
    Invoke-Step 'agent-web-e2e-real-llm' (Join-Path $repoRoot 'agent-ai-web') { npm run e2e }
}

try {
    Write-EnvironmentSnapshot
    Invoke-PrGate
    if ($Profile -in @('merge', 'nightly')) {
        Invoke-MergeGate
    }
    if ($Profile -eq 'nightly') {
        Invoke-NightlyGate
    }
} catch {
    $failure = $_.Exception.Message
} finally {
    if (-not $failure -and $firstStepFailure) {
        $failure = $firstStepFailure
    }
    $cleanupSelected = Test-StepEnabled 'cleanup-fullstack-data'
    if (($seeded -or $cleanupSelected) -and -not $KeepData) {
        try {
            Invoke-Step 'cleanup-fullstack-data' $repoRoot {
                & (Join-Path $workspaceRoot 'scripts\quality\e2e-data.ps1') -Action cleanup
            } -Dependency:(-not $cleanupSelected)
        } catch {
            if (-not $failure) {
                $failure = $_.Exception.Message
            }
        }
    }

    $testResults = Join-Path $repoRoot 'agent-hlw-web\apps\pc\test-results'
    if (Test-Path -LiteralPath $testResults) {
        Copy-Item -LiteralPath $testResults -Destination (Join-Path $runDir 'playwright-test-results') -Recurse -Force
    }

    $summary = [ordered]@{
        profile = $Profile
        selectionMode = $selectionMode
        requestedOnlySteps = @($OnlyStep)
        requestedFromStep = $FromStep
        selectedSteps = @($selectedSteps)
        skippedSteps = @($skippedSteps)
        fullstackGrep = $env:E2E_FULLSTACK_GREP
        fullstackGrepInvert = $env:E2E_FULLSTACK_GREP_INVERT
        continueOnError = [bool]$ContinueOnError
        status = if ($failure) { 'FAILED' } else { 'PASSED' }
        failure = $failure
        finishedAt = (Get-Date).ToString('o')
        runDirectory = [string]$runDir
        steps = $steps
    }
    $summaryPath = Join-Path $runDir 'summary.json'
    $summary | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath $summaryPath -Encoding utf8

    try {
        & (Join-Path $PSScriptRoot 'test-run-index.ps1') -RunsRoot $runsRoot
    } catch {
        if (-not $failure) {
            $failure = "Test run index generation failed: $($_.Exception.Message)"
            $summary.status = 'FAILED'
            $summary.failure = $failure
            $summary | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath $summaryPath -Encoding utf8
        }
    }

    Write-Host "`nTest run: $runDir" -ForegroundColor Green
    Write-Host "Status: $($summary.status)" -ForegroundColor $(if ($failure) { 'Red' } else { 'Green' })
}

if ($failure) {
    throw $failure
}
