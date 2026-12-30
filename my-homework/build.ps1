#requires -Version 7.0
param([switch]$Standalone)
$ErrorActionPreference='Stop'
function Assert-Step { if ($LASTEXITCODE -ne 0) {throw "Build failed ($LASTEXITCODE)"} }
$base=Split-Path (Split-Path $PSScriptRoot)
$jdk=Get-ChildItem "$base/jdk" -Directory -ErrorAction SilentlyContinue | Select-Object -First 1
if ($jdk) {$env:JAVA_HOME=$jdk.FullName}
if (!$env:ANDROID_HOME) {$env:ANDROID_HOME="$env:LOCALAPPDATA\Android\Sdk"}
if (Test-Path "$base/node/node.exe") {$env:Path="$base/node;$env:Path"}
$gradle="$base/gradle/gradle-8.14.3/bin/gradle.bat"
if (!(Test-Path $gradle)) {$gradle=(Get-Command gradle.bat).Source}
$bt="$env:ANDROID_HOME/build-tools/36.0.0"
$work=New-Item -ItemType Directory -Path (Join-Path ([IO.Path]::GetTempPath()) ("moedz-"+[guid]::NewGuid().ToString('N').Substring(0,10)))
Push-Location $work.FullName
try {
 Copy-Item "$PSScriptRoot/apk/*" . -Recurse -Exclude android,www,node_modules
 $config=Get-Content capacitor.config.json -Raw | ConvertFrom-Json
 if ($Standalone) {
   $config.appId='ru.moedz.app.diagnostic'
   $config | ConvertTo-Json -Depth 10 | Set-Content capacitor.config.json -Encoding utf8
 }
 Copy-Item "$PSScriptRoot/docs" www -Recurse -Exclude sw.js
 if (Test-Path "$base/npm/package/bin/npm-cli.js") {node "$base/npm/package/bin/npm-cli.js" ci --ignore-scripts --no-audit --no-fund}
 else {npm.cmd ci --ignore-scripts --no-audit --no-fund}
 Assert-Step
 node node_modules/@capacitor/cli/bin/capacitor add android
 Assert-Step
 Copy-Item res/* android/app/src/main/res/ -Recurse -Force
 $manifest='android/app/src/main/AndroidManifest.xml'
 $m=(Get-Content $manifest -Raw).Replace('</manifest>','<uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" /><uses-permission android:name="android.permission.USE_EXACT_ALARM" /></manifest>')
 $m=$m.Replace('</activity>',(Get-Content native/filters.xml -Raw)+'</activity>')
 Set-Content $manifest $m -NoNewline
 $src='android/app/src/main/java/'+$config.appId.Replace('.','/')
 if (!(Test-Path "$src/MainActivity.java")) {throw 'Unexpected Android template'}
 foreach ($java in Get-ChildItem native/*.java) {
   $body=(Get-Content $java.FullName -Raw).Replace('package com.getcapacitor.myapp;', "package $($config.appId);")
   Set-Content "$src/$($java.Name)" $body -NoNewline
 }
 $file='android/app/build.gradle'
 $version=(Get-Content package.json -Raw | ConvertFrom-Json).version
 $code=20005
 $g=(Get-Content $file -Raw) -replace 'versionCode 1\b',"versionCode $code" -replace 'versionName "1\.0"',('versionName "'+$version+'"')
 $g += "`ndependencies { implementation 'org.chromium.net:cronet-bundled:500.1.0' }`n"
 Set-Content $file $g -NoNewline
 & $gradle -p android --max-workers=3 :app:assembleDebug
 Assert-Step
 $apk='android/app/build/outputs/apk/debug/app-debug.apk'
 & "$bt/apksigner.bat" verify --print-certs $apk
 Assert-Step
 $info=(& "$bt/aapt.exe" dump badging $apk)[0]
 Assert-Step
 if (!$info.Contains("name='$($config.appId)' versionCode='$code' versionName='$version'")) {throw "Unexpected package: $info"}
 $out=New-Item -ItemType Directory -Force "$PSScriptRoot/out"
 $filename=if ($Standalone) {"Моё ДЗ $version.apk"} else {"moe-dz-$version-test.apk"}
 Copy-Item $apk "$out/$filename" -Force
 Write-Output $info
} finally {
 Pop-Location
 if ($work.Parent.FullName -eq [IO.Path]::GetTempPath().TrimEnd('\') -and $work.Name -match '^moedz-[0-9a-f]{10}$') {Remove-Item -LiteralPath $work.FullName -Force -Recurse}
}
