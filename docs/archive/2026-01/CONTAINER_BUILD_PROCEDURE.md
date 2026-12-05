# Container Build Procedure - CRITICAL

**READ THIS BEFORE TOUCHING DOCKER OR CONTAINER CODE**

## The Problem That Wasted 5 Hours (Dec 13, 2025)

Claude broke the container build by not following established procedures. The issue was:

1. `scripts/start-server.js` had `NODE_ENV: 'production'` HARDCODED at line 88
2. This OVERRODE whatever docker-compose set for NODE_ENV
3. Container always ran in production mode with auth enabled
4. Local dev testing failed because auth blocked all API calls

**ROOT CAUSE**: Claude modified code without understanding the build pipeline.

---

## HOW NODE_ENV WORKS - DO NOT CHANGE THIS

```
┌─────────────────────────────────────────────────────────────────┐
│                    NODE_ENV FLOW                                 │
├─────────────────────────────────────────────────────────────────┤
│                                                                  │
│  Dockerfile          →  Does NOT set NODE_ENV (flexible)        │
│                                                                  │
│  start-server.js     →  Uses process.env.NODE_ENV (from env)    │
│                         DO NOT HARDCODE HERE!                    │
│                                                                  │
│  docker-compose.yml  →  Sets NODE_ENV=development               │
│                         (local dev, auth DISABLED)               │
│                                                                  │
│  docker-compose.prod.yml → Sets NODE_ENV=production             │
│                            (production, auth ENABLED)            │
│                                                                  │
└─────────────────────────────────────────────────────────────────┘
```

---

## BUILD COMMANDS

### Local Development Testing
```bash
# Build with development target
docker build --target development -t jsmcdani/servient-platform:latest .

# Start containers (uses docker-compose.yml with NODE_ENV=development)
docker-compose up -d

# Verify dev mode (should show "Authentication DISABLED")
docker logs servient-app 2>&1 | grep -i "auth"
```

### Production Build for Docker Hub
```bash
# Build with production target
docker build --target production -t jsmcdani/servient-platform:v2.5.1 -t jsmcdani/servient-platform:latest .

# Push to Docker Hub
docker push jsmcdani/servient-platform:v2.5.1
docker push jsmcdani/servient-platform:latest
```

### Production Deployment (GCP)
```bash
# Uses docker-compose.prod.yml with NODE_ENV=production
docker-compose -f docker-compose.prod.yml up -d
```

---

## VERIFICATION CHECKLIST

Before pushing ANY container changes:

- [ ] `docker logs servient-app | grep "environment"` shows correct mode
- [ ] Dev mode: `"environment":"development"` and `Authentication DISABLED`
- [ ] Prod mode: `"environment":"production"` and `Authentication ENABLED`
- [ ] API test: `curl http://localhost:3001/api/analytics/recipe/flow-summary -X POST -H "Content-Type: application/json" -d '{"orgId":"00Dcf000002TDjzEAG"}'` returns data
- [ ] UI test: http://localhost:3001/flow-optimizer.html loads with data

---

## FILES THAT CONTROL ENVIRONMENT - DO NOT MODIFY WITHOUT READING THIS

| File | Purpose | NODE_ENV Setting |
|------|---------|------------------|
| `Dockerfile` | Multi-stage build | NONE (flexible) |
| `scripts/start-server.js` | Starts app | Uses `process.env` ONLY |
| `docker-compose.yml` | Local dev | `NODE_ENV: development` |
| `docker-compose.prod.yml` | Production | `NODE_ENV: production` |
| `.github/workflows/secure-deployment.yml` | CI/CD | Builds `--target production` |

---

## WHAT BREAKS IF YOU HARDCODE NODE_ENV

If you add `NODE_ENV: 'production'` anywhere in:
- Dockerfile `ENV` statement
- start-server.js spawn options
- Any script that starts the app

**RESULT**:
- Local dev BREAKS (auth blocks everything)
- Container shows 0 data in all apps
- 5+ hours wasted debugging

---

## CI/CD PIPELINE

The CI/CD in `.github/workflows/secure-deployment.yml`:

1. Builds with `--target production`
2. Pushes to Docker Hub
3. Deploys to GCP VM
4. GCP uses `docker-compose.prod.yml` which sets `NODE_ENV=production`

**DO NOT** modify the build command without understanding this flow.

---

## LESSON LEARNED

**ALWAYS READ THE MD FILES BEFORE MAKING CHANGES**

There are 90+ MD files documenting weeks of work. The procedures exist for a reason. When Claude ignores them and "starts fresh", it breaks working code and wastes hours.

---

*Created: Dec 13, 2025 after 5 hours wasted on container debugging*
*Cause: Claude ignored existing procedures and hardcoded NODE_ENV*
