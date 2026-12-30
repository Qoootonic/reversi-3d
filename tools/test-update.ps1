# 自動更新の通し確認（GitHub Actions の Windows 用）。
# 古い番号のアプリを作ってインストールし、release/ を配る手元のサーバーから更新させて、閉じたあとに番号が変わるかを見る
$ErrorActionPreference = 'Stop'
$want = (Get-Content package.json -Raw | ConvertFrom-Json).version
$port = 8765

npx electron-builder --win nsis --publish never -c.extraMetadata.version=0.0.1 -c.directories.output=release-old `
  -c.publish.provider=generic "-c.publish.url=http://127.0.0.1:$port"
if ($LASTEXITCODE) { throw 'ビルドに失敗' }

$server = Start-Process python -ArgumentList '-m', 'http.server', $port, '--bind', '127.0.0.1', '--directory', 'release' -PassThru -WindowStyle Hidden
try {
  Start-Process ./release-old/Reversi3D-Setup.exe -ArgumentList '/S' -Wait
  $exe = Get-ChildItem "$env:LOCALAPPDATA\Programs" -Recurse -Filter Reversi3D.exe | Select-Object -First 1 -ExpandProperty FullName
  if (-not $exe) { throw 'インストールされていない' }
  $version = { (Get-Item $exe -ErrorAction SilentlyContinue).VersionInfo.ProductVersion }
  Write-Host "インストール直後: $(& $version)  $exe"
  if ((& $version) -notlike '0.0.1*') { throw '古い版が入っていない' }

  $app = Start-Process $exe -ArgumentList '--update-test', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist' -PassThru -RedirectStandardOutput update.log -RedirectStandardError update-err.log
  if (-not $app.WaitForExit(180000)) { Get-Content update.log; $app.Kill(); throw '更新のダウンロードが終わらない' }
  Get-Content update.log

  for ($i = 0; $i -lt 60 -and (& $version) -notlike "$want*"; $i++) { Start-Sleep 2 }
  Write-Host "閉じたあと: $(& $version)"
  if ((& $version) -notlike "$want*") { throw "v$want に入れ替わらない" }
  Start-Sleep 5

  $check = Start-Process $exe -ArgumentList '--smoke-test', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist' -PassThru -Wait -RedirectStandardOutput after.log
  Get-Content after.log
  if ($check.ExitCode) { throw '更新後のアプリが動かない' }
} finally {
  Stop-Process $server -ErrorAction SilentlyContinue
}
