# Regenerate the committed PNG cover assets on Windows (no network needed).
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$root = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$catalog = Get-Content -Raw -Encoding UTF8 (Join-Path $root 'backend/scripts/demo-catalog.json') | ConvertFrom-Json
$out = Join-Path $root 'frontend/public/images/covers'
New-Item -ItemType Directory -Force $out | Out-Null
$palette = @('#184D73','#654568','#80502D','#285E53','#344D8A','#146E71','#8B4639','#694B8F','#843F55','#34604B')
$accents = @('#9EE8FF','#EBC1ED','#FBD693','#B9F1C9','#C7D6FF','#AEF1E4','#FFD3A2','#E8D2FF','#FFC5D4','#CBE9B8')
$icons = @(
  @('⌘','▤','▥','?'),
  @('✦','♡','↑','⚖'),
  @('☸','✝','☪','◎'),
  @('▥','✎','♧','⚖'),
  @('ก','A','文','あ'),
  @('π','⚛','⚗','❋'),
  @('✚','⚙','❋','▥'),
  @('✎','♪','⚽','▣'),
  @('❝','✦','❧','✉'),
  @('◈','◎','⌖','△')
)
function Color($hex) { [System.Drawing.ColorTranslator]::FromHtml($hex) }
function Draw-Cover($key, $title, $subtitle, $i, $j, $k, $code, $fallback = $false) {
  $bitmap = [System.Drawing.Bitmap]::new(360, 500)
  $g = [System.Drawing.Graphics]::FromImage($bitmap)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit
  $base = Color $palette[$i]
  $accent = Color $accents[$i]
  $dark = [System.Drawing.Color]::FromArgb(18, 28, 44)
  $bg = [System.Drawing.Drawing2D.LinearGradientBrush]::new([System.Drawing.Rectangle]::new(0,0,360,500), $base, $dark, 45)
  $g.FillRectangle($bg,0,0,360,500)
  $bg.Dispose()
  $wash = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(30,$accent))
  $pen = [System.Drawing.Pen]::new([System.Drawing.Color]::FromArgb(90,$accent),2)
  $ink = [System.Drawing.SolidBrush]::new($accent)
  $white = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::White)
  $spine = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(85,0,0,0))
  $g.FillRectangle($spine,0,0,12,500)
  $g.FillEllipse($wash,135+($j*8),-60,295,295)
  $g.FillEllipse($wash,-100,260+($k*12),280,280)
  $g.DrawRectangle($pen,23,20,316,460)
  $cx=180; $cy=300
  for ($n=0; $n -lt 4; $n++) {
    $radius=55+$n*19
    if (($j % 2) -eq 0) {
      $g.DrawEllipse($pen,$cx-$radius,$cy-$radius,$radius*2,$radius*2)
    } else {
      $g.DrawRectangle($pen,$cx-$radius,$cy-$radius,$radius*2,$radius*2)
    }
  }
  $g.FillEllipse($ink,123,243,114,114)
  $symbolFont = [System.Drawing.Font]::new('Segoe UI Symbol',43,[System.Drawing.FontStyle]::Bold,[System.Drawing.GraphicsUnit]::Pixel)
  $symbolBrush = [System.Drawing.SolidBrush]::new($dark)
  $center = [System.Drawing.StringFormat]::new()
  $center.Alignment = [System.Drawing.StringAlignment]::Center
  $center.LineAlignment = [System.Drawing.StringAlignment]::Center
  $g.DrawString($icons[$i][$j],$symbolFont,$symbolBrush,[System.Drawing.RectangleF]::new(123,242,114,114),$center)
  $small = [System.Drawing.Font]::new('Leelawadee UI',16,[System.Drawing.FontStyle]::Regular,[System.Drawing.GraphicsUnit]::Pixel)
  $titleFont = [System.Drawing.Font]::new('Leelawadee UI',29,[System.Drawing.FontStyle]::Bold,[System.Drawing.GraphicsUnit]::Pixel)
  $g.DrawString($code,$small,$ink,[System.Drawing.RectangleF]::new(35,30,290,27),$center)
  $g.DrawString($title,$titleFont,$white,[System.Drawing.RectangleF]::new(35,65,290,132),$center)
  $g.DrawString($subtitle,$small,$white,[System.Drawing.RectangleF]::new(34,408,292,36),$center)
  $g.DrawString($(if ($fallback) {'LIBRARY'} else {'DEMO EDITION'}),$small,$ink,[System.Drawing.RectangleF]::new(34,450,292,25),$center)
  $bitmap.Save((Join-Path $out "$key.png"),[System.Drawing.Imaging.ImageFormat]::Png)
  foreach ($obj in @($g,$bitmap,$wash,$pen,$ink,$white,$spine,$symbolFont,$symbolBrush,$center,$small,$titleFont)) { $obj.Dispose() }
}
for ($i=0; $i -lt $catalog.Count; $i++) {
  $main = $catalog[$i]
  for ($j=0; $j -lt $main.subcategories.Count; $j++) {
    $sub = $main.subcategories[$j]
    for ($k=0; $k -lt $sub.books.Count; $k++) {
      $book = $sub.books[$k]
      Draw-Cover $book.coverKey $book.title $sub.name $i $j $k $main.mainCode
    }
  }
}
Draw-Cover 'placeholder' 'หนังสือ' 'ยังไม่มีภาพปก' 0 0 0 'LIBRARY' $true
Write-Output "Generated $((Get-ChildItem $out -Filter '*.png').Count) cover assets"
