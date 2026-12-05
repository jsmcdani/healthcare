# Metalligent Healthcare - Development Notes

## CRITICAL: Server Configuration

- **Port: 4001** (NOT 3001 - that's servient)
- **API Base: http://localhost:4001/api/healthcare/**
- **DO NOT modify servient project files when working on healthcare**

## API Endpoints

### Healthcare Chat
```
POST http://localhost:4001/api/healthcare/chat
Body: { "query": "...", "context": {} }
```

### NLS Parse
```
POST http://localhost:4001/api/healthcare/nls/parse
Body: { "text": "..." }
```

### NLS Intents
```
GET http://localhost:4001/api/healthcare/nls/intents
```

### Health Check
```
GET http://localhost:4001/health
```

## Project Structure

- `src/healthcare/` - Main healthcare modules
- `src/api/routes/healthcare.js` - Healthcare API routes
- `src/api/routes.js` - Main route registration (mounts healthcare at `/healthcare`)

## Confidence System (Feb 2026)

Two levels of confidence:
1. **Clinical Response Confidence** (PRIMARY) - for clinical decisions returned to patients/providers
2. **NLS Parse Confidence** (SECONDARY) - for intent classification

Key files:
- `src/healthcare/confidence/ClinicalConfidenceIntegration.js`
- `src/healthcare/nls/NLSConfidenceIntegration.js`
- `src/healthcare/packs/confidence/nls-intent-parsing.confidence.json`

## DO NOT

- Modify files in `servient` project when working here
- Use port 3001 (that's servient)
- Change server.js import paths without checking directory structure first
