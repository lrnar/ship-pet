@echo off
cd /d "%~dp0"
node scripts\demo.mjs --open
if errorlevel 1 pause
