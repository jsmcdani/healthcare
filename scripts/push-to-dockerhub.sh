#!/bin/bash

# ===========================================
# Docker Hub Push Script for Servient Platform
# ===========================================
# Pushes production containers to Docker Hub for GCP deployment

set -e

echo "🚀 Servient Platform - Docker Hub Push Script"
echo "=============================================="
echo ""

# Configuration
DOCKER_REGISTRY="docker.io"
DOCKER_USERNAME="jsmcdani"  # Update this to your Docker Hub username
APP_IMAGE_NAME="servient-platform"
APP_VERSION="latest"

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

# Function to print colored output
print_info() {
    echo -e "${GREEN}ℹ️  $1${NC}"
}

print_warning() {
    echo -e "${YELLOW}⚠️  $1${NC}"
}

print_error() {
    echo -e "${RED}❌ $1${NC}"
}

print_success() {
    echo -e "${GREEN}✅ $1${NC}"
}

# Check if Docker is running
if ! docker info > /dev/null 2>&1; then
    print_error "Docker is not running. Please start Docker and try again."
    exit 1
fi

# Check if we're logged into Docker Hub
print_info "Checking Docker Hub authentication..."
if ! docker info | grep -q "Username:"; then
    print_warning "Not logged into Docker Hub. Please login first:"
    echo "   docker login"
    exit 1
fi

print_success "Docker Hub authentication verified"

# Step 1: Build the production image
print_info "Building production image..."
docker build --target production -t ${DOCKER_USERNAME}/${APP_IMAGE_NAME}:${APP_VERSION} .

if [ $? -ne 0 ]; then
    print_error "Failed to build production image"
    exit 1
fi

print_success "Production image built: ${DOCKER_USERNAME}/${APP_IMAGE_NAME}:${APP_VERSION}"

# Step 2: Tag with version if provided
if [ ! -z "$1" ]; then
    VERSION_TAG="$1"
    print_info "Tagging with version: ${VERSION_TAG}"
    docker tag ${DOCKER_USERNAME}/${APP_IMAGE_NAME}:${APP_VERSION} ${DOCKER_USERNAME}/${APP_IMAGE_NAME}:${VERSION_TAG}
    print_success "Version tag created: ${DOCKER_USERNAME}/${APP_IMAGE_NAME}:${VERSION_TAG}"
fi

# Step 3: Push to Docker Hub
print_info "Pushing to Docker Hub..."
docker push ${DOCKER_USERNAME}/${APP_IMAGE_NAME}:${APP_VERSION}

if [ $? -ne 0 ]; then
    print_error "Failed to push latest tag to Docker Hub"
    exit 1
fi

print_success "Latest image pushed to Docker Hub"

# Push version tag if it exists
if [ ! -z "$VERSION_TAG" ]; then
    print_info "Pushing version tag..."
    docker push ${DOCKER_USERNAME}/${APP_IMAGE_NAME}:${VERSION_TAG}
    
    if [ $? -ne 0 ]; then
        print_error "Failed to push version tag to Docker Hub"
        exit 1
    fi
    
    print_success "Version tag pushed to Docker Hub"
fi

# Step 4: Display summary
echo ""
echo "🎉 Push Complete!"
echo "=================="
echo ""
print_success "Images available on Docker Hub:"
echo "   • ${DOCKER_USERNAME}/${APP_IMAGE_NAME}:latest"

if [ ! -z "$VERSION_TAG" ]; then
    echo "   • ${DOCKER_USERNAME}/${APP_IMAGE_NAME}:${VERSION_TAG}"
fi

echo ""
print_info "GCP Production Pull Commands:"
echo "   docker pull ${DOCKER_USERNAME}/${APP_IMAGE_NAME}:latest"

if [ ! -z "$VERSION_TAG" ]; then
    echo "   docker pull ${DOCKER_USERNAME}/${APP_IMAGE_NAME}:${VERSION_TAG}"
fi

echo ""
print_info "Update your GCP docker-compose.yml to use:"
echo "   image: ${DOCKER_USERNAME}/${APP_IMAGE_NAME}:latest"
echo ""

print_success "Ready for GCP deployment!"