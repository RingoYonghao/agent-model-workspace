[CmdletBinding()]
param(
    [switch]$KeepRuns
)

$ErrorActionPreference = 'Stop'

# 内部用 pwsh 7 启动 test-feature / test-all 子步骤，并用 Get-Content 默认编码读
# 含中文的 JSON（5.1 默认 GBK，会 ConvertFrom-Json 失败）。在 5.1 下跑时，第一个
# 子步骤才报「无法将"pwsh"项识别为…」，之后 8 个断言连带变红，看不出真正原因。
# 提前一次说清；文件另存为 UTF-8 BOM，否则 5.1 连本段中文都解析不了。
if ($PSVersionTable.PSEdition -ne 'Core') {
    throw '需要 PowerShell 7（pwsh）：pwsh -NoProfile -File scripts/quality/test-framework-check.ps1'
}

$utf8 = [System.Text.UTF8Encoding]::new($false)
$OutputEncoding = $utf8
[Console]::OutputEncoding = $utf8

$workspaceRoot = Resolve-Path (Join-Path $PSScriptRoot '..\..')
$repoRoot = Split-Path -Parent $workspaceRoot
$artifactRoot = Join-Path $workspaceRoot 'artifacts\test-framework'
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$evidenceDir = Join-Path $artifactRoot $stamp
New-Item -ItemType Directory -Path $evidenceDir -Force | Out-Null

$failures = [System.Collections.Generic.List[string]]::new()

function Invoke-FrameworkCommand {
    param(
        [string]$Name,
        [scriptblock]$Action,
        [switch]$AllowNonZeroExitCodes
    )

    $logPath = Join-Path $evidenceDir ($Name + '.log')
    Write-Host "`n=== $Name ===" -ForegroundColor Cyan
    # 本脚本调用的都是 workspace 内的入口（pnpm quality:*、scripts\quality\*.ps1），
    # 必须以 workspaceRoot 为 cwd。旧版推到 $repoRoot（业务根）后 pnpm/node 找不到
    # 包和脚本，所有断言从第一步就红。需要业务根的路径（如 agent-hlw-web/...）
    # 都显式用 Join-Path $repoRoot 拼，不依赖 cwd。
    Push-Location $workspaceRoot
    try {
        $ErrorActionPreference = 'Continue'
        # 子进程（尤其是 pnpm / Vitest）可能修改共享控制台代码页。
        # 每次执行前恢复 UTF-8，避免后续中文日志被按 OEM 编码错误解码。
        $OutputEncoding = $utf8
        [Console]::OutputEncoding = $utf8
        $output = @(& $Action 2>&1 | ForEach-Object { [string]$_ })
        $exitCode = $LASTEXITCODE
        if ($null -eq $exitCode) {
            $exitCode = 0
        }
    } finally {
        $ErrorActionPreference = 'Stop'
        Pop-Location
    }
    $output | Set-Content -LiteralPath $logPath -Encoding utf8
    $output | ForEach-Object { Write-Host $_ }
    if ($exitCode -ne 0 -and -not $AllowNonZeroExitCodes) {
        $failures.Add("$Name exited with $exitCode")
    }
    return [pscustomobject]@{
        ExitCode = $exitCode
        Output = $output
        Log = $logPath
    }
}

function Assert-Contains {
    param(
        [string]$Name,
        [object[]]$Output,
        [string]$Expected
    )
    $text = @($Output | ForEach-Object { [string]$_ }) -join "`n"
    # Windows PowerShell 5.1 的 String.Contains 只有 1 个参数的重载，
    # 传 StringComparison 会抛 MethodException（CI 的 pwsh 7 才有这个重载）。
    # 用 IndexOf 兼容两者。
    if ($text.IndexOf($Expected, [System.StringComparison]::Ordinal) -lt 0) {
        $failures.Add("$Name did not contain expected text: $Expected")
    }
}

$catalog = Invoke-FrameworkCommand 'catalog-check' {
    & pnpm quality:catalog
}

$coverage = Invoke-FrameworkCommand 'coverage-report' {
    & pnpm quality:coverage -- --check
}
Assert-Contains 'coverage-report' $coverage.Output 'test-coverage:'

$inventory = Invoke-FrameworkCommand 'web-inventory' {
    & pnpm quality:inventory -- --check
}
Assert-Contains 'web-inventory' $inventory.Output 'inventory:'

$requiredWebGateFiles = @(
    'agent-hlw-web/apps/pc/playwright.fullstack-prod.config.ts',
    'agent-hlw-web/apps/pc/playwright.quality.config.ts',
    'agent-hlw-web/apps/pc/e2e/runtime-guard.ts',
    'agent-hlw-web/apps/pc/e2e/quality/visual.spec.ts',
    'agent-hlw-web/apps/pc/e2e/quality/accessibility.spec.ts',
    'agent-hlw-web/apps/pc/e2e/quality/soak.spec.ts'
)
$missingWebGateFiles = @(
    $requiredWebGateFiles | Where-Object { -not (Test-Path -LiteralPath (Join-Path $repoRoot $_)) }
)
if ($missingWebGateFiles.Count -gt 0) {
    $failures.Add("Missing Web quality gate files: $($missingWebGateFiles -join ', ')")
}

$changeImpactDir = Join-Path $evidenceDir 'change-impact'
$changeImpact = Invoke-FrameworkCommand 'change-impact-selection' {
    & node scripts\quality\change-impact.mjs `
        --changed agent-hlw-web/packages/auth/src/bff-session.ts `
        --output-root $changeImpactDir `
        --check
}
Assert-Contains 'change-impact-selection' $changeImpact.Output 'feature: auth.email-code'

$requirementImpactDir = Join-Path $evidenceDir 'requirement-impact'
$requirementImpact = Invoke-FrameworkCommand 'requirement-impact-selection' {
    & node scripts\quality\change-impact.mjs `
        --changed agent-model-workspace/docs/design/20-surfaces/web/portal.md `
        --output-root $requirementImpactDir `
        --check
}
Assert-Contains 'requirement-impact-selection' $requirementImpact.Output 'feature: portal.support'
Assert-Contains 'requirement-impact-selection' $requirementImpact.Output 'feature: archive'

$workspaceRequirementImpactDir = Join-Path $evidenceDir 'workspace-requirement-impact'
$workspaceRequirementImpact = Invoke-FrameworkCommand 'workspace-requirement-impact-selection' {
    & node scripts\quality\change-impact.mjs `
        --changed agent-model-workspace/docs/design/20-surfaces/web/portal.md `
        --output-root $workspaceRequirementImpactDir `
        --check
}
Assert-Contains 'workspace-requirement-impact-selection' $workspaceRequirementImpact.Output 'feature: portal.support'

$multiRepositoryGitImpactDir = Join-Path $evidenceDir 'multi-repository-git-impact'
$multiRepositoryGitImpact = Invoke-FrameworkCommand 'multi-repository-git-selection' {
    & node scripts\quality\change-impact.mjs `
        --output-root $multiRepositoryGitImpactDir `
        --check
}
# 不传 --changed 时应从各业务仓库的仓库状态推断变更来源。
# change-impact 的 stdout 只打「N changed files / feature: …」，不含 source；
# 来源写在 latest.json 的 source 字段里，所以读文件而不是断言 stdout。
#
# 来源有两种合法值，取决于工作区是否干净：
#   git      —— 业务仓库有未提交改动（本地开发时的常态）
#   snapshot —— 仓库干净，回落到 baseline.json 的比对结果（CI 检出后的常态）
# 只认 'git' 会让 PR 门禁在 CI 上必红。
$gitImpactReportPath = Join-Path $multiRepositoryGitImpactDir 'latest.json'
$gitImpactSource = if (Test-Path -LiteralPath $gitImpactReportPath) {
    (Get-Content -LiteralPath $gitImpactReportPath -Raw | ConvertFrom-Json).source
} else {
    $null
}
if (@('git', 'snapshot') -notcontains $gitImpactSource) {
    $failures.Add("multi-repository-git-selection source was '$gitImpactSource', expected 'git' or 'snapshot'")
}

$changeImpactStrictDir = Join-Path $evidenceDir 'change-impact-strict'
$changeImpactStrict = Invoke-FrameworkCommand 'change-impact-test-change-gate' {
    & node scripts\quality\change-impact.mjs `
        --changed agent-hlw-web/packages/auth/src/bff-session.ts `
        --output-root $changeImpactStrictDir `
        --check `
        --require-test-change
} -AllowNonZeroExitCodes
if ($changeImpactStrict.ExitCode -ne 1) {
    $failures.Add('change-impact must fail when an impacted feature has no changed test')
}

$changeImpactWithTestDir = Join-Path $evidenceDir 'change-impact-with-test'
$changeImpactWithTest = Invoke-FrameworkCommand 'change-impact-with-test-change' {
    & node scripts\quality\change-impact.mjs `
        --changed agent-hlw-web/packages/auth/src/bff-session.ts `
        --changed agent-hlw-web/packages/auth/src/bff-session.spec.ts `
        --output-root $changeImpactWithTestDir `
        --check `
        --require-test-change
}
Assert-Contains 'change-impact-with-test-change' $changeImpactWithTest.Output '0 gaps'

# 目录自身不能被当成「属于全部功能」。
#
# test-catalog.json 里定义了每个功能的 API、表名、路由和 `@feature:` 标签，内容匹配
# 拿它跟自己比对，会把 23 个功能一次全算受影响，然后逐个报「缺本轮测试改动」——
# 任何一次目录登记都让 test:changed 变红，且红的原因指向无关功能。曾因此把一次
# 计费登记卡了整轮。断言两条：0 features（不再扩散）、0 gaps（不误报）。
$catalogSelfDir = Join-Path $evidenceDir 'change-impact-catalog-self'
$catalogSelf = Invoke-FrameworkCommand 'change-impact-catalog-self' {
    & node scripts\quality\change-impact.mjs `
        --changed agent-model-workspace/docs/testing/100-catalog/test-catalog.json `
        --output-root $catalogSelfDir `
        --check `
        --require-test-change
}
Assert-Contains 'change-impact-catalog-self' $catalogSelf.Output '0 gaps'

$featurePlan = Invoke-FrameworkCommand 'feature-selection' {
    & pwsh -NoProfile -File scripts\quality\test-feature.ps1 `
        -Feature auth.email-code,archive `
        -PlanOnly
}
Assert-Contains 'feature-selection' $featurePlan.Output 'auth.email-code'
Assert-Contains 'feature-selection' $featurePlan.Output 'archive'
Assert-Contains 'feature-selection' $featurePlan.Output 'Fast tests:'
Assert-Contains 'feature-selection' $featurePlan.Output 'Backend tests:'

$backendPlan = Invoke-FrameworkCommand 'backend-selection' {
    & pwsh -NoProfile -File scripts\quality\test-feature.ps1 `
        -Feature auth.email-code `
        -BackendTestsOnly `
        -PlanOnly
}
Assert-Contains 'backend-selection' $backendPlan.Output 'gateway-bff-auth'
Assert-Contains 'backend-selection' $backendPlan.Output 'system-email-code'

$nightlyPlan = Invoke-FrameworkCommand 'nightly-selection' {
    & pwsh -NoProfile -File scripts\quality\test-feature.ps1 `
        -Feature divination.sidecar `
        -NightlyTestsOnly `
        -PlanOnly
}
Assert-Contains 'nightly-selection' $nightlyPlan.Output 'sidecar-five-modules'
Assert-Contains 'nightly-selection' $nightlyPlan.Output 'sidecar:verify'

# Nightly 的完整功能 E2E 与真实模型专项必须隔离。后者若无条件重跑整套 E2E，
# 会再次消费邮箱验证码等一次性夹具，把编排问题误报为业务失败。
    $nightlyRunnerText = Get-Content -LiteralPath (Join-Path $workspaceRoot 'scripts\quality\test-all.ps1') -Raw
$nightlyRealLlmIsolated =
    $nightlyRunnerText.Contains("Invoke-Step 'fullstack-e2e-with-real-llm'") -and
    $nightlyRunnerText.Contains('--grep "@real-llm"')
if (-not $nightlyRealLlmIsolated) {
    $failures.Add('Nightly real-LLM step must select only @real-llm tests')
}

$fastTests = Invoke-FrameworkCommand 'fast-feature-tests' {
    & pwsh -NoProfile -File scripts\quality\test-feature.ps1 `
        -Feature archive `
        -FastTestsOnly
}
Assert-Contains 'fast-feature-tests' $fastTests.Output 'src/archive/api.spec.ts'

$routePlan = Invoke-FrameworkCommand 'route-selection' {
    & pwsh -NoProfile -File scripts\quality\test-feature.ps1 `
        -Route /bazi `
        -PlanOnly
}
Assert-Contains 'route-selection' $routePlan.Output 'auth.email-code'

$modulePlan = Invoke-FrameworkCommand 'module-selection' {
    & pwsh -NoProfile -File scripts\quality\test-feature.ps1 `
        -Module bazi `
        -PlanOnly
}
Assert-Contains 'module-selection' $modulePlan.Output 'bazi.core'
$modulePlanText = @($modulePlan.Output | ForEach-Object { [string]$_ }) -join "`n"
if ($modulePlanText.Contains('auth.email-code')) {
    $failures.Add('module-selection must not include unrelated auth features for bazi')
}

$manualSafetyPlan = Invoke-FrameworkCommand 'manual-safety-selection' {
    & pwsh -NoProfile -File scripts\quality\test-feature.ps1 `
        -Feature ai.skill `
        -PlanOnly
}
Assert-Contains 'manual-safety-selection' $manualSafetyPlan.Output 'Excluded manual tags:'
Assert-Contains 'manual-safety-selection' $manualSafetyPlan.Output 'ai.skill.real-llm'
Assert-Contains 'manual-safety-selection' $manualSafetyPlan.Output 'Manual-only or no E2E'

$impactPlan = Invoke-FrameworkCommand 'impact-selection' {
    & pwsh -NoProfile -File scripts\quality\test-feature.ps1 `
        -ChangedPath agent-hlw-web/packages/auth/src/bff-session.ts `
        -PlanOnly
}
Assert-Contains 'impact-selection' $impactPlan.Output 'auth.email-code'

$manualPreflight = Invoke-FrameworkCommand 'manual-preflight' {
    & pwsh -NoProfile -File scripts\quality\test-feature.ps1 `
        -Feature auth.email-code `
        -IncludeManual `
        -PreflightOnly
}
Assert-Contains 'manual-preflight' $manualPreflight.Output '[preflight]'
Assert-Contains 'manual-preflight' $manualPreflight.Output '[runtime]'
Assert-Contains 'manual-preflight' $manualPreflight.Output 'MANUAL_APPROVAL_REQUIRED:'

$hookRunsRoot = Join-Path $evidenceDir 'continue-on-error-runs'
New-Item -ItemType Directory -Path $hookRunsRoot -Force | Out-Null
$previousHookSetting = $env:AGENT_ALLOW_TEST_HOOKS
try {
    $env:AGENT_ALLOW_TEST_HOOKS = '1'
    $continueOnError = Invoke-FrameworkCommand 'continue-on-error' {
        & pwsh -NoProfile -File scripts\quality\test-all.ps1 `
            -Profile pr `
            -OnlyStep docs-check,test-catalog-check `
            -ContinueOnError `
            -RunRoot $hookRunsRoot `
            -TestHookFailStep docs-check
    } -AllowNonZeroExitCodes
} finally {
    if ($null -eq $previousHookSetting) {
        Remove-Item Env:\AGENT_ALLOW_TEST_HOOKS -ErrorAction SilentlyContinue
    } else {
        $env:AGENT_ALLOW_TEST_HOOKS = $previousHookSetting
    }
}

if ($continueOnError.ExitCode -ne 1) {
    $failures.Add('continue-on-error must exit with 1 when a selected step fails')
}

$summaryFiles = @(
    Get-ChildItem -LiteralPath $hookRunsRoot -Filter summary.json -Recurse -File |
        Sort-Object LastWriteTime -Descending
)
if ($summaryFiles.Count -eq 0) {
    $failures.Add('continue-on-error did not produce summary.json')
} else {
    $summary = Get-Content -LiteralPath $summaryFiles[0].FullName -Raw | ConvertFrom-Json
    if ($summary.status -ne 'FAILED') {
        $failures.Add("continue-on-error summary status was $($summary.status), expected FAILED")
    }
    $failedStep = @($summary.steps | Where-Object name -eq 'docs-check')
    $continuedStep = @($summary.steps | Where-Object name -eq 'test-catalog-check')
    if ($failedStep.Count -ne 1 -or [int]$failedStep[0].exitCode -ne 1) {
        $failures.Add('continue-on-error did not record the intentional docs-check failure')
    }
    if ($continuedStep.Count -ne 1 -or [int]$continuedStep[0].exitCode -ne 0) {
        $failures.Add('continue-on-error did not execute test-catalog-check after the failure')
    }
}

$result = [ordered]@{
    checkedAt = (Get-Date).ToString('o')
    catalog = $catalog.ExitCode -eq 0
    coverage = $coverage.ExitCode -eq 0
    inventory = $inventory.ExitCode -eq 0
    webGateFiles = $missingWebGateFiles.Count -eq 0
    changeImpact = $changeImpact.ExitCode -eq 0
    requirementImpact = $requirementImpact.ExitCode -eq 0
    workspaceRequirementImpact = $workspaceRequirementImpact.ExitCode -eq 0
    multiRepositoryGitImpact = $multiRepositoryGitImpact.ExitCode -eq 0
    changeImpactTestChangeGate = $changeImpactStrict.ExitCode -eq 1
    changeImpactWithTestChange = $changeImpactWithTest.ExitCode -eq 0
    featureSelection = $featurePlan.ExitCode -eq 0
    backendSelection = $backendPlan.ExitCode -eq 0
    nightlySelection = $nightlyPlan.ExitCode -eq 0
    nightlyRealLlmIsolation = $nightlyRealLlmIsolated
    fastFeatureTests = $fastTests.ExitCode -eq 0
    routeSelection = $routePlan.ExitCode -eq 0
    moduleSelection = $modulePlan.ExitCode -eq 0
    manualSafetySelection = $manualSafetyPlan.ExitCode -eq 0
    impactSelection = $impactPlan.ExitCode -eq 0
    manualPreflight = $manualPreflight.ExitCode -eq 0
    continueOnError = $continueOnError.ExitCode -eq 1 -and $failures.Count -eq 0
    failures = @($failures)
    evidenceDirectory = [string]$evidenceDir
}
$result | ConvertTo-Json -Depth 6 |
    Set-Content -LiteralPath (Join-Path $evidenceDir 'summary.json') -Encoding utf8

if (-not $KeepRuns) {
    Write-Host "Evidence kept for diagnosis: $evidenceDir" -ForegroundColor DarkGray
}

if ($failures.Count -gt 0) {
    foreach ($failure in $failures) {
        Write-Error $failure -ErrorAction Continue
    }
    throw "Test framework self-check failed: $($failures.Count) error(s)"
}

Write-Host "`nTest framework self-check PASSED." -ForegroundColor Green
Write-Host "Evidence: $evidenceDir" -ForegroundColor Green
