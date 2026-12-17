param(
  [Parameter(Mandatory=$true)]
  [ValidateSet("Inspect", "PressKey", "ReleaseAll")]
  [string]$Mode,

  [string]$Key = "",
  [int]$DurationMs = 200,
  [string]$AllowedProcesses = "",
  [string]$AllowedTitles = ""
)

$ErrorActionPreference = "Stop"

Add-Type @"
using System;
using System.Text;
using System.Runtime.InteropServices;

public static class KillauraWin32 {
    [DllImport("user32.dll")]
    public static extern IntPtr GetForegroundWindow();

    [DllImport("user32.dll", SetLastError=true, CharSet=CharSet.Unicode)]
    public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);

    [DllImport("user32.dll", SetLastError=true)]
    public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

    [DllImport("user32.dll", SetLastError=true)]
    public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);

    public const uint KEYEVENTF_KEYUP = 0x0002;
}
"@

$VK = @{
  "SPACE"    = 0x20
  "LCONTROL" = 0xA2
  "Q"        = 0x51
  "W"        = 0x57
  "A"        = 0x41
  "S"        = 0x53
  "D"        = 0x44
  "E"        = 0x45
  "F"        = 0x46
  "R"        = 0x52
}

function Get-ForegroundInfo {
  $hwnd = [KillauraWin32]::GetForegroundWindow()
  $sb = New-Object System.Text.StringBuilder 512
  [void][KillauraWin32]::GetWindowText($hwnd, $sb, $sb.Capacity)
  [uint32]$procId = 0
  [void][KillauraWin32]::GetWindowThreadProcessId($hwnd, [ref]$procId)
  $procName = ""
  try {
    $proc = Get-Process -Id $procId -ErrorAction SilentlyContinue
    if ($proc) { $procName = "$($proc.ProcessName).exe" }
  } catch {}
  return [PSCustomObject]@{
    process = $procName
    title   = $sb.ToString()
    pid     = $procId
  }
}

if ($Mode -eq "ReleaseAll") {
  foreach ($code in $VK.Values) {
    [KillauraWin32]::keybd_event([byte]$code, 0, [KillauraWin32]::KEYEVENTF_KEYUP, [UIntPtr]::Zero)
  }
  Write-Output '{"ok":true,"released":true}'
  exit 0
}

$fg = Get-ForegroundInfo

if ($Mode -eq "Inspect") {
  $fg | ConvertTo-Json -Compress
  exit 0
}

if ($Mode -eq "PressKey") {
  $procs = @($AllowedProcesses -split "," | ForEach-Object { $_.Trim().ToLower() } | Where-Object { $_ -ne "" })
  $titles = @($AllowedTitles -split "," | ForEach-Object { $_.Trim().ToLower() } | Where-Object { $_ -ne "" })

  if ($procs.Count -eq 0) {
    Write-Output '{"ok":false,"error":"No whitelisted processes configured"}'
    exit 0
  }

  $fgProc = $fg.process.ToLower()
  if (-not ($procs -contains $fgProc)) {
    Write-Output (@{ ok = $false; error = "Foreground process not whitelisted"; process = $fg.process } | ConvertTo-Json -Compress)
    exit 0
  }

  if ($titles.Count -gt 0) {
    $fgTitle = $fg.title.ToLower()
    $matched = $false
    foreach ($t in $titles) {
      if ($fgTitle.Contains($t)) { $matched = $true; break }
    }
    if (-not $matched) {
      Write-Output (@{ ok = $false; error = "Foreground window title not whitelisted"; title = $fg.title } | ConvertTo-Json -Compress)
      exit 0
    }
  }

  $upperKey = $Key.ToUpper()
  if (-not $VK.ContainsKey($upperKey)) {
    Write-Output (@{ ok = $false; error = "Key not in whitelist: $upperKey" } | ConvertTo-Json -Compress)
    exit 0
  }

  $clamped = [Math]::Max(50, [Math]::Min(5000, $DurationMs))
  $code = [byte]$VK[$upperKey]
  [KillauraWin32]::keybd_event($code, 0, 0, [UIntPtr]::Zero)
  Start-Sleep -Milliseconds $clamped
  [KillauraWin32]::keybd_event($code, 0, [KillauraWin32]::KEYEVENTF_KEYUP, [UIntPtr]::Zero)
  Write-Output (@{ ok = $true; key = $upperKey; durationMs = $clamped; process = $fg.process } | ConvertTo-Json -Compress)
}
