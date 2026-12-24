@echo off
setlocal
set "HERE=%~dp0"
where node >nul 2>nul
if errorlevel 1 goto :nonode
node "%HERE%helper.mjs" %*
endlocal
exit /b %errorlevel%

:nonode
set "ERRB64=%TEMP%dswritesync-helper-error.b64"
set "ERRBIN=%TEMP%dswritesync-helper-error.bin"
<nul set /p "=YgAAAHsiZXJyb3IiOiJOb2RlLmpzIG5vdCBmb3VuZCBpbiBQQVRILiBJbnN0YWxsIE5vZGUuanMsIHRoZW4gcmVzdGFydCBEU0ggYW5kIHJlbG9hZCB0aGUgZXh0ZW5zaW9uLiJ9">"%ERRB64%"
certutil -decode "%ERRB64%" "%ERRBIN%" >nul 2>nul
type "%ERRBIN%"
del "%ERRB64%" "%ERRBIN%" >nul 2>nul
endlocal
exit /b 1
