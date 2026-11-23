@echo off
rem  Kept for backward compatibility: forwards to agent.cmd.
rem  The frontend directory comes from services.conf; output goes to its dist.
rem  Usage:  scripts\frontend-build.cmd [-DryRun]
call "%~dp0agent.cmd" start build %*
exit /b %ERRORLEVEL%
