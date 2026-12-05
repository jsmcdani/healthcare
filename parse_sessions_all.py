#!/usr/bin/env python3
"""
Parse Claude session files to extract ALL Edit/Write operations.
"""
import json
import os
from collections import defaultdict

SESSION_DIR = r"C:\Users\jsmcd\.claude\projects\C--Users-jsmcd-MCP-Servient"

# Recent session files (Jan 14-16)
SESSIONS = [
    "6481825d-f860-4994-8a2c-4fab5708b894.jsonl",  # Jan 14 11:49
    "dcfc657c-6443-47aa-a8b8-4b3df7414480.jsonl",  # Jan 14 13:39
    "11c0f8bb-7771-46db-97c3-290f4275c8c8.jsonl",  # Jan 14 15:34
]

# Keywords to filter for relevant files
RELEVANT_KEYWORDS = [
    'technical-debt', 'tech-debt', 'debt', 'recipe',
    'metadata-analytics', 'TechnicalDebt', '.html', '.js',
    'routes', 'api'
]

def is_relevant(file_path):
    """Check if file is relevant to our search."""
    if not file_path:
        return False
    fp_lower = file_path.lower()
    return any(kw.lower() in fp_lower for kw in RELEVANT_KEYWORDS)

def parse_session(filepath):
    """Parse a session file and extract Edit/Write operations."""
    edits = []

    try:
        with open(filepath, 'r', encoding='utf-8', errors='ignore') as f:
            for line_num, line in enumerate(f, 1):
                try:
                    entry = json.loads(line.strip())

                    # Look for tool uses
                    if entry.get('type') == 'assistant':
                        message = entry.get('message', {})
                        content = message.get('content', [])

                        if isinstance(content, list):
                            for block in content:
                                if isinstance(block, dict) and block.get('type') == 'tool_use':
                                    tool_name = block.get('name', '')
                                    tool_input = block.get('input', {})

                                    if tool_name in ['Edit', 'Write']:
                                        file_path = tool_input.get('file_path', '')

                                        if is_relevant(file_path):
                                            edits.append({
                                                'line': line_num,
                                                'tool': tool_name,
                                                'file': file_path,
                                                'old_string': tool_input.get('old_string', '')[:300] if tool_name == 'Edit' else None,
                                                'new_string': tool_input.get('new_string', '')[:1000] if tool_name == 'Edit' else None,
                                                'content_preview': tool_input.get('content', '')[:2000] if tool_name == 'Write' else None
                                            })
                except json.JSONDecodeError:
                    continue
                except Exception as e:
                    continue
    except Exception as e:
        print(f"Error reading {filepath}: {e}")

    return edits

def main():
    print("="*80)
    print("ALL RELEVANT EDITS FROM SESSIONS")
    print("="*80)

    all_edits = []
    files_edited = defaultdict(list)

    for session_file in SESSIONS:
        filepath = os.path.join(SESSION_DIR, session_file)
        if os.path.exists(filepath):
            print(f"\nParsing: {session_file}")
            edits = parse_session(filepath)
            print(f"  Found {len(edits)} relevant edits")

            for edit in edits:
                edit['session'] = session_file
                all_edits.append(edit)
                files_edited[edit['file']].append(edit)

    # Summary by file
    print("\n" + "="*80)
    print("FILES EDITED (with edit counts)")
    print("="*80)

    for filepath, edits in sorted(files_edited.items(), key=lambda x: -len(x[1])):
        print(f"\n{filepath}: {len(edits)} edits")

    # Show Write operations (full file content)
    print("\n" + "="*80)
    print("WRITE OPERATIONS (full file writes)")
    print("="*80)

    writes = [e for e in all_edits if e['tool'] == 'Write']
    for i, edit in enumerate(writes, 1):
        print(f"\n--- Write #{i} ---")
        print(f"Session: {edit['session']}")
        print(f"File: {edit['file']}")
        print(f"Content preview:")
        print(edit['content_preview'][:1500] if edit['content_preview'] else "(empty)")
        print("...")

    # Show Edit operations for key files
    print("\n" + "="*80)
    print("EDIT OPERATIONS ON RECIPES AND API ROUTES")
    print("="*80)

    key_edits = [e for e in all_edits if e['tool'] == 'Edit' and
                 ('recipe' in e['file'].lower() or 'routes' in e['file'].lower() or 'api' in e['file'].lower())]

    for i, edit in enumerate(key_edits, 1):
        print(f"\n--- Edit #{i} ---")
        print(f"Session: {edit['session']}")
        print(f"File: {edit['file']}")
        print(f"Old: {edit['old_string'][:150]}..." if edit['old_string'] else "Old: (empty)")
        print(f"New: {edit['new_string'][:300]}..." if edit['new_string'] else "New: (empty)")

if __name__ == '__main__':
    main()
