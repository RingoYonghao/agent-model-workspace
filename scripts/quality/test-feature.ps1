[CmdletBinding(DefaultParameterSetName = 'Feature')]
param(
    [Parameter(ParameterSetName = 'Feature')]
    [string[]]$Feature = @(),

    [Parameter(ParameterSetName = 'Route')]
    [string[]]$Route = @(),

    [Parameter(ParameterSetName = 'Impact')]
    [string[]]$ChangedPath = @(),

    [Parameter(ParameterSetName = 'Module')]
    [string[]]$Module = @(),

    [switch]$List,
    [switch]$ListManual,
    [switch]$PlanOnly,
    [switch]$IncludeManual,
    [switch]$ApproveManual,
    [string]$ManualInputFile,
    [switch]$PreflightOnly,
    [switch]$SkipFastTests,
    [switch]$FastTestsOnly,
    [switch]$SkipBackendTests,
    [switch]$BackendTestsOnly,
    [switch]$SkipNightlyTests,
    [switch]$IncludeNightly,
    [switch]$NightlyTestsOnly
)

$ErrorActionPreference = 'Stop'

$workspaceRoot = Resolve-Path (Join-Path $PSScriptRoot '..\..')
$repoRoot = Split-Path -Parent $workspaceRoot
$catalogDir = Join-Path $workspaceRoot 'docs\testing\100-catalog'
$catalog = Get-Content -LiteralPath (Join-Path $catalogDir 'test-catalog.json') -Raw | ConvertFrom-Json
$impact = Get-Content -LiteralPath (Join-Path $catalogDir 'impact-map.json') -Raw | ConvertFrom-Json
$manual = Get-Content -LiteralPath (Join-Path $catalogDir 'manual-prerequisites.json') -Raw | ConvertFrom-Json
$allFeatures = @($catalog.features.PSObject.Properties)
$Feature = @($Feature | ForEach-Object { $_ -split ',' } | ForEach-Object { $_.Trim() } | Where-Object { $_ })
$Route = @($Route | ForEach-Object { $_ -split ',' } | ForEach-Object { $_.Trim() } | Where-Object { $_ })
$Module = @($Module | ForEach-Object { $_ -split ',' } | ForEach-Object { $_.Trim() } | Where-Object { $_ })

function Print-Features {
    foreach ($item in $allFeatures) {
        $value = $item.Value
        Write-Output ("{0,-24} {1,-3} routes={2}" -f $item.Name, $value.criticality, (@($value.routes) -join ','))
    }
}

if ($List) {
    Print-Features
    return
}

if ($ListManual) {
    foreach ($item in $manual.scenarios.PSObject.Properties) {
        $scenario = $item.Value
        Write-Output ("{0,-32} implemented={1} runtime={2} {3}" -f
            $item.Name, $scenario.implemented, $scenario.runtimePromptMode, $scenario.title)
    }
    return
}

$selected = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::OrdinalIgnoreCase)

foreach ($name in $Feature) {
    if (-not $catalog.features.PSObject.Properties[$name]) {
        throw "Unknown feature: $name. Use -List to inspect available features."
    }
    [void]$selected.Add($name)
}

foreach ($path in $Route) {
    foreach ($item in $allFeatures) {
        if (@($item.Value.routes) -contains $path) {
            [void]$selected.Add($item.Name)
        }
    }
}

foreach ($moduleName in $Module) {
    $manifestPath = Join-Path $repoRoot "agent-hlw-web\apps\pc\src\modules\$moduleName\manifest.ts"
    if (-not (Test-Path -LiteralPath $manifestPath)) {
        throw "Unknown module: $moduleName. Manifest not found: $manifestPath"
    }
    $manifestText = Get-Content -LiteralPath $manifestPath -Raw
    $moduleRoutes = @(
        [regex]::Matches($manifestText, "path:\s*['""](/[^'""]+)['""]") |
            ForEach-Object { $_.Groups[1].Value }
    )
    $conventionalFeature = "$moduleName.core"
    if ($catalog.features.PSObject.Properties[$conventionalFeature]) {
        [void]$selected.Add($conventionalFeature)
        continue
    }
    foreach ($item in $allFeatures) {
        $featureRoutes = @($item.Value.routes)
        if (@($featureRoutes | Where-Object { $moduleRoutes -contains $_ }).Count -gt 0) {
            [void]$selected.Add($item.Name)
        }
    }
}

foreach ($rawPath in $ChangedPath) {
    $normalized = $rawPath.Replace('\', '/')
    if ([System.IO.Path]::IsPathRooted($rawPath)) {
        $normalized = [System.IO.Path]::GetRelativePath($repoRoot, $rawPath).Replace('\', '/')
    }
    foreach ($mapping in @($impact.mappings)) {
        foreach ($prefix in @($mapping.pathPrefixes)) {
            if ($normalized.StartsWith($prefix, [System.StringComparison]::OrdinalIgnoreCase)) {
                if ($mapping.allFeatures -eq $true) {
                    foreach ($item in $allFeatures) {
                        [void]$selected.Add($item.Name)
                    }
                }
                foreach ($feature in @($mapping.features)) {
                    [void]$selected.Add($feature)
                }
            }
        }
    }
}

if ($selected.Count -eq 0) {
    throw 'No feature matched the requested Feature/Route/ChangedPath/Module.'
}

$tags = foreach ($name in $selected) {
    # 变量名不能叫 $feature：PowerShell 不区分大小写，会覆盖类型为
    # string[] 的 -Feature 参数，导致读取不到 tests 而产生假“无 E2E”。
    $featureCatalog = $catalog.features.PSObject.Properties[$name].Value
    $hasE2E = @($featureCatalog.tests | Where-Object { $_ -match '/e2e/' }).Count -gt 0
    if ($hasE2E) {
        @($featureCatalog.playwrightTags)
    }
}
$tags = @($tags | Where-Object { $_ } | Select-Object -Unique)
$manualIds = foreach ($name in $selected) {
    @($catalog.features.PSObject.Properties[$name].Value.manualScenarioIds)
}
$manualIds = @($manualIds | Where-Object { $_ } | Select-Object -Unique)
$manualTags = foreach ($scenarioId in $manualIds) {
    @($manual.scenarios.PSObject.Properties[$scenarioId].Value.playwrightTags)
}
$manualTags = @($manualTags | Where-Object { $_ } | Select-Object -Unique)
$fastTests = @(
    foreach ($name in $selected) {
        @($catalog.features.PSObject.Properties[$name].Value.fastTests)
    }
) | Where-Object { $_ } | Select-Object -Unique
$backendTests = @(
    foreach ($name in $selected) {
        @($catalog.features.PSObject.Properties[$name].Value.backendTests)
    }
) | Where-Object { $_ }
$nightlyTests = @(
    foreach ($name in $selected) {
        @($catalog.features.PSObject.Properties[$name].Value.nightlyTests)
    }
) | Where-Object { $_ }

Write-Host 'Selected features:' -ForegroundColor Cyan
foreach ($name in $selected) {
    $value = $catalog.features.PSObject.Properties[$name].Value
    Write-Host ("  - {0} ({1})" -f $name, $value.criticality)
}

if (@($fastTests).Count -gt 0) {
    Write-Host ''
    Write-Host ("Fast tests: {0}" -f ($fastTests -join ', '))
}

if (@($backendTests).Count -gt 0) {
    Write-Host ''
    Write-Host 'Backend tests:'
    foreach ($test in $backendTests) {
        Write-Host ("  - {0}: {1} {2}" -f
            $test.name, $test.workingDirectory, (@($test.arguments) -join ' '))
    }
}

if (@($nightlyTests).Count -gt 0) {
    Write-Host ''
    Write-Host 'Nightly tests:'
    foreach ($test in $nightlyTests) {
        Write-Host ("  - {0}: {1} {2} {3}" -f
            $test.name, $test.workingDirectory, $test.tool, (@($test.arguments) -join ' '))
    }
}

if ($manualIds.Count -gt 0) {
    Write-Host ''
    Write-Host 'Manual intervention scenarios:' -ForegroundColor Yellow
    foreach ($scenarioId in $manualIds) {
        $scenario = $manual.scenarios.PSObject.Properties[$scenarioId].Value
        Write-Host ("  - {0}: {1}" -f $scenarioId, $scenario.title)
        foreach ($requirement in @($scenario.requirements)) {
            $sensitiveText = if ($requirement.sensitive) { '需要保密' } else { '可记录' }
            $phaseText = if ($requirement.phase -eq 'runtime') { '运行中交互' } else { '测试前准备' }
            Write-Host ("      [{0}] {1}: {2}: {3} ({4})" -f
                $requirement.phase, $phaseText, $requirement.label, $requirement.description, $sensitiveText)
        }
    }
}

if ($IncludeManual -and $manualIds.Count -gt 0) {
    $unimplemented = @()
    foreach ($scenarioId in $manualIds) {
        $scenario = $manual.scenarios.PSObject.Properties[$scenarioId].Value
        if (-not $scenario.implemented) {
            $unimplemented += $scenarioId
        }
    }
    if ($unimplemented.Count -gt 0) {
        $message = "MANUAL_NOT_IMPLEMENTED: 以下人工场景尚未实现自动化执行入口，不能直接运行：$($unimplemented -join ', ')"
        if ($PreflightOnly) {
            Write-Host $message -ForegroundColor Yellow
            return
        }
        throw $message
    }
    if (-not $ApproveManual) {
        $message = 'MANUAL_APPROVAL_REQUIRED: 本次测试包含人工介入场景。请用户确认并准备上述资料后，重新执行并增加 -IncludeManual -ApproveManual。'
        if ($PreflightOnly) {
            Write-Host $message -ForegroundColor Yellow
            return
        }
        throw $message
    }
    if ([string]::IsNullOrWhiteSpace($ManualInputFile)) {
        $message = '人工测试已批准，但缺少 -ManualInputFile。输入文件需包含上述所有 requirement.key。'
        if ($PreflightOnly) {
            Write-Host $message -ForegroundColor Yellow
            return
        }
        throw $message
    }
    $inputPath = if ([System.IO.Path]::IsPathRooted($ManualInputFile)) {
        $ManualInputFile
    } else {
        Join-Path $repoRoot $ManualInputFile
    }
    if (-not (Test-Path -LiteralPath $inputPath)) {
        throw "Manual input file not found: $inputPath"
    }
    $manualInput = Get-Content -LiteralPath $inputPath -Raw | ConvertFrom-Json
    foreach ($scenarioId in $manualIds) {
        $scenario = $manual.scenarios.PSObject.Properties[$scenarioId].Value
        foreach ($requirement in @($scenario.requirements)) {
            if ($requirement.phase -ne 'runtime') {
                continue
            }
            $runtimeKey = [string]$requirement.key
            if ($null -ne $manualInput.PSObject.Properties[$runtimeKey]) {
                throw "Runtime-only input '$runtimeKey' cannot be pre-populated. It must be entered after the test pauses."
            }
        }
    }
    foreach ($scenarioId in $manualIds) {
        $scenario = $manual.scenarios.PSObject.Properties[$scenarioId].Value
        foreach ($requirement in @($scenario.requirements)) {
            if ($requirement.phase -ne 'preflight') {
                continue
            }
            $key = [string]$requirement.key
            $value = $manualInput.PSObject.Properties[$key].Value
            if ($null -eq $value -or [string]::IsNullOrWhiteSpace([string]$value)) {
                throw "Manual input '$key' is required by scenario '$scenarioId'."
            }
            Set-Item -Path ("Env:E2E_MANUAL_" + $key) -Value ([string]$value)
        }
    }
    $env:E2E_MANUAL_APPROVED = '1'
    $tags = @($tags) + @($manualTags)
}

$excludedManualTags = if ($IncludeManual) { @() } else { @($manualTags) }
$grep = (@($tags | Select-Object -Unique) -join '|')
if ($grep -eq '') {
    Write-Host 'Playwright grep: (none; fullstack E2E will be skipped)'
} else {
    Write-Host ("Playwright grep: {0}" -f $grep)
}
if ($excludedManualTags.Count -gt 0) {
    Write-Host ("Excluded manual tags: {0}" -f ($excludedManualTags -join '|')) `
        -ForegroundColor Yellow
}

$hasDeterministicE2E = $false
foreach ($name in $selected) {
    $featureCatalog = $catalog.features.PSObject.Properties[$name].Value
    $hasFeatureE2E = @($featureCatalog.tests | Where-Object { $_ -match '/e2e/' }).Count -gt 0
    if ($hasFeatureE2E -and $featureCatalog.deterministicE2E -ne $false) {
        $hasDeterministicE2E = $true
        break
    }
}
if (-not $hasDeterministicE2E) {
    Write-Host 'Manual-only or no E2E: fullstack browser tests will be skipped.' -ForegroundColor Yellow
}

if ($PreflightOnly) {
    return
}

if ($PlanOnly) {
    return
}

if (-not $SkipFastTests -and -not $BackendTestsOnly -and -not $NightlyTestsOnly -and
    @($fastTests).Count -gt 0) {
    $workspaceRoot = Join-Path $repoRoot 'agent-hlw-web'
    $groups = @{}
    foreach ($testPath in $fastTests) {
        $tokens = $testPath.Replace('\', '/').Split('/')
        if ($tokens.Count -lt 4 -or $tokens[0] -ne 'agent-hlw-web') {
            throw "Fast test must live under agent-hlw-web: $testPath"
        }
        $packageRelative = [System.IO.Path]::Combine($tokens[1], $tokens[2])
        $packageDirectory = Join-Path $workspaceRoot $packageRelative
        $packageManifestPath = Join-Path $packageDirectory 'package.json'
        if (-not (Test-Path -LiteralPath $packageManifestPath)) {
            throw "Fast test package manifest not found: $packageManifestPath"
        }
        $packageManifest = Get-Content -LiteralPath $packageManifestPath -Raw | ConvertFrom-Json
        $packageName = [string]$packageManifest.name
        $absoluteTestPath = Join-Path $repoRoot $testPath
        $relativeTestPath = [System.IO.Path]::GetRelativePath($packageDirectory, $absoluteTestPath)
        if (-not $groups.ContainsKey($packageName)) {
            $groups[$packageName] = [System.Collections.Generic.List[string]]::new()
        }
        $groups[$packageName].Add($relativeTestPath)
    }

    $featureRunDir = Join-Path $workspaceRoot (
        'artifacts\test-feature\' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '-fast-tests'
    )
    New-Item -ItemType Directory -Path $featureRunDir -Force | Out-Null
    Push-Location $workspaceRoot
    try {
        foreach ($packageName in @($groups.Keys | Sort-Object)) {
            Write-Host "`n=== Fast tests: $packageName ===" -ForegroundColor Cyan
            $arguments = @('--filter', $packageName, 'exec', 'vitest', 'run') +
                @($groups[$packageName])
            $logPath = Join-Path $featureRunDir (
                ($packageName -replace '[^a-zA-Z0-9._-]', '-') + '.log'
            )
            $ErrorActionPreference = 'Continue'
            & pnpm @arguments 2>&1 | Tee-Object -FilePath $logPath
            $fastExitCode = $LASTEXITCODE
            $ErrorActionPreference = 'Stop'
            if ($fastExitCode -ne 0) {
                throw "Fast tests failed for $packageName. Log: $logPath"
            }
        }
    } finally {
        $ErrorActionPreference = 'Stop'
        Pop-Location
    }
}

if ($FastTestsOnly) {
    if (@($fastTests).Count -eq 0) {
        Write-Host 'No fast tests are registered for the selected features.' -ForegroundColor Yellow
    }
    return
}

if (-not $SkipBackendTests -and -not $FastTestsOnly -and -not $NightlyTestsOnly -and
    @($backendTests).Count -gt 0) {
    $mavenCommand = if ($env:AGENT_MAVEN_CMD) {
        $env:AGENT_MAVEN_CMD
    } else {
        'F:\maven\maven-3.9.16_agent\bin\mvn.cmd'
    }
    $backendRunDir = Join-Path $workspaceRoot (
        'artifacts\test-feature\' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '-backend-tests'
    )
    New-Item -ItemType Directory -Path $backendRunDir -Force | Out-Null
    foreach ($test in $backendTests) {
        $testDirectory = Join-Path $repoRoot $test.workingDirectory
        $logPath = Join-Path $backendRunDir (
            ([string]$test.name -replace '[^a-zA-Z0-9._-]', '-') + '.log'
        )
        Write-Host "`n=== Backend test: $($test.name) ===" -ForegroundColor Cyan
        Push-Location $testDirectory
        try {
            $ErrorActionPreference = 'Continue'
            & $mavenCommand @($test.arguments) 2>&1 | Tee-Object -FilePath $logPath
            $backendExitCode = $LASTEXITCODE
            $ErrorActionPreference = 'Stop'
            if ($backendExitCode -ne 0) {
                throw "Backend test failed for $($test.name). Log: $logPath"
            }
        } finally {
            $ErrorActionPreference = 'Stop'
            Pop-Location
        }
    }
}

if ($BackendTestsOnly) {
    if (@($backendTests).Count -eq 0) {
        Write-Host 'No backend tests are registered for the selected features.' -ForegroundColor Yellow
    }
    return
}

if (-not $SkipNightlyTests -and ($IncludeNightly -or $NightlyTestsOnly) -and
    @($nightlyTests).Count -gt 0) {
    $nightlyRunDir = Join-Path $workspaceRoot (
        'artifacts\test-feature\' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '-nightly-tests'
    )
    New-Item -ItemType Directory -Path $nightlyRunDir -Force | Out-Null
    foreach ($test in $nightlyTests) {
        $toolCommand = switch ([string]$test.tool) {
            'npm' { 'npm' }
            'pnpm' { 'pnpm' }
            'maven' {
                if ($env:AGENT_MAVEN_CMD) {
                    $env:AGENT_MAVEN_CMD
                } else {
                    'F:\maven\maven-3.9.16_agent\bin\mvn.cmd'
                }
            }
            default { throw "Unsupported Nightly tool: $($test.tool)" }
        }
        $testDirectory = Join-Path $repoRoot $test.workingDirectory
        $logPath = Join-Path $nightlyRunDir (
            ([string]$test.name -replace '[^a-zA-Z0-9._-]', '-') + '.log'
        )
        Write-Host "`n=== Nightly test: $($test.name) ===" -ForegroundColor Cyan
        Push-Location $testDirectory
        try {
            $ErrorActionPreference = 'Continue'
            & $toolCommand @($test.arguments) 2>&1 | Tee-Object -FilePath $logPath
            $nightlyExitCode = $LASTEXITCODE
            $ErrorActionPreference = 'Stop'
            if ($nightlyExitCode -ne 0) {
                throw "Nightly test failed for $($test.name). Log: $logPath"
            }
        } finally {
            $ErrorActionPreference = 'Stop'
            Pop-Location
        }
    }
}

if ($NightlyTestsOnly) {
    if (@($nightlyTests).Count -eq 0) {
        Write-Host 'No Nightly tests are registered for the selected features.' -ForegroundColor Yellow
    } elseif (-not $IncludeNightly -and $SkipNightlyTests) {
        Write-Host 'Nightly tests were explicitly skipped.' -ForegroundColor Yellow
    }
    return
}

if ($grep -eq '') {
    Write-Host 'No fullstack E2E is registered for the selected features; fast tests are complete.' `
        -ForegroundColor Yellow
    return
}

if (-not $hasDeterministicE2E -and -not $IncludeManual) {
    Write-Host 'No approved deterministic E2E is available; fast and backend tests are complete.' `
        -ForegroundColor Yellow
    return
}

$env:E2E_FULLSTACK_GREP = $grep
$env:E2E_FULLSTACK_GREP_INVERT = (@($excludedManualTags) -join '|')
& (Join-Path $PSScriptRoot 'test-all.ps1') `
    -Profile merge `
    -OnlyStep test-catalog-check,fullstack-e2e-deterministic,cleanup-fullstack-data
exit $LASTEXITCODE
