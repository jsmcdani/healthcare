# 🚀 Claude Salesforce Cloud Assistant

An intelligent output style system for Claude Code that enhances Salesforce development, administration, and debugging workflows directly in your cloud instance.

## 🎯 Overview

This output style transforms Claude Code into a specialized Salesforce assistant with four distinct modes:

1. **⚡ Developer Mode** - Apex development, SOQL optimization, LWC creation
2. **⚙️ Admin Mode** - Configuration, Flow building, validation rules, permissions
3. **🔍 Debug Mode** - Log analysis, error tracking, performance debugging  
4. **🏗️ Architect Mode** - System design, data modeling, integration patterns

## 🔧 Installation

1. Copy the output styles to your Claude Code configuration:
   ```bash
   cp salesforce-cloud-assistant.json ~/.claude/output-styles/
   ```

2. Install the assistant module:
   ```bash
   npm install ./claude-salesforce-assistant.js
   ```

3. Configure your Servient connection (optional):
   ```javascript
   // In your .env file
   SERVIENT_URL=http://localhost:3001
   SALESFORCE_ORG=your-org-alias
   ```

## 💻 Usage

### Quick Start

```javascript
import ClaudeSalesforceAssistant from './claude-salesforce-assistant.js';

const assistant = new ClaudeSalesforceAssistant();

// Set mode
assistant.setMode('developer'); // or 'admin', 'debug', 'architect'

// Process input
const result = await assistant.process('Create an Apex trigger for Account');
console.log(result);
```

### Mode-Specific Examples

#### Developer Mode
```javascript
assistant.setMode('developer');

// Generate Apex class with test
await assistant.process('Create an Apex class for processing Opportunities', {
  className: 'OpportunityProcessor',
  withSharing: true,
  includeTest: true
});

// Optimize SOQL
await assistant.process('SELECT * FROM Account WHERE CreatedDate = TODAY');
```

#### Admin Mode
```javascript
assistant.setMode('admin');

// Create validation rule
await assistant.process('Create validation rule: Account Revenue must be greater than 0');

// Document Flow
await assistant.process('Document flow for Lead conversion process');
```

#### Debug Mode
```javascript
assistant.setMode('debug');

// Analyze debug log
await assistant.process(debugLogContent);

// Performance analysis
await assistant.process('Analyze SOQL performance for Account queries');
```

#### Architect Mode
```javascript
assistant.setMode('architect');

// Analyze data model
await assistant.process('Review data model for Order Management');

// Technical debt assessment
await assistant.process('Assess technical debt in Sales Cloud implementation');
```

## 🎨 Output Formats

Each mode has its own optimized output format:

### Developer Mode Output
```apex
📝 Generated Code:
public with sharing class AccountProcessor {
    // Implementation
}

🧪 Test Class:
@isTest
private class AccountProcessorTest {
    // Test implementation
}

⚡ Optimizations:
  • Use bulk operations
  • Add error handling
  • Implement logging
```

### Debug Mode Output
```
🔍 Debug Analysis:
  Lines Analyzed: 1543
  
❌ Exceptions Found:
  • System.NullPointerException at line 42
  • FIELD_CUSTOM_VALIDATION_EXCEPTION at line 78

⚡ Performance Metrics:
  SOQL Queries: 45/100
  DML Statements: 8/150
  CPU Time: 2341/10000ms

💡 Suggested Fixes:
  1. Add null check before accessing record.Field__c
  2. Bulk query outside of loop
```

## ⚙️ Configuration

### Global Settings
Edit `salesforce-cloud-assistant.json` to customize:
- API versions
- Code coverage thresholds
- Output formatting preferences
- Auto-action behaviors

### Shortcuts
Use shortcuts for quick mode switching:
```javascript
assistant.setMode('dev');   // → developer
assistant.setMode('adm');   // → admin  
assistant.setMode('dbg');   // → debug
assistant.setMode('arch');  // → architect
```

## 🔗 Integration with Servient

The assistant integrates seamlessly with your Servient platform:

```javascript
// Automatic workflow conversion
assistant.setMode('admin');
const result = await assistant.process('Convert workflow rule to Flow', {
  useServient: true,
  workflowId: 'WF-001'
});

// Metadata analysis
assistant.setMode('architect');
const analysis = await assistant.process('Analyze org metadata', {
  useServient: true,
  includeComplexity: true
});
```

## 📊 Features by Mode

| Mode | Features |
|------|----------|
| **Developer** | • Apex generation<br>• Test class creation<br>• SOQL optimization<br>• LWC scaffolding<br>• Governor limit checking |
| **Admin** | • Validation rules<br>• Flow documentation<br>• Permission analysis<br>• Formula building<br>• Configuration validation |
| **Debug** | • Log parsing<br>• Error extraction<br>• Performance metrics<br>• Stack trace analysis<br>• Fix suggestions |
| **Architect** | • Data model analysis<br>• ERD generation<br>• Pattern identification<br>• Technical debt assessment<br>• Complexity scoring |

## 🚀 Advanced Usage

### Custom Templates
Add your own templates to the configuration:

```javascript
// In salesforce-cloud-assistant.json
"templates": {
  "custom_pattern": "// Your custom template here"
}
```

### Context Persistence
The assistant maintains context across interactions:

```javascript
// First interaction
await assistant.process('Create Account trigger');

// Second interaction uses context from first
await assistant.process('Add test methods for the trigger');
```

### Batch Processing
Process multiple items efficiently:

```javascript
const items = [
  'Optimize SOQL in AccountTrigger',
  'Add error handling to OpportunityHandler',
  'Generate test for LeadProcessor'
];

for (const item of items) {
  const result = await assistant.process(item);
  console.log(result);
}
```

## 📝 Examples

### Complete Workflow: Debug to Fix
```javascript
// 1. Switch to debug mode
assistant.setMode('debug');

// 2. Analyze the error
const analysis = await assistant.process(errorLog);

// 3. Switch to developer mode
assistant.setMode('developer');

// 4. Generate the fix
const fix = await assistant.process(`Fix: ${analysis.suggestions[0]}`);

// 5. Generate test for the fix
const test = await assistant.process('Generate test for the fix');
```

## 🤝 Contributing

Feel free to extend the assistant with:
- Additional modes
- Custom templates
- Integration endpoints
- Output formatters

## 📄 License

MIT

## 🙏 Credits

Built by the Claude & User power team for enhanced Salesforce development productivity!