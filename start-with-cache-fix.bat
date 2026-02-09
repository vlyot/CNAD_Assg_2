@echo off
echo Starting Care Facility System with Cache-Busting Fix...

REM Stop all containers
echo Stopping existing containers...
docker-compose down

REM Clean up old frontend build
echo Cleaning up old frontend build...
if exist "Frontend_service\dist" rmdir /s /q "Frontend_service\dist"

REM Build frontend with new cache-busting configuration
echo Building frontend with cache-busting...
cd Frontend_service
call npm run build
cd ..

REM Start all services
echo Starting all services...
docker-compose up --build -d

REM Wait for services to start
echo Waiting for services to initialize...
timeout /t 10 /nobreak

REM Show status
echo.
echo ========================================
echo System Status:
echo ========================================
docker-compose ps

echo.
echo ========================================
echo Cache-Busting Configuration Applied:
echo ========================================
echo 1. Vite config updated with hash-based filenames
echo 2. Nginx config updated to disable HTML caching
echo 3. Docker volume mount for live frontend updates
echo 4. New build will have unique hash filenames
echo.
echo The frontend will now automatically load the latest
echo version without requiring manual cache clearing.
echo.
echo Access the application at: http://localhost:3000
echo ========================================

pause
