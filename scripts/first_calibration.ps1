<#
.SYNOPSIS
    Lần đầu hiệu chuẩn gaze và lưu profile.

.DESCRIPTION
    Chạy calibration 9 điểm với bộ lọc kalman_ema (alpha 0.5),
    sau đó lưu model vào models/<ProfileName>.pkl.
    Các lần sau chỉ cần chạy run_daily.ps1 — không calibrate lại.

.PARAMETER ProfileName
    Tên profile sẽ lưu, mặc định là "main".

.EXAMPLE
    .\scripts\first_calibration.ps1
    .\scripts\first_calibration.ps1 -ProfileName "laptop_desk"
#>

param(
    [string]$ProfileName = "main"
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$ProjectRoot = Split-Path -Parent $PSScriptRoot
$ModelsDir   = Join-Path $ProjectRoot "models"
$OutputFile  = Join-Path $ModelsDir "$ProfileName.pkl"

# Bật venv nếu tồn tại
$VenvActivate = Join-Path $ProjectRoot ".venv\Scripts\Activate.ps1"
if (Test-Path $VenvActivate) {
    . $VenvActivate
    Write-Host "[EyeTrax] Đã bật venv." -ForegroundColor Green
} else {
    Write-Warning "[EyeTrax] Không tìm thấy .venv — chạy với Python toàn máy."
}

# Kiểm tra thư mục models/
if (-not (Test-Path $ModelsDir)) {
    New-Item -ItemType Directory -Path $ModelsDir | Out-Null
}

# Cảnh báo nếu profile đã tồn tại
if (Test-Path $OutputFile) {
    Write-Host ""
    Write-Warning "Profile '$ProfileName' đã tồn tại tại: $OutputFile"
    $confirm = Read-Host "Ghi đè? (y/n)"
    if ($confirm -ne "y") {
        Write-Host "[EyeTrax] Hủy. Dùng profile hiện tại." -ForegroundColor Yellow
        exit 0
    }
}

Write-Host ""
Write-Host "========================================" -ForegroundColor Cyan
Write-Host "  EyeTrax — Lần đầu hiệu chuẩn gaze" -ForegroundColor Cyan
Write-Host "  Profile  : $ProfileName" -ForegroundColor Cyan
Write-Host "  Lưu vào  : $OutputFile" -ForegroundColor Cyan
Write-Host "========================================" -ForegroundColor Cyan
Write-Host ""
Write-Host "Hướng dẫn:" -ForegroundColor Yellow
Write-Host "  1. Ngồi tư thế sẽ dùng sau này."
Write-Host "  2. Nhìn thẳng vào từng điểm sáng cho đến khi nó biến mất."
Write-Host "  3. Giữ đầu cố định trong suốt quá trình."
Write-Host ""

eyetrax-build-model `
    --outfile "$OutputFile" `
    --camera 0 `
    --model ridge `
    --random 60 `
    --retrain-every 10

if ($LASTEXITCODE -eq 0) {
    Write-Host ""
    Write-Host "[EyeTrax] Hiệu chuẩn hoàn tất." -ForegroundColor Green
    Write-Host "[EyeTrax] Profile đã lưu: $OutputFile" -ForegroundColor Green
    Write-Host ""
    Write-Host "Lần sau chạy:" -ForegroundColor Cyan
    Write-Host "  .\scripts\run_daily.ps1 -ProfileName '$ProfileName'" -ForegroundColor Cyan
} else {
    Write-Host ""
    Write-Error "[EyeTrax] Hiệu chuẩn thất bại (exit code $LASTEXITCODE)."
}
