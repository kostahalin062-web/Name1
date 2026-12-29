@echo off
setlocal
set "PS=pwsh.exe"
if exist "%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\native\powershell\pwsh.exe" set "PS=%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\native\powershell\pwsh.exe"
set "APP=%~1"
if not defined APP (
 echo 1. My homework
 echo 2. College alarm
 echo 3. Do otpuska
 echo 4. Kit
 set /p "APP=Choose 1-4: "
)
if "%APP%"=="1" set "APP=my-homework"
if "%APP%"=="2" set "APP=college-alarm"
if "%APP%"=="3" set "APP=do-otpuska"
if "%APP%"=="4" set "APP=kit-tamagotchi"
"%PS%" -NoProfile -File "%~dp0build.ps1" "%APP%"
set "RESULT=%ERRORLEVEL%"
if "%~1"=="" pause
exit /b %RESULT%
