@echo off
cd /d "%~dp0"
title websearch_server
set "NODE_EXE=node"
if exist "%~dp0runtime\node.exe" set "NODE_EXE=%~dp0runtime\node.exe"
start "websearch_server" cmd /k ""%NODE_EXE%" websearch_server.js"
timeout /t 1 /nobreak >nul
start "" "http://127.0.0.1:8756/"
