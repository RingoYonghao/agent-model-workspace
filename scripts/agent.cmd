@echo off
setlocal enabledelayedexpansion

rem =====================================================================
rem  agent.cmd - ONE entry point for start / stop / status / restart
rem ---------------------------------------------------------------------
rem  Everything is driven by services.conf (same folder): add a line there
rem  and start / stop / status all pick it up, no script change needed.
rem
rem  Division of labour (one implementation each, no copy-paste):
rem    start    -> start.ps1      (java / npm launch, port wait, health)
rem    stop     -> stop.cmd       (image-guarded kill)
rem    status   -> status.cmd     (port + HTTP health probing)
rem    this file-> argument mapping, menu, restart (stop then start)
rem
rem  Interactive:
rem      agent.cmd                      then pick 0-9
rem
rem  Command line:
rem      agent.cmd status                    every entry of services.conf
rem      agent.cmd status backend            only backend services
rem      agent.cmd status system 38081       only the given entries
rem      agent.cmd status --no-health        port check only (faster)
rem      agent.cmd status list               list configured entries
rem      agent.cmd list                      same as "status list"
rem
rem      agent.cmd start                     start ALL backend services
rem      agent.cmd start backend             same as above
rem      agent.cmd start all                 backend + frontend (dev)
rem      agent.cmd start system              one service
rem      agent.cmd start system,gateway      several (comma separated)
rem      agent.cmd start system gateway      several (space separated)
rem      agent.cmd start 38081               by port
rem
rem      agent.cmd start frontend [ai-web]   run a frontend dev server
rem      agent.cmd build [ai-web]            build a frontend (dist)
rem      agent.cmd build all                 build every frontend entry
rem
rem      NOTE - frontend: services.conf may list several "frontend" rows, so
rem      "the frontend" is only unambiguous when there is exactly one. With
rem      two or more you must name it (#number or name) or say "all".
rem
rem      agent.cmd stop                      stop ALL backend services
rem      agent.cmd stop all                  stop backend + frontend
rem      agent.cmd stop everything           also middleware
rem      agent.cmd stop system               one service
rem      agent.cmd stop --dry-run all        show what would be killed
rem
rem      agent.cmd restart                   stop + start all backend
rem      agent.cmd restart system            stop + start one service
rem      agent.cmd restart system -DryRun    show both steps, touch nothing
rem
rem      agent.cmd help                      this text
rem
rem  Start flags:  -Rebuild  -DryRun  -WaitSec <n>  -SkipInstall
rem                -FrontendMode run^|build^|none
rem
rem  Exit code: the exit code of the delegated script (0 = ok).
rem
rem  ENCODING: keep this file ASCII-only (cmd.exe reads .cmd as OEM/GBK).
rem =====================================================================

set "SCRIPT_DIR=%~dp0"
set "PS=%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe"
if not exist "%PS%" set "PS=powershell.exe"
set "START_PS=%SCRIPT_DIR%start.ps1"
set "STOP_CMD=%SCRIPT_DIR%stop.cmd"
set "STATUS_CMD=%SCRIPT_DIR%status.cmd"
set "CONF=%SCRIPT_DIR%services.conf"

if not exist "%CONF%" (
    echo [ERROR] config not found: %CONF%
    exit /b 1
)
if not exist "%START_PS%" (
    echo [ERROR] start.ps1 not found: %START_PS%
    exit /b 1
)
if not exist "%STOP_CMD%" (
    echo [ERROR] stop.cmd not found: %STOP_CMD%
    exit /b 1
)
if not exist "%STATUS_CMD%" (
    echo [ERROR] status.cmd not found: %STATUS_CMD%
    exit /b 1
)

rem  NOTE: the entry count is NOT cached here. The menu is an endless loop and
rem  services.conf can be edited while it is open (":do_status list" re-reads the
rem  file every time), so a startup-time count drifts out of sync with the "#"
rem  column the user is looking at. ":by_index" counts the file on every call.

if "%~1"=="" goto menu
goto verb

rem =====================================================================
rem  interactive menu
rem =====================================================================
:menu
cls
set "INTERACTIVE=1"
echo =====================================================================
echo   agent-model  control panel
echo   config : %CONF%
echo =====================================================================
echo    --- inspect ---
echo    1^) status                     all services
echo    2^) list                       show services.conf entries
echo    --- start ---
echo    3^) start ALL backend
echo    4^) start backend + frontend   ^(dev server^)
echo    5^) start frontend only        ^(dev server - pick which^)
echo    6^) build frontend             ^(dist - pick which^)
echo    --- stop ---
echo    7^) stop ALL backend
echo    8^) stop backend + frontend
echo    9^) stop everything            ^(incl. middleware^)
echo    --- custom ---
echo    a^) start/stop/status                 pick the action, then the # numbers
echo    r^) restart ALL backend
echo    0^) exit
echo.
echo   You may also type a command, e.g.:  start system   /   stop gateway
echo.
set "CH="
set /p "CH=Select: "
call :trim CH

if /i "%CH%"=="1" goto m_status
if /i "%CH%"=="2" goto m_list
if /i "%CH%"=="3" goto m_start_backend
if /i "%CH%"=="4" goto m_start_all
if /i "%CH%"=="5" goto m_start_frontend
if /i "%CH%"=="6" goto m_build
if /i "%CH%"=="7" goto m_stop_backend
if /i "%CH%"=="8" goto m_stop_all
if /i "%CH%"=="9" goto m_stop_everything
if /i "%CH%"=="a" goto m_custom
if /i "%CH%"=="r" goto m_restart
if /i "%CH%"=="0" goto end

rem typed command, e.g. "start system", "stop gateway", "status backend"
set "V="
set "A="
for /f "tokens=1*" %%A in ("%CH%") do (
    set "V=%%A"
    set "A=%%B"
)
if /i "!V!"=="start"   ( call :do_start !A!   & goto after )
if /i "!V!"=="stop"    ( call :do_stop !A!    & goto after )
if /i "!V!"=="status"  ( call :do_status !A!  & goto after )
if /i "!V!"=="restart" ( call :do_restart !A! & goto after )
if /i "!V!"=="list"    ( call :do_status list & goto after )

set /a BADCOUNT+=1
if !BADCOUNT! GEQ 3 goto end
echo   [warn] invalid choice: "%CH%"
ping -n 2 127.0.0.1 >nul 2>&1
goto menu

:m_status
call :do_status
goto after
:m_list
call :do_status list
goto after
:m_start_backend
call :do_start backend
goto after
:m_start_all
call :do_start all
goto after
:m_start_frontend
call :do_frontend run
goto after
:m_build
call :do_frontend build
goto after
:m_stop_backend
call :do_stop
goto after
:m_stop_all
call :do_stop all
goto after
:m_stop_everything
call :do_stop everything
goto after
:m_restart
call :do_restart
goto after

:m_custom
echo.
echo    1^) start    2^) stop    3^) status    0^) back
set "CV="
set /p "CV=Action: "
call :trim CV
if "%CV%"=="0" goto menu
if "%CV%"=="1" set "CV=start"
if "%CV%"=="2" set "CV=stop"
if "%CV%"=="3" set "CV=status"
if not "%CV%"=="start" if not "%CV%"=="stop" if not "%CV%"=="status" (
    echo   [warn] invalid action: "%CV%"
    goto menu
)
echo.
echo   Configured services:
call :do_status list
echo.
echo   Enter the # numbers ^(e.g. 9 / 8,9 / 10 11 12^). Names and ports still work.
set "NAMES="
set /p "NAMES=Select #: "
call :trim NAMES
if "%NAMES%"=="" goto menu
if /i "%CV%"=="start"  ( call :do_start %NAMES% & goto after )
if /i "%CV%"=="stop"   ( call :do_stop %NAMES% & goto after )
if /i "%CV%"=="status" ( call :do_status %NAMES% & goto after )
goto menu

:after
echo.
echo ---------------------------------------------------------------------
pause
goto menu

rem =====================================================================
rem  command line mode
rem =====================================================================
:verb
set "V=%~1"
shift
set "A="
:collect
if "%~1"=="" goto dispatch
set "A=%A% %~1"
shift
goto collect

:dispatch
if /i "%V%"=="help"    goto help
if /i "%V%"=="-h"      goto help
if /i "%V%"=="--help"  goto help
if /i "%V%"=="?"       goto help
if /i "%V%"=="list"    goto v_list
if /i "%V%"=="status"  goto v_status
if /i "%V%"=="start"   goto v_start
if /i "%V%"=="stop"    goto v_stop
if /i "%V%"=="restart" goto v_restart
if /i "%V%"=="build"   goto v_build

echo [ERROR] unknown command: %V%
call :usage
endlocal & exit /b 1

:v_list
call :do_status list
endlocal & exit /b %ERRORLEVEL%
:v_status
call :do_status %A%
endlocal & exit /b %ERRORLEVEL%
:v_start
call :do_start %A%
endlocal & exit /b %ERRORLEVEL%
:v_stop
call :do_stop %A%
endlocal & exit /b %ERRORLEVEL%
:v_restart
call :do_restart %A%
endlocal & exit /b %ERRORLEVEL%
:v_build
call :do_frontend build %A%
endlocal & exit /b %ERRORLEVEL%

rem =====================================================================
rem  start  -> start.ps1  (maps the friendly words onto -Target / -Service)
rem =====================================================================
:do_start
set "FIRST=%~1"
if "%FIRST%"=="" (
    "%PS%" -NoProfile -ExecutionPolicy Bypass -File "%START_PS%" -Target backend
    exit /b !ERRORLEVEL!
)
if /i "%FIRST%"=="frontend" goto s_fe_run
if /i "%FIRST%"=="run"      goto s_fe_run
if /i "%FIRST%"=="build"    goto s_fe_build
shift
set "REST="
:s_collect
if "%~1"=="" goto s_dispatch
set "REST=%REST% %~1"
shift
goto s_collect

:s_dispatch
rem "agent.cmd start -DryRun": flags only -> all backend
if "!FIRST:~0,1!"=="-" (
    "%PS%" -NoProfile -ExecutionPolicy Bypass -File "%START_PS%" -Target backend %FIRST% %REST%
    exit /b !ERRORLEVEL!
)
if /i "%FIRST%"=="list"     ( "%PS%" -NoProfile -ExecutionPolicy Bypass -File "%START_PS%" -Target list      & exit /b !ERRORLEVEL! )
if /i "%FIRST%"=="backend"  ( "%PS%" -NoProfile -ExecutionPolicy Bypass -File "%START_PS%" -Target backend %REST%  & exit /b !ERRORLEVEL! )
if /i "%FIRST%"=="all"      ( "%PS%" -NoProfile -ExecutionPolicy Bypass -File "%START_PS%" -Target all %REST%      & exit /b !ERRORLEVEL! )
rem frontend / run / build never reach here: they are routed to :s_fe_run /
rem :s_fe_build above, because the frontend target has to be explicit.

rem otherwise: service numbers (#column) / names / ports;
rem "-" prefixed tokens are start.ps1 flags
set "SKIPMW=1"
set "ONLYFE=0"
set "RV="
set "FLAGS="
set "HASBE=0"
set "HASFE=0"
for %%A in (%FIRST%%REST%) do (
    set "TOK=%%A"
    if "!TOK:~0,1!"=="-" (
        set "FLAGS=!FLAGS! %%A"
    ) else (
        call :resolve_one "%%A"
    )
)
set "SVCLIST="
if defined RV set "SVCLIST=!RV:~1!"
if not defined SVCLIST (
    echo [ERROR] no service given
    call :usage
    exit /b 1
)

rem a frontend target needs -Target frontend / -Target all: with -Target backend
rem start.ps1 filters it out and reports "nothing matched"
set "TGT=backend"
set "FMODE="
if "%HASFE%"=="1" (
    set "TGT=frontend"
    set "FMODE=-FrontendMode run"
)
if "%HASFE%"=="1" if "%HASBE%"=="1" (
    set "TGT=all"
)
"%PS%" -NoProfile -ExecutionPolicy Bypass -File "%START_PS%" -Target %TGT% %FMODE% -Service %SVCLIST% %FLAGS%
exit /b %ERRORLEVEL%

rem ---- frontend verbs land here (see the goto at the top of :do_start) ----
rem  NOTE: %* is NOT affected by "shift", so the rest of the arguments has to be
rem  collected through %~1. Using %* here would pass "frontend" down as a
rem  service name and start.ps1 would report "nothing matched".
:s_fe_run
shift
set "FEARGS="
:s_fe_run_collect
if "%~1"=="" goto s_fe_run_go
set "FEARGS=%FEARGS% %~1"
shift
goto s_fe_run_collect
:s_fe_run_go
call :do_frontend run %FEARGS%
exit /b %ERRORLEVEL%

:s_fe_build
shift
set "FEARGS="
:s_fe_build_collect
if "%~1"=="" goto s_fe_build_go
set "FEARGS=%FEARGS% %~1"
shift
goto s_fe_build_collect
:s_fe_build_go
call :do_frontend build %FEARGS%
exit /b %ERRORLEVEL%

rem =====================================================================
rem  frontend only: run (dev server) or build (dist)
rem ---------------------------------------------------------------------
rem  With several "frontend" rows in services.conf "the frontend" is
rem  ambiguous, so the target must be named:  #number | name | all
rem  With exactly one frontend it is used automatically.
rem =====================================================================
:do_frontend
set "FEMODE=%~1"
rem the verb to show back to the user in the usage hints
set "FEVERB=start frontend"
if /i "%FEMODE%"=="build" set "FEVERB=build"
shift
set "FEFLAGS="
set "FSEL="
:fe_collect
if "%~1"=="" goto fe_ready
set "TOK=%~1"
if "!TOK:~0,1!"=="-" (
    set "FEFLAGS=!FEFLAGS! %~1"
) else (
    set "FSEL=!FSEL!,%~1"
)
shift
goto fe_collect

:fe_ready
if defined FSEL set "FSEL=!FSEL:~1!"
if defined FSEL goto fe_resolve

call :fe_count
if %FECOUNT% EQU 0 (
    echo [ERROR] no "frontend" entry in services.conf
    exit /b 1
)
if %FECOUNT% EQU 1 (
    set "FSEL=!FEONE!"
    echo   target : !FEONE!   ^(the only frontend in services.conf^)
    goto fe_resolve
)
if "%INTERACTIVE%"=="1" (
    call :fe_pick
    if errorlevel 1 exit /b 1
    goto fe_resolve
)
echo   services.conf has %FECOUNT% frontend entries - name the one^(s^) to %FEMODE%:
call :fe_list
echo.
echo   usage: agent.cmd %FEVERB% ^<#^|name^> [more ...]    e.g. agent.cmd %FEVERB% 16
echo          agent.cmd %FEVERB% all
exit /b 1

:fe_resolve
set "SKIPMW=0"
set "ONLYFE=1"
set "HASFE=0"
set "HASBE=0"
set "RV="
for %%A in (%FSEL%) do (
    if /i "%%A"=="all" (
        call :fe_all
    ) else (
        call :resolve_one "%%A"
    )
)
set "FENAMES="
if defined RV set "FENAMES=!RV:~1!"
if not defined FENAMES (
    echo [ERROR] no frontend selected - nothing to %FEMODE%
    exit /b 1
)
"%PS%" -NoProfile -ExecutionPolicy Bypass -File "%START_PS%" -Target frontend -FrontendMode %FEMODE% -Service !FENAMES! %FEFLAGS%
exit /b %ERRORLEVEL%

rem  count frontend rows; when there is exactly one, keep its name in FEONE
:fe_count
set /a FECOUNT=0
set "FEONE="
for /f "usebackq tokens=1,2,3,4,5,6,7,8,9 delims=|" %%A in ("%CONF%") do (
    set "L1=%%A"
    if not "!L1!"=="" if not "!L1:~0,1!"=="#" if /i "%%B"=="frontend" (
        set /a FECOUNT+=1
        set "FEONE=%%A"
    )
)
exit /b 0

rem  print only the frontend rows, numbered by their "#" in services.conf
:fe_list
echo     #   NAME            WORK DIR
echo     --- --------------- ----------------------
set /a FEI=0
for /f "usebackq tokens=1,2,3,4,5,6,7,8,9 delims=|" %%A in ("%CONF%") do (
    set "L1=%%A"
    if not "!L1!"=="" if not "!L1:~0,1!"=="#" (
        set /a FEI+=1
        if /i "%%B"=="frontend" (
            set "FEW=%%I"
            if "!FEW!"=="-" set "FEW=(repo root)"
            set "FEP=   !FEI!"
            set "FEN=%%A               "
            set "FED=!FEW!                             "
            echo     !FEP:~-2!  !FEN:~0,15! !FED:~0,22!
        )
    )
)
exit /b 0

rem  append every frontend name to RV
:fe_all
for /f "usebackq tokens=1,2 delims=|" %%A in ("%CONF%") do (
    set "L1=%%A"
    if not "!L1!"=="" if not "!L1:~0,1!"=="#" if /i "%%B"=="frontend" set "RV=!RV!,%%A"
)
exit /b 0

rem  interactive picker (menu only): a number, a name, or "all"
:fe_pick
echo   services.conf has %FECOUNT% frontend entries:
call :fe_list
echo.
echo   Enter the # number ^(e.g. 16^), a name, or "all"; Enter alone cancels.
set "FEPICK="
set /p "FEPICK=Select #: "
call :trim FEPICK
if not defined FEPICK exit /b 1
set "FSEL=!FEPICK: =,!"
exit /b 0

rem =====================================================================
rem  stop / status  ->  stop.cmd / status.cmd  (pass through)
rem =====================================================================
:do_stop
set "SKIPMW=0"
set "RV="
set "OARGS="
for %%A in (%*) do (
    set "TOK=%%A"
    if "!TOK:~0,1!"=="-" (
        set "OARGS=!OARGS! %%A"
    ) else (
        call :resolve_one "%%A"
    )
)
if defined RV set "OARGS=!RV:~1! !OARGS!"
call "%STOP_CMD%" %OARGS%
exit /b %ERRORLEVEL%

:do_status
rem "status all" means "no filter" - status.cmd has no entry named "all"
set "SKIPMW=0"
set "RV="
set "OARGS="
for %%A in (%*) do (
    set "TOK=%%A"
    set "SKIP=0"
    if /i "!TOK!"=="all" set "SKIP=1"
    if "!SKIP!"=="0" if "!TOK:~0,1!"=="-" set "OARGS=!OARGS! %%A"
    if "!SKIP!"=="0" if not "!TOK:~0,1!"=="-" call :resolve_one "%%A"
)
if defined RV set "OARGS=!RV:~1! !OARGS!"
call "%STATUS_CMD%" %OARGS%
exit /b %ERRORLEVEL%

rem =====================================================================
rem  selector -> service name
rem ---------------------------------------------------------------------
rem  Accepted selectors: a "#" number (the "#" column of "agent.cmd list"),
rem  a service name, or a port. The resolved type is kept in TFOUND, so the
rem  caller can reject middleware / non-frontend picks.
rem =====================================================================
:resolve_one
set "RAW=%~1"
set "TOK=%~1"
if "!TOK:~0,1!"=="#" set "TOK=!TOK:~1!"
set "NFOUND="
set "TFOUND="
set "ISNUM=1"
if "!TOK!"=="" set "ISNUM=0"
for /f "delims=0123456789" %%X in ("!TOK!") do set "ISNUM=0"
rem  Any all-digit token is tried as a "#" first; ":by_index" counts the file
rem  itself, so a stale cached total can never reject a valid number. Ports are
rem  also all-digit and simply find no row at that position, then fall through
rem  to ":by_key" below.
if "!ISNUM!"=="1" (
    set "SCAN_KEY=!TOK!"
    call :by_index
)
if not defined NFOUND call :by_key "!TOK!"

rem unknown token: hand it to start.ps1 / stop.cmd, they report the mismatch
if not defined NFOUND (
    rem  A "#" that does not exist is the one mistake worth naming: without this
    rem  the raw number is handed to start.ps1, which reports the baffling
    rem  "nothing matched: Target=backend  Service=21" instead of "no such #".
    if "!ISNUM!"=="1" if !TOK! GTR !CONFCOUNT! (
        echo   [warn] nothing matches "!TOK!" - services.conf has !CONFCOUNT! entries
    )
    set "RV=!RV!,!RAW!"
    exit /b 0
)

if "%SKIPMW%"=="1" if /i "!TFOUND!"=="middleware" (
    echo   [warn] !NFOUND! is middleware - not launched by this script
    exit /b 0
)
if "%ONLYFE%"=="1" if /i not "!TFOUND!"=="frontend" (
    echo   [warn] !NFOUND! is not a frontend entry
    exit /b 0
)
if /i "!TFOUND!"=="frontend" set "HASFE=1"
if /i "!TFOUND!"=="backend"  set "HASBE=1"
set "RV=!RV!,!NFOUND!"
exit /b 0

:by_index
rem  SCAN_KEY = 1-based position in services.conf  ->  NFOUND / TFOUND
rem  Also refreshes CONFCOUNT (the total) on every call, so the number the user
rem  typed is always judged against the file as it is right now.
set /a SCAN_N=0
for /f "usebackq tokens=1,2,3,4,5,6 delims=|" %%A in ("%CONF%") do (
    set "L1=%%A"
    if not "!L1!"=="" if not "!L1:~0,1!"=="#" (
        set /a SCAN_N+=1
        if !SCAN_N! EQU %SCAN_KEY% set "NFOUND=%%A"
        if !SCAN_N! EQU %SCAN_KEY% set "TFOUND=%%B"
    )
)
set /a CONFCOUNT=SCAN_N
exit /b 0

:by_key
rem  %1 = service name or port  ->  NFOUND / TFOUND
set "SCAN_KEY=%~1"
if not defined SCAN_KEY exit /b 0
for /f "usebackq tokens=1,2,3,4,5,6 delims=|" %%A in ("%CONF%") do (
    set "L1=%%A"
    if not "!L1!"=="" if not "!L1:~0,1!"=="#" (
        if not defined NFOUND (
            if /i "%%A"=="%SCAN_KEY%" (
                set "NFOUND=%%A"
                set "TFOUND=%%B"
            )
            if "%%C"=="%SCAN_KEY%" (
                set "NFOUND=%%A"
                set "TFOUND=%%B"
            )
        )
    )
)
exit /b 0

rem =====================================================================
rem  restart  ->  stop, brief pause, start
rem =====================================================================
:do_restart
set "SOPARGS="
set "STARGS="
for %%A in (%*) do (
    set "TOK=%%A"
    set "ISDRY=0"
    if /i "!TOK!"=="--dry-run" set "ISDRY=1"
    if /i "!TOK!"=="-dryrun"   set "ISDRY=1"
    if "!ISDRY!"=="1" (
        set "SOPARGS=!SOPARGS! --dry-run"
        set "STARGS=!STARGS! -DryRun"
    ) else (
        set "SOPARGS=!SOPARGS! %%A"
        set "STARGS=!STARGS! %%A"
    )
)
echo =====================================================================
echo  agent-model restart
echo =====================================================================
echo.
echo --- step 1/2 : stop ---
call :do_stop %SOPARGS%
echo.
echo --- step 2/2 : start ---
ping -n 3 127.0.0.1 >nul 2>&1
call :do_start %STARGS%
exit /b %ERRORLEVEL%

rem =====================================================================
rem  trim leading / trailing spaces of a variable (typed answers may carry
rem  a trailing space when stdin is piped, which would break every match)
rem =====================================================================
:trim
set "TV=!%~1!"
:trim_lead
if "!TV:~0,1!"==" " (
    set "TV=!TV:~1!"
    goto trim_lead
)
:trim_tail
if "!TV:~-1!"==" " (
    set "TV=!TV:~0,-1!"
    goto trim_tail
)
set "%~1=!TV!"
exit /b 0

rem =====================================================================
rem  usage
rem =====================================================================
:usage
echo.
echo Usage: agent.cmd ^<command^> [args]
echo.
echo   (no command)             interactive menu
echo   status [filter ...]      status of services   ^(--no-health, list^)
echo   list                     list services.conf entries with their # number
echo   start [target ...]       start services       ^(backend is the default^)
echo   build [frontend ...]     build frontend       ^(which one must be named^)
echo   stop  [target ...]       stop services        ^(backend is the default^)
echo   restart [target ...]     stop then start      ^(backend is the default^)
echo   help                     this text
echo.
echo A target may be:
echo   backend ^| all ^| frontend ^| run ^| build      a group
echo   ^<#^>                      the # column of "agent.cmd list", e.g. 9
echo   1,3,9 or 1 3 9           several at once
echo   ^<name^>                   e.g. system
echo   ^<port^>                   e.g. 38081  ^(numbers above the entry count^)
echo.
echo Frontend targets ^(start frontend / build^):
echo   ^<#^> ^| ^<name^> ^| all         services.conf may hold more than one
echo                             frontend, so say which; with a single one it
echo                             is used automatically
echo.
echo stop also accepts: everything ^| middleware ^| frontend
echo.
echo Start flags: -Rebuild  -DryRun  -WaitSec ^<n^>  -SkipInstall
echo              -FrontendMode run^|build^|none
echo Stop  flags: --dry-run
echo.
echo Examples:
echo   agent.cmd status
echo   agent.cmd start system
echo   agent.cmd start system gateway -DryRun
echo   agent.cmd stop gateway
echo   agent.cmd restart system
echo.
echo Ports / jars are configured in: %CONF%
exit /b 0

:help
call :usage
endlocal & exit /b 0

:end
endlocal
exit /b 0
