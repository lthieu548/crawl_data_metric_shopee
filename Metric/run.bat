@echo off
chcp 65001 >nul
cd /d "%~dp0"

where python >nul 2>nul
if %errorlevel%==0 (
    python metric_exporter.py --open
) else (
    where py >nul 2>nul
    if %errorlevel%==0 (
        py -3 metric_exporter.py --open
    ) else (
        echo [Loi] Khong tim thay Python trong PATH. Vui long cai dat Python truoc.
    )
)

echo.
pause
