<#
.SYNOPSIS
  一键打包 Christmas Tree 桌面端安装包（Windows / NSIS）。

.DESCRIPTION
  依次执行：
    1. 检查 Node.js、npm、Rust（cargo / rustc）是否可用
    2. 安装前端依赖（含 Tauri CLI），-SkipInstall 时跳过
    3. 可选：压缩 public/photos/ 中的照片（npx youzi-imgmin public/photos -q 80），-CompressPhotos 时执行
    4. 用 public/christmas-icon.png 生成应用图标（src-tauri/icons/），图标已是最新时跳过
    5. 构建前端（vite build）并编译、打包 Tauri 应用
    6. 把生成的安装包复制到项目根目录的 release/ 下

  同目录下的 .bat 文件对应常用的参数组合，双击即可，不需要手动输入参数，选择方法见项目 README 的"打包桌面端"一节。
  也可以直接运行：
    npm run package
    powershell -ExecutionPolicy Bypass -File package-scripts/package.ps1 [参数]

.PARAMETER SkipInstall
  跳过 npm install。依赖没有变化（package.json 没改）时使用，可以省下安装依赖的时间。

.PARAMETER CompressPhotos
  打包前压缩 public/photos/ 中的照片。新增或替换照片后使用；照片已经压缩过时不要使用，否则会重复压缩、降低画质。

.PARAMETER Quality
  压缩照片的质量（1~100），默认 80。只在 -CompressPhotos 或 -CompressOnly 时生效。

.PARAMETER CompressOnly
  只压缩照片，不打包。
#>
param(
    [switch]$SkipInstall,
    [switch]$CompressPhotos,
    [ValidateRange(1, 100)]
    [int]$Quality = 80,
    [switch]$CompressOnly
)

$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root

$IconSource = Join-Path $Root 'public\christmas-icon.png'
$PhotoDir   = Join-Path $Root 'public\photos'
$BundleDir  = Join-Path $Root 'src-tauri\target\release\bundle\nsis'
$ReleaseDir = Join-Path $Root 'release'
$PhotoExts  = @('.jpg', '.jpeg', '.png', '.webp')   # 与 vite.config.ts 中 MEDIA_MANIFESTS 的 photos 一致

function Write-Step([string]$Message) {
    Write-Host ''
    Write-Host "===== $Message =====" -ForegroundColor Yellow
}

function Fail([string]$Message) {
    Write-Host ''
    Write-Host "[Failure] $Message" -ForegroundColor Red
    exit 1
}

function Assert-Command([string]$Name, [string]$Hint) {
    if (-not (Get-Command $Name -ErrorAction SilentlyContinue)) {
        Fail "$Name not found. $Hint"
    }
}

# Execute an external command and stop when it fails
function Invoke-Native([string]$File, [string[]]$ArgList) {
    Write-Host "> $File $($ArgList -join ' ')" -ForegroundColor DarkGray
    & $File @ArgList
    if ($LASTEXITCODE -ne 0) {
        Fail "Command failed (exit code $LASTEXITCODE): $File $($ArgList -join ' ')"
    }
}

# Compress photos in public/photos with youzi-imgmin (in place; backups and report go to .imgmin/)
function Invoke-CompressPhotos {
    Write-Step "Compress Photos (public/photos, quality $Quality)"
    if (-not (Test-Path $PhotoDir)) {
        Write-Host 'public/photos does not exist, skip.'
        return
    }
    $photos = Get-ChildItem -Path $PhotoDir -File | Where-Object { $PhotoExts -contains $_.Extension.ToLower() }
    if (-not $photos) {
        Write-Host 'No photos in public/photos, skip.'
        return
    }
    $before = ($photos | Measure-Object -Property Length -Sum).Sum
    Invoke-Native 'npx' @('--no-install', 'youzi-imgmin', 'public/photos', '-q', "$Quality")
    $after = (Get-ChildItem -Path $PhotoDir -File | Where-Object { $PhotoExts -contains $_.Extension.ToLower() } |
        Measure-Object -Property Length -Sum).Sum
    $beforeMb = [math]::Round($before / 1MB, 1)
    $afterMb = [math]::Round($after / 1MB, 1)
    Write-Host "$($photos.Count) photos: $beforeMb MB -> $afterMb MB" -ForegroundColor Green
}

$startTime = Get-Date

# ---------------------------------------------------------------------------
Write-Step 'Examine Building Environment'
Assert-Command 'node' 'Install Node.js 18 or above first: https://nodejs.org/'
Assert-Command 'npm'  'Install Node.js (with npm) first: https://nodejs.org/'
Write-Host "node  $(node -v)"
Write-Host "npm   $(npm -v)"
if (-not $CompressOnly) {
    Assert-Command 'cargo' 'Install Rust first: https://rustup.rs/'
    Assert-Command 'rustc' 'Install Rust first: https://rustup.rs/'
    Write-Host "$(rustc --version)"
    if (-not (Test-Path $IconSource)) {
        Fail "Icon file not found: $IconSource"
    }
}

# ---------------------------------------------------------------------------
Write-Step 'Install Frontend Dependencies'
if ($SkipInstall) {
    Write-Host 'Skipped (-SkipInstall)'
} else {
    Invoke-Native 'npm' @('install', '--no-audit', '--no-fund')
}

# ---------------------------------------------------------------------------
# Photos are copied into dist/ during the build, so compress them before building
if ($CompressPhotos -or $CompressOnly) {
    Invoke-CompressPhotos
}
if ($CompressOnly) {
    $elapsed = [int]((Get-Date) - $startTime).TotalSeconds
    Write-Host ''
    Write-Host "Photo compression finished in $elapsed seconds (-CompressOnly, no package built)." -ForegroundColor Green
    exit 0
}

# ---------------------------------------------------------------------------
Write-Step 'Generate Application Icon (Source: public/christmas-icon.png)'
$IconDir = Join-Path $Root 'src-tauri\icons'
$IconIco = Join-Path $IconDir 'icon.ico'

$needIcon = -not (Test-Path $IconIco)
if (-not $needIcon) {
    $srcTime = (Get-Item $IconSource).LastWriteTime
    $icoTime = (Get-Item $IconIco).LastWriteTime
    $needIcon = $srcTime -gt $icoTime
}

if ($needIcon) {
    Invoke-Native 'npx' @('--no-install', 'tauri', 'icon', $IconSource)
} else {
    Write-Host 'Icons are up to date, skip icon generating.'
}

# ---------------------------------------------------------------------------
Write-Step 'Build and Package Desktop Application (the first Rust build takes several minutes)'
# beforeBuildCommand (npm run build:web) builds the frontend to dist/ first
Invoke-Native 'npx' @('--no-install', 'tauri', 'build', '--bundles', 'nsis')

# ---------------------------------------------------------------------------
Write-Step 'Collect Installation Package'
$installer = Get-ChildItem -Path $BundleDir -Filter '*-setup.exe' -ErrorAction SilentlyContinue |
    Sort-Object LastWriteTime -Descending |
    Select-Object -First 1
if (-not $installer) {
    Fail "No installation package found in $BundleDir."
}

New-Item -ItemType Directory -Force -Path $ReleaseDir | Out-Null
$target = Join-Path $ReleaseDir $installer.Name
Copy-Item -Path $installer.FullName -Destination $target -Force

$elapsed = [int]((Get-Date) - $startTime).TotalSeconds
$sizeMb = [math]::Round($installer.Length / 1MB, 1)
Write-Host ''
Write-Host "Package finished in $elapsed seconds" -ForegroundColor Green
Write-Host "Installer: $target ($sizeMb MB)" -ForegroundColor Green
Write-Host 'Send this .exe to release the new application.'
