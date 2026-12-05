#!/usr/bin/env python3
"""Extract change-impact.js edits from ALL 6 sessions"""
import json
import os

SESSION_DIR = r"C:\Users\jsmcd\.claude\projects\C--Users-jsmcd-MCP-Servient"
OUTPUT_DIR = r"C:\Users\jsmcd\MCP\Servient\recovered"

# The 6 sessions with change-impact.js references
SESSIONS = [
    "92514790-7177-474a-aefb-3398f9cd3eeb.jsonl",  # 1128 refs - current
    "db69acdf-0517-4ecb-b86e-342988ac2c7c.jsonl",  # 8 refs
    "1a2bec73-732c-43ac-b008-ea28f7ec639a.jsonl",  # 20 refs
    "c6dca2b3-f6e7-4db3-8829-3f227d8eb2d2.jsonl",  # 19 refs
    "54821a52-4884-4e6c-bdbe-2f22d8aea4e9.jsonl",  # 18 refs
    "faae3262-89e5-4583-88ac-6e5ba9701ff3.jsonl",  # 11 refs - oldest
]

os.makedirs(OUTPUT_DIR, exist_ok=True)

all_edits = []

for session_name in SESSIONS:
    session_path = os.path.join(SESSION_DIR, session_name)
    if not os.path.exists(session_path):
        print(f"MISSING: {session_name}")
        continue

    size = os.path.getsize(session_path) / 1024
    print(f"\nProcessing: {session_name} ({size:.0f}KB)...")

    edits_found = 0
    writes_found = 0

    with open(session_path, 'r', encoding='utf-8') as f:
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

                            if 'change-impact.js' in file_path:
                                timestamp = data.get('timestamp', '')

                                if tool_name == 'Edit':
                                    all_edits.append({
                                        'session': session_name[:8],
                                        'tool': 'Edit',
                                        'old': input_data.get('old_string', ''),
                                        'new': input_data.get('new_string', ''),
                                        'timestamp': timestamp
                                    })
                                    edits_found += 1

                                elif tool_name == 'Write':
                                    all_edits.append({
                                        'session': session_name[:8],
                                        'tool': 'Write',
                                        'content': input_data.get('content', ''),
                                        'timestamp': timestamp
                                    })
                                    writes_found += 1
            except:
                continue

    print(f"  Found {edits_found} Edits, {writes_found} Writes")

print(f"\n{'='*60}")
print(f"TOTAL: {len(all_edits)} operations across {len(SESSIONS)} sessions")

# Save all operations
with open(os.path.join(OUTPUT_DIR, 'all_6_sessions_edits.txt'), 'w', encoding='utf-8') as f:
    for i, edit in enumerate(all_edits):
        f.write(f"\n{'='*80}\n")
        f.write(f"#{i+1} - Session: {edit['session']} - {edit['tool']}\n")
        f.write(f"Timestamp: {edit['timestamp']}\n")
        f.write(f"{'='*80}\n")
        if edit['tool'] == 'Edit':
            f.write(f"OLD:\n{edit['old'][:500]}{'...' if len(edit['old']) > 500 else ''}\n")
            f.write(f"\nNEW:\n{edit['new']}\n")
        else:
            f.write(f"CONTENT ({len(edit['content'])} chars):\n{edit['content'][:2000]}...\n")

# Look for specific patterns we need
patterns = ['cytoscape', 'Cytoscape', 'initGraph', 'renderGraph', 'fetchAndRenderObjectGraph',
            'wireRefTypeFilters', 'REF_TYPE_VOCABULARY', 'openFullScreenGraph', 'transformClustersToGraphFormat']

print("\nSearching for key patterns in older sessions...")
for edit in all_edits:
    code = edit.get('new', '') or edit.get('content', '')
    for p in patterns:
        if p in code and edit['session'] != '92514790':
            print(f"  Found '{p}' in session {edit['session']}")
            break

print(f"\nOutput: {OUTPUT_DIR}/all_6_sessions_edits.txt")
