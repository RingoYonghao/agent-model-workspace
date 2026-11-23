@echo off
setlocal

rem =====================================================================
rem  Process launcher: backend / frontend
rem ---------------------------------------------------------------------
rem  Usage:
rem      run.cmd backend  [profile] [port] [stdout-log] [stderr-log]
rem      run.cmd frontend [profile] [port] [stdout-log] [stderr-log]
rem
rem  Without log arguments output goes to the console (foreground debug).
rem  deploy.cmd passes log files and uses "start /MIN" for background mode.
rem
rem  Why this is a separate file:
rem      Nested quotes in "start + cmd /c + redirection" break as soon as a
rem      path contains a space. With this wrapper deploy.cmd needs no
rem      nested quoting at all.
rem
rem  ENCODING - IMPORTANT:
rem      Keep this file ASCII-only. cmd.exe reads .bat files using the
rem      console code page; non-ASCII text can be mis-decoded and inject
rem      characters such as & | < > that break the script. ASCII bytes are
rem      identical in every code page, so this is safe everywhere.
rem =====================================================================

set "SCRIPT_DIR=%~dp0"
set "ROOT_DIR=%SCRIPT_DIR%.."
set "BACKEND_DIR=%ROOT_DIR%\agent-platform"
set "WEB_DIR=%ROOT_DIR%\agent-web"

rem ---------------- toolchain (change here only when moving machines) ----------------
set "JAVA_EXE=F:\ProgramFiles\Java\jdk-21\bin\java.exe"
set "NPM_CMD=F:\ProgramFiles\nvm\nodejs\npm.cmd"

rem ---------------- backend JVM options ----------------
rem  Empty is fine for dev/test (JDK 21 enables virtual threads by default).
rem  Suggested for production (see doc section 9.3):
rem  set "JVM_OPTS=-Xms2g -Xmx4g -XX:+UseG1GC -XX:MaxGCPauseMillis=200 -Xss256k -XX:+UseStringDeduplication"
set "JVM_OPTS="

set "TARGET=%~1"
set "PROFILE=%~2"
if "%PROFILE%"=="" set "PROFILE=dev"
set "PORT=%~3"
set "LOG_OUT=%~4"
set "LOG_ERR=%~5"
if not "%LOG_OUT%"=="" if "%LOG_ERR%"=="" set "LOG_ERR=%LOG_OUT%"

if /i "%TARGET%"=="backend"  goto run_backend
if /i "%TARGET%"=="frontend" goto run_frontend
echo [ERROR] Usage: run.cmd backend^|frontend [profile] [port] [stdout-log] [stderr-log]
exit /b 1

rem ---------------------------------------------------------------------
:run_backend
if "%PORT%"=="" set "PORT=8080"
title agent-platform [%PROFILE%:%PORT%]
if not exist "%JAVA_EXE%" (
    echo [ERROR] java not found: %JAVA_EXE%
    exit /b 1
)
if not exist "%BACKEND_DIR%\agent-bootstrap\target\agent-platform.jar" (
    echo [ERROR] jar not found: %BACKEND_DIR%\agent-bootstrap\target\agent-platform.jar
    echo         Run scripts\deploy.cmd to build it first.
    exit /b 1
)
cd /d "%BACKEND_DIR%"
if errorlevel 1 (
    echo [ERROR] cannot enter directory: %BACKEND_DIR%
    exit /b 1
)
echo [run] backend profile=%PROFILE% port=%PORT%
echo [run] workdir %BACKEND_DIR%
if "%LOG_OUT%"=="" (
    "%JAVA_EXE%" %JVM_OPTS% -jar "agent-bootstrap\target\agent-platform.jar" --spring.profiles.active=%PROFILE% --server.port=%PORT%
) else (
    echo [run] log %LOG_OUT% / %LOG_ERR%
    "%JAVA_EXE%" %JVM_OPTS% -jar "agent-bootstrap\target\agent-platform.jar" --spring.profiles.active=%PROFILE% --server.port=%PORT% 1>>"%LOG_OUT%" 2>>"%LOG_ERR%"
)
set "RC=%ERRORLEVEL%"
echo [run] backend exited with code %RC%
exit /b %RC%

rem ---------------------------------------------------------------------
:run_frontend
if "%PORT%"=="" set "PORT=3000"
title agent-web [%PORT%]
if not exist "%NPM_CMD%" (
    echo [ERROR] npm not found: %NPM_CMD%
    exit /b 1
)
cd /d "%WEB_DIR%"
if errorlevel 1 (
    echo [ERROR] cannot enter directory: %WEB_DIR%
    exit /b 1
)
echo [run] frontend dev server port=%PORT%
echo [run] workdir %WEB_DIR%
if "%LOG_OUT%"=="" (
    call "%NPM_CMD%" run dev -- --port %PORT% --strictPort
) else (
    echo [run] log %LOG_OUT% / %LOG_ERR%
    call "%NPM_CMD%" run dev -- --port %PORT% --strictPort 1>>"%LOG_OUT%" 2>>"%LOG_ERR%"
)
set "RC=%ERRORLEVEL%"
echo [run] frontend exited with code %RC%
exit /b %RC%
