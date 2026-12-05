# Multi-stage build for production-ready Servient Platform
FROM node:20-alpine AS base

# Install system dependencies
RUN apk add --no-cache \
    curl \
    bash \
    git \
    python3 \
    make \
    g++ \
    && rm -rf /var/cache/apk/*

# Set working directory
WORKDIR /app

# Copy package files
COPY package*.json ./

# Install dependencies (skip postinstall hooks during build)
RUN npm ci --ignore-scripts && npm cache clean --force

# Development stage
FROM base AS development

# Copy application code
COPY . .

# Make entrypoint script executable
RUN chmod +x entrypoint.sh

# Create logs directory
RUN mkdir -p logs

# Expose port 3001 for development
EXPOSE 3001

# Use the entrypoint script for both development and production
CMD ["./entrypoint.sh"]

# Production stage
FROM base AS production

# Create non-root user for security
RUN addgroup -g 1001 -S nodejs
RUN adduser -S servient -u 1001

# Copy application code
COPY --chown=servient:nodejs . .

# Make entrypoint script executable
RUN chmod +x entrypoint.sh

# Create logs directory
RUN mkdir -p logs && chown servient:nodejs logs

# Health check
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
    CMD curl -f http://localhost:3001/api/ || exit 1

# Expose port 3001
EXPOSE 3001

# Environment variables (NODE_ENV set by docker-compose or at runtime)
ENV PORT=3001

# Use the entrypoint script (no ENTRYPOINT needed)
CMD ["./entrypoint.sh"]
