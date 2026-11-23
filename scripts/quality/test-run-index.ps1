[CmdletBinding()]
param(
    [string]$RunsRoot = ''
)

$ErrorActionPreference = 'Stop'

$workspaceRoot = Resolve-Path (Join-Path $PSScriptRoot '..\..')
$repoRoot = Split-Path -Parent $workspaceRoot
if ([string]::IsNullOrWhiteSpace($RunsRoot)) {
    $RunsRoot = Join-Path $workspaceRoot 'artifacts\test-runs'
}
$RunsRoot = [System.IO.Path]::GetFullPath($RunsRoot)
if (-not (Test-Path -LiteralPath $RunsRoot)) {
    New-Item -ItemType Directory -Path $RunsRoot -Force | Out-Null
}

function Format-MarkdownCell([object]$Value) {
    if ($null -eq $Value) {
        return ''
    }
    return ([string]$Value).Replace('|', '\|').Replace("`r", ' ').Replace("`n", ' ')
}

function Format-FailureCell([object]$Value) {
    $text = Format-MarkdownCell $Value
    if ($text.Length -gt 160) {
        return $text.Substring(0, 157) + '...'
    }
    return $text
}

function Get-DurationSeconds([string]$StartedAt, [string]$FinishedAt) {
    if ([string]::IsNullOrWhiteSpace($StartedAt) -or [string]::IsNullOrWhiteSpace($FinishedAt)) {
        return $null
    }
    try {
        return [math]::Round(([datetime]$FinishedAt - [datetime]$StartedAt).TotalSeconds, 2)
    } catch {
        return $null
    }
}

$runs = [System.Collections.Generic.List[object]]::new()
$invalidRuns = [System.Collections.Generic.List[object]]::new()

foreach ($directory in @(Get-ChildItem -LiteralPath $RunsRoot -Directory | Sort-Object Name -Descending)) {
    $summaryPath = Join-Path $directory.FullName 'summary.json'
    if (-not (Test-Path -LiteralPath $summaryPath)) {
        continue
    }

    try {
        $summary = Get-Content -LiteralPath $summaryPath -Raw | ConvertFrom-Json
        $environmentPath = Join-Path $directory.FullName 'environment.json'
        $environment = if (Test-Path -LiteralPath $environmentPath) {
            Get-Content -LiteralPath $environmentPath -Raw | ConvertFrom-Json
        } else {
            $null
        }
        $failedSteps = @(
            $summary.steps |
                Where-Object { [int]$_.exitCode -ne 0 } |
                ForEach-Object {
                    [ordered]@{
                        name = $_.name
                        exitCode = $_.exitCode
                        log = $_.log
                    }
                }
        )
        $startedAt = if ($environment -and $environment.startedAt) {
            [string]$environment.startedAt
        } else {
            $null
        }
        $finishedAt = if ($summary.finishedAt) { [string]$summary.finishedAt } else { $null }

        $runs.Add([pscustomobject][ordered]@{
            runId = $directory.Name
            profile = $summary.profile
            status = $summary.status
            selectionMode = if ($summary.selectionMode) { $summary.selectionMode } else { 'full' }
            requestedOnlySteps = @($summary.requestedOnlySteps | Where-Object { $_ })
            requestedFromStep = if ($summary.requestedFromStep) { $summary.requestedFromStep } else { '' }
            selectedSteps = @($summary.selectedSteps | Where-Object { $_ })
            failure = $summary.failure
            startedAt = $startedAt
            finishedAt = $finishedAt
            durationSeconds = Get-DurationSeconds $startedAt $finishedAt
            stepCount = @($summary.steps).Count
            failedStepCount = $failedSteps.Count
            failedSteps = $failedSteps
            runDirectory = $directory.FullName
            summaryPath = $summaryPath
        })
    } catch {
        $invalidRuns.Add([pscustomobject][ordered]@{
            runId = $directory.Name
            summaryPath = $summaryPath
            error = $_.Exception.Message
        })
    }
}

$passedCount = @($runs | Where-Object status -eq 'PASSED').Count
$failedCount = @($runs | Where-Object status -eq 'FAILED').Count
$index = [ordered]@{
    generatedAt = (Get-Date).ToString('o')
    runsRoot = $RunsRoot
    runCount = $runs.Count
    passedCount = $passedCount
    failedCount = $failedCount
    invalidRunCount = $invalidRuns.Count
    runs = $runs
    invalidRuns = $invalidRuns
}

$jsonPath = Join-Path $RunsRoot 'index.json'
$markdownPath = Join-Path $RunsRoot 'index.md'
$index | ConvertTo-Json -Depth 12 | Set-Content -LiteralPath $jsonPath -Encoding utf8

$markdown = [System.Text.StringBuilder]::new()
[void]$markdown.AppendLine('# 自动化测试运行索引')
[void]$markdown.AppendLine()
[void]$markdown.AppendLine("> 自动生成时间：$($index.generatedAt)  ")
[void]$markdown.AppendLine("> 总计：$($runs.Count) 次；通过：$passedCount 次；失败：$failedCount 次。")
[void]$markdown.AppendLine()
[void]$markdown.AppendLine('| 运行 | 档位 | 状态 | 选择方式 | 步骤 | 失败步骤 | 失败原因 | 耗时 | 摘要 |')
[void]$markdown.AppendLine('|---|---|---|---|---:|---:|---|---:|---|')
foreach ($run in $runs) {
    $selection = switch ($run.selectionMode) {
        'only' { '仅跑：' + ($run.requestedOnlySteps -join ', ') }
        'from' { '从以下步骤起：' + $run.requestedFromStep }
        default { '完整档位' }
    }
    $failedNames = if ($run.failedStepCount -gt 0) {
        ($run.failedSteps | ForEach-Object name) -join ', '
    } else {
        ''
    }
    $duration = if ($null -ne $run.durationSeconds) { "$($run.durationSeconds) 秒" } else { '' }
    $summaryLink = "[summary]($($run.runId)/summary.json)"
    [void]$markdown.AppendLine(
        "| $($run.runId) | $($run.profile) | $($run.status) | $(Format-MarkdownCell $selection) | $($run.stepCount) | $(Format-MarkdownCell $failedNames) | $(Format-FailureCell $run.failure) | $duration | $summaryLink |"
    )
}

if ($invalidRuns.Count -gt 0) {
    [void]$markdown.AppendLine()
    [void]$markdown.AppendLine('## 无法读取的历史运行')
    [void]$markdown.AppendLine()
    foreach ($invalid in $invalidRuns) {
        [void]$markdown.AppendLine("- $($invalid.runId)：$(Format-MarkdownCell $invalid.error)")
    }
}

Set-Content -LiteralPath $markdownPath -Value $markdown.ToString() -Encoding utf8
Write-Output "Test run index: $jsonPath"
Write-Output "Test run summary: $markdownPath"
