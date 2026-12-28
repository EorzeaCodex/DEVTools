@echo off
cd /d "%~dp0"
if exist "C:\SoftPortable\Node\node.exe" (
  "C:\SoftPortable\Node\node.exe" server.js
) else (
  node server.js
)
if errorlevel 1 pause
