$ErrorActionPreference = "Stop"
. (Join-Path $PSScriptRoot "security-keys.ps1")
Initialize-HlwSecurityKeys
& node (Join-Path $PSScriptRoot "auth-webhook-test-receiver.mjs")
