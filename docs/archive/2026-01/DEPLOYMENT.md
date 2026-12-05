# Servient Platform - Production Deployment Guide

## 🚀 Ready for October 1st POC Deployment

### Docker Images on Docker Hub

1. **Application Container**: `jsmcdani/servient-platform:latest`
   - Contains the complete Servient Platform application
   - Node.js with all services and API endpoints
   - Includes container initialization scripts
   - **TESTED AND WORKING** ✅

2. **Database Containers**: Standard images with configuration
   - **ArangoDB**: `arangodb:3.11` (standard image)
   - **Redis**: `redis:7-alpine` (standard image)

## Local Development

```bash
# Start all services (development mode)
docker-compose up -d

# View logs
docker-compose logs -f servient

# Stop services
docker-compose down
```

## Production Deployment (with Caddy)

```bash
# Build and run production containers
docker-compose -f docker-compose.prod.yml up -d --build

# Access the application
# - Port 80: Caddy reverse proxy (main entry point)
# - Port 3001: Direct Node.js access (for debugging)
```

## Google Cloud Platform (GCP) Deployment

### Prerequisites

1. Install Google Cloud SDK
2. Authenticate: `gcloud auth login`
3. Set project: `gcloud config set project YOUR_PROJECT_ID`

### Initial Setup

1. **Enable required APIs**:
```bash
gcloud services enable cloudbuild.googleapis.com
gcloud services enable run.googleapis.com
gcloud services enable containerregistry.googleapis.com
```

2. **Set up Cloud Build triggers**:
   - Go to Cloud Console → Cloud Build → Triggers
   - Create trigger linked to your repository
   - Add substitution variables for secrets:
     - `_ANTHROPIC_API_KEY`
     - `_OPENAI_API_KEY`
     - `_SF_USERNAME`
     - `_SF_PASSWORD`
     - `_JWT_SECRET`
     - `_ARANGODB_URL`
     - `_REDIS_URL`

### Manual Deployment

```bash
# Submit build to Cloud Build
gcloud builds submit --config=cloudbuild.yaml

# Or deploy directly to Cloud Run
gcloud run deploy servient \
  --source . \
  --platform managed \
  --region us-central1 \
  --port 80 \
  --allow-unauthenticated
```

### Database Services in GCP

For production, you'll need:

1. **ArangoDB**: Deploy on Compute Engine or use ArangoDB Cloud
2. **Redis**: Use Cloud Memorystore for Redis

Update the `ARANGODB_URL` and `REDIS_URL` environment variables in Cloud Run to point to your production instances.

## Environment Variables

### Required for Production

- `NODE_ENV=production`
- `PORT=3001` (Node.js internal port)
- `ARANGODB_URL` - ArangoDB connection URL
- `REDIS_URL` - Redis connection URL
- `ANTHROPIC_API_KEY` - Anthropic API key
- `OPENAI_API_KEY` - OpenAI API key
- `SF_USERNAME` - Salesforce username
- `SF_PASSWORD` - Salesforce password + security token
- `JWT_SECRET` - JWT signing secret

### Security Notes

1. **Never commit .env files** - Use Cloud Build substitutions or Secret Manager
2. **Use Service Accounts** - Don't use personal credentials in production
3. **Enable HTTPS** - Cloud Run provides automatic HTTPS termination
4. **Set up VPC** - For database connections, use Private Service Connect

## Monitoring

### Health Check
- Development: `http://localhost:3001/api/`
- Production: `http://YOUR_DOMAIN/api/`

### Logs
```bash
# View Cloud Run logs
gcloud run services logs read servient --region us-central1

# Stream logs
gcloud run services logs tail servient --region us-central1
```

## Troubleshooting

### Container won't start
- Check logs: `docker-compose logs servient`
- Verify environment variables are set
- Ensure database services are running

### Database connection issues
- Verify `ARANGODB_URL` and `REDIS_URL` are correct
- Check network connectivity between services
- Ensure database services are healthy

### API not responding
- Check Caddy logs for proxy errors
- Verify Node.js application is running on port 3001
- Test health endpoint: `/api/`

## Production Checklist

- [ ] All environment variables configured
- [ ] Database services deployed and accessible
- [ ] Secrets stored in Secret Manager (not in code)
- [ ] Cloud Build trigger configured
- [ ] Monitoring and alerting set up
- [ ] Backup strategy for databases
- [ ] Load testing completed
- [ ] Security review completed