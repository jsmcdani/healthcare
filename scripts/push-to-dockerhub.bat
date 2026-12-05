@echo off
REM ===========================================
REM Docker Hub Push Script for Servient Platform (Windows)
REM ===========================================
REM Pushes production containers to Docker Hub for GCP deployment

echo 🚀 Servient Platform - Docker Hub Push Script
echo ==============================================
echo.

REM Configuration
set DOCKER_USERNAME=jsmcdani
set APP_IMAGE_NAME=servient-platform
set APP_VERSION=latest

REM Check if Docker is running
docker info >nul 2>&1
if %errorlevel% neq 0 (
    echo ❌ Docker is not running. Please start Docker and try again.
    exit /b 1
)

REM Check Docker Hub authentication
echo ℹ️ Checking Docker Hub authentication...
docker info | findstr "Username:" >nul
if %errorlevel% neq 0 (
    echo ⚠️ Not logged into Docker Hub. Please login first:
    echo    docker login
    exit /b 1
)

echo ✅ Docker Hub authentication verified

REM Build the production image
echo ℹ️ Building production image...
docker build --target production -t %DOCKER_USERNAME%/%APP_IMAGE_NAME%:%APP_VERSION% .

if %errorlevel% neq 0 (
    echo ❌ Failed to build production image
    exit /b 1
)

echo ✅ Production image built: %DOCKER_USERNAME%/%APP_IMAGE_NAME%:%APP_VERSION%

REM Tag with version if provided
if not "%1"=="" (
    set VERSION_TAG=%1
    echo ℹ️ Tagging with version: %VERSION_TAG%
    docker tag %DOCKER_USERNAME%/%APP_IMAGE_NAME%:%APP_VERSION% %DOCKER_USERNAME%/%APP_IMAGE_NAME%:%VERSION_TAG%
    echo ✅ Version tag created: %DOCKER_USERNAME%/%APP_IMAGE_NAME%:%VERSION_TAG%
)

REM Push to Docker Hub
echo ℹ️ Pushing to Docker Hub...
docker push %DOCKER_USERNAME%/%APP_IMAGE_NAME%:%APP_VERSION%

if %errorlevel% neq 0 (
    echo ❌ Failed to push latest tag to Docker Hub
    exit /b 1
)

echo ✅ Latest image pushed to Docker Hub

REM Push version tag if it exists
if not "%VERSION_TAG%"=="" (
    echo ℹ️ Pushing version tag...
    docker push %DOCKER_USERNAME%/%APP_IMAGE_NAME%:%VERSION_TAG%
    
    if %errorlevel% neq 0 (
        echo ❌ Failed to push version tag to Docker Hub
        exit /b 1
    )
    
    echo ✅ Version tag pushed to Docker Hub
)

REM Display summary
echo.
echo 🎉 Push Complete!
echo ==================
echo.
echo ✅ Images available on Docker Hub:
echo    • %DOCKER_USERNAME%/%APP_IMAGE_NAME%:latest

if not "%VERSION_TAG%"=="" (
    echo    • %DOCKER_USERNAME%/%APP_IMAGE_NAME%:%VERSION_TAG%
)

echo.
echo ℹ️ GCP Production Pull Commands:
echo    docker pull %DOCKER_USERNAME%/%APP_IMAGE_NAME%:latest

if not "%VERSION_TAG%"=="" (
    echo    docker pull %DOCKER_USERNAME%/%APP_IMAGE_NAME%:%VERSION_TAG%
)

echo.
echo ℹ️ Update your GCP docker-compose.yml to use:
echo    image: %DOCKER_USERNAME%/%APP_IMAGE_NAME%:latest
echo.

echo ✅ Ready for GCP deployment!
pause