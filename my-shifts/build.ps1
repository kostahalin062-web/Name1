$ErrorActionPreference='Stop'
$PSNativeCommandUseErrorActionPreference=$true
Set-Location $PSScriptRoot
$root="$env:LOCALAPPDATA/Android/Sdk"
$bt="$root/build-tools/36.0.0"
$jar="$root/platforms/android-34/android.jar"
$keys="$HOME/.android/MoiSmeny"
New-Item -ItemType Directory -Force $keys,build/classes,out | Out-Null
if(!(Test-Path "$keys/release.p12")){
  $pw=[Convert]::ToBase64String([Security.Cryptography.RandomNumberGenerator]::GetBytes(32)) | ConvertTo-SecureString -AsPlainText -Force
  $pw | ConvertFrom-SecureString | Set-Content "$keys/pass.dpapi"
  $env:SMENY_PASS=ConvertFrom-SecureString $pw -AsPlainText
  keytool -genkeypair -storetype PKCS12 -keystore "$keys/release.p12" -storepass:env SMENY_PASS -alias smeny -keyalg RSA -keysize 3072 -validity 12000 -dname "CN=MoiSmeny"
}
try{
$env:SMENY_PASS=Get-Content "$keys/pass.dpapi" | ConvertTo-SecureString | ConvertFrom-SecureString -AsPlainText
javac -encoding UTF-8 --release 11 -classpath $jar -d build/classes MainActivity.java
jar cf build/code.jar -C build/classes .
& "$bt/d8.bat" --min-api 26 --lib $jar --output build build/code.jar
& "$bt/aapt2.exe" compile --dir res -o build/res.zip
& "$bt/aapt2.exe" link -I $jar --manifest AndroidManifest.xml -A www -o build/base.apk build/res.zip
jar uf build/base.apk -C build classes.dex
& "$bt/zipalign.exe" -f 4 build/base.apk build/aligned.apk
& "$bt/apksigner.bat" sign --ks "$keys/release.p12" --ks-pass env:SMENY_PASS --out build/MoiSmeny.apk build/aligned.apk
& "$bt/apksigner.bat" verify --verbose build/MoiSmeny.apk
& "$bt/aapt.exe" dump badging build/MoiSmeny.apk | Select-String '^package:|^application-label:'
Copy-Item build/MoiSmeny.apk 'out/Мои смены 2.0.0.apk'
}finally{Remove-Item Env:SMENY_PASS}
