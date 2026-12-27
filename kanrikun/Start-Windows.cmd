@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0" || goto :failed
set "WRANGLER_SEND_METRICS=false"
set "WRANGLER_WRITE_LOGS=false"
echo かんりくん　Cloudflare 公開用（管理担当者のみ）
echo 初めての方は、先に START.txt をお読みください。
echo この画面では、最後に「公開」と入力するまで公開先の作成・変更は行いません。
echo.
where node >nul 2>&1 || goto :neednode
where npm.cmd >nul 2>&1 || goto :neednode
node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>24||a===24&&b>=2?0:1)" || goto :neednode
echo [1/4] 公開に使うツールを取得します。
call npm.cmd ci --ignore-scripts --no-fund --no-audit
if errorlevel 1 goto :failed
echo [2/4] かんりくんを検査します。
call npm.cmd test
if errorlevel 1 goto :failed
echo [3/4] ブラウザで Cloudflare にログインし、公開用ツールの利用を許可してください。
call ".\node_modules\.bin\wrangler.cmd" login
if errorlevel 1 goto :failed
echo [4/4] 公開先と設定を確認します。
call npm.cmd run cloud:setup
if errorlevel 1 goto :failed
echo 公開先のURLを記録し、START.txt の手順で管理者を登録してください。
pause
exit /b 0
:neednode
echo 管理担当者の PC に Node.js 24 の最新版をインストールし、もう一度開いてください。
echo https://nodejs.org/ja/download
pause
exit /b 1
:failed
echo 中断しました。上のメッセージを確認してください。再開は必ず同じフォルダで行います。
pause
exit /b 1
