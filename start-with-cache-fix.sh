#!/bin/bash

echo "Starting Care Facility System with Cache-Busting Fix..."

# Stop all containers
echo "Stopping existing containers..."
docker-compose down

# Clean up old frontend build
echo "Cleaning up old frontend build..."
rm -rf Frontend_service/dist

# Build frontend with new cache-busting configuration
echo "Building frontend with cache-busting..."
cd Frontend_service
npm run build
cd ..

# Start all services
echo "Starting all services..."
docker-compose up --build -d

# Wait for services to start
echo "Waiting for services to initialize..."
sleep 10

# Show status
echo ""
echo "========================================"
echo "System Status:"
echo "========================================"
docker-compose ps

echo ""
echo "========================================"
echo "Cache-Busting Configuration Applied:"
echo "========================================"
echo "1. Vite config updated with hash-based filenames"
echo "2. Nginx config updated to disable HTML caching"
echo "3. Docker volume mount for live frontend updates"
echo "4. New build will have unique hash filenames"
echo ""
echo "The frontend will now automatically load the latest"
echo "version without requiring manual cache clearing."
echo ""
echo "Access the application at: http://localhost:3000"
echo "========================================"
