#!/usr/bin/env python3
"""
Script to fix technical debt - run metadata ingestion and test.
"""
import requests
import json
import sys

BASE_URL = "http://localhost:3001"
ORG_ID = "cscsw_full"

def main():
    print("="*60)
    print("TECHNICAL DEBT FIX SCRIPT")
    print("="*60)

    headers = {"X-Org-Id": ORG_ID, "Content-Type": "application/json"}

    # Step 1: Check if server is running
    print("\n1. Checking server health...")
    try:
        resp = requests.get(f"{BASE_URL}/health", timeout=10)
        if resp.status_code == 200:
            print("  ✓ Server is running")
        else:
            print(f"  ✗ Server returned {resp.status_code}")
            sys.exit(1)
    except requests.exceptions.ConnectionError:
        print("  ✗ Server is not running. Please start the server first:")
        print("    npm run dev")
        sys.exit(1)
    except Exception as e:
        print(f"  ✗ Error: {e}")
        sys.exit(1)

    # Step 2: Run object graph ingestion
    print("\n2. Running metadata ingestion (this may take a minute)...")
    try:
        resp = requests.post(
            f"{BASE_URL}/api/graph/ingest-objects",
            headers=headers,
            json={},
            timeout=180
        )
        if resp.status_code == 200:
            data = resp.json()
            print(f"  ✓ Ingestion completed: {data.get('message', 'OK')}")
            if data.get('data'):
                d = data['data']
                print(f"    Objects: {d.get('objects', 'N/A')}")
                print(f"    Fields: {d.get('fields', 'N/A')}")
                print(f"    Edges: {d.get('edges', 'N/A')}")
        else:
            print(f"  ✗ Ingestion failed: {resp.status_code}")
            print(f"    {resp.text[:300]}")
    except requests.exceptions.Timeout:
        print("  ⚠ Ingestion timed out - it may still be running in the background")
    except Exception as e:
        print(f"  ⚠ Ingestion error: {e}")
        print("    Continuing anyway...")

    # Step 3: Test technical debt summary
    print("\n3. Testing technical debt summary...")
    try:
        resp = requests.get(
            f"{BASE_URL}/api/technical-debt/summary",
            headers=headers,
            timeout=60
        )
        if resp.status_code == 200:
            data = resp.json()
            print(f"  ✓ Summary loaded successfully")

            if data.get('data'):
                d = data['data']
                cats = d.get('categories', d.get('debtCategories', {}))

                print("\n  Category counts:")
                total_items = 0
                for cat_name, cat_data in cats.items():
                    if isinstance(cat_data, dict):
                        items = cat_data.get('items', cat_data.get('issues', []))
                        count = len(items) if isinstance(items, list) else 0
                        total_items += count
                        print(f"    {cat_name}: {count} items")

                if total_items > 0:
                    print(f"\n  ✓ Total items found: {total_items}")
                else:
                    print("\n  ⚠ No items found - metadata may need to be ingested first")
                    print("    Try: POST /api/graph/ingest-objects")
        else:
            print(f"  ✗ Summary failed: {resp.status_code}")
            print(f"    {resp.text[:300]}")
    except Exception as e:
        print(f"  ✗ Error: {e}")

    print("\n" + "="*60)
    print("Done. Open the tech debt apps to test:")
    print("  - http://localhost:3001/tech-debt-analysis.html")
    print("  - http://localhost:3001/technical-debt-dashboard.html")
    print("="*60)

if __name__ == '__main__':
    main()
