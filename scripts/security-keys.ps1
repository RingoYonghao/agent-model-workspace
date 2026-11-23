# ============================================================================
# Security key loader for local Windows development.
# ----------------------------------------------------------------------------
# Production must provide the same environment variables through a secret
# manager / deployment platform:
#   YUDAO_SECURITY_MFA_ENCRYPTION_KEY
#   YUDAO_SECURITY_BFF_ENCRYPTION_KEY
#   YUDAO_SECURITY_ALERTS_WEBHOOK_SECRET
#   MAIL_SENDER_SHARED_SECRET
#
# For local development, missing keys are migrated from the legacy services.conf
# once, then persisted with Windows DPAPI CurrentUser protection. The protected
# files cannot be decrypted by another Windows account.
# ============================================================================

$SecretDirectory = Join-Path $PSScriptRoot '.secrets'

function Get-ProtectedSecretPath([string]$Name) {
    return Join-Path $SecretDirectory ($Name + '.bin')
}

function Read-LegacyServiceKey([string]$PropertyName) {
    $conf = Join-Path $PSScriptRoot 'services.conf'
    if (-not (Test-Path $conf)) { return $null }
    $prefix = '--' + $PropertyName + '='
    foreach ($line in [System.IO.File]::ReadAllLines($conf)) {
        foreach ($part in $line.Split(' ')) {
            if ($part.StartsWith($prefix)) {
                return $part.Substring($prefix.Length)
            }
        }
    }
    return $null
}

function New-SecurityKey {
    $bytes = New-Object byte[] 48
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    $rng.GetBytes($bytes)
    $rng.Dispose()
    return [Convert]::ToBase64String($bytes)
}

function Protect-SecurityKey([string]$Value) {
    $plainBytes = [Text.Encoding]::UTF8.GetBytes($Value)
    $protected = [System.Security.Cryptography.ProtectedData]::Protect(
        $plainBytes, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser)
    return [Convert]::ToBase64String($protected)
}

function Unprotect-SecurityKey([string]$Value) {
    $protected = [Convert]::FromBase64String($Value)
    $plain = [System.Security.Cryptography.ProtectedData]::Unprotect(
        $protected, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser)
    return [Text.Encoding]::UTF8.GetString($plain)
}

function Get-OrCreateLocalSecret([string]$FileName, [string]$LegacyProperty) {
    if (-not (Test-Path $SecretDirectory)) {
        New-Item -ItemType Directory -Path $SecretDirectory -Force | Out-Null
    }
    $path = Get-ProtectedSecretPath $FileName
    if (Test-Path $path) {
        return Unprotect-SecurityKey ([IO.File]::ReadAllText($path))
    }
    $value = Read-LegacyServiceKey $LegacyProperty
    if (-not $value) {
        $value = New-SecurityKey
    }
    $encoding = New-Object System.Text.UTF8Encoding($false)
    [IO.File]::WriteAllText($path, (Protect-SecurityKey $value), $encoding)
    return $value
}

function Initialize-HlwSecurityKeys {
    if ($env:OS -ne 'Windows_NT') {
        throw 'Local protected secret storage is supported on Windows only. Set YUDAO_SECURITY_* keys through the environment.'
    }
    if (-not ('System.Security.Cryptography.ProtectedData' -as [type])) {
        Add-Type -AssemblyName System.Security
    }

    if (-not $env:YUDAO_SECURITY_MFA_ENCRYPTION_KEY) {
        $env:YUDAO_SECURITY_MFA_ENCRYPTION_KEY = Get-OrCreateLocalSecret `
            'mfa-encryption-key' 'yudao.security.mfa.encryption-key'
    }
    if (-not $env:YUDAO_SECURITY_BFF_ENCRYPTION_KEY) {
        $env:YUDAO_SECURITY_BFF_ENCRYPTION_KEY = Get-OrCreateLocalSecret `
            'bff-encryption-key' 'yudao.security.bff.encryption-key'
    }
    if (-not $env:YUDAO_SECURITY_ALERTS_WEBHOOK_SECRET) {
        $env:YUDAO_SECURITY_ALERTS_WEBHOOK_SECRET = Get-OrCreateLocalSecret `
            'alert-webhook-secret' ''
    }
    if (-not $env:MAIL_SENDER_SHARED_SECRET) {
        $env:MAIL_SENDER_SHARED_SECRET = Get-OrCreateLocalSecret `
            'mail-sender-shared-secret' ''
    }
    if (-not $env:MAIL_SENDER_TRUSTED_CERT_HOSTS) {
        $env:MAIL_SENDER_TRUSTED_CERT_HOSTS = 'smtp.126.com,smtp.163.com,smtp.qq.com,smtp.sina.com'
    }
    if (-not $env:MAIL_SENDER_LEGACY_TLS_ENABLED) {
        $env:MAIL_SENDER_LEGACY_TLS_ENABLED = 'true'
    }

    foreach ($entry in @(
        @('YUDAO_SECURITY_MFA_ENCRYPTION_KEY', $env:YUDAO_SECURITY_MFA_ENCRYPTION_KEY),
        @('YUDAO_SECURITY_BFF_ENCRYPTION_KEY', $env:YUDAO_SECURITY_BFF_ENCRYPTION_KEY),
        @('YUDAO_SECURITY_ALERTS_WEBHOOK_SECRET', $env:YUDAO_SECURITY_ALERTS_WEBHOOK_SECRET),
        @('MAIL_SENDER_SHARED_SECRET', $env:MAIL_SENDER_SHARED_SECRET)
    )) {
        if (-not $entry[1] -or $entry[1].Length -lt 32) {
            throw ($entry[0] + ' must contain at least 32 characters.')
        }
    }
}
