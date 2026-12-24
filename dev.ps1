$ErrorActionPreference = "Stop"

$RootDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$BackendDir = Join-Path $RootDir "backend"
$FrontendDir = Join-Path $RootDir "frontend"

function Stop-PortProcess {
    param([int]$Port)
    $conns = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
    foreach ($c in $conns) {
        if ($c.OwningProcess -gt 0) {
            Stop-Process -Id $c.OwningProcess -Force -ErrorAction SilentlyContinue
        }
    }
}

$FrontendPort = 3002
$FrontendEnv = Join-Path $FrontendDir ".env"
if (Test-Path $FrontendEnv) {
    foreach ($line in Get-Content $FrontendEnv) {
        if ($line -match '^\s*PORT\s*=\s*(\d+)\s*$') {
            $FrontendPort = [int]$Matches[1]
        }
    }
}

Write-Host "Freeing ports 8000 and $FrontendPort if in use..."
Stop-PortProcess -Port 8000
Stop-PortProcess -Port $FrontendPort

Write-Host "Clearing frontend\.next cache..."
$NextCache = Join-Path $FrontendDir ".next"
if (Test-Path $NextCache) {
    Remove-Item -Recurse -Force $NextCache
}

Write-Host "Starting FastAPI backend on http://127.0.0.1:8000 ..."
$BackendProc = Start-Process -FilePath "uv" -ArgumentList @("run", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", "8000", "--reload") -WorkingDirectory $BackendDir -NoNewWindow -PassThru

Write-Host "Starting Next.js frontend on http://localhost:$FrontendPort ..."
$FrontendProc = Start-Process -FilePath "cmd.exe" -ArgumentList @("/c", "npm", "run", "dev", "--", "--port", "$FrontendPort") -WorkingDirectory $FrontendDir -NoNewWindow -PassThru

try {
    Wait-Process -Id $BackendProc.Id, $FrontendProc.Id
} finally {
    Write-Host "`nShutting down kwikpic..."
    if ($BackendProc -and -not $BackendProc.HasExited) {
        Stop-Process -Id $BackendProc.Id -Force -ErrorAction SilentlyContinue
    }
    if ($FrontendProc -and -not $FrontendProc.HasExited) {
        Stop-Process -Id $FrontendProc.Id -Force -ErrorAction SilentlyContinue
    }
}
