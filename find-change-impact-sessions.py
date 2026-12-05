#!/usr/bin/env python3
"""Find ALL sessions that have change-impact.js edits"""
import os
import glob

SESSION_DIR = r"C:\Users\jsmcd\.claude\projects\C--Users-jsmcd-MCP-Servient"

session_files = glob.glob(os.path.join(SESSION_DIR, "*.jsonl"))
session_files = [f for f in session_files if not os.path.basename(f).startswith('agent-')]

print(f"Total session files: {len(session_files)}")

results = []
for f in session_files:
    try:
        with open(f, 'r', encoding='utf-8') as fp:
            content = fp.read()
            count = content.count('change-impact.js')
            if count > 0:
                size = os.path.getsize(f)
                mtime = os.path.getmtime(f)
                results.append((count, os.path.basename(f), size, mtime))
    except Exception as e:
        print(f"Error reading {f}: {e}")

results.sort(key=lambda x: x[3], reverse=True)  # Sort by mtime newest first

print(f"\nSessions with change-impact.js references:")
for count, name, size, mtime in results:
    from datetime import datetime
    dt = datetime.fromtimestamp(mtime)
    print(f"  {count:4d} refs - {dt.strftime('%Y-%m-%d %H:%M')} - {size/1024:.0f}KB - {name[:40]}")
