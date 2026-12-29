#requires -Version 7.0
param(
 [Parameter(Mandatory)][ValidateSet('my-homework','college-alarm','do-otpuska','kit-tamagotchi')][string]$App,
 [string]$PrivateDir=(Join-Path (Split-Path $PSScriptRoot) 'private'),
 [switch]$Signed
)
$ErrorActionPreference='Stop'
$versions=@{'my-homework'=13;'college-alarm'=15;'do-otpuska'=7;'kit-tamagotchi'=6}
$ids=@{'my-homework'='ru.moedz.app';'college-alarm'='ru.para.budilnik';'do-otpuska'='app.dootpuska.countdown';'kit-tamagotchi'='ru.kit.tamagotchi'}
$certs=@{
 'my-homework'='ba4161d7f5c53743e1f8793189f1de4096655d5089262922f6de7422457fe427'
 'college-alarm'='6244c72aa9966a0feb219c6114a781bd40dd2c2617846d76d8007c1244cb750c'
 'do-otpuska'='0a02b94d7e99ec6dfdd471a72c0d72f707d8ba79add5c80c073545bc6ba3423d'
 'kit-tamagotchi'='9abf8d6a8dae704afabe79ce48b2006fd9a003bc3b29dd54530dc5a0cf08accb'
}
function Assert-BuildStep { if ($LASTEXITCODE -ne 0) {throw "Build step failed ($LASTEXITCODE)"} }
$base=Split-Path $PSScriptRoot
$jdk=Get-ChildItem "$base/jdk" -Directory -ErrorAction SilentlyContinue | Select-Object -First 1
if ($jdk) {$env:JAVA_HOME=$jdk.FullName}
if (!$env:ANDROID_HOME) {$env:ANDROID_HOME="$env:LOCALAPPDATA\Android\Sdk"}
$bt="$env:ANDROID_HOME/build-tools/36.0.0"
$gradle="$base/gradle/gradle-8.14.3/bin/gradle.bat"
if (!(Test-Path $gradle)) {$gradle=(Get-Command gradle.bat).Source}
$code=$versions[$App]
$PrivateDir=[IO.Path]::GetFullPath($PrivateDir)
$work=New-Item -ItemType Directory -Path (Join-Path ([IO.Path]::GetTempPath()) ("name1-"+[guid]::NewGuid().ToString('N').Substring(0,10)))
Push-Location $work.FullName
try {
 Copy-Item "$PSScriptRoot/$App/*" . -Recurse -Force -Exclude node_modules,.gradle,build,local.properties
 if ((Test-Path docs) -and (Test-Path "$PrivateDir/$App.ics")) {Copy-Item "$PrivateDir/$App.ics" docs/schedule.ics -Force}
 if ($App -eq 'do-otpuska' -and (Test-Path "$PrivateDir/$App.json")) {
   $html=Get-Content www/index.html -Raw
   foreach ($pair in (Get-Content "$PrivateDir/$App.json" -Raw | ConvertFrom-Json -NoEnumerate)) {
     if (!$html.Contains($pair[0])) {throw 'Check local countdown settings'}
     $html=$html.Replace($pair[0],$pair[1])
   }
   Set-Content www/index.html $html -NoNewline
 }
 if ($App -eq 'my-homework') {Set-Location apk}
 if (Test-Path package-lock.json) {
   if (Test-Path "$base/node/node.exe") {$env:Path="$base/node;$env:Path"}
   if (Test-Path "$base/npm/package/bin/npm-cli.js") {node "$base/npm/package/bin/npm-cli.js" ci --ignore-scripts --no-audit --no-fund}
   else {npm.cmd ci --ignore-scripts --no-audit --no-fund}
   Assert-BuildStep
   if ($App -eq 'my-homework') {
     Copy-Item ../docs www -Recurse -Exclude sw.js
     node node_modules/@capacitor/cli/bin/capacitor add android
     Assert-BuildStep
     Copy-Item res/* android/app/src/main/res/ -Recurse -Force
     $manifest='android/app/src/main/AndroidManifest.xml'
     $m=(Get-Content $manifest -Raw).Replace('</manifest>','    <uses-permission android:name="android.permission.USE_EXACT_ALARM" />'+"`n</manifest>")
     Set-Content $manifest $m -NoNewline
   } else {
     node node_modules/@capacitor/cli/bin/capacitor sync android
     Assert-BuildStep
   }
   $file='android/app/build.gradle'
   $g=(Get-Content $file -Raw) -replace 'versionCode 1\b',"versionCode $code" -replace 'versionName "1.0"',('versionName "1.0.'+$code+'"')
   Set-Content $file $g -NoNewline
 }
 $nativeRelease=$Signed -and ($App -in @("college-alarm","kit-tamagotchi"))
 $tasks=@('assembleDebug')
 if ($nativeRelease) {$tasks=@('assembleRelease')}
 if ($App -eq 'college-alarm') {$tasks+='testDebugUnitTest'}
 & $gradle -p android --max-workers=3 @tasks
 Assert-BuildStep
 $apk='android/app/build/outputs/apk/debug/app-debug.apk'
 if ($nativeRelease) {$apk='android/app/build/outputs/apk/release/app-release-unsigned.apk'}
 $kind='test'
 if ($Signed) {
   $key="$PrivateDir/$App.keystore"
   if (!(Test-Path $key)) {throw "Missing $key"}
   & "$bt/apksigner.bat" sign --ks $key --out signed.apk $apk
   Assert-BuildStep
   $apk='signed.apk'
   $kind='signed'
 }
 $sig=& "$bt/apksigner.bat" verify --print-certs $apk
 Assert-BuildStep
 if ($Signed -and !($sig -match ('certificate SHA-256 digest: '+$certs[$App]+'$'))) {throw 'Certificate does not match the published APK'}
 $info=(& "$bt/aapt.exe" dump badging $apk)[0]
 Assert-BuildStep
 if (!$info.Contains("name='$($ids[$App])' versionCode='$code' versionName='1.0.$code'")) {throw "Unexpected package: $info"}
 $out=New-Item -ItemType Directory -Force "$PSScriptRoot/out"
 Copy-Item $apk "$out/$App-$kind.apk" -Force
 Write-Output "$kind $info"
} finally {
 Pop-Location
 if ($work.Parent.FullName -eq [IO.Path]::GetTempPath().TrimEnd('\') -and $work.Name -match '^name1-[0-9a-f]{10}$') {Remove-Item -LiteralPath $work.FullName -Force -Recurse}
}
