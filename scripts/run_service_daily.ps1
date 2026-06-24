<#
.SYNOPSIS
    Chay service hang ngay — da co profile, bo qua wizard (--auto-track).

.EXAMPLE
    .\scripts\run_service_daily.ps1
#>

param(
    [string]$ProfileName = "main"
)

$ErrorActionPreference = "Stop"
$ProjectRoot = Split-Path -Parent $PSScriptRoot
$VenvActivate = Join-Path $ProjectRoot ".venv\Scripts\Activate.ps1"
if (Test-Path $VenvActivate) { . $VenvActivate }

Set-Location $ProjectRoot
eyetrax-service --profile $ProfileName --auto-track
