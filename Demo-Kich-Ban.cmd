@echo off
chcp 65001 >nul
title KSK - Demo kich ban ABE (K1 - K7)
cd /d "%~dp0"
:menu
echo.
echo ============================================================
echo  DEMO KICH BAN ABE - tu mo trinh duyet, tu dang nhap, tu chay
echo ============================================================
echo  1  K1  Mot anh, nam vung, moi khoa thay mot phan
echo  2  K2  Bac si chi thay phieu kham cua khoa minh
echo  3  K3  Nguoi nhap cach ly (cung vai tro van khong thay cua nhau)
echo  4  K4  May chu chi giu ban ma
echo  5  K5  Quan tri khong doc duoc benh an
echo  6  K6  Giam sat: MFA + ly do
echo  7  K7  Thu hoi quyen / doi mat khau khong mat du lieu
echo  8  K8  Mo phong bi tan cong - man quan tri tu bao
echo  0  Thoat
echo.
set k=
set /p k=Chon kich ban (0-8):
if "%k%"=="0" exit /b
if "%k%"=="" goto menu
call "node_modules\.bin\tsx.cmd" app\test-ui\kich-ban.ts k%k%
echo.
pause
goto menu
