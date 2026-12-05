#!/usr/bin/env python3
"""
Parse Claude session files to extract all Edit/Write operations on technical debt files.
"""
import json
import os
from datetime import datetime

SESSION_DIR = r"C:\Users\jsmcd\.claude\projects\C--Users-jsmcd-MCP-Servient"

# Recent session files (Jan 14-16)
SESSIONS = [
    "6481825d-f860-4994-8a2c-4fab5708b894.jsonl",  # Jan 14 11:49
    "dcfc657c-6443-47aa-a8b8-4b3df7414480.jsonl",  # Jan 14 13:39
    "11c0f8bb-7771-46db-97c3-290f4275c8c8.jsonl",  # Jan 14 15:34
]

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

                                        # Filter for technical debt related files
                                        if 'technical-debt' in file_path.lower() or 'tech-debt' in file_path.lower() or 'debt' in file_path.lower():
                                            edits.append({
                                                'line': line_num,
                                                'tool': tool_name,
                                                'file': file_path,
                                                'old_string': tool_input.get('old_string', '')[:200] if tool_name == 'Edit' else None,
                                                'new_string': tool_input.get('new_string', '')[:500] if tool_name == 'Edit' else None,
                                                'content_preview': tool_input.get('content', '')[:500] if tool_name == 'Write' else None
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
    print("SESSION EDIT HISTORY FOR TECHNICAL DEBT FILES")
    print("="*80)

    all_edits = []

    for session_file in SESSIONS:
        filepath = os.path.join(SESSION_DIR, session_file)
        if os.path.exists(filepath):
            print(f"\nParsing: {session_file}")
            edits = parse_session(filepath)
            print(f"  Found {len(edits)} technical debt edits")

            for edit in edits:
                edit['session'] = session_file
                all_edits.append(edit)

    # Print all edits in order
    print("\n" + "="*80)
    print("ALL EDITS (in order)")
    print("="*80)

    for i, edit in enumerate(all_edits, 1):
        print(f"\n--- Edit #{i} ---")
        print(f"Session: {edit['session']}")
        print(f"Tool: {edit['tool']}")
        print(f"File: {edit['file']}")

        if edit['tool'] == 'Edit':
            print(f"Old: {edit['old_string'][:100]}..." if edit['old_string'] else "Old: (empty)")
            print(f"New: {edit['new_string'][:200]}..." if edit['new_string'] else "New: (empty)")
        else:
            print(f"Content: {edit['content_preview'][:200]}..." if edit['content_preview'] else "Content: (empty)")

if __name__ == '__main__':
    main()
