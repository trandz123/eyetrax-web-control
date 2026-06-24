<#
.SYNOPSIS
    Khoi dong eyetrax-service cho luong Start Tracking (wizard trong popup).

.DESCRIPTION
    Service chay API + WebSocket. Hoan tat cac buoc trong popup EyeTrax:
    webcam -> tu the -> calibrate 9 diem -> test accuracy -> bat dau dung.

.EXAMPLE
    .\scripts\start_tracking.ps1
    .\scripts\start_tracking.ps1 -ProfileName main
#>

param(
    [string]$ProfileName = "main"
)

$ErrorActionPreference = "Stop"
$ProjectRoot = Split-Path -Parent $PSScriptRoot
$VenvActivate = Join-Path $ProjectRoot ".venv\Scripts\Activate.ps1"
if (Test-Path $VenvActivate) { . $VenvActivate }

Write-Host ""
Write-Host "========================================" -ForegroundColor Cyan
Write-Host "  EyeTrax — Start Tracking" -ForegroundColor Cyan
Write-Host "  1. Giu terminal nay chay" -ForegroundColor Cyan
Write-Host "  2. Chrome -> Extension EyeTrax -> popup" -ForegroundColor Cyan
Write-Host "  3. Bam 'Bat dau theo doi' va lam tung buoc" -ForegroundColor Cyan
Write-Host "========================================" -ForegroundColor Cyan
Write-Host ""

Set-Location $ProjectRoot
eyetrax-service --profile $ProfileName
