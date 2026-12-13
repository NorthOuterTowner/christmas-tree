<#
.SYNOPSIS
  一键打包 Christmas Tree 桌面端安装包（Windows / NSIS）。

.DESCRIPTION
  依次执行：
    1. 检查 Node.js、npm、Rust（cargo / rustc）是否可用
    2. 安装前端依赖（含 Tauri CLI）
    3. 用 public/christmas-icon.png 生成应用图标（src-tauri/icons/）
    4. 构建前端（vite build）并编译、打包 Tauri 应用
    5. 把生成的安装包复制到项目根目录的 release/ 下

  用法（任选其一）：
    双击项目根目录的 package.bat
    npm run package
    powershell -ExecutionPolicy Bypass -File scripts/package.ps1

.PARAMETER SkipInstall
  跳过 npm install（依赖已安装时可加快速度）。
#>
param(
    [switch]$SkipInstall
)

$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root

$IconSource = Join-Path $Root 'public\christmas-icon.png'
$BundleDir  = Join-Path $Root 'src-tauri\target\release\bundle\nsis'
$ReleaseDir = Join-Path $Root 'release'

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
        Fail "$Name Not Found。$Hint"
    }
}

# Execute Command Outer
function Invoke-Native([string]$File, [string[]]$ArgList) {
    Write-Host "> $File $($ArgList -join ' ')" -ForegroundColor DarkGray
    & $File @ArgList
    if ($LASTEXITCODE -ne 0) {
        Fail "Command executed failure ( exit code $LASTEXITCODE ): $File $($ArgList -join ' ')"
    }
}

$startTime = Get-Date

# ---------------------------------------------------------------------------
Write-Step 'Examine Building Environment'
Assert-Command 'node'  'Install Node.js 18 or above firstly: https://nodejs.org/'
Assert-Command 'npm'   'Install Node.js ( with npm ) firstly: https://nodejs.org/'
Assert-Command 'cargo' 'Install Rust firstly: https://rustup.rs/'
Assert-Command 'rustc' 'Install Rust firstly: https://rustup.rs/'
Write-Host "node  $(node -v)"
Write-Host "npm   $(npm -v)"
Write-Host "$(rustc --version)"

if (-not (Test-Path $IconSource)) {
    Fail "Icon file not found: $IconSource"
}

# ---------------------------------------------------------------------------
Write-Step 'Install Frontend Dependencies'
if ($SkipInstall) {
    Write-Host 'Skipped(-SkipInstall)'
} else {
    Invoke-Native 'npm' @('install', '--no-audit', '--no-fund')
}

# ---------------------------------------------------------------------------
Write-Step 'Generate Icon of Application ( Source: public/christmas-icon.png )'
$IconDir  = Join-Path $Root 'src-tauri\icons'
$IconIco  = Join-Path $IconDir 'icon.ico'

$needIcon = -not (Test-Path $IconIco)
if (-not $needIcon) {
    $srcTime = (Get-Item $IconSource).LastWriteTime
    $icoTime = (Get-Item $IconIco).LastWriteTime
    $needIcon = $srcTime -gt $icoTime
}

if ($needIcon) {
    Invoke-Native 'npx' @('--no-install', 'tauri', 'icon', $IconSource)
} else {
    Write-Host 'Icons is lately, skip icon generating.'
}

# ---------------------------------------------------------------------------
Write-Step 'Build and Package Desktop Application(Compile Rust dependencies need several minutes firstly)'
# beforeBuildCommand（npm run build:web）will build frontend to 'dist/' firstly
Invoke-Native 'npx' @('--no-install', 'tauri', 'build', '--bundles', 'nsis')

# ---------------------------------------------------------------------------
Write-Step 'Collection Installation Package'
$installer = Get-ChildItem -Path $BundleDir -Filter '*-setup.exe' -ErrorAction SilentlyContinue |
    Sort-Object LastWriteTime -Descending |
    Select-Object -First 1
if (-not $installer) {
    Fail "Find installation package in $BundleDir is missing."
}

New-Item -ItemType Directory -Force -Path $ReleaseDir | Out-Null
$target = Join-Path $ReleaseDir $installer.Name
Copy-Item -Path $installer.FullName -Destination $target -Force

$elapsed = [int]((Get-Date) - $startTime).TotalSeconds
$sizeMb = [math]::Round($installer.Length / 1MB, 1)
Write-Host ''
Write-Host "Package Finished, using $elapsed seconds totally" -ForegroundColor Green
Write-Host "Installer: $target（$sizeMb MB）" -ForegroundColor Green
Write-Host 'Send this .exe to release the new application then.'
