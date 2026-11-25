#requires -Version 7.0
<#
.SYNOPSIS
    计费域压测脚本骨架（design.md §11.1 / tasks.md T116）。

.DESCRIPTION
    参数化目标接口、并发数与持续时间，跑完输出 P50 / P95 / P99 与成功率。
    §11.1 的 8 项指标里，6 项由这个脚本负责（下单 QPS、权益判定 QPS、POST /order P99、
    GET /plan/list P99、Webhook P99、风控判定 P99），另两项有各自的承接
    （GET /balance 由 T59 的用例断言，权益到账由 T46 的集成用例断言）。

    为什么不用 k6 / wrk：本机两者都没装，而装一个只为跑几次的压测工具不划算；
    这个脚本只用 .NET 的 HttpClient + 并行 Runspace，跑空接口也能给出三个分位数。
    真要多机压测或需要连接复用曲线时，再按 design.md 的说法换 k6/wrk——参数含义一致。

.PARAMETER Url
    目标地址。例：http://localhost:38091/app-api/trade/plan/list?currency=USD

.PARAMETER Concurrency
    并发数（同时保持的请求数）。默认 10。

.PARAMETER DurationSeconds
    持续时间（秒）。默认 30。

.PARAMETER Method
    GET / POST / PUT / DELETE，默认 GET。

.PARAMETER Body
    POST 的请求体（JSON 字符串）。写接口的幂等键位置写 {{uuid}}，每次请求替换成新值（原样重放会被后端当成同一单）。

.PARAMETER BearerToken
    会员端压测要带 BFF 会话；这里只支持 Bearer 头，Cookie 会话请用 -Header。

.PARAMETER Header
    额外的请求头，形如 @{ 'Cookie' = 'a=b' }。

.EXAMPLE
    pwsh ./scripts/quality/load-test.ps1 -Url http://localhost:38091/app-api/trade/plan/list -Concurrency 20 -DurationSeconds 60
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [string]$Url,

    [int]$Concurrency = 10,

    [int]$DurationSeconds = 30,

    [ValidateSet('GET', 'POST', 'PUT', 'DELETE')]
    [string]$Method = 'GET',

    [string]$Body,

    [string]$BearerToken,

    [hashtable]$Header = @{}
)

Set-StrictMode -Version Latest

if ($Concurrency -lt 1) { throw 'Concurrency 必须 ≥ 1' }
if ($DurationSeconds -lt 1) { throw 'DurationSeconds 必须 ≥ 1' }

$samples = [System.Collections.Concurrent.ConcurrentBag[double]]::new()
$errors = [System.Collections.Concurrent.ConcurrentDictionary[string, int]]::new()
$deadline = [DateTime]::UtcNow.AddSeconds($DurationSeconds)

$headers = @{ 'Accept' = 'application/json' }
if ($PSBoundParameters.ContainsKey('BearerToken') -and $BearerToken -ne '') {
    $headers['Authorization'] = "Bearer $BearerToken"
}
foreach ($key in $Header.Keys) { $headers[$key] = $Header[$key] }

$worker = {
    param($Url, $Method, $Body, $Headers, $Deadline, $Samples, $Errors)

    $client = [System.Net.Http.HttpClient]::new()
    $client.Timeout = [TimeSpan]::FromSeconds(30)
    try {
        while ([DateTime]::UtcNow -lt $Deadline) {
            # ::$Method 会被当成成员名 "$Method"（MethodException），必须走构造函数
            $request = [System.Net.Http.HttpRequestMessage]::new([System.Net.Http.HttpMethod]::new($Method), $Url)
            foreach ($key in $Headers.Keys) {
                [void]$request.Headers.TryAddWithoutValidation($key, [string]$Headers[$key])
            }
            if ($Body -ne '') {
                # POST /order 这类写接口要每次不同的幂等键：{{uuid}} 每次替换成新值
                $payload = $Body.Replace('{{uuid}}', [guid]::NewGuid().ToString('N'))
                $request.Content = [System.Net.Http.StringContent]::new($payload, [System.Text.Encoding]::UTF8, 'application/json')
            }
            $watch = [System.Diagnostics.Stopwatch]::StartNew()
            try {
                $response = $client.SendAsync($request).GetAwaiter().GetResult()
                # 必须读完 body：yudao 把业务失败包成 HTTP 200 + {"code":500,...}，
                # 只看状态码会把「一条订单都没建成」算成 0 错误（幂等键超长曾这样骗过一轮压测）
                $text = $response.Content.ReadAsStringAsync().GetAwaiter().GetResult()
                $watch.Stop()
                $Samples.Add($watch.Elapsed.TotalMilliseconds)
                if (-not $response.IsSuccessStatusCode) {
                    $code = [int]$response.StatusCode
                    [void]$Errors.AddOrUpdate([string]$code, 1, { param($k, $v) $v + 1 })
                }
                else {
                    # 只有带 code 字段的 CommonResult 才判业务码；actuator/health 这类没有 code，跳过
                    $bizCode = $null
                    try {
                        $parsed = $text | ConvertFrom-Json -ErrorAction Stop
                        if ($null -ne $parsed.PSObject.Properties['code']) { $bizCode = $parsed.code }
                    }
                    catch { }
                    if ($null -ne $bizCode -and [int]$bizCode -ne 0) {
                        $msg = ''
                        if ($null -ne $parsed.PSObject.Properties['msg']) { $msg = [string]$parsed.msg }
                        [void]$Errors.AddOrUpdate(('biz {0}: {1}' -f $bizCode, $msg), 1, { param($k, $v) $v + 1 })
                    }
                }
            }
            catch {
                $watch.Stop()
                # 只记类型名的话「MethodException」看不出是哪个调用失败，带上首行消息
                $key = '{0}: {1}' -f $_.Exception.GetType().Name, ($_.Exception.Message -split "`r?`n")[0]
                [void]$Errors.AddOrUpdate($key, 1, { param($k, $v) $v + 1 })
            }
            finally {
                $request.Dispose()
            }
        }
    }
    finally {
        $client.Dispose()
    }
}

Write-Host ("压测 {0} {1}" -f $Method, $Url) -ForegroundColor Cyan
Write-Host ("并发 {0}，持续 {1}s" -f $Concurrency, $DurationSeconds) -ForegroundColor DarkGray

$runspaces = 1..$Concurrency | ForEach-Object {
    $ps = [powershell]::Create()
    [void]$ps.AddScript($worker).AddArgument($Url).AddArgument($Method).AddArgument($Body).
        AddArgument($headers).AddArgument($deadline).AddArgument($samples).
        AddArgument($errors)
    [pscustomobject]@{ PowerShell = $ps; Handle = $ps.BeginInvoke() }
}

$runspaces | ForEach-Object { [void]$_.PowerShell.EndInvoke($_.Handle); $_.PowerShell.Dispose() }

$values = @($samples.ToArray() | Sort-Object)
if ($values.Count -eq 0) {
    Write-Host '没有成功的样本，无法给出分位数' -ForegroundColor Red
    return
}

function Get-Percentile([double[]]$Sorted, [double]$P) {
    if ($Sorted.Count -eq 0) { return 0 }
    # 最近秩法：P99 在 100 个样本里取第 99 个，不插值——插值会把「最慢的一次」抹平
    $rank = [Math]::Ceiling($P / 100.0 * $Sorted.Count) - 1
    return $Sorted[[Math]::Max(0, [Math]::Min($rank, $Sorted.Count - 1))]
}

$total = $values.Count
$errorCount = 0
foreach ($key in $errors.Keys) { $errorCount += $errors[$key] }

Write-Host ''
Write-Host '=== 结果 ===' -ForegroundColor Cyan
Write-Host ("样本     {0}" -f $total)
Write-Host ("错误     {0}" -f $errorCount) -ForegroundColor ($(if ($errorCount -gt 0) { 'Red' } else { 'Green' }))
foreach ($key in ($errors.Keys | Sort-Object)) {
    Write-Host ("         {0} × {1}" -f $key, $errors[$key]) -ForegroundColor Red
}
Write-Host ("RPS      {0:N1}" -f ($total / $DurationSeconds))
Write-Host ("P50      {0:N1} ms" -f (Get-Percentile $values 50))
Write-Host ("P95      {0:N1} ms" -f (Get-Percentile $values 95))
Write-Host ("P99      {0:N1} ms" -f (Get-Percentile $values 99))
