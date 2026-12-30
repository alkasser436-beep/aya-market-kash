@echo off
setlocal
cd /d "%~dp0"

echo [1/5] Checking Node.js...
where node >nul 2>nul
if errorlevel 1 (
  echo ERROR: Node.js is not installed. Please install Node.js 22 LTS from https://nodejs.org
  pause
  exit /b 1
)

echo [2/5] Installing project dependencies...
if exist package-lock.json del /f /q package-lock.json
call npm install --legacy-peer-deps --include=optional --no-audit --no-fund
if errorlevel 1 (
  echo ERROR: npm install failed.
  pause
  exit /b 1
)

if exist "node_modules\@rolldown\binding-win32-x64-msvc" goto :build_frontend
echo Installing missing Windows rolldown native binding...
for /f "usebackq delims=" %%V in (`node -e "try{console.log(require('./node_modules/rolldown/package.json').version)}catch(e){}"`) do call npm install --no-save --legacy-peer-deps "@rolldown/binding-win32-x64-msvc@%%V" --no-audit --no-fund

:build_frontend

echo [3/5] Building production frontend...
call npm run build
if errorlevel 1 (
  echo ERROR: Frontend build failed.
  pause
  exit /b 1
)

echo [4/5] Installing Electron packager...
call npm install --no-save --legacy-peer-deps electron electron-builder --no-audit --no-fund
if errorlevel 1 (
  echo ERROR: Installing electron-builder failed.
  pause
  exit /b 1
)

echo [5/5] Building Windows EXE (Installer + Portable)...
call npx electron-builder --win --config electron-builder.yml --publish never
if errorlevel 1 (
  echo ERROR: electron-builder failed.
  pause
  exit /b 1
)

echo.
echo DONE. Your Windows EXE files are inside the "release" folder.
if exist release explorer release
pause
