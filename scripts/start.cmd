@echo off
rem =====================================================================
rem  start.cmd - kept only for backward compatibility
rem ---------------------------------------------------------------------
rem  The real entry point is agent.cmd (start / stop / status / restart).
rem  This file forwards to "agent.cmd start ..." so that the argument
rem  mapping exists in exactly ONE place.
rem
rem  ENCODING: keep this file ASCII-only (cmd.exe reads .cmd as OEM/GBK).
rem =====================================================================

set "AGENT=%~dp0agent.cmd"
if not exist "%AGENT%" (
    echo [ERROR] agent.cmd not found: %AGENT%
    exit /b 1
)

if /i "%~1"=="help"   goto fwd_help
if /i "%~1"=="-h"     goto fwd_help
if /i "%~1"=="--help" goto fwd_help

call "%AGENT%" start %*
exit /b %ERRORLEVEL%

:fwd_help
call "%AGENT%" help
exit /b %ERRORLEVEL%
