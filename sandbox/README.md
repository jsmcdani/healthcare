# Sandbox Directory

This directory is used by the App Builder's Claude Agent for isolated code generation and testing.

## Structure

```
sandbox/
├── apps/                    # Generated app code (per-session)
│   └── {sessionId}/
│       ├── config/
│       │   ├── motif.json
│       │   ├── intents.json
│       │   ├── dataMapping.json
│       │   └── recipes/
│       └── src/
│           └── handlers/    # Custom step handlers
└── test-data/               # Mock Salesforce metadata for testing
```

## Security

- The Claude Agent can only write to this directory
- All generated code is isolated per session
- Sandbox execution uses mock data by default
- Files are cleaned up after successful deployment

## Usage

The sandbox is automatically managed by:
- `ISVClaudeAgent.js` - Orchestrates code generation
- `ISVAgentTools.js` - Implements file read/write tools
- `ISVSandbox.js` - Executes code in isolated environment

Generated apps can be:
1. Tested with sample queries in the sandbox
2. Validated for correctness
3. Published to GitHub as separate repositories
4. Deployed to the Servient platform
