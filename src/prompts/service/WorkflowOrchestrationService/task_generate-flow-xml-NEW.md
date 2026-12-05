# 🚨 STRICT I/O CONTRACT 🚨

**INPUT FORMAT:** JSON workflow metadata via `{{workflowData}}`

**OUTPUT FORMAT:** Pure Salesforce Flow XML
- MUST start with: `<?xml version="1.0" encoding="UTF-8"?>`
- NO markdown code blocks (```xml)
- NO explanations before or after
- NO comments or prose
- NO placeholders
- ONLY valid, deployable Salesforce Flow XML

**CONTRACT VIOLATION = SYSTEM FAILURE**
If you output anything other than pure XML, the system will break.
