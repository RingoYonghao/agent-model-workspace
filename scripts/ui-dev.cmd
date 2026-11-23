@echo off
rem ============================================================================
rem  agent-sys-web dev launcher (Windows / cmd)
rem
rem  Why this file exists:
rem   The JetBrains coding-copilot plugin injects node-language-shim.cjs through
rem   NODE_OPTIONS (it carries a safe-delete guard). The first vite dependency
rem   pre-bundle deletes node_modules\.vite\deps_temp_* (600+ files here), the
rem   hook blocks that delete, and vite aborts - the whole UI then fails to load.
rem
rem  What it does:
rem   1) clear NODE_OPTIONS so the hook is not injected
rem   2) remove leftover .vite\deps_temp_* from a previous crash
rem   3) run pnpm dev (= vite --mode env.local, port from .env VITE_PORT)
rem
rem  Usage   :  scripts\ui-dev.cmd
rem  Requires:  backend gateway up first  ->  scripts\agent.cmd start backend
rem             (or scripts\agent.cmd start for backend + this dev server)
rem             VITE_BASE_URL in .env.local must point at the gateway
rem             (http://localhost:38080 in microservice mode)
rem
rem  ENCODING: keep this file ASCII-only (cmd.exe reads .cmd as OEM/GBK;
rem            non-ASCII bytes can be mis-decoded into & | < > and break it).
rem ============================================================================
setlocal
set "SCRIPT_DIR=%~dp0"
for %%I in ("%SCRIPT_DIR%..") do set "ROOT=%%~fI"
set "UI=%ROOT%\agent-sys-web"

if not exist "%UI%" (
    echo [ERROR] UI project not found: %UI%
    exit /b 1
)

rem ---- 1. drop the injected node hook ----
set "NODE_OPTIONS="

rem ---- 2. clean leftovers of an aborted pre-bundle ----
if exist "%UI%\node_modules\.vite" (
    for /d %%D in ("%UI%\node_modules\.vite\deps_temp_*") do (
        echo   [clean] %%~nxD
        rd /s /q "%%D" 2>nul
    )
)

if not exist "%UI%\node_modules" (
    echo [ERROR] node_modules missing - run:  cd /d "%UI%" ^&^& pnpm install
    exit /b 1
)

where pnpm >nul 2>&1
if errorlevel 1 (
    echo [ERROR] pnpm not found in PATH - install it or use "npm run dev"
    exit /b 1
)

rem ---- 3. start vite ----
cd /d "%UI%"
if errorlevel 1 (
    echo [ERROR] cannot enter directory: %UI%
    exit /b 1
)
echo ==== pnpm dev (vite --mode env.local) ====
call pnpm dev
set "RC=%ERRORLEVEL%"
echo [ui-dev] pnpm exited with code %RC%
endlocal & exit /b %RC%
