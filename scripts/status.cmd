@echo off
setlocal enabledelayedexpansion

rem =====================================================================
rem  status.cmd - running status of middleware / backend / frontend
rem ---------------------------------------------------------------------
rem  Everything is driven by services.conf (same folder). To monitor one
rem  more port, append a line there - this script does not need a change.
rem
rem  Usage:
rem    status.cmd                 show every entry in services.conf
rem    status.cmd backend         only entries of type "backend"
rem    status.cmd middleware      only entries of type "middleware"
rem    status.cmd frontend        only entries of type "frontend"
rem    status.cmd system          one entry by name
rem    status.cmd 38081           one entry by port
rem    status.cmd list            list configured entries (no probing)
rem    status.cmd --no-health     skip HTTP probes (port check only, faster)
rem
rem  Several filters may be combined:  status.cmd system gateway
rem
rem  Exit code: 0 = every REQUIRED selected entry is running
rem             1 = at least one required entry is down (or nothing matched)
rem
rem  ENCODING: keep this file ASCII-only (cmd.exe reads .cmd as OEM/GBK).
rem =====================================================================

set "SCRIPT_DIR=%~dp0"
set "CONF=%SCRIPT_DIR%services.conf"
set "NOHEALTH=0"
set "LISTONLY=0"
set "FILTERS="

rem ---------------------------- parse arguments ----------------------------
:parse
if "%~1"=="" goto run
if /i "%~1"=="--no-health" ( set "NOHEALTH=1" & shift & goto parse )
if /i "%~1"=="-n"         ( set "NOHEALTH=1" & shift & goto parse )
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
echo  agent-model service status
echo  config : %CONF%
if not "%FILTERS%"=="" echo  filter : %FILTERS%
if "%NOHEALTH%"=="1" echo  health : skipped --no-health
echo =====================================================================
echo   TYPE         NAME            PORT    STATE      PID      HEALTH
echo   ------------ --------------- ------- ---------- -------- ----------

set /a TOTAL=0
set /a UP=0
set /a DOWN=0
set /a DOWNREQ=0
set "DOWNLIST="

for /f "usebackq tokens=1,2,3,4,5,6 delims=|" %%A in ("%CONF%") do (
    set "L1=%%A"
    if not "!L1!"=="" if not "!L1:~0,1!"=="#" (
        call :handle "%%A" "%%B" "%%C" "%%D" "%%E" "%%F"
    )
)

echo.
echo   running !UP! / !TOTAL!
if not "!DOWNLIST!"=="" echo   stopped: !DOWNLIST!
echo.

if !TOTAL! EQU 0 (
    echo   [WARN] no entry matched the filter
    endlocal & exit /b 1
)
if !DOWNREQ! GTR 0 ( endlocal & exit /b 1 )
endlocal & exit /b 0

rem --------------------------- one config row ------------------------------
rem  %1 name  %2 type  %3 port  %4 health_path  %5 image  %6 optional
:handle
set "NM=%~1"
set "TP=%~2"
set "PT=%~3"
set "HP=%~4"
set "IM=%~5"
set "OP=%~6"
if "%HP%"=="-" set "HP="
if "%IM%"=="-" set "IM="

rem ---- filter: any filter token equal to name / type / port ----
if not "!FILTERS!"=="" (
    set "KEEP=0"
    for %%F in (!FILTERS!) do (
        if /i "%%F"=="%NM%" set "KEEP=1"
        if /i "%%F"=="%TP%" set "KEEP=1"
        if /i "%%F"=="%PT%" set "KEEP=1"
    )
    if "!KEEP!"=="0" exit /b 0
)

set /a TOTAL+=1

rem ---- who listens (netstat repeats the pid per address family) ----
set "PID="
for /f "tokens=5" %%P in ('netstat -ano ^| findstr /c:"LISTENING" ^| findstr /r /c:":%PT% "') do (
    if not defined PID set "PID=%%P"
)

rem ---- process image sanity ----
set "IMGNOTE="
if defined PID if not "%IM%"=="" (
    set "KIMG="
    for /f "tokens=1" %%N in ('tasklist /FI "PID eq !PID!" /NH /FO TABLE 2^>nul') do set "KIMG=%%N"
    if /i not "!KIMG!"=="%IM%.exe" set "IMGNOTE=  [image=!KIMG!]"
)

rem ---- health probe ----
set "HS=-"
if defined PID if not "%NOHEALTH%"=="1" if not "%HP%"=="" (
    set "HC="
    for /f "delims=" %%H in ('curl -s -o nul -w "%%{http_code}" --max-time 5 "http://127.0.0.1:%PT%%HP%" 2^>nul') do set "HC=%%H"
    set "HS=no-response"
    if not "!HC!"=="" set "C1=!HC:~0,1!"
    if "!C1!"=="2" set "HS=UP"
    if "!C1!"=="3" set "HS=UP"
    if "!HC!"=="503" set "HS=DEGRADED"
    if not "!HC!"=="" if not "!HS!"=="UP" if not "!HS!"=="DEGRADED" set "HS=HTTP !HC!"
)

rem ---- print ----
set "TPP=%TP%           "
set "TPP=!TPP:~0,12!"
set "NMP=%NM%               "
set "NMP=!NMP:~0,15!"
if defined PID (
    echo   !TPP! !NMP! :%PT%  RUNNING    !PID!  !HS!!IMGNOTE!
    set /a UP+=1
) else (
    if "%OP%"=="opt" (
        echo   !TPP! !NMP! :%PT%  stopped    -      ^(optional^)
    ) else (
        echo   !TPP! !NMP! :%PT%  stopped    -      -
        set /a DOWNREQ+=1
    )
    set /a DOWN+=1
    set "DOWNLIST=!DOWNLIST! !NM!"
)
exit /b 0

rem ------------------------------ list mode --------------------------------
:list_config
echo =====================================================================
echo  configured entries
echo  config : %CONF%
echo =====================================================================
echo   #    TYPE         NAME            PORT    OPT   HEALTH PATH
echo   ---  ------------ --------------- ------- ----- ----------------------------
set /a IDXN=0
for /f "usebackq tokens=1,2,3,4,5,6 delims=|" %%A in ("%CONF%") do (
    set "L1=%%A"
    if not "!L1!"=="" if not "!L1:~0,1!"=="#" (
        set /a IDXN+=1
        set "T2=%%B           "
        set "N2=%%A               "
        set "H2=%%D"
        set "O2=%%F"
        if "!H2!"=="-" set "H2=(port only)"
        if "!O2!"=="opt" ( set "O2=opt" ) else ( set "O2=req" )
        set "I2=   !IDXN!"
        echo   !I2:~-2!   !T2:~0,12! !N2:~0,15! :%%C   !O2!   !H2!
    )
)
echo.
echo   The "#" column is the position in services.conf: agent.cmd start/stop/status ^<#^>
echo.
endlocal & exit /b 0

rem -------------------------------- usage ----------------------------------
:usage
echo.
echo Usage: status.cmd [filter ...] [--no-health] [list]
echo.
echo   (no filter)      show every entry of services.conf
echo   backend          only backend services
echo   middleware       only middleware
echo   frontend         only frontend
echo   ^<name^> / ^<port^> single entry, e.g. "status.cmd system"
echo   list             list configured entries without probing
echo   --no-health      skip HTTP health probes ^(faster^)
echo.
echo Configure the monitored ports in: %CONF%
exit /b 0
