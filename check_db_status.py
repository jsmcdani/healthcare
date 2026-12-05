#!/usr/bin/env python3
"""
Check actual database status and available collections.
"""
import requests
import json

BASE_URL = "http://localhost:3001"
ORG_ID = "cscsw_full"

def main():
    print("="*60)
    print("DATABASE STATUS CHECK")
    print("="*60)

    headers = {"X-Org-Id": ORG_ID}

    # Check org context
    print("\n1. Org Context:")
    try:
        resp = requests.get(f"{BASE_URL}/api/org/context", timeout=30)
        if resp.status_code == 200:
            data = resp.json()
            print(f"  Current org: {data.get('data', {}).get('orgId')}")
            print(f"  Org details: {json.dumps(data.get('data', {}).get('orgDetails', {}), indent=4)}")
        else:
            print(f"  Error: {resp.status_code}")
    except Exception as e:
        print(f"  Error: {e}")

    # Try metadata ingest status
    print("\n2. Metadata Ingest Status:")
    try:
        resp = requests.get(f"{BASE_URL}/api/metadata/status", headers=headers, timeout=30)
        if resp.status_code == 200:
            data = resp.json()
            print(f"  {json.dumps(data, indent=4)}")
        else:
            print(f"  Status code: {resp.status_code}")
            print(f"  Response: {resp.text[:500]}")
    except Exception as e:
        print(f"  Error: {e}")

    # Check available routes
    print("\n3. Available Metadata Routes:")
    routes = [
        "/api/metadata/collections",
        "/api/haven/collections",
        "/api/haven/status",
        "/api/graph/status",
        "/api/graph/collections"
    ]
    for route in routes:
        try:
            resp = requests.get(f"{BASE_URL}{route}", headers=headers, timeout=10)
            status = "exists" if resp.status_code == 200 else f"404/500: {resp.status_code}"
            print(f"  {route}: {status}")
            if resp.status_code == 200:
                data = resp.json()
                if isinstance(data.get('data'), list):
                    print(f"    Found {len(data.get('data', []))} items")
                elif isinstance(data.get('data'), dict):
                    print(f"    Keys: {list(data.get('data', {}).keys())[:10]}")
        except Exception as e:
            print(f"  {route}: Error - {str(e)[:50]}")

    # Check the analyze endpoint
    print("\n4. Full Analyze Endpoint:")
    try:
        resp = requests.post(
            f"{BASE_URL}/api/technical-debt/analyze",
            headers={**headers, "Content-Type": "application/json"},
            json={"includeRecommendations": False, "maxItems": 10},
            timeout=60
        )
        print(f"  Status: {resp.status_code}")
        if resp.status_code == 200:
            data = resp.json()
            print(f"  Success: {data.get('success')}")
            if data.get('data'):
                d = data['data']
                print(f"  Overall score: {d.get('overallScore')}")
                print(f"  Categories: {list(d.get('debtCategories', {}).keys())}")
        else:
            print(f"  Error: {resp.text[:300]}")
    except Exception as e:
        print(f"  Error: {e}")

    # Try metadata graph summary
    print("\n5. Graph Metadata Summary:")
    try:
        resp = requests.get(f"{BASE_URL}/api/haven/summary", headers=headers, timeout=30)
        if resp.status_code == 200:
            data = resp.json()
            print(f"  {json.dumps(data, indent=4)[:1000]}")
        elif resp.status_code == 404:
            print("  Route not found")
        else:
            print(f"  Status: {resp.status_code}")
    except Exception as e:
        print(f"  Error: {e}")

if __name__ == '__main__':
    main()
