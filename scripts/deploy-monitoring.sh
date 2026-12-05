#!/bin/bash

# Servient Monitoring Stack Deployment Script
# This script deploys comprehensive monitoring to production

set -e

echo "🚀 Starting Servient Monitoring Stack Deployment"
echo "================================================="

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[0;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

# Configuration
MONITORING_DIR="monitoring"
COMPOSE_FILE="docker-compose.monitoring.yml"
PROD_HOST="34.9.178.69"
PROD_USER="ubuntu"
PROD_VM="mcp-servops-vm1"
PROD_ZONE="us-central1-a"

# Functions
log_info() {
    echo -e "${BLUE}[INFO]${NC} $1"
}

log_success() {
    echo -e "${GREEN}[SUCCESS]${NC} $1"
}

log_warning() {
    echo -e "${YELLOW}[WARNING]${NC} $1"
}

log_error() {
    echo -e "${RED}[ERROR]${NC} $1"
}

check_prerequisites() {
    log_info "Checking prerequisites..."

    # Check if monitoring files exist
    if [[ ! -f "$COMPOSE_FILE" ]]; then
        log_error "docker-compose.monitoring.yml not found!"
        exit 1
    fi

    if [[ ! -d "$MONITORING_DIR" ]]; then
        log_error "monitoring directory not found!"
        exit 1
    fi

    # Check gcloud configuration
    if ! command -v gcloud &> /dev/null; then
        log_error "gcloud CLI not found!"
        exit 1
    fi

    # Check if we can connect to production
    if ! gcloud compute ssh $PROD_USER@$PROD_VM --zone $PROD_ZONE --command "echo 'Connection test successful'" &> /dev/null; then
        log_error "Cannot connect to production VM!"
        exit 1
    fi

    log_success "Prerequisites check passed"
}

deploy_to_production() {
    log_info "Deploying monitoring stack to production..."

    # Create monitoring directory on production
    gcloud compute ssh $PROD_USER@$PROD_VM --zone $PROD_ZONE --command "
        sudo mkdir -p /opt/mcp/monitoring/{grafana/{provisioning/{datasources,dashboards},dashboards},rules}
    "

    # Copy monitoring configuration files
    log_info "Copying configuration files..."
    gcloud compute scp --recurse $MONITORING_DIR/ $PROD_USER@$PROD_VM:/tmp/monitoring/ --zone $PROD_ZONE
    gcloud compute scp $COMPOSE_FILE $PROD_USER@$PROD_VM:/tmp/ --zone $PROD_ZONE

    # Move files to proper location
    gcloud compute ssh $PROD_USER@$PROD_VM --zone $PROD_ZONE --command "
        sudo mv /tmp/monitoring/* /opt/mcp/monitoring/
        sudo mv /tmp/$COMPOSE_FILE /opt/mcp/
        sudo chown -R ubuntu:ubuntu /opt/mcp/monitoring/
    "

    log_success "Configuration files deployed"
}

start_monitoring_stack() {
    log_info "Starting monitoring stack..."

    gcloud compute ssh $PROD_USER@$PROD_VM --zone $PROD_ZONE --command "
        cd /opt/mcp
        sudo docker-compose -f $COMPOSE_FILE up -d
    "

    log_success "Monitoring stack started"
}

verify_deployment() {
    log_info "Verifying monitoring stack deployment..."

    # Wait for services to start
    sleep 30

    # Check container status
    log_info "Checking container status..."
    gcloud compute ssh $PROD_USER@$PROD_VM --zone $PROD_ZONE --command "
        sudo docker ps --format 'table {{.Names}}\t{{.Status}}' | grep -E '(prometheus|grafana|loki|alertmanager)'
    "

    # Test endpoints
    log_info "Testing monitoring endpoints..."

    # Test Prometheus
    if curl -s "http://$PROD_HOST:9090/-/healthy" > /dev/null; then
        log_success "Prometheus is healthy"
    else
        log_warning "Prometheus health check failed"
    fi

    # Test Grafana
    if curl -s "http://$PROD_HOST:3000/api/health" | grep -q "ok"; then
        log_success "Grafana is healthy"
    else
        log_warning "Grafana health check failed"
    fi

    # Test Loki
    if curl -s "http://$PROD_HOST:3100/ready" | grep -q "ready"; then
        log_success "Loki is healthy"
    else
        log_warning "Loki health check failed"
    fi

    log_success "Deployment verification completed"
}

show_access_information() {
    echo
    log_success "🎉 Monitoring Stack Deployed Successfully!"
    echo "=========================================="
    echo
    echo "📊 Access URLs:"
    echo "  • Grafana:      http://$PROD_HOST:3000"
    echo "    Username:     admin"
    echo "    Password:     servient123"
    echo
    echo "  • Prometheus:   http://$PROD_HOST:9090"
    echo "  • AlertManager: http://$PROD_HOST:9093"
    echo "  • Loki:         http://$PROD_HOST:3100"
    echo
    echo "🚨 Alert Destinations:"
    echo "  • Webhook:      http://$PROD_HOST:3001/api/alerts/webhook"
    echo "  • Email:        Configure SMTP_* environment variables"
    echo "  • Slack:        Configure SLACK_WEBHOOK_URL environment variable"
    echo
    echo "📈 Key Features Enabled:"
    echo "  ✅ Application metrics and health monitoring"
    echo "  ✅ Database performance monitoring (ArangoDB + Redis)"
    echo "  ✅ System resource monitoring (CPU, Memory, Disk)"
    echo "  ✅ Container monitoring with cAdvisor"
    echo "  ✅ Centralized logging with Loki"
    echo "  ✅ Intelligent alerting with 20+ alert rules"
    echo "  ✅ Business metrics tracking (workflows, Salesforce, AI)"
    echo
    echo "🎯 Next Steps:"
    echo "  1. Configure email/Slack alerts in alertmanager.yml"
    echo "  2. Add custom business dashboards"
    echo "  3. Set up log retention policies"
    echo "  4. Configure backup for monitoring data"
    echo
}

# Main execution
main() {
    check_prerequisites
    deploy_to_production
    start_monitoring_stack
    verify_deployment
    show_access_information

    log_success "Monitoring deployment completed!"
    exit 0
}

# Handle interrupts
trap 'log_error "Deployment interrupted!"; exit 1' INT TERM

# Run main function
main "$@"