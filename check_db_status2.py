#!/usr/bin/env python3
"""
Check database status with correct org ID.
"""
import requests
import json

BASE_URL = "http://localhost:3001"
# Try both org ID formats
ORG_IDS = ["cscsw_full", "00Dcf000002TDjzEAG"]

def test_with_org(org_id):
    print(f"\n{'='*60}")
    print(f"TESTING WITH ORG ID: {org_id}")
    print('='*60)

    headers = {"X-Org-Id": org_id}

    # Check technical debt summary
    print("\n1. Technical Debt Summary:")
    try:
        resp = requests.get(f"{BASE_URL}/api/technical-debt/summary", headers=headers, timeout=30)
        if resp.status_code == 200:
            data = resp.json()
            print(f"  Success: {data.get('success')}")
            if data.get('data'):
                d = data['data']
                cats = d.get('categories', d.get('debtCategories', {}))
                print(f"  Overall score: {d.get('overallScore')}")
                for cat, cat_data in cats.items():
                    if isinstance(cat_data, dict):
                        items = cat_data.get('items', cat_data.get('issues', []))
                        count = len(items) if isinstance(items, list) else 0
                        print(f"    {cat}: {count} items")
        else:
            print(f"  Error: {resp.status_code}")
    except Exception as e:
        print(f"  Error: {e}")

    # Check haven status
    print("\n2. Haven Status:")
    try:
        resp = requests.get(f"{BASE_URL}/api/technical-debt/haven-status", headers=headers, timeout=30)
        if resp.status_code == 200:
            data = resp.json()
            print(f"  Available: {data.get('data', {}).get('havenLayerAvailable')}")
            stats = data.get('data', {}).get('graphStats', {})
            if stats:
                summary = stats.get('summary', {})
                vertices = summary.get('vertices', [])
                edges = summary.get('edges', [])
                if vertices:
                    print(f"  Vertices: {vertices[:5]}")
                if edges:
                    print(f"  Edges: {edges[:5]}")
                if not vertices and not edges:
                    print("  No graph data found")
        else:
            print(f"  Error: {resp.status_code}")
    except Exception as e:
        print(f"  Error: {e}")

def main():
    for org_id in ORG_IDS:
        test_with_org(org_id)

if __name__ == '__main__':
    main()
