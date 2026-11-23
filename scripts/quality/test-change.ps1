[CmdletBinding()]
param(
    [string[]]$ChangedPath = @(),
    [string]$ChangedFiles = '',
    [string]$Baseline = '',
    [string]$Declaration = '',
    [switch]$AllowNoTestChange,
    [switch]$PlanOnly,
    [switch]$FastTestsOnly,
    [switch]$BackendTestsOnly,
    [switch]$NightlyTestsOnly,
    [switch]$IncludeNightly,
    [switch]$SkipFastTests,
    [switch]$SkipBackendTests,
    [switch]$SkipNightlyTests
)

$ErrorActionPreference = 'Stop'

$workspaceRoot = Resolve-Path (Join-Path $PSScriptRoot '..\..')
$repoRoot = Split-Path -Parent $workspaceRoot
$impactScript = Join-Path $PSScriptRoot 'change-impact.mjs'
$outputRoot = Join-Path $workspaceRoot 'artifacts\test-impact'
$nodeArguments = @($impactScript, '--check', '--scaffold', '--output-root', $outputRoot)

foreach ($path in $ChangedPath) {
    $nodeArguments += @('--changed', $path)
}
if (-not [string]::IsNullOrWhiteSpace($ChangedFiles)) {
    $nodeArguments += @('--changed-files', $ChangedFiles)
}
if (-not [string]::IsNullOrWhiteSpace($Baseline)) {
    $nodeArguments += @('--baseline', $Baseline)
}
if (-not [string]::IsNullOrWhiteSpace($Declaration)) {
    $nodeArguments += @('--declaration', $Declaration)
}
if (-not $AllowNoTestChange) {
    $nodeArguments += '--require-test-change'
}

Push-Location $repoRoot
try {
    $ErrorActionPreference = 'Continue'
    & node @nodeArguments
    $impactExitCode = $LASTEXITCODE
    $ErrorActionPreference = 'Stop'
} finally {
    $ErrorActionPreference = 'Stop'
    Pop-Location
}

$repositories = @(
    'agent-platform',
    'agent-cloud-mini',
    'agent-hlw-web',
    'agent-miniapp',
    'agent-ai-web',
    'agent-sys-web',
    'agent-mail-sender',
    'agent-model-workspace'
)
foreach ($repository in $repositories) {
    $repositoryRoot = Join-Path $repoRoot $repository
    if (-not (Test-Path -LiteralPath (Join-Path $repositoryRoot '.git'))) {
        continue
    }
    $repositoryStatus = & git -C $repositoryRoot status --short
    if ($LASTEXITCODE -ne 0) {
        throw "Failed to inspect Git status for $repository"
    }
    if (@($repositoryStatus).Count -gt 0) {
        Write-Warning "$repository has uncommitted changes; git-based impact analysis includes them."
    }
}

$reportPath = Join-Path $outputRoot 'latest.json'
if (-not (Test-Path -LiteralPath $reportPath)) {
    throw 'Change-impact report was not generated.'
}
$report = Get-Content -LiteralPath $reportPath -Raw | ConvertFrom-Json

if ($impactExitCode -ne 0) {
    throw "Change impact check failed with $($report.gaps.Count) gap(s). Report: $reportPath"
}

$gateCommands = @{
    'docs-check' = @('pnpm', 'docs:check')
    'test-catalog-check' = @('node', 'scripts/quality/test-catalog-check.mjs')
    'test-coverage' = @('node', 'scripts/quality/test-coverage.mjs', '--check')
    'test-framework-check' = @(
        'pwsh',
        '-NoProfile',
        '-File',
        'scripts/quality/test-framework-check.ps1'
    )
}
foreach ($gate in @($report.requiredGates)) {
    if ($gate -eq 'change-impact-check' -or $gate -eq '') {
        continue
    }
    if (-not $gateCommands.ContainsKey([string]$gate)) {
        throw "Unknown required gate from change-impact report: $gate"
    }
    $command = $gateCommands[[string]$gate]
    Write-Host "`n=== Required gate: $gate ===" -ForegroundColor Cyan
    Push-Location $repoRoot
    try {
        $ErrorActionPreference = 'Continue'
        & $command[0] @($command | Select-Object -Skip 1)
        $gateExitCode = $LASTEXITCODE
        $ErrorActionPreference = 'Stop'
    } finally {
        $ErrorActionPreference = 'Stop'
        Pop-Location
    }
    if ($gateExitCode -ne 0) {
        throw "Required infrastructure gate failed: $gate"
    }
}

$selectedFeatures = @($report.impactedFeatures)
if ($selectedFeatures.Count -eq 0) {
    Write-Host 'No impacted feature was detected from the current change set.' -ForegroundColor Yellow
    exit 0
}

if ($PlanOnly) {
    & (Join-Path $PSScriptRoot 'test-feature.ps1') `
        -Feature $selectedFeatures `
        -PlanOnly
    exit $LASTEXITCODE
}

$featureArguments = @{
    Feature = $selectedFeatures
    FastTestsOnly = [bool]$FastTestsOnly
    BackendTestsOnly = [bool]$BackendTestsOnly
    NightlyTestsOnly = [bool]$NightlyTestsOnly
    IncludeNightly = [bool]$IncludeNightly
    SkipFastTests = [bool]$SkipFastTests
    SkipBackendTests = [bool]$SkipBackendTests
    SkipNightlyTests = [bool]$SkipNightlyTests
}
& (Join-Path $PSScriptRoot 'test-feature.ps1') @featureArguments
exit $LASTEXITCODE
