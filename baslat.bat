@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ===================================================
echo   SEHRIN SESI - Konya Dijital Dayanisma Agi
echo   Adres: http://localhost:8080
echo   Kapatmak icin Ctrl+C tuslayin.
echo ===================================================
start "" http://localhost:8080
py -3 app.py --port 8080
if %ERRORLEVEL% NEQ 0 (
    python app.py --port 8080
)
pause
