@echo off
setlocal EnableExtensions

set "APP_DIR=%~dp0"
set "PAGE=%APP_DIR%index.html"
set "BROWSER="

if not exist "%PAGE%" (
  >&2 echo [launch] index.html was not found next to launch.cmd.
  exit /b 1
)

for %%P in (
  "%ProgramFiles%\Google\Chrome\Application\chrome.exe"
  "%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe"
  "%LocalAppData%\Google\Chrome\Application\chrome.exe"
  "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"
  "%ProgramFiles%\Microsoft\Edge\Application\msedge.exe"
  "%LocalAppData%\Microsoft\Edge\Application\msedge.exe"
) do (
  if not defined BROWSER if exist "%%~P" set "BROWSER=%%~P"
)

if not defined BROWSER call :from_registry "chrome.exe"
if not defined BROWSER call :from_registry "msedge.exe"

if not defined BROWSER (
  >&2 echo [launch] Chrome or Edge was not found. Install Chrome or Edge and run launch.cmd again.
  exit /b 1
)

set "PAGE_URL=file:///%PAGE:\=/%"
start "" "%BROWSER%" "%PAGE_URL%"
exit /b 0

:from_registry
for %%R in (HKLM HKCU) do (
  for /f "tokens=2,*" %%A in ('reg query "%%R\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\%~1" /ve 2^>nul ^| findstr /i "REG_SZ"') do (
    if not defined BROWSER if exist "%%~B" set "BROWSER=%%~B"
  )
)
goto :eof
