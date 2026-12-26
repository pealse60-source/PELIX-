# PELIX asset builder.
# Uses ONLY the untouched official logo in assets/brand/original as the source for every brand variant.
# Requires Windows PowerShell 5.1+ (System.Drawing). Idempotent: safe to re-run.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$root = Split-Path -Parent $PSScriptRoot
$brand = Join-Path $root 'assets\brand'
$original = Join-Path $brand 'original\pelix-logo-original.png'
if (-not (Test-Path -LiteralPath $original)) { throw "Official logo is missing: $original" }

function Save-Png([System.Drawing.Bitmap]$bmp, [string]$path) {
  $bmp.Save($path, [System.Drawing.Imaging.ImageFormat]::Png)
}

function New-Canvas([int]$w, [int]$h) {
  return [System.Drawing.Bitmap]::new($w, $h, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
}

function Add-RoundedRect([System.Drawing.Drawing2D.GraphicsPath]$path, [single]$x, [single]$y, [single]$w, [single]$h, [single]$r) {
  $d = $r * 2
  $path.AddArc($x, $y, $d, $d, 180, 90)
  $path.AddArc($x + $w - $d, $y, $d, $d, 270, 90)
  $path.AddArc($x + $w - $d, $y + $h - $d, $d, $d, 0, 90)
  $path.AddArc($x, $y + $h - $d, $d, $d, 90, 90)
  $path.CloseFigure()
}

# 1. Full colour (byte-identical copy of the official sign).
Copy-Item -LiteralPath $original -Destination (Join-Path $brand 'pelix-logo.png') -Force

# 2. Compact colour variant: trim transparent margins, keep the original artwork intact.
$src = [System.Drawing.Bitmap]::new($original)
$minX = $src.Width; $minY = $src.Height; $maxX = -1; $maxY = -1
for ($y = 0; $y -lt $src.Height; $y++) {
  for ($x = 0; $x -lt $src.Width; $x++) {
    if ($src.GetPixel($x, $y).A -gt 8) {
      if ($x -lt $minX) { $minX = $x }; if ($x -gt $maxX) { $maxX = $x }
      if ($y -lt $minY) { $minY = $y }; if ($y -gt $maxY) { $maxY = $y }
    }
  }
}
$bw = $maxX - $minX + 1; $bh = $maxY - $minY + 1
$side = [Math]::Max($bw, $bh)
foreach ($size in 256, 128, 64) {
  $canvas = New-Canvas $size $size
  $g = [System.Drawing.Graphics]::FromImage($canvas)
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
  $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $g.Clear([System.Drawing.Color]::Transparent)
  $pad = [single]($size * 0.04)
  $scale = ($size - 2 * $pad) / $side
  $dw = $bw * $scale; $dh = $bh * $scale
  $dx = ($size - $dw) / 2; $dy = ($size - $dh) / 2
  $dest = [System.Drawing.RectangleF]::new($dx, $dy, $dw, $dh)
  $srcRect = [System.Drawing.RectangleF]::new($minX, $minY, $bw, $bh)
  $g.DrawImage($src, $dest, $srcRect, [System.Drawing.GraphicsUnit]::Pixel)
  $g.Dispose()
  $name = if ($size -eq 256) { 'pelix-logo-compact.png' } else { "pelix-logo-compact-$size.png" }
  Save-Png $canvas (Join-Path $brand $name)
  $canvas.Dispose()
}

# 3. Monochrome variant: same silhouette and glowing eye structure, single white channel + dark core.
$mono = New-Canvas $src.Width $src.Height
for ($y = 0; $y -lt $src.Height; $y++) {
  for ($x = 0; $x -lt $src.Width; $x++) {
    $p = $src.GetPixel($x, $y)
    if ($p.A -eq 0) { continue }
    $lum = [Math]::Max($p.R, [Math]::Max($p.G, $p.B))
    $v = [int][Math]::Round($lum * 0.92)
    $mono.SetPixel($x, $y, [System.Drawing.Color]::FromArgb($p.A, $v, $v, $v))
  }
}
Save-Png $mono (Join-Path $brand 'pelix-logo-mono.png')
$mono.Dispose()

# 4. Small icons / tile icons from the official logo.
function New-TileIcon([int]$size, [bool]$withGlow) {
  $bmp = New-Canvas $size $size
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $g.Clear([System.Drawing.Color]::Transparent)
  $r = [single]($size * 0.22)
  $rect = [System.Drawing.RectangleF]::new(0, 0, $size, $size)
  $path = [System.Drawing.Drawing2D.GraphicsPath]::new()
  Add-RoundedRect $path 0 0 $size $size $r
  $bg = [System.Drawing.Drawing2D.LinearGradientBrush]::new($rect, [System.Drawing.Color]::FromArgb(255, 22, 14, 18), [System.Drawing.Color]::FromArgb(255, 5, 5, 7), 90)
  $g.FillPath($bg, $path)
  $g.SetClip($path)
  if ($withGlow) {
    $glowRect = [System.Drawing.RectangleF]::new(-$size * 0.15, -$size * 0.15, $size * 1.3, $size * 1.3)
    $pgb = [System.Drawing.Drawing2D.PathGradientBrush]::new($path)
    $pgb.CenterColor = [System.Drawing.Color]::FromArgb(70, 255, 30, 45)
    $pgb.SurroundColors = @([System.Drawing.Color]::FromArgb(0, 255, 30, 45))
    $pgb.CenterPoint = [System.Drawing.PointF]::new($size / 2, $size / 2)
    $g.FillPath($pgb, $path)
    $pgb.Dispose()
  }
  $g.ResetClip()
  $pen = [System.Drawing.Pen]::new([System.Drawing.Color]::FromArgb(120, 255, 50, 65), [single][Math]::Max(1, $size * 0.018))
  $g.DrawPath($pen, $path)
  $pen.Dispose()
  $pad = [single]($size * 0.08)
  $g.DrawImage($src, [System.Drawing.RectangleF]::new($pad, $pad, $size - 2 * $pad, $size - 2 * $pad))
  $g.Dispose(); $bg.Dispose(); $path.Dispose()
  return $bmp
}

$iconSizes = 16, 20, 24, 32, 40, 48, 64, 96, 128, 256
$frames = @()
foreach ($s in $iconSizes) {
  $tile = New-TileIcon $s ($s -ge 32)
  $ms = [System.IO.MemoryStream]::new()
  $tile.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
  $frames += ,@($s, $ms.ToArray())
  if ($s -in 16, 32, 48, 64, 128, 256) {
    Save-Png $tile (Join-Path $brand "pelix-icon-$s.png")
  }
  $ms.Dispose(); $tile.Dispose()
}

# ICO container with PNG-compressed frames (supported by Windows Vista+ and Inno Setup).
$icoPath = Join-Path $brand 'pelix-icon.ico'
$fs = [System.IO.File]::Create($icoPath)
$bw = [System.IO.BinaryWriter]::new($fs)
$bw.Write([uint16]0); $bw.Write([uint16]1); $bw.Write([uint16]$frames.Count)
$offset = 6 + 16 * $frames.Count
foreach ($f in $frames) {
  $s = [int]$f[0]; $bytes = [byte[]]$f[1]
  $dim = if ($s -ge 256) { 0 } else { $s }
  $bw.Write([byte]$dim); $bw.Write([byte]$dim); $bw.Write([byte]0); $bw.Write([byte]0)
  $bw.Write([uint16]1); $bw.Write([uint16]32); $bw.Write([uint32]$bytes.Length); $bw.Write([uint32]$offset)
  $offset += $bytes.Length
}
foreach ($f in $frames) { $bw.Write([byte[]]$f[1]) }
$bw.Dispose(); $fs.Dispose()

# 5. Original built-in wallpapers (no third-party images, all generated procedurally).
$wp = Join-Path $root 'assets\wallpapers'
New-Item -ItemType Directory -Force -Path $wp | Out-Null
$thumb = Join-Path $wp 'thumbs'
New-Item -ItemType Directory -Force -Path $thumb | Out-Null

function Save-Wallpaper([System.Drawing.Bitmap]$art, [string]$name) {
  $big = New-Canvas 1920 1080
  $g = [System.Drawing.Graphics]::FromImage($big)
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.DrawImage($art, 0, 0, 1920, 1080)
  $g.Dispose()
  $big.Save((Join-Path $wp "$name.png"), [System.Drawing.Imaging.ImageFormat]::Png)
  $small = New-Canvas 384 216
  $g2 = [System.Drawing.Graphics]::FromImage($small)
  $g2.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g2.DrawImage($big, 0, 0, 384, 216)
  $g2.Dispose()
  Save-Png $small (Join-Path $thumb "$name.png")
  $small.Dispose(); $big.Dispose(); $art.Dispose()
}

# 5a. Crimson Abyss — black void with a red horizon and radial energy.
$a = New-Canvas 960 540
$g = [System.Drawing.Graphics]::FromImage($a)
$g.SmoothingMode = 'AntiAlias'
$r = [System.Drawing.Rectangle]::new(0, 0, 960, 540)
$lg = [System.Drawing.Drawing2D.LinearGradientBrush]::new($r, [System.Drawing.Color]::FromArgb(255, 6, 5, 8), [System.Drawing.Color]::FromArgb(255, 28, 7, 12), 90)
$g.FillRectangle($lg, $r); $lg.Dispose()
$pgb = [System.Drawing.Drawing2D.GraphicsPath]::new(); $pgb.AddEllipse(180, 40, 600, 600)
$p = [System.Drawing.Drawing2D.PathGradientBrush]::new($pgb)
$p.CenterColor = [System.Drawing.Color]::FromArgb(190, 235, 28, 48); $p.SurroundColors = @([System.Drawing.Color]::FromArgb(0, 235, 28, 48)); $p.CenterPoint = [System.Drawing.PointF]::new(480, 340)
$g.FillPath($p, $pgb); $p.Dispose(); $pgb.Dispose()
for ($i = 0; $i -lt 64; $i++) {
  $ang = $i * [Math]::PI * 2 / 64
  $len = 340 + 120 * [Math]::Sin($i * 1.7)
  $x2 = 480 + [Math]::Cos($ang) * $len * 1.7; $y2 = 340 + [Math]::Sin($ang) * $len
  $pen = [System.Drawing.Pen]::new([System.Drawing.Color]::FromArgb(26 + ($i % 4) * 12, 255, 60, 75), 1.2)
  $g.DrawLine($pen, 480, 340, [single]$x2, [single]$y2); $pen.Dispose()
}
$dark = [System.Drawing.Drawing2D.LinearGradientBrush]::new($r, [System.Drawing.Color]::FromArgb(0, 0, 0, 0), [System.Drawing.Color]::FromArgb(230, 4, 4, 6), 90)
$cb = [System.Drawing.Drawing2D.ColorBlend]::new(); $cb.Colors = @([System.Drawing.Color]::FromArgb(0, 0, 0, 0), [System.Drawing.Color]::FromArgb(0, 0, 0, 0), [System.Drawing.Color]::FromArgb(200, 4, 4, 6)); $cb.Positions = @([single]0.0, [single]0.35, [single]1.0); $dark.InterpolationColors = $cb
$g.FillRectangle($dark, $r); $dark.Dispose(); $g.Dispose()
Save-Wallpaper $a 'crimson-abyss'

# 5b. Graphite Grid — geometric dark technical grid with red nodes.
$a = New-Canvas 960 540
$g = [System.Drawing.Graphics]::FromImage($a); $g.SmoothingMode = 'AntiAlias'
$r = [System.Drawing.Rectangle]::new(0, 0, 960, 540)
$lg = [System.Drawing.Drawing2D.LinearGradientBrush]::new($r, [System.Drawing.Color]::FromArgb(255, 8, 9, 12), [System.Drawing.Color]::FromArgb(255, 22, 24, 30), 45)
$g.FillRectangle($lg, $r); $lg.Dispose()
for ($x = 0; $x -le 960; $x += 48) { $pen = [System.Drawing.Pen]::new([System.Drawing.Color]::FromArgb(28, 130, 140, 155), 1); $g.DrawLine($pen, $x, 0, $x, 540); $pen.Dispose() }
for ($y = 0; $y -le 540; $y += 48) { $pen = [System.Drawing.Pen]::new([System.Drawing.Color]::FromArgb(24, 130, 140, 155), 1); $g.DrawLine($pen, 0, $y, 960, $y); $pen.Dispose() }
$pts = @(@(120, 400, 150), @(250, 300, 110), @(430, 350, 190), @(600, 220, 90), @(760, 310, 130), @(840, 150, 70))
foreach ($pt in $pts) {
  $pen = [System.Drawing.Pen]::new([System.Drawing.Color]::FromArgb(90, 255, 50, 70), 2)
  $g.DrawEllipse($pen, [single]($pt[0] - $pt[2]), [single]($pt[1] - $pt[2]), [single]($pt[2] * 2), [single]($pt[2] * 2)); $pen.Dispose()
  $brush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(220, 255, 60, 80))
  $g.FillEllipse($brush, [single]($pt[0] - 4), [single]($pt[1] - 4), 8, 8); $brush.Dispose()
}
$pen = [System.Drawing.Pen]::new([System.Drawing.Color]::FromArgb(70, 255, 70, 90), 1.5)
$g.DrawLine($pen, 120, 400, 430, 350); $g.DrawLine($pen, 430, 350, 760, 310); $g.Dispose(); $pen.Dispose()
Save-Wallpaper $a 'graphite-grid'

# 5c. Ember Horizon — burgundy to black gradient with luminous band.
$a = New-Canvas 960 540
$g = [System.Drawing.Graphics]::FromImage($a); $g.SmoothingMode = 'AntiAlias'
$r = [System.Drawing.Rectangle]::new(0, 0, 960, 540)
$lg = [System.Drawing.Drawing2D.LinearGradientBrush]::new($r, [System.Drawing.Color]::FromArgb(255, 12, 4, 8), [System.Drawing.Color]::FromArgb(255, 68, 10, 20), 90)
$g.FillRectangle($lg, $r); $lg.Dispose()
$band = [System.Drawing.Drawing2D.LinearGradientBrush]::new([System.Drawing.Rectangle]::new(0, 280, 960, 120), [System.Drawing.Color]::FromArgb(0, 255, 60, 60), [System.Drawing.Color]::FromArgb(180, 255, 70, 60), 90)
$cb = [System.Drawing.Drawing2D.ColorBlend]::new(); $cb.Colors = @([System.Drawing.Color]::FromArgb(0, 255, 80, 70), [System.Drawing.Color]::FromArgb(200, 255, 70, 60), [System.Drawing.Color]::FromArgb(0, 255, 80, 70)); $cb.Positions = @([single]0, [single]0.5, [single]1); $band.InterpolationColors = $cb
$g.FillEllipse($band, 80, 250, 800, 120); $band.Dispose()
$black = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(210, 5, 5, 7))
$g.FillRectangle($black, 0, 385, 960, 160); $black.Dispose(); $g.Dispose()
Save-Wallpaper $a 'ember-horizon'

# 5d. Carbon Pulse — deep black with concentric rings.
$a = New-Canvas 960 540
$g = [System.Drawing.Graphics]::FromImage($a); $g.SmoothingMode = 'AntiAlias'
$g.Clear([System.Drawing.Color]::FromArgb(255, 5, 5, 7))
for ($i = 12; $i -ge 1; $i--) {
  $rad = $i * 34
  $alpha = [int](8 + (12 - $i) * 7)
  $pen = [System.Drawing.Pen]::new([System.Drawing.Color]::FromArgb($alpha, 255, 45, 60), 1.4)
  $g.DrawEllipse($pen, [single](480 - $rad), [single](290 - $rad), [single]($rad * 2), [single]($rad * 2)); $pen.Dispose()
}
$pgb = [System.Drawing.Drawing2D.GraphicsPath]::new(); $pgb.AddEllipse(380, 190, 200, 200)
$p = [System.Drawing.Drawing2D.PathGradientBrush]::new($pgb)
$p.CenterColor = [System.Drawing.Color]::FromArgb(210, 255, 40, 60); $p.SurroundColors = @([System.Drawing.Color]::FromArgb(0, 255, 40, 60)); $g.FillPath($p, $pgb); $p.Dispose(); $pgb.Dispose(); $g.Dispose()
Save-Wallpaper $a 'carbon-pulse'

$src.Dispose()
Write-Host 'Assets built: brand variants, icons, wallpapers.'
