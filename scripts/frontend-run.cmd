@echo off
rem  Kept for backward compatibility: forwards to agent.cmd.
rem  The frontend directory, port and command come from services.conf.
rem  Usage:  scripts\frontend-run.cmd [-DryRun]
call "%~dp0agent.cmd" start frontend %*
exit /b %ERRORLEVEL%
