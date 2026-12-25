@echo off
setlocal
set "SCRIPT_DIR=%~dp0"

if defined BITBURNER_RUNTIME goto run_custom
where node >nul 2>nul
if not errorlevel 1 goto run_node
where bun >nul 2>nul
if not errorlevel 1 goto run_bun
echo [bitburner] ERROR: node or bun not found in PATH 1>&2
exit /b 1

:run_node
node "%SCRIPT_DIR%bitburner.mjs" %*
exit /b %ERRORLEVEL%

:run_bun
bun "%SCRIPT_DIR%bitburner.mjs" %*
exit /b %ERRORLEVEL%

:run_custom
"%BITBURNER_RUNTIME%" "%SCRIPT_DIR%bitburner.mjs" %*
exit /b %ERRORLEVEL%
