@echo off
chcp 65001 >nul
title Solo e Companhia - Agente Bot ERP (Supabase)
cd /d "%~dp0"
echo Iniciando Agente Bot ERP conectado ao LabAgent e ao Supabase...
python bot_listener.py
if %ERRORLEVEL% NEQ 0 (
    echo.
    echo [ERRO] O agente encerrou com codigo %ERRORLEVEL%.
    pause
)
