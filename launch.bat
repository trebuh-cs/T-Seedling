@echo off
title T-Seedling — Minecraft Biome & End Portal Analyzer
if exist "%~dp0target\release\t-seedling.exe" (
    "%~dp0target\release\t-seedling.exe" %*
) else (
    echo Building T-Seedling release binary...
    cd /d "%~dp0frontend"
    call npm install
    call npm run build
    cd /d "%~dp0"
    cargo build --release
    "%~dp0target\release\t-seedling.exe" %*
)
