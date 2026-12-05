#!/usr/bin/env python3
"""
Extract all Edit operations from Claude session transcript for change-impact.js
Build a document showing all changes made during the session.
"""

import json
import re
from pathlib import Path
from datetime import datetime

SESSION_FILE = r"C:\Users\jsmcd\.claude\projects\C--Users-jsmcd-MCP-Servient\92514790-7177-474a-aefb-3398f9cd3eeb.jsonl"
OUTPUT_FILE = r"C:\Users\jsmcd\MCP\Servient\SESSION_EDITS_RECOVERY.md"

def extract_edits():
    edits = []

    print(f"Reading session file: {SESSION_FILE}")

    with open(SESSION_FILE, 'r', encoding='utf-8') as f:
        line_num = 0
        for line in f:
            line_num += 1
            if line_num % 10000 == 0:
                print(f"Processing line {line_num}...")

            try:
                data = json.loads(line.strip())

                # Look for assistant messages with tool_use
                if data.get('type') == 'assistant':
                    message = data.get('message', {})
                    content = message.get('content', [])

                    for block in content:
                        if block.get('type') == 'tool_use' and block.get('name') == 'Edit':
                            input_data = block.get('input', {})
                            file_path = input_data.get('file_path', '')

                            # Only get change-impact.js edits
                            if 'change-impact.js' in file_path:
                                edits.append({
                                    'line_num': line_num,
                                    'timestamp': data.get('timestamp', ''),
                                    'file_path': file_path,
                                    'old_string': input_data.get('old_string', ''),
                                    'new_string': input_data.get('new_string', ''),
                                })
                                print(f"Found Edit at line {line_num}")

            except json.JSONDecodeError:
                continue
            except Exception as e:
                continue

    return edits

def build_document(edits):
    print(f"\nFound {len(edits)} Edit operations for change-impact.js")

    doc = f"""# Session Edit Recovery Document
Generated: {datetime.now().isoformat()}
Session File: {SESSION_FILE}

## Summary
Total Edit operations on change-impact.js: {len(edits)}

## All Edits (in order)

"""

    for i, edit in enumerate(edits, 1):
        doc += f"""
---
### Edit #{i}
**Line:** {edit['line_num']}
**Timestamp:** {edit['timestamp']}
**File:** {edit['file_path']}

#### OLD STRING:
```javascript
{edit['old_string'][:2000]}{'...[TRUNCATED]' if len(edit['old_string']) > 2000 else ''}
```

#### NEW STRING:
```javascript
{edit['new_string'][:5000]}{'...[TRUNCATED]' if len(edit['new_string']) > 5000 else ''}
```

"""

    return doc

def main():
    edits = extract_edits()

    if edits:
        doc = build_document(edits)

        with open(OUTPUT_FILE, 'w', encoding='utf-8') as f:
            f.write(doc)

        print(f"\nDocument written to: {OUTPUT_FILE}")
        print(f"Total edits recovered: {len(edits)}")

        # Also write the raw new_string values to a separate file for easy copy-paste
        code_file = r"C:\Users\jsmcd\MCP\Servient\SESSION_CODE_BLOCKS.txt"
        with open(code_file, 'w', encoding='utf-8') as f:
            for i, edit in enumerate(edits, 1):
                f.write(f"\n\n{'='*80}\n")
                f.write(f"EDIT #{i} - NEW CODE\n")
                f.write(f"{'='*80}\n\n")
                f.write(edit['new_string'])

        print(f"Code blocks written to: {code_file}")
    else:
        print("No edits found!")

if __name__ == '__main__':
    main()
