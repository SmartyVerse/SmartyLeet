# Generates the SmartyLeet extension icons (rounded indigo tile, code brackets, amber check).
# Requires Windows PowerShell with System.Drawing. Run from the project root:
#   powershell -ExecutionPolicy Bypass -File scripts/generate-icons.ps1
Add-Type -AssemblyName System.Drawing

$outDir = Join-Path $PSScriptRoot '..\public\icons'
New-Item -ItemType Directory -Force -Path $outDir | Out-Null

function New-RoundedRectPath {
  param([single]$X, [single]$Y, [single]$W, [single]$H, [single]$R)
  $path = New-Object System.Drawing.Drawing2D.GraphicsPath
  $d = $R * 2
  $path.AddArc($X, $Y, $d, $d, 180, 90)
  $path.AddArc($X + $W - $d, $Y, $d, $d, 270, 90)
  $path.AddArc($X + $W - $d, $Y + $H - $d, $d, $d, 0, 90)
  $path.AddArc($X, $Y + $H - $d, $d, $d, 90, 90)
  $path.CloseFigure()
  return $path
}

function New-Icon {
  param([int]$Size, [string]$Path)

  $scale = 4
  $big = $Size * $scale
  $u = $big / 32.0 # pixels per design unit on the supersampled canvas

  $bmp = New-Object System.Drawing.Bitmap($big, $big, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $g.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
  $g.Clear([System.Drawing.Color]::Transparent)

  # Rounded tile with diagonal indigo gradient.
  $inset = 0.6 * $u
  $tile = New-RoundedRectPath -X $inset -Y $inset -W ($big - 2 * $inset) -H ($big - 2 * $inset) -R (7.2 * $u)
  $rect = New-Object System.Drawing.RectangleF(0, 0, $big, $big)
  $brush = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
    $rect,
    [System.Drawing.Color]::FromArgb(255, 99, 102, 241),
    [System.Drawing.Color]::FromArgb(255, 67, 56, 202),
    45.0
  )
  $g.FillPath($brush, $tile)

  # Subtle top highlight for depth.
  $highlightRect = New-Object System.Drawing.RectangleF(0, 0, $big, ($big * 0.5))
  $highlight = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
    $highlightRect,
    [System.Drawing.Color]::FromArgb(46, 255, 255, 255),
    [System.Drawing.Color]::FromArgb(0, 255, 255, 255),
    90.0
  )
  $g.SetClip($tile)
  $g.FillRectangle($highlight, $highlightRect)
  $g.ResetClip()

  # Code brackets.
  $penWidth = 2.7 * $u
  $pen = New-Object System.Drawing.Pen([System.Drawing.Color]::White, $penWidth)
  $pen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
  $pen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
  $pen.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round

  $g.DrawLines($pen, [System.Drawing.PointF[]]@(
      (New-Object System.Drawing.PointF((10.6 * $u), (7.2 * $u))),
      (New-Object System.Drawing.PointF((4.4 * $u), (13.6 * $u))),
      (New-Object System.Drawing.PointF((10.6 * $u), (20.0 * $u)))
    ))
  $g.DrawLines($pen, [System.Drawing.PointF[]]@(
      (New-Object System.Drawing.PointF((21.4 * $u), (7.2 * $u))),
      (New-Object System.Drawing.PointF((27.6 * $u), (13.6 * $u))),
      (New-Object System.Drawing.PointF((21.4 * $u), (20.0 * $u)))
    ))

  # Amber accepted badge with a dark check mark.
  $cx = 23.2 * $u
  $cy = 22.6 * $u
  $radius = 6.0 * $u
  $ring = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 55, 48, 163))
  $g.FillEllipse($ring, ($cx - $radius - (1.5 * $u)), ($cy - $radius - (1.5 * $u)), (2 * ($radius + (1.5 * $u))), (2 * ($radius + (1.5 * $u))))
  $amber = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 251, 191, 36))
  $g.FillEllipse($amber, ($cx - $radius), ($cy - $radius), (2 * $radius), (2 * $radius))

  $checkPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(255, 30, 27, 75), (2.1 * $u))
  $checkPen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
  $checkPen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
  $checkPen.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round
  $g.DrawLines($checkPen, [System.Drawing.PointF[]]@(
      (New-Object System.Drawing.PointF((20.2 * $u), (22.7 * $u))),
      (New-Object System.Drawing.PointF((22.4 * $u), (24.8 * $u))),
      (New-Object System.Drawing.PointF((26.4 * $u), (20.4 * $u)))
    ))

  $g.Dispose()

  $final = New-Object System.Drawing.Bitmap($Size, $Size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $fg = [System.Drawing.Graphics]::FromImage($final)
  $fg.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $fg.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $fg.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $fg.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
  $fg.Clear([System.Drawing.Color]::Transparent)
  $fg.DrawImage($bmp, (New-Object System.Drawing.Rectangle(0, 0, $Size, $Size)))
  $fg.Dispose()
  $bmp.Dispose()

  $final.Save($Path, [System.Drawing.Imaging.ImageFormat]::Png)
  $final.Dispose()
  Write-Host "Generated $Path ($Size x $Size)"
}

foreach ($size in 16, 32, 48, 128) {
  New-Icon -Size $size -Path (Join-Path $outDir "icon$size.png")
}
