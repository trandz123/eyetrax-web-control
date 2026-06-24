<#
.SYNOPSIS
    Chạy EyeTrax hàng ngày — load profile đã lưu, không calibrate lại.

.PARAMETER ProfileName
    Tên profile (mặc định "main").

.PARAMETER Filter
    Bộ lọc: none | kalman | kalman_ema | kde (mặc định "kalman_ema").

.PARAMETER EmaAlpha
    Cường độ EMA khi dùng kalman_ema (mặc định 0.5).

.PARAMETER Camera
    Chỉ số webcam (mặc định 0).

.EXAMPLE
    .\scripts\run_daily.ps1
    .\scripts\run_daily.ps1 -ProfileName "laptop_desk"
    .\scripts\run_daily.ps1 -Filter kalman -Camera 1
#>

param(
    [string]$ProfileName = "main",
    [string]$Filter      = "kalman_ema",
    [double]$EmaAlpha    = 0.5,
    [int]   $Camera      = 0
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$ProjectRoot = Split-Path -Parent $PSScriptRoot
$ModelFile   = Join-Path $ProjectRoot "models\$ProfileName.pkl"

# Bật venv
$VenvActivate = Join-Path $ProjectRoot ".venv\Scripts\Activate.ps1"
if (Test-Path $VenvActivate) {
    . $VenvActivate
}

# Kiểm tra profile tồn tại
if (-not (Test-Path $ModelFile)) {
    Write-Host ""
    Write-Host "[EyeTrax] Chưa có profile '$ProfileName'." -ForegroundColor Red
    Write-Host "Chạy hiệu chuẩn lần đầu:" -ForegroundColor Yellow
    Write-Host "  .\scripts\first_calibration.ps1 -ProfileName '$ProfileName'" -ForegroundColor Cyan
    exit 1
}

Write-Host ""
Write-Host "========================================" -ForegroundColor Green
Write-Host "  EyeTrax — Gaze Demo" -ForegroundColor Green
Write-Host "  Profile : $ProfileName" -ForegroundColor Green
Write-Host "  Filter  : $Filter (alpha=$EmaAlpha)" -ForegroundColor Green
Write-Host "  Camera  : $Camera" -ForegroundColor Green
Write-Host "========================================" -ForegroundColor Green
Write-Host ""

eyetrax-demo `
    --model-file "$ModelFile" `
    --filter $Filter `
    --ema-alpha $EmaAlpha `
    --camera $Camera
