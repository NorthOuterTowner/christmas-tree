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
    Write-Host "==> $Message" -ForegroundColor Yellow
}

function Fail([string]$Message) {
    Write-Host ''
    Write-Host "[失败] $Message" -ForegroundColor Red
    exit 1
}

function Assert-Command([string]$Name, [string]$Hint) {
    if (-not (Get-Command $Name -ErrorAction SilentlyContinue)) {
        Fail "未找到 $Name。$Hint"
    }
}

# 运行外部命令；退出码非 0 时中止打包
function Invoke-Native([string]$File, [string[]]$ArgList) {
    Write-Host "> $File $($ArgList -join ' ')" -ForegroundColor DarkGray
    & $File @ArgList
    if ($LASTEXITCODE -ne 0) {
        Fail "命令执行失败（退出码 $LASTEXITCODE）：$File $($ArgList -join ' ')"
    }
}

$startTime = Get-Date

# ---------------------------------------------------------------------------
Write-Step '检查构建环境'
Assert-Command 'node'  '请先安装 Node.js 18 或更高版本：https://nodejs.org/'
Assert-Command 'npm'   '请先安装 Node.js（自带 npm）：https://nodejs.org/'
Assert-Command 'cargo' '请先安装 Rust：https://rustup.rs/'
Assert-Command 'rustc' '请先安装 Rust：https://rustup.rs/'
Write-Host "node  $(node -v)"
Write-Host "npm   $(npm -v)"
Write-Host "$(rustc --version)"

if (-not (Test-Path $IconSource)) {
    Fail "未找到图标文件：$IconSource"
}

# ---------------------------------------------------------------------------
Write-Step '安装前端依赖'
if ($SkipInstall) {
    Write-Host '已跳过（-SkipInstall）'
} else {
    Invoke-Native 'npm' @('install', '--no-audit', '--no-fund')
}

# ---------------------------------------------------------------------------
Write-Step '生成应用图标（来源：public/christmas-icon.png）'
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
    Write-Host '图标已是最新图标，跳过生成'
}

# ---------------------------------------------------------------------------
Write-Step '构建并打包桌面应用（首次编译 Rust 依赖需要几分钟）'
# beforeBuildCommand（npm run build:web）会先构建前端到 dist/
Invoke-Native 'npx' @('--no-install', 'tauri', 'build', '--bundles', 'nsis')

# ---------------------------------------------------------------------------
Write-Step '收集安装包'
$installer = Get-ChildItem -Path $BundleDir -Filter '*-setup.exe' -ErrorAction SilentlyContinue |
    Sort-Object LastWriteTime -Descending |
    Select-Object -First 1
if (-not $installer) {
    Fail "未在 $BundleDir 中找到安装包"
}

New-Item -ItemType Directory -Force -Path $ReleaseDir | Out-Null
$target = Join-Path $ReleaseDir $installer.Name
Copy-Item -Path $installer.FullName -Destination $target -Force

$elapsed = [int]((Get-Date) - $startTime).TotalSeconds
$sizeMb = [math]::Round($installer.Length / 1MB, 1)
Write-Host ''
Write-Host "打包完成，用时 $elapsed 秒。" -ForegroundColor Green
Write-Host "安装包：$target（$sizeMb MB）" -ForegroundColor Green
Write-Host '把这个 .exe 发给对方，双击安装即可。'
