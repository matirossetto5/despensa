# Arma la carpeta "publicar" solo con los archivos de la app y la sube a Firebase Hosting (despensa-88af6.web.app).
# Uso: powershell -ExecutionPolicy Bypass -File publicar.ps1        (arma y publica)
#      powershell -ExecutionPolicy Bypass -File publicar.ps1 -SoloArmar
param([switch]$SoloArmar)
$src = $PSScriptRoot
$dst = Join-Path $src 'publicar'
if (Test-Path $dst) { Remove-Item -Recurse -Force $dst -Confirm:$false }
New-Item -ItemType Directory -Force (Join-Path $dst 'icons') | Out-Null
'index.html', 'styles.css', 'app.js', 'config.js', 'icons.js', 'firebase-data.js', 'demo.js', 'sw.js', 'manifest.webmanifest' |
  ForEach-Object { Copy-Item (Join-Path $src $_) $dst }
Copy-Item (Join-Path $src 'icons\*.png') (Join-Path $dst 'icons')
Write-Host "Listo: $dst"
if (-not $SoloArmar) {
  $env:PATH = "C:\Program Files\nodejs;$env:PATH"
  Push-Location $src
  try { & "C:\Program Files\nodejs\npx.cmd" -y firebase-tools@latest deploy --only "hosting,firestore:rules" --project despensa-88af6 }
  finally { Pop-Location }
}
