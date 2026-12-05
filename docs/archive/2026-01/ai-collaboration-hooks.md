# AI Collaboration Hooks for Better Productivity

## 1. 🎯 Context Preservation Hooks
Automatically save important context when working on complex features:

```json
"UserPromptSubmit": [
  {
    "hooks": [
      {
        "type": "command",
        "command": "echo '📋 Current context:' && git branch --show-current && git status --short | head -5"
      }
    ]
  }
]
```

## 2. 🔍 Auto-Discovery Hooks
Help me understand your codebase better:

```json
"SessionStart": [
  {
    "hooks": [
      {
        "type": "command",
        "command": "test -f package.json && echo '📦 Dependencies:' && jq -r '.scripts | keys[]' package.json | head -5"
      }
    ]
  }
]
```

## 3. ✅ Validation Hooks
Catch issues before they become problems:

```json
"PostToolUse": [
  {
    "matcher": "Write|Edit|MultiEdit",
    "hooks": [
      {
        "type": "command",
        "command": "if [[ $1 == *.js ]]; then npx eslint --no-ignore $1 2>&1 | grep -E 'error|warning' | head -3 || echo '✅ No linting errors'; fi"
      }
    ]
  }
]
```

## 4. 🚨 Safety Nets
Prevent accidental mistakes:

```json
"PreToolUse": [
  {
    "matcher": "Write",
    "hooks": [
      {
        "type": "command",
        "command": "if [[ $1 == *.env* ]] || [[ $1 == *secret* ]]; then echo '⚠️ WARNING: Sensitive file detected! Review carefully!'; fi"
      }
    ]
  }
]
```

## 5. 📊 Progress Tracking
Monitor long-running tasks:

```json
"PostToolUse": [
  {
    "matcher": "Bash",
    "hooks": [
      {
        "type": "command",
        "command": "if ps aux | grep -q '[n]ode\\|[n]pm'; then echo '🔄 Node processes:' && ps aux | grep '[n]ode\\|[n]pm' | wc -l; fi"
      }
    ]
  }
]
```

## 6. 🔄 Auto-Testing
Run tests after critical changes:

```json
"PostToolUse": [
  {
    "matcher": "Edit|MultiEdit",
    "hooks": [
      {
        "type": "command",
        "command": "if [[ $1 == *Service.js ]]; then echo '🧪 Service changed, running tests...' && npm test -- ${1%.js}.test.js 2>/dev/null | tail -3 || echo 'No tests found'; fi"
      }
    ]
  }
]
```

## 7. 📝 Documentation Reminders
Keep docs in sync:

```json
"PostToolUse": [
  {
    "matcher": "Write",
    "hooks": [
      {
        "type": "command",
        "command": "if [[ $1 == *Service.js ]] || [[ $1 == */api/* ]]; then echo '📚 Remember to update:' && ls -1 README.md CLAUDE.md docs/*.md 2>/dev/null | head -3; fi"
      }
    ]
  }
]
```

## 8. 🎨 Code Quality Gates
Enforce standards automatically:

```json
"PreToolUse": [
  {
    "matcher": "Task",
    "hooks": [
      {
        "type": "command",
        "command": "echo '🎯 Pre-task checks:' && npm run lint 2>&1 | tail -1 && npm run test:unit 2>&1 | tail -1"
      }
    ]
  }
]
```

## 9. 💾 Auto-Backup Critical Files
Save work before major changes:

```json
"PreToolUse": [
  {
    "matcher": "Edit|MultiEdit",
    "hooks": [
      {
        "type": "command",
        "command": "if [[ $1 == *Service.js ]]; then cp $1 $1.backup.$(date +%Y%m%d_%H%M%S) && echo '💾 Backup created'; fi"
      }
    ]
  }
]
```

## 10. 🔗 Dependency Checks
Verify requirements are met:

```json
"SessionStart": [
  {
    "hooks": [
      {
        "type": "command",
        "command": "echo '🔗 Service health:' && curl -s http://localhost:3001/health | jq -r '.status' && docker ps --format 'table {{.Names}}\\t{{.Status}}' | head -4"
      }
    ]
  }
]
```