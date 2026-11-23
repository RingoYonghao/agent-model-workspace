@echo off
rem  Start agent-platform alone in the foreground: dev profile, port 8080.
rem  Logs on screen; Ctrl+C or close the window to stop.
rem
rem  NOTE - not the same thing as the service stack:
rem    agent.cmd start            starts every backend listed in services.conf,
rem                               including platform on port 38083
rem    backend-start.cmd (this)   starts ONLY agent-platform, on 8080, attached
rem                               to this console (handy for a quick debug run)
rem
rem  Change the JDK path below if you move to another machine.
cd /d "%~dp0..\agent-platform"
if errorlevel 1 (
    echo [ERROR] cannot enter directory: %~dp0..\agent-platform
    exit /b 1
)
F:\ProgramFiles\Java\jdk-21\bin\java.exe -jar agent-bootstrap\target\agent-platform.jar --spring.profiles.active=dev --server.port=8080
exit /b %ERRORLEVEL%
