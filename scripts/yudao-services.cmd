@echo off
rem ============================================================================
rem  yudao-services.cmd - kept only for backward compatibility
rem
rem  The real entry point is agent.cmd (start / stop / status / restart), which
rem  reads services.conf. This file used to carry its own copy of the port, jar
rem  and log tables - that copy is gone, so a port change touches ONE place only.
rem
rem    yudao-services.cmd start     -> agent.cmd start backend
rem    yudao-services.cmd stop      -> agent.cmd stop
rem    yudao-services.cmd restart   -> agent.cmd restart
rem    yudao-services.cmd status    -> agent.cmd status   (also the default)
rem
rem  Behaviour changes versus the old copy:
rem    - platform (38083) is started as well, because services.conf lists it as
rem      a backend service
rem    - logs are written by start.ps1 (ms-<name>.out.log instead of gw.out.log)
rem    - startup waits on the real port / health endpoint instead of sleeping 90s
rem
rem  ENCODING: keep this file ASCII-only (cmd.exe reads .cmd as OEM/GBK).
rem ============================================================================
setlocal
rem  capture %0 here: "shift" moves %0 as well, so %~nx0 would turn into an arg
set "SELF=%~nx0"

set "AGENT=%~dp0agent.cmd"
if not exist "%AGENT%" (
    echo [ERROR] agent.cmd not found: %AGENT%
    exit /b 1
)

set "ACTION=%~1"
if "%ACTION%"=="" set "ACTION=status"
shift

set "EXTRA="
:collect
if "%~1"=="" goto dispatch
set "EXTRA=%EXTRA% %~1"
shift
goto collect

:dispatch
if /i "%ACTION%"=="start"   ( call "%AGENT%" start backend %EXTRA%   & goto done )
if /i "%ACTION%"=="stop"    ( call "%AGENT%" stop %EXTRA%            & goto done )
if /i "%ACTION%"=="restart" ( call "%AGENT%" restart %EXTRA%         & goto done )
if /i "%ACTION%"=="status"  ( call "%AGENT%" status %EXTRA%          & goto done )

echo usage: %SELF% [start^|stop^|restart^|status] [-DryRun] [--dry-run]
endlocal
exit /b 1

:done
endlocal & exit /b %ERRORLEVEL%
