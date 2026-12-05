#!/usr/bin/env python3
"""
Extract ALL change-impact.js code from MULTIPLE session transcripts.
Goes back through last 10+ sessions to find the complete working version.
"""
import json
import os
import glob
from datetime import datetime

SESSION_DIR = r"C:\Users\jsmcd\.claude\projects\C--Users-jsmcd-MCP-Servient"
OUTPUT_DIR = r"C:\Users\jsmcd\MCP\Servient\recovered"

os.makedirs(OUTPUT_DIR, exist_ok=True)

# Find all session files (not agent files)
session_files = glob.glob(os.path.join(SESSION_DIR, "*.jsonl"))
# Filter out agent files, keep main session files
session_files = [f for f in session_files if not os.path.basename(f).startswith('agent-')]

print(f"Found {len(session_files)} session files")

# Get file info with modification times
file_info = []
for f in session_files:
    try:
        mtime = os.path.getmtime(f)
        size = os.path.getsize(f)
        file_info.append((f, mtime, size))
    except:
        continue

# Sort by modification time (newest first)
file_info.sort(key=lambda x: x[1], reverse=True)

print("\nSession files (newest first):")
for f, mtime, size in file_info[:15]:
    dt = datetime.fromtimestamp(mtime)
    print(f"  {dt.strftime('%Y-%m-%d %H:%M')} - {size/1024:.0f}KB - {os.path.basename(f)}")

# Track ALL edits and writes across ALL sessions
all_edits = []
all_writes = []
all_functions = set()

# Process each session file (newest first, up to 10 sessions)
for session_file, mtime, size in file_info[:10]:
    session_name = os.path.basename(session_file)
    print(f"\nProcessing: {session_name} ({size/1024:.0f}KB)...")

    edits_in_session = 0
    writes_in_session = 0

    try:
        with open(session_file, 'r', encoding='utf-8') as f:
            line_num = 0
            for line in f:
                line_num += 1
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
                                    timestamp = data.get('timestamp', '')

                                    if tool_name == 'Edit':
                                        all_edits.append({
                                            'session': session_name,
                                            'line': line_num,
                                            'old': input_data.get('old_string', ''),
                                            'new': input_data.get('new_string', ''),
                                            'timestamp': timestamp,
                                            'session_mtime': mtime
                                        })
                                        edits_in_session += 1

                                    elif tool_name == 'Write':
                                        all_writes.append({
                                            'session': session_name,
                                            'line': line_num,
                                            'content': input_data.get('content', ''),
                                            'timestamp': timestamp,
                                            'session_mtime': mtime
                                        })
                                        writes_in_session += 1
                except:
                    continue

    except Exception as e:
        print(f"  Error reading: {e}")
        continue

    print(f"  Found {edits_in_session} edits, {writes_in_session} writes")

print(f"\n{'='*60}")
print(f"TOTAL: {len(all_edits)} edits, {len(all_writes)} writes across all sessions")

# Search for key functions we need
key_functions = [
    'initCytoscape', 'renderGraph', 'initGraph', 'fetchAndRenderGraph',
    'fetchAndRenderObjectGraph', 'wireRefTypeFilters', 'applyRefTypeFilter',
    'openFullScreenGraph', 'showGraphMessage', 'updateGraphStats',
    'transformCachedToGraphFormat', 'transformClustersToGraphFormat',
    'REF_TYPE_VOCABULARY', 'INBOUND', 'OUTBOUND'
]

print(f"\nSearching for key functions/patterns...")
found_patterns = {}

for edit in all_edits:
    new_code = edit['new']
    for pattern in key_functions:
        if pattern in new_code and pattern not in found_patterns:
            found_patterns[pattern] = {
                'session': edit['session'],
                'timestamp': edit['timestamp'],
                'snippet': new_code[:200] + '...' if len(new_code) > 200 else new_code
            }

print(f"\nFound {len(found_patterns)} key patterns:")
for pattern, info in found_patterns.items():
    print(f"  {pattern}: in {info['session']}")

# Save all edits with session info
print("\nSaving all extracted code...")

with open(os.path.join(OUTPUT_DIR, 'all_sessions_edits.txt'), 'w', encoding='utf-8') as f:
    for i, edit in enumerate(all_edits):
        f.write(f"\n{'='*80}\n")
        f.write(f"EDIT #{i+1} - Session: {edit['session']}\n")
        f.write(f"Timestamp: {edit['timestamp']}\n")
        f.write(f"{'='*80}\n")
        f.write(f"--- OLD (first 300 chars) ---\n{edit['old'][:300]}\n")
        f.write(f"\n--- NEW ---\n{edit['new']}\n")

# Save all Write operations (full file writes)
if all_writes:
    print(f"\nSaving {len(all_writes)} Write operations...")
    # Sort by timestamp/mtime to find most recent
    all_writes.sort(key=lambda x: x.get('session_mtime', 0), reverse=True)

    for i, write in enumerate(all_writes):
        filename = f'write_session_{i+1}_{write["session"][:8]}.js'
        filepath = os.path.join(OUTPUT_DIR, filename)
        with open(filepath, 'w', encoding='utf-8') as f:
            f.write(write['content'])
        print(f"  Saved {filename} ({len(write['content'])} chars)")

# Extract and concatenate all new code that has key patterns
print("\nExtracting code with graph/cytoscape/cache patterns...")
graph_code = []
for edit in all_edits:
    new_code = edit['new']
    # Look for graph-related code
    if any(p in new_code.lower() for p in ['cytoscape', 'graph', 'initgraph', 'rendergraph', 'vocabulary', 'reftype', 'inbound', 'outbound', 'full.*analyze', 'cache.*first']):
        graph_code.append({
            'session': edit['session'],
            'code': new_code
        })

with open(os.path.join(OUTPUT_DIR, 'graph_related_code.txt'), 'w', encoding='utf-8') as f:
    for i, item in enumerate(graph_code):
        f.write(f"\n{'='*80}\n")
        f.write(f"GRAPH CODE #{i+1} - Session: {item['session']}\n")
        f.write(f"{'='*80}\n")
        f.write(item['code'])
        f.write("\n")

print(f"\nSaved {len(graph_code)} graph-related code blocks to graph_related_code.txt")

# Find the largest/most complete code blocks
print("\nLargest code blocks found:")
large_blocks = sorted(all_edits, key=lambda x: len(x['new']), reverse=True)[:10]
for i, edit in enumerate(large_blocks):
    print(f"  {i+1}. {len(edit['new'])} chars - {edit['session'][:20]}...")

print(f"\nOutput saved to: {OUTPUT_DIR}")
print("Files created:")
print("  - all_sessions_edits.txt (all edits from all sessions)")
print("  - graph_related_code.txt (code with graph/cache/reftype patterns)")
print("  - write_session_*.js (any full file writes found)")
