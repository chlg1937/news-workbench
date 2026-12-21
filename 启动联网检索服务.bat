@echo off
cd /d "%~dp0"
title websearch_server
start "websearch_server" cmd /k "node websearch_server.js"
timeout /t 1 /nobreak >nul
start "" "http://127.0.0.1:8756/"
