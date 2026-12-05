#!/usr/bin/env python3
"""
Check if global metadata collections exist and have data.
"""
import requests
import json

BASE_URL = "http://localhost:3001"
ORG_ID = "cscsw_full"

def main():
    print("="*60)
    print("CHECKING GLOBAL METADATA COLLECTIONS")
    print("="*60)

    headers = {"X-Org-Id": ORG_ID, "Content-Type": "application/json"}

    # Try a simple AQL query to check what collections exist
    print("\n1. Check metadata_fields collection:")
    try:
        # Use the haven query endpoint directly
        resp = requests.post(
            f"{BASE_URL}/api/haven/query",
            headers=headers,
            json={
                "aql": "FOR f IN metadata_fields FILTER f.orgId == @orgId LIMIT 3 RETURN { name: f.name, qualifiedApiName: f.qualifiedApiName, parentObject: f.parentObject, custom: f.custom }",
                "bindVars": {"orgId": ORG_ID}
            },
            timeout=30
        )
        if resp.status_code == 200:
            data = resp.json()
            print(f"  Success: {data.get('success')}")
            result = data.get('data', [])
            print(f"  Results: {len(result)} items")
            if result:
                for item in result[:3]:
                    print(f"    - {json.dumps(item)}")
        else:
            print(f"  Status: {resp.status_code}")
            print(f"  Response: {resp.text[:300]}")
    except Exception as e:
        print(f"  Error: {e}")

    # Check metadata_objects
    print("\n2. Check metadata_objects collection:")
    try:
        resp = requests.post(
            f"{BASE_URL}/api/haven/query",
            headers=headers,
            json={
                "aql": "FOR obj IN metadata_objects FILTER obj.orgId == @orgId LIMIT 3 RETURN { name: obj.qualifiedApiName }",
                "bindVars": {"orgId": ORG_ID}
            },
            timeout=30
        )
        if resp.status_code == 200:
            data = resp.json()
            print(f"  Success: {data.get('success')}")
            result = data.get('data', [])
            print(f"  Results: {len(result)} items")
            if result:
                for item in result[:3]:
                    print(f"    - {json.dumps(item)}")
        else:
            print(f"  Status: {resp.status_code}")
            print(f"  Response: {resp.text[:300]}")
    except Exception as e:
        print(f"  Error: {e}")

    # Check edges collection
    print(f"\n3. Check org_{ORG_ID}_edges collection:")
    try:
        resp = requests.post(
            f"{BASE_URL}/api/haven/query",
            headers=headers,
            json={
                "aql": f"FOR e IN org_{ORG_ID}_edges LIMIT 3 RETURN {{ from: e._from, to: e._to }}",
                "bindVars": {}
            },
            timeout=30
        )
        if resp.status_code == 200:
            data = resp.json()
            print(f"  Success: {data.get('success')}")
            result = data.get('data', [])
            print(f"  Results: {len(result)} items")
        else:
            print(f"  Status: {resp.status_code}")
            err_text = resp.text[:300]
            print(f"  Response: {err_text}")
    except Exception as e:
        print(f"  Error: {e}")

    # Try listing all collections
    print("\n4. List all collections:")
    try:
        resp = requests.get(f"{BASE_URL}/api/haven/collections", headers=headers, timeout=30)
        if resp.status_code == 200:
            data = resp.json()
            colls = data.get('data', data.get('collections', []))
            print(f"  Found {len(colls) if isinstance(colls, list) else 'unknown'} collections")
            if isinstance(colls, list):
                # Filter for metadata-related
                meta_colls = [c for c in colls if isinstance(c, str) and ('metadata' in c.lower() or 'org_' in c.lower())]
                print(f"  Metadata collections: {meta_colls[:10]}")
        elif resp.status_code == 404:
            print("  Endpoint not found")
        else:
            print(f"  Status: {resp.status_code}")
    except Exception as e:
        print(f"  Error: {e}")

if __name__ == '__main__':
    main()
