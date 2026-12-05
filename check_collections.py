#!/usr/bin/env python3
"""
Check what collections exist and their structure.
"""
import requests
import json

BASE_URL = "http://localhost:3001"
ORG_ID = "cscsw_full"

def main():
    print("="*60)
    print("CHECKING DATABASE COLLECTIONS")
    print("="*60)

    # Try to get database stats
    headers = {"X-Org-Id": ORG_ID}

    # Check haven status
    print("\n1. Haven Status:")
    try:
        resp = requests.get(f"{BASE_URL}/api/technical-debt/haven-status", headers=headers, timeout=30)
        if resp.status_code == 200:
            data = resp.json()
            print(f"  Haven available: {data.get('data', {}).get('havenLayerAvailable')}")
            print(f"  Graph stats: {json.dumps(data.get('data', {}).get('graphStats'), indent=4)}")
        else:
            print(f"  Error: {resp.status_code} - {resp.text[:200]}")
    except Exception as e:
        print(f"  Error: {e}")

    # Check field sprawl directly
    print("\n2. Direct Field Sprawl Query:")
    try:
        resp = requests.get(f"{BASE_URL}/api/technical-debt/field-sprawl", headers=headers, timeout=30)
        if resp.status_code == 200:
            data = resp.json()
            print(f"  Success: {data.get('success')}")
            print(f"  Message: {data.get('message')}")
            result = data.get('data', [])
            print(f"  Results: {len(result)} items")
            if result:
                print(f"  First item: {json.dumps(result[0], indent=4)}")
        else:
            print(f"  Error: {resp.status_code} - {resp.text[:300]}")
    except Exception as e:
        print(f"  Error: {e}")

    # Check orphaned fields directly
    print("\n3. Direct Orphaned Fields Query:")
    try:
        resp = requests.get(f"{BASE_URL}/api/technical-debt/orphaned-fields", headers=headers, timeout=30)
        if resp.status_code == 200:
            data = resp.json()
            print(f"  Success: {data.get('success')}")
            print(f"  Message: {data.get('message')}")
            result = data.get('data', [])
            print(f"  Results: {len(result)} items")
            if result:
                print(f"  First item: {json.dumps(result[0], indent=4)}")
        else:
            print(f"  Error: {resp.status_code} - {resp.text[:300]}")
    except Exception as e:
        print(f"  Error: {e}")

    # Check high coupling directly
    print("\n4. Direct High Coupling Query:")
    try:
        resp = requests.get(f"{BASE_URL}/api/technical-debt/high-coupling", headers=headers, timeout=30)
        if resp.status_code == 200:
            data = resp.json()
            print(f"  Success: {data.get('success')}")
            print(f"  Message: {data.get('message')}")
            result = data.get('data', [])
            print(f"  Results: {len(result)} items")
            if result:
                print(f"  First item: {json.dumps(result[0], indent=4)}")
        else:
            print(f"  Error: {resp.status_code} - {resp.text[:300]}")
    except Exception as e:
        print(f"  Error: {e}")

    # Check complex formulas directly
    print("\n5. Direct Complex Formulas Query:")
    try:
        resp = requests.get(f"{BASE_URL}/api/technical-debt/complex-formulas", headers=headers, timeout=30)
        if resp.status_code == 200:
            data = resp.json()
            print(f"  Success: {data.get('success')}")
            print(f"  Message: {data.get('message')}")
            result = data.get('data', [])
            print(f"  Results: {len(result)} items")
            if result:
                print(f"  First item: {json.dumps(result[0], indent=4)}")
        else:
            print(f"  Error: {resp.status_code} - {resp.text[:300]}")
    except Exception as e:
        print(f"  Error: {e}")

    # Check brittle components directly
    print("\n6. Direct Brittle Components Query:")
    try:
        resp = requests.get(f"{BASE_URL}/api/technical-debt/brittle-components", headers=headers, timeout=30)
        if resp.status_code == 200:
            data = resp.json()
            print(f"  Success: {data.get('success')}")
            print(f"  Message: {data.get('message')}")
            result = data.get('data', [])
            print(f"  Results: {len(result)} items")
            if result:
                print(f"  First item: {json.dumps(result[0], indent=4)}")
        else:
            print(f"  Error: {resp.status_code} - {resp.text[:300]}")
    except Exception as e:
        print(f"  Error: {e}")

if __name__ == '__main__':
    main()
