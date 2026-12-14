@echo off
title Infinite Gallery - server cho dien thoai cung Wi-Fi
cd /d "%~dp0"

rem --- Tu xin quyen quan tri de mo firewall (hien hop UAC, bam Yes) ---
net session >nul 2>nul
if errorlevel 1 (
    echo Dang xin quyen quan tri de mo firewall cho cong 8321...
    powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
    exit /b
)

rem Mo firewall cho moi profile (Public/Private) vi Wi-Fi nha ban dang la Public
netsh advfirewall firewall show rule name="InfiniteGallery8321" >nul 2>nul
if errorlevel 1 (
    netsh advfirewall firewall add rule name="InfiniteGallery8321" dir=in action=allow protocol=TCP localport=8321 profile=any >nul
    echo Da mo firewall cho cong 8321.
) else (
    echo Firewall da mo cho cong 8321.
)

python server.py --host 0.0.0.0 --port 8321
pause
