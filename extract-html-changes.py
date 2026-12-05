#!/usr/bin/env python3
"""
Extract ALL change-impact.html edits from session transcripts.
"""
import json
import os
import glob

SESSION_DIR = r"C:\Users\jsmcd\.claude\projects\C--Users-jsmcd-MCP-Servient"
OUTPUT_DIR = r"C:\Users\jsmcd\MCP\Servient\recovered"

os.makedirs(OUTPUT_DIR, exist_ok=True)

# Find all session files
session_files = glob.glob(os.path.join(SESSION_DIR, "*.jsonl"))
session_files = [f for f in session_files if not os.path.basename(f).startswith('agent-')]

print(f"Found {len(session_files)} session files")

# Track ALL edits and writes
all_edits = []
all_writes = []

# Process each session file (newest first, up to 10 sessions)
file_info = []
for f in session_files:
    try:
        mtime = os.path.getmtime(f)
        size = os.path.getsize(f)
        file_info.append((f, mtime, size))
    except:
        continue

file_info.sort(key=lambda x: x[1], reverse=True)

for session_file, mtime, size in file_info[:10]:
    session_name = os.path.basename(session_file)
    print(f"Processing: {session_name}...")

    try:
        with open(session_file, 'r', encoding='utf-8') as f:
            for line in f:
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

                                # Get change-impact.html edits
                                if 'change-impact.html' in file_path:
                                    timestamp = data.get('timestamp', '')

                                    if tool_name == 'Edit':
                                        all_edits.append({
                                            'session': session_name,
                                            'old': input_data.get('old_string', ''),
                                            'new': input_data.get('new_string', ''),
                                            'timestamp': timestamp
                                        })

                                    elif tool_name == 'Write':
                                        all_writes.append({
                                            'session': session_name,
                                            'content': input_data.get('content', ''),
                                            'timestamp': timestamp
                                        })
                except:
                    continue

    except Exception as e:
        print(f"  Error: {e}")
        continue

print(f"\nTotal: {len(all_edits)} edits, {len(all_writes)} writes for change-impact.html")

# Save all HTML edits
with open(os.path.join(OUTPUT_DIR, 'html_edits.txt'), 'w', encoding='utf-8') as f:
    for i, edit in enumerate(all_edits):
        f.write(f"\n{'='*80}\n")
        f.write(f"HTML EDIT #{i+1} - {edit['session']}\n")
        f.write(f"{'='*80}\n")
        f.write(f"--- OLD (first 500 chars) ---\n{edit['old'][:500]}\n")
        f.write(f"\n--- NEW ---\n{edit['new']}\n")

# Search for key HTML patterns
key_patterns = [
    'refTypeFilters', 'graphViewSection', 'impactGraphContainer',
    'runFullAnalysisBtn', 'inlineAnalyzeBtn', 'depthOption',
    'REF_TYPE', 'INBOUND', 'OUTBOUND', 'cytoscape'
]

print(f"\nSearching for key HTML patterns...")
found = {}
for edit in all_edits:
    for pattern in key_patterns:
        if pattern.lower() in edit['new'].lower() and pattern not in found:
            found[pattern] = edit['new'][:200]

print(f"Found {len(found)} key patterns in HTML edits")
for p in found:
    print(f"  - {p}")

print(f"\nOutput saved to: {OUTPUT_DIR}/html_edits.txt")
