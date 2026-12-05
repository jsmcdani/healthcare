#!/usr/bin/env python3
"""
Extract ALL code from session transcript and reconstruct the final version.
"""
import json
import os

SESSION_FILE = r"C:\Users\jsmcd\.claude\projects\C--Users-jsmcd-MCP-Servient\92514790-7177-474a-aefb-3398f9cd3eeb.jsonl"
OUTPUT_DIR = r"C:\Users\jsmcd\MCP\Servient\recovered"

os.makedirs(OUTPUT_DIR, exist_ok=True)

# Track all edits and Write operations
edits = []
writes = []

print(f"Reading session file...")

with open(SESSION_FILE, 'r', encoding='utf-8') as f:
    line_num = 0
    for line in f:
        line_num += 1
        if line_num % 5000 == 0:
            print(f"  Line {line_num}...")

        try:
            data = json.loads(line.strip())

            if data.get('type') == 'assistant':
                message = data.get('message', {})
                content = message.get('content', [])

                for block in content:
                    if block.get('type') == 'tool_use':
                        tool_name = block.get('name', '')
                        input_data = block.get('input', {})
                        file_path = input_data.get('file_path', '')

                        # Only get change-impact.js
                        if 'change-impact.js' in file_path:
                            if tool_name == 'Edit':
                                edits.append({
                                    'line': line_num,
                                    'old': input_data.get('old_string', ''),
                                    'new': input_data.get('new_string', ''),
                                    'timestamp': data.get('timestamp', '')
                                })
                            elif tool_name == 'Write':
                                writes.append({
                                    'line': line_num,
                                    'content': input_data.get('content', ''),
                                    'timestamp': data.get('timestamp', '')
                                })
        except:
            continue

print(f"\nFound {len(edits)} Edit operations")
print(f"Found {len(writes)} Write operations")

# Save all new_string values (these are the code additions)
print("\nSaving all code fragments...")

with open(os.path.join(OUTPUT_DIR, 'all_edits.txt'), 'w', encoding='utf-8') as f:
    for i, edit in enumerate(edits):
        f.write(f"\n{'='*80}\n")
        f.write(f"EDIT #{i+1} (line {edit['line']}) - {edit['timestamp']}\n")
        f.write(f"{'='*80}\n")
        f.write(f"--- OLD ---\n{edit['old'][:500]}{'...' if len(edit['old']) > 500 else ''}\n")
        f.write(f"\n--- NEW ---\n{edit['new']}\n")

# Save just the new_string values for easier reconstruction
with open(os.path.join(OUTPUT_DIR, 'new_code_only.txt'), 'w', encoding='utf-8') as f:
    for i, edit in enumerate(edits):
        if edit['new'] and len(edit['new']) > 50:  # Skip tiny edits
            f.write(f"\n// === EDIT #{i+1} ===\n")
            f.write(edit['new'])
            f.write("\n")

# If there are Write operations, save the last one (likely the most complete version)
if writes:
    print(f"\nSaving {len(writes)} Write operation(s)...")
    for i, write in enumerate(writes):
        filename = f'write_{i+1}.js'
        with open(os.path.join(OUTPUT_DIR, filename), 'w', encoding='utf-8') as f:
            f.write(write['content'])
        print(f"  Saved {filename} ({len(write['content'])} chars)")

# Try to find the largest/most complete version
all_code = []
for edit in edits:
    if edit['new']:
        all_code.append(edit['new'])

# Find functions that were defined
functions_found = set()
for code in all_code:
    import re
    funcs = re.findall(r'function\s+(\w+)\s*\(', code)
    functions_found.update(funcs)

    # Also find arrow functions assigned to variables
    arrows = re.findall(r'(?:const|let|var)\s+(\w+)\s*=\s*(?:async\s+)?(?:function|\()', code)
    functions_found.update(arrows)

print(f"\nFunctions found in edits: {len(functions_found)}")
for fn in sorted(functions_found):
    print(f"  - {fn}")

print(f"\nOutput saved to: {OUTPUT_DIR}")
print("Check 'all_edits.txt' for complete edit history")
print("Check 'new_code_only.txt' for just the new code")
