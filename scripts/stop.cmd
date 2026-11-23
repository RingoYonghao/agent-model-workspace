@echo off
setlocal enabledelayedexpansion

rem =====================================================================
rem  stop.cmd - stop backend / frontend / middleware services
rem ---------------------------------------------------------------------
rem  The port list is read from services.conf (same folder), which is also
rem  used by status.cmd - one single source of truth. To make a new port
rem  stoppable, append a line there; this script needs no change.
rem
rem  Usage:
rem    stop.cmd                    stop ALL backend services
rem    stop.cmd all                stop backend + frontend
rem    stop.cmd everything         stop backend + frontend + middleware
rem    stop.cmd backend            same as "stop.cmd"
rem    stop.cmd middleware         stop middleware (db / redis / minio / nacos)
rem    stop.cmd frontend           stop the vite dev server
rem    stop.cmd <name|port> [...]  stop the given entries, e.g.
rem                                  stop.cmd system
rem                                  stop.cmd system 38085
rem                                  stop.cmd gateway member
rem    stop.cmd list               show the configured entries
rem    stop.cmd --dry-run [...]    show what would be stopped, kill nothing
rem
rem  Safety: an entry is only killed when the process image matches the
rem  "image" column of services.conf (java / node / postgres ...). If the
rem  port is held by something else it is reported and NOT killed.
rem
rem  Exit code: 0 = nothing left to stop
rem             1 = at least one entry was refused or unknown
rem
rem  ENCODING: keep this file ASCII-only (cmd.exe reads .cmd as OEM/GBK).
rem =====================================================================

set "SCRIPT_DIR=%~dp0"
set "CONF=%SCRIPT_DIR%services.conf"
set "ALLMODE=0"
set "EVERYTHING=0"
set "DRYRUN=0"
set "LISTONLY=0"
set "FILTERS="

rem ---------------------------- parse arguments ----------------------------
:parse
if "%~1"=="" goto run
if /i "%~1"=="--dry-run"  ( set "DRYRUN=1" & shift & goto parse )
if /i "%~1"=="-d"         ( set "DRYRUN=1" & shift & goto parse )
if /i "%~1"=="all"        ( set "ALLMODE=1" & shift & goto parse )
if /i "%~1"=="everything" ( set "EVERYTHING=1" & shift & goto parse )
if /i "%~1"=="list"       ( set "LISTONLY=1" & shift & goto parse )
if /i "%~1"=="help"       ( call :usage & exit /b 0 )
if /i "%~1"=="-h"         ( call :usage & exit /b 0 )
if /i "%~1"=="--help"     ( call :usage & exit /b 0 )
if /i "%~1"=="?"          ( call :usage & exit /b 0 )
set "FILTERS=%FILTERS% %~1"
shift
goto parse

rem ------------------------------- main -----------------------------------
:run
if not exist "%CONF%" (
    echo [ERROR] config not found: %CONF%
    echo         one line per service:  name^|type^|port^|health_path^|image^|optional
    exit /b 1
)

if "%LISTONLY%"=="1" goto list_config

echo =====================================================================
echo  agent-model stop
echo  config : %CONF%
if "%DRYRUN%"=="1" echo  mode   : DRY-RUN ^(nothing will be killed^)
echo =====================================================================

set /a STOPPED=0
set /a SKIPPED=0
set /a BLOCKED=0
set /a MATCHED=0

if "%EVERYTHING%"=="1" (
    call :sweep " frontend "
    call :sweep " backend "
    call :sweep " middleware "
    goto summary
)
if "%ALLMODE%"=="1" (
    call :sweep " frontend "
    call :sweep " backend "
    goto summary
)
if "%FILTERS%"=="" (
    call :sweep " backend "
) else (
    call :sweep "%FILTERS%"
)
if !MATCHED! EQU 0 (
    echo.
    echo   [ERROR] no entry matched: %FILTERS%
    echo           known entries:  stop.cmd list
    call :usage
    endlocal & exit /b 1
)

:summary
echo.
echo   killed !STOPPED!   skipped ^(not running^) !SKIPPED!   refused !BLOCKED!
echo.
if !BLOCKED! GTR 0 ( endlocal & exit /b 1 )
endlocal & exit /b 0

rem ------------------------- sweep the config file --------------------------
rem  %1 = filter tokens (leading/trailing spaces), empty = no filter
:sweep
set "FILTERS=%~1"
for /f "usebackq tokens=1,2,3,4,5,6 delims=|" %%A in ("%CONF%") do (
    set "L1=%%A"
    if not "!L1!"=="" if not "!L1:~0,1!"=="#" (
        call :handle "%%A" "%%B" "%%C" "%%E"
    )
)
exit /b 0

rem --------------------------- one config row ------------------------------
rem  %1 name  %2 type  %3 port  %4 image
:handle
set "NM=%~1"
set "TP=%~2"
set "PT=%~3"
set "IM=%~4"
if "%IM%"=="-" set "IM="

rem ---- should this entry be stopped? ----
set "KEEP=0"
if "!FILTERS!"=="" (
    set "KEEP=1"
) else (
    for %%F in (!FILTERS!) do (
        if /i "%%F"=="%NM%" set "KEEP=1"
        if /i "%%F"=="%TP%" set "KEEP=1"
        if /i "%%F"=="%PT%" set "KEEP=1"
    )
)
if "!KEEP!"=="0" exit /b 0
set /a MATCHED+=1

rem ---- is it running? ----
set "PID="
for /f "tokens=5" %%P in ('netstat -ano ^| findstr /c:"LISTENING" ^| findstr /r /c:":%PT% "') do (
    if not defined PID set "PID=%%P"
)
if not defined PID (
    echo   [skip] %NM% :%PT%  not running
    set /a SKIPPED+=1
    exit /b 0
)

rem ---- image guard ----
rem  IMAGE column read as CSV, not TABLE: the table layout is localized (a
rem  missing PID prints a warning sentence) and column widths truncate long
rem  names, so token 1 of TABLE output is sometimes the warning text -- that
rem  is how a healthy java.exe used to be reported as "REFUSED".
rem      CSV:  "java.exe","88760","Console","1","663,920 K"
set "KIMG="
if not "%IM%"=="" (
    for /f "tokens=1 delims=," %%N in ('tasklist /FI "PID eq !PID!" /NH /FO CSV 2^>nul') do (
        if not defined KIMG set "KIMG=%%~N"
    )
    if not defined KIMG (
        echo   [skip] %NM% :%PT%  pid !PID! already exited
        set /a SKIPPED+=1
        exit /b 0
    )
    if /i not "!KIMG!"=="%IM%.exe" (
        rem  When tasklist cannot find the pid it prints a localized sentence
        rem  instead of a process name; anything without ".exe" means "gone".
        echo !KIMG! | findstr /i /c:".exe" >nul
        if errorlevel 1 (
            echo   [skip] %NM% :%PT%  pid !PID! already exited
            set /a SKIPPED+=1
            exit /b 0
        )
        echo   [REFUSED] %NM% :%PT%  held by !KIMG! ^(expected %IM%.exe^)
        echo             manual: taskkill /PID !PID! /F
        set /a BLOCKED+=1
        exit /b 0
    )
)

if "%DRYRUN%"=="1" (
    echo   [dry-run] %NM% :%PT%  would kill !KIMG! PID=!PID!
    exit /b 0
)

rem ---- kill + verify ----
taskkill /PID !PID! /F /T >nul 2>&1
call :sleep 1
set "LEFT="
for /f "tokens=5" %%P in ('netstat -ano ^| findstr /c:"LISTENING" ^| findstr /r /c:":%PT% "') do set "LEFT=%%P"
if defined LEFT (
    echo   [WARN] %NM% :%PT%  still listening ^(PID=!LEFT!^)
    set /a BLOCKED+=1
) else (
    echo   [ok]   %NM% :%PT%  killed !KIMG! PID=!PID!
    set /a STOPPED+=1
)
exit /b 0

rem ------------------------------ list mode --------------------------------
:list_config
echo =====================================================================
echo  configured entries
echo  config : %CONF%
echo =====================================================================
echo   TYPE         NAME            PORT    IMAGE          OPT
echo   ------------ --------------- ------- -------------- -----
for /f "usebackq tokens=1,2,3,4,5,6 delims=|" %%A in ("%CONF%") do (
    set "L1=%%A"
    if not "!L1!"=="" if not "!L1:~0,1!"=="#" (
        set "T2=%%B           "
        set "N2=%%A               "
        set "I2=%%E          "
        set "O2=%%F"
        if "!O2!"=="opt" ( set "O2=opt" ) else ( set "O2=req" )
        echo   !T2:~0,12! !N2:~0,15! :%%C   !I2:~0,14! !O2!
    )
)
echo.
endlocal & exit /b 0

rem -------------------------------- usage ----------------------------------
:usage
echo.
echo Usage: stop.cmd [target ...] [--dry-run] [list]
echo.
echo   (no arg)         stop ALL backend services
echo   all              stop backend + frontend
echo   everything       stop backend + frontend + middleware
echo   backend          same as no arg
echo   middleware       stop middleware ^(postgres/redis/minio/nacos^)
echo   frontend         stop the vite dev server
echo   ^<name^> / ^<port^>  single entry, e.g. "stop.cmd system" / "stop.cmd 38081"
echo   list             show configured entries
echo   --dry-run        show what would be stopped, kill nothing
echo.
echo Configure the ports in: %CONF%
exit /b 0

:sleep
set /a SL_N=%~1+1
ping -n %SL_N% 127.0.0.1 >nul 2>&1
exit /b 0
