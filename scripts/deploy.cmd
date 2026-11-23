@echo off
setlocal enabledelayedexpansion

rem =====================================================================
rem  agent-platform deployment script
rem ---------------------------------------------------------------------
rem  Usage:
rem      deploy.cmd                     build backend+frontend and restart (dev / 8080)
rem      deploy.cmd prod                use the production profile
rem      deploy.cmd prod 9090           override the backend port
rem      deploy.cmd nobuild             skip building, only stop + start
rem      deploy.cmd nopause             do not pause at the end (for automation)
rem
rem  Steps: [1] check toolchain   [2] stop old backend   [3] build backend
rem         [4] build frontend    [5] start backend      [6] health check
rem         (dev only: also start the frontend dev server)
rem
rem  WARNING - ORDER MATTERS:
rem      "stop old backend" must run BEFORE "build backend". On Windows a
rem      running JVM locks the jar, and "mvn clean" then fails with
rem      "Failed to delete ... another process is using this file".
rem
rem  ENCODING: keep this file ASCII-only (see run.cmd for the reason).
rem =====================================================================

set "SCRIPT_DIR=%~dp0"
set "ROOT_DIR=%SCRIPT_DIR%.."
set "BACKEND_DIR=%ROOT_DIR%\agent-platform"
set "WEB_DIR=%ROOT_DIR%\agent-web"
set "RUNNER=%SCRIPT_DIR%run.cmd"

rem ---------------- toolchain (change here only when moving machines) ----------------
set "JAVA_EXE=F:\ProgramFiles\Java\jdk-21\bin\java.exe"
set "MVN_CMD=F:\maven\maven-3.9.16_agent\bin\mvn.cmd"
set "NPM_CMD=F:\ProgramFiles\nvm\nodejs\npm.cmd"

set "BACKEND_PORT=8080"
set "WEB_PORT=3000"
set "PROFILE=dev"
set "DO_BUILD=1"
set "DO_PAUSE=1"

:parse
if "%~1"=="" goto parsed
if /i "%~1"=="nobuild" (
    set "DO_BUILD=0"
    shift
    goto parse
)
if /i "%~1"=="nopause" (
    set "DO_PAUSE=0"
    shift
    goto parse
)
if /i "%~1"=="dev" (
    set "PROFILE=dev"
    shift
    goto parse
)
if /i "%~1"=="prod" (
    set "PROFILE=prod"
    shift
    goto parse
)
call :is_port "%~1"
if "!IS_PORT!"=="1" (
    set "BACKEND_PORT=%~1"
    shift
    goto parse
)
echo [ERROR] Unknown argument: %~1
echo Usage: deploy.cmd [dev^|prod] [port] [nobuild] [nopause]
exit /b 1
:parsed

echo =====================================================================
echo  agent-platform deployment
echo ---------------------------------------------------------------------
echo  repo root    : %ROOT_DIR%
echo  spring profile: %PROFILE%
echo  backend port : %BACKEND_PORT%
echo  frontend port: %WEB_PORT%
echo  build        : %DO_BUILD%
echo =====================================================================
echo.

rem ---------- 1. check toolchain ----------
echo [1/6] Check toolchain
if "%DO_BUILD%"=="1" (
    call :require "%MVN_CMD%" "Maven"
    if errorlevel 1 goto fail
    call :require "%NPM_CMD%" "npm"
    if errorlevel 1 goto fail
)
call :require "%JAVA_EXE%" "JDK21 java"
if errorlevel 1 goto fail
call :require "%RUNNER%" "run.cmd"
if errorlevel 1 goto fail
echo   OK
echo.

rem ---------- 2. stop old backend ----------
echo [2/6] Stop old backend
call :stop_port %BACKEND_PORT% java
call :sleep 2
echo.

rem ---------- 3. build backend ----------
if "%DO_BUILD%"=="1" (
    echo [3/6] Build backend: mvn clean package -DskipTests
    call "%MVN_CMD%" -B -f "%BACKEND_DIR%\pom.xml" clean package -DskipTests
    if errorlevel 1 (
        echo   [FAIL] backend build failed
        goto fail
    )
    echo   OK
) else (
    echo [3/6] Skip backend build (nobuild)
)
echo.

rem ---------- 4. build frontend ----------
if "%DO_BUILD%"=="1" (
    echo [4/6] Build frontend: vue-tsc type check + vite build
    if not exist "%WEB_DIR%\node_modules" (
        echo   node_modules missing, installing dependencies ...
        pushd "%WEB_DIR%"
        if exist "package-lock.json" (
            call "%NPM_CMD%" ci
        ) else (
            call "%NPM_CMD%" install
        )
        set "NPM_RC=!ERRORLEVEL!"
        popd
        if not "!NPM_RC!"=="0" (
            echo   [FAIL] dependency install failed ^(exit !NPM_RC!^)
            goto fail
        )
    )
    pushd "%WEB_DIR%"
    call "%NPM_CMD%" run build
    set "WEB_RC=!ERRORLEVEL!"
    popd
    if not "!WEB_RC!"=="0" (
        echo   [FAIL] frontend build failed ^(exit !WEB_RC!^)
        goto fail
    )
    echo   OK, output: %WEB_DIR%\dist
) else (
    echo [4/6] Skip frontend build (nobuild)
)
echo.

rem ---------- 5. start backend ----------
rem  /MIN opens a separate minimized window, so the backend keeps running
rem  after this script exits (closing the caller's console will not kill it).
echo [5/6] Start backend (background)
del /q "%BACKEND_DIR%\backend.out.log" "%BACKEND_DIR%\backend.err.log" >nul 2>&1
start "agent-platform" /MIN /D "%BACKEND_DIR%" "%RUNNER%" backend %PROFILE% %BACKEND_PORT% "backend.out.log" "backend.err.log"
echo   submitted, log: %BACKEND_DIR%\backend.out.log
echo.

rem ---------- 6. health check ----------
echo [6/6] Wait for health check (up to 150s)
call :wait_health "http://localhost:%BACKEND_PORT%/actuator/health" 75
if errorlevel 1 (
    echo   [FAIL] backend did not become ready in time
    call :tail "%BACKEND_DIR%\backend.out.log" 30
    goto fail
)
echo   [OK] backend ready: http://localhost:%BACKEND_PORT%
echo.

rem ---------- frontend dev server (dev profile only) ----------
if /i "%PROFILE%"=="dev" (
    echo [extra] Start frontend dev server (port %WEB_PORT%)
    call :stop_port %WEB_PORT% node
    del /q "%WEB_DIR%\vite.out.log" "%WEB_DIR%\vite.err.log" >nul 2>&1
    start "agent-web" /MIN /D "%WEB_DIR%" "%RUNNER%" frontend %PROFILE% %WEB_PORT% "vite.out.log" "vite.err.log"
    call :wait_port %WEB_PORT% 45
    if errorlevel 1 (
        echo   [FAIL] frontend is not listening on port %WEB_PORT%
        call :tail "%WEB_DIR%\vite.out.log" 25
        goto fail
    )
    echo   [OK] frontend ready: http://localhost:%WEB_PORT%
) else (
    echo [note] prod profile does not start the frontend dev server
    echo        static output: %WEB_DIR%\dist
    echo        serve it with Nginx / gateway ^(production forwards /api via the gateway^)
)
echo.
echo =====================================================================
echo  Deployment finished
echo =====================================================================
echo  backend   http://localhost:%BACKEND_PORT%
echo  health    http://localhost:%BACKEND_PORT%/actuator/health
echo  log       %BACKEND_DIR%\backend.out.log
if /i "%PROFILE%"=="dev" (
    echo  frontend  http://localhost:%WEB_PORT%   ^(use the LAN IP instead of localhost for remote access^)
    echo  log       %WEB_DIR%\vite.out.log
) else (
    echo  frontend static output: %WEB_DIR%\dist
)
echo  stop      %SCRIPT_DIR%stop.cmd
echo.
if "%DO_PAUSE%"=="1" pause
endlocal
exit /b 0

rem =====================================================================
:fail
echo.
echo =====================================================================
echo  DEPLOYMENT FAILED - see the errors above and the log tail
echo =====================================================================
echo.
if "%DO_PAUSE%"=="1" pause
endlocal
exit /b 1

rem =====================================================================
rem  subroutines
rem =====================================================================

:require
if not exist "%~1" (
    echo   [FAIL] %~2 not found: %~1
    exit /b 1
)
exit /b 0

:is_port
set "IS_PORT=0"
echo %~1| findstr /r /c:"^[0-9][0-9]*$" >nul
if not errorlevel 1 set "IS_PORT=1"
exit /b 0

:sleep
set /a SL_N=%~1+1
ping -n %SL_N% 127.0.0.1 >nul 2>&1
exit /b 0

rem  Kill the process that owns the port, but only if its image name matches.
rem  %1 = port   %2 = expected image name (without .exe)
:stop_port
set "SP_PORT=%~1"
set "SP_ALLOW=%~2.exe"
set "SP_FOUND=0"
for /f "tokens=5" %%P in ('netstat -ano ^| findstr /c:"LISTENING" ^| findstr /r /c:":%SP_PORT% "') do (
    set "SP_FOUND=1"
    call :kill_if_match %%P
)
if "!SP_FOUND!"=="0" echo   port %SP_PORT% is not in use
exit /b 0

:kill_if_match
set "KPID=%~1"
set "KIMG="
for /f "tokens=1" %%N in ('tasklist /FI "PID eq %KPID%" /NH /FO TABLE 2^>nul') do set "KIMG=%%N"
if /i "!KIMG!"=="%SP_ALLOW%" (
    taskkill /PID %KPID% /F >nul 2>&1
    echo   killed %SP_ALLOW% PID=%KPID% (port %SP_PORT%)
) else (
    echo   [SKIP] port %SP_PORT% is held by another process: PID=%KPID% image=!KIMG!
    echo          To kill it manually: taskkill /PID %KPID% /F
)
exit /b 0

rem  %1 = port   %2 = max attempts (about 2s each)
:wait_port
set /a WP_N=0
:wait_port_loop
set /a WP_N+=1
for /f "tokens=5" %%P in ('netstat -ano ^| findstr /c:"LISTENING" ^| findstr /r /c:":%~1 "') do exit /b 0
if !WP_N! geq %~2 exit /b 1
call :sleep 2
goto wait_port_loop

rem  %1 = health URL   %2 = max attempts (about 2s each)
rem  actuator/health returns 200 when UP and 503 when DOWN, so the status
rem  code alone is enough and no JSON parsing is needed.
:wait_health
set "WH_URL=%~1"
set /a WH_N=0
:wait_health_loop
set /a WH_N+=1
set "WH_CODE="
for /f %%C in ('curl -s -o nul -w "%%{http_code}" --max-time 5 "%WH_URL%" 2^>nul') do set "WH_CODE=%%C"
if "!WH_CODE!"=="200" exit /b 0
if !WH_N! geq %~2 exit /b 1
call :sleep 2
goto wait_health_loop

rem  Print the last N lines of a log file (pure cmd, avoids "more" paging).
rem  %1 = file   %2 = line count
:tail
set "TL_FILE=%~1"
set "TL_N=%~2"
if not exist "%TL_FILE%" (
    echo   ^(no log file: %TL_FILE%^)
    exit /b 0
)
for %%A in ("%TL_FILE%") do set "TL_SIZE=%%~zA"
if !TL_SIZE! gtr 3000000 (
    echo   ^(log too large: !TL_SIZE! bytes - open it directly: %TL_FILE%^)
    exit /b 0
)
set /a TL_IDX=0
for /f "usebackq delims=" %%L in ("%TL_FILE%") do (
    set /a TL_IDX+=1
    set "TL_!TL_IDX!=%%L"
)
if !TL_IDX!==0 (
    echo   ^(log is empty: %TL_FILE%^)
    exit /b 0
)
set /a TL_START=TL_IDX-TL_N+1
if !TL_START! lss 1 set /a TL_START=1
echo   ---- tail of %TL_FILE% ----
for /l %%I in (!TL_START!,1,!TL_IDX!) do (
    set "TL_LINE=!TL_%%I!"
    echo   !TL_LINE!
)
exit /b 0
