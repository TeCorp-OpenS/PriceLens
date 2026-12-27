param(
  [Parameter(Mandatory = $true)][string]$Path
)

# OCR local usando o Windows.Media.Ocr (WinRT) - sem internet, sem dependencias externas.
# Uso: powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts\win-ocr.ps1 -Path print.png
# Saida: JSON no stdout: { width, height, language, lines: [{ text, x, y, w, h }] }

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

Add-Type -AssemblyName System.Runtime.WindowsRuntime
[void][Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
[void][Windows.Graphics.Imaging.BitmapDecoder, Windows.Foundation, ContentType = WindowsRuntime]
[void][Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]
[void][Windows.Globalization.Language, Windows.Foundation, ContentType = WindowsRuntime]

$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
  })[0]

function Await($WinRtTask, $ResultType) {
  $asTask = $asTaskGeneric.MakeGenericMethod($ResultType)
  $netTask = $asTask.Invoke($null, @($WinRtTask))
  $netTask.Wait(-1) | Out-Null
  $netTask.Result
}

try {
  $full = [System.IO.Path]::GetFullPath($Path)
  if (-not [System.IO.File]::Exists($full)) { throw "Arquivo nao encontrado: $full" }

  $file = Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync($full)) ([Windows.Storage.StorageFile])
  $stream = Await ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
  try {
    $decoder = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
    $width = $decoder.PixelWidth
    $height = $decoder.PixelHeight
    $bitmap = Await ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
  } finally {
    $stream.Dispose()
  }

  # Prefere ingles (os nomes dos itens do jogo sao em ingles); senao usa o idioma do usuario ou o primeiro disponivel.
  $langs = [Windows.Media.Ocr.OcrEngine]::AvailableRecognizerLanguages
  $engine = $null
  foreach ($tag in @('en-US', 'en-GB', 'en')) {
    $lang = $langs | Where-Object { $_.LanguageTag -eq $tag } | Select-Object -First 1
    if ($lang) {
      $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($lang)
      if ($engine) { break }
    }
  }
  if (-not $engine) { $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages() }
  if (-not $engine -and $langs.Count -gt 0) { $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($langs[0]) }
  if (-not $engine) {
    throw 'Nenhum pacote de OCR instalado no Windows. Instale um idioma com OCR em Configuracoes > Hora e idioma > Idioma.'
  }

  $result = Await ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
  $lines = @()
  foreach ($line in $result.Lines) {
    $words = $line.Words
    if (-not $words -or $words.Count -eq 0) { continue }
    $minX = ($words | ForEach-Object { $_.BoundingRect.X } | Measure-Object -Minimum).Minimum
    $minY = ($words | ForEach-Object { $_.BoundingRect.Y } | Measure-Object -Minimum).Minimum
    $maxX = ($words | ForEach-Object { $_.BoundingRect.X + $_.BoundingRect.Width } | Measure-Object -Maximum).Maximum
    $maxY = ($words | ForEach-Object { $_.BoundingRect.Y + $_.BoundingRect.Height } | Measure-Object -Maximum).Maximum
    $lines += [pscustomobject]@{
      text = [string]$line.Text
      x = [int][math]::Round($minX)
      y = [int][math]::Round($minY)
      w = [int][math]::Round($maxX - $minX)
      h = [int][math]::Round($maxY - $minY)
    }
  }

  $out = [pscustomobject]@{
    width = [int]$width
    height = [int]$height
    language = [string]$engine.RecognizerLanguage.LanguageTag
    lines = $lines
  }
  $out | ConvertTo-Json -Depth 5 -Compress
} catch {
  [Console]::Error.WriteLine($_.Exception.Message)
  exit 1
}
