#!/usr/bin/env python3
"""
Test technical debt API and recipe execution.
"""
import requests
import json
import sys

BASE_URL = "http://localhost:3001"
ORG_ID = "cscsw_full"

def test_endpoint(name, url, headers=None):
    """Test an endpoint and return results."""
    print(f"\n{'='*60}")
    print(f"Testing: {name}")
    print(f"URL: {url}")
    print('='*60)

    try:
        resp = requests.get(url, headers=headers or {}, timeout=30)
        print(f"Status: {resp.status_code}")

        if resp.status_code == 200:
            try:
                data = resp.json()
                print(f"Success: {data.get('success', 'N/A')}")

                if 'data' in data:
                    d = data['data']

                    # Check overall score
                    if 'overallScore' in d:
                        print(f"Overall Score: {d['overallScore']}")

                    # Check categories
                    if 'categories' in d:
                        print("\nCategories:")
                        for cat, cat_data in d['categories'].items():
                            if isinstance(cat_data, dict):
                                count = cat_data.get('count', len(cat_data.get('items', cat_data.get('issues', []))))
                                print(f"  {cat}: {count} items")

                                # Show first item's fields
                                items = cat_data.get('items', cat_data.get('issues', []))
                                if items and len(items) > 0:
                                    first = items[0]
                                    fields = list(first.keys()) if isinstance(first, dict) else []
                                    print(f"    Fields: {fields}")
                                    if 'component' in first:
                                        print(f"    First component: {first['component']}")

                return True, data
            except json.JSONDecodeError as e:
                print(f"JSON Error: {e}")
                print(f"Response: {resp.text[:500]}")
                return False, None
        else:
            print(f"Error response: {resp.text[:500]}")
            return False, None

    except requests.exceptions.ConnectionError:
        print("ERROR: Cannot connect to server. Is it running?")
        return False, None
    except Exception as e:
        print(f"ERROR: {e}")
        return False, None


def main():
    print("Technical Debt API Test Suite")
    print("="*60)

    # Test health first
    success, _ = test_endpoint("Health Check", f"{BASE_URL}/health")
    if not success:
        print("\nServer not running. Please start the server first.")
        sys.exit(1)

    # Test technical debt summary
    headers = {"X-Org-Id": ORG_ID}
    success, data = test_endpoint(
        "Technical Debt Summary",
        f"{BASE_URL}/api/technical-debt/summary",
        headers
    )

    if success and data:
        # Validate expected structure
        print("\n" + "="*60)
        print("VALIDATION RESULTS")
        print("="*60)

        issues = []
        d = data.get('data', {})

        # Check for required categories
        required_cats = ['brittleComponents', 'fieldSprawl', 'orphanedFields',
                        'complexFormulas', 'highCoupling', 'apexCodeQuality',
                        'flowQuality', 'validationRuleQuality']

        cats = d.get('categories', {})
        for cat in required_cats:
            if cat not in cats:
                issues.append(f"Missing category: {cat}")
            else:
                cat_data = cats[cat]
                items = cat_data.get('items', cat_data.get('issues', []))

                # Check if items have 'component' field
                if items and len(items) > 0:
                    first = items[0]
                    if isinstance(first, dict) and 'component' not in first:
                        issues.append(f"{cat}: items missing 'component' field (has: {list(first.keys())})")

        if issues:
            print("\nISSUES FOUND:")
            for issue in issues:
                print(f"  - {issue}")
        else:
            print("\nAll validations passed!")

    print("\n" + "="*60)
    print("Test complete")


if __name__ == '__main__':
    main()
