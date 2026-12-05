#!/usr/bin/env python3
"""
Analyze all changes made to technical debt files and identify issues.
"""
import subprocess
import json
import re
from pathlib import Path

def run_git(cmd):
    """Run a git command and return output."""
    result = subprocess.run(cmd, shell=True, capture_output=True, text=True, cwd=r"C:\Users\jsmcd\MCP\Servient")
    return result.stdout

def get_changed_files():
    """Get all changed files related to technical debt."""
    output = run_git("git diff --name-only")
    files = [f for f in output.strip().split('\n') if f]
    td_files = [f for f in files if 'technical-debt' in f.lower() or 'tech-debt' in f.lower() or 'debt' in f.lower()]
    return td_files

def get_file_diff(filepath):
    """Get the diff for a specific file."""
    return run_git(f'git diff "{filepath}"')

def analyze_recipe(filepath):
    """Analyze a recipe JSON file for issues."""
    issues = []
    try:
        full_path = Path(r"C:\Users\jsmcd\MCP\Servient") / filepath.replace("MCP/Servient/", "")
        with open(full_path, 'r') as f:
            recipe = json.load(f)

        # Check step IDs
        step_ids = [s.get('id') for s in recipe.get('steps', [])]

        # Check output references
        output_data = recipe.get('output', {}).get('data', {})
        categories = output_data.get('categories', {})

        for cat_name, cat_data in categories.items():
            if isinstance(cat_data, dict):
                for key, val in cat_data.items():
                    if isinstance(val, str) and val.startswith('$'):
                        ref = val.split('.')[0].replace('$', '')
                        if ref not in step_ids and ref not in ['calculateDebtScore']:
                            issues.append(f"Output references unknown step: {val} (step '{ref}' not found)")

        # Check dependsOn references
        for step in recipe.get('steps', []):
            for dep in step.get('dependsOn', []):
                if dep not in step_ids:
                    issues.append(f"Step '{step.get('id')}' depends on unknown step: {dep}")

        return {'valid': len(issues) == 0, 'issues': issues, 'step_ids': step_ids}
    except Exception as e:
        return {'valid': False, 'issues': [str(e)], 'step_ids': []}

def analyze_api_route(filepath):
    """Analyze API route for recipe/data structure compatibility."""
    issues = []
    try:
        full_path = Path(r"C:\Users\jsmcd\MCP\Servient") / filepath.replace("MCP/Servient/", "")
        with open(full_path, 'r') as f:
            content = f.read()

        # Check if it uses recipe layer
        uses_recipe = 'executeRecipe' in content or 'metadataAnalytics' in content
        uses_direct_db = 'db.query' in content or 'arango.query' in content

        # Check data structure expectations
        expects_categories = 'categories' in content
        expects_debtCategories = 'debtCategories' in content

        return {
            'uses_recipe': uses_recipe,
            'uses_direct_db': uses_direct_db,
            'expects_categories': expects_categories,
            'expects_debtCategories': expects_debtCategories
        }
    except Exception as e:
        return {'error': str(e)}

def analyze_html(filepath):
    """Analyze HTML file for data structure expectations."""
    try:
        full_path = Path(r"C:\Users\jsmcd\MCP\Servient") / filepath.replace("MCP/Servient/", "")
        if not full_path.exists():
            return {'exists': False}

        with open(full_path, 'r') as f:
            content = f.read()

        # Find what fields the HTML expects
        field_refs = re.findall(r'\.(\w+)\s*\|\||\[\'(\w+)\'\]|\.(\w+)(?:\s*\?\.|;|\))', content)

        # Find populateTable calls
        populate_calls = re.findall(r'populateTable\([^)]+\)', content)

        # Find what categories it expects
        category_refs = re.findall(r'categories\.(\w+)', content)

        return {
            'exists': True,
            'populate_calls': populate_calls[:5],  # First 5
            'category_refs': list(set(category_refs))
        }
    except Exception as e:
        return {'error': str(e)}

def main():
    print("=" * 80)
    print("TECHNICAL DEBT FILES ANALYSIS")
    print("=" * 80)

    # Get all changed files
    all_changed = run_git("git diff --name-only").strip().split('\n')

    # Filter to relevant files
    relevant_patterns = ['technical-debt', 'tech-debt', 'debt-summary', 'TechnicalDebt']
    relevant_files = [f for f in all_changed if any(p.lower() in f.lower() for p in relevant_patterns)]

    print(f"\nFound {len(relevant_files)} relevant changed files:\n")
    for f in relevant_files:
        print(f"  - {f}")

    # Analyze recipe
    print("\n" + "=" * 80)
    print("RECIPE ANALYSIS: debt-summary.recipe.json")
    print("=" * 80)

    recipe_path = "src/services/metadata-analytics/config/apps/technical-debt/recipes/debt-summary.recipe.json"
    recipe_analysis = analyze_recipe(recipe_path)
    print(f"\nStep IDs in recipe: {recipe_analysis.get('step_ids', [])}")
    if recipe_analysis.get('issues'):
        print("\nISSUES FOUND:")
        for issue in recipe_analysis['issues']:
            print(f"  - {issue}")
    else:
        print("\nNo reference issues found in recipe.")

    # Analyze API route
    print("\n" + "=" * 80)
    print("API ROUTE ANALYSIS: technical-debt.js")
    print("=" * 80)

    api_analysis = analyze_api_route("src/api/routes/technical-debt.js")
    print(f"\nUses recipe layer: {api_analysis.get('uses_recipe')}")
    print(f"Uses direct DB: {api_analysis.get('uses_direct_db')}")
    print(f"Expects 'categories': {api_analysis.get('expects_categories')}")
    print(f"Expects 'debtCategories': {api_analysis.get('expects_debtCategories')}")

    # Analyze HTML files
    print("\n" + "=" * 80)
    print("HTML ANALYSIS")
    print("=" * 80)

    html_files = [
        "public/tech-debt-analysis.html",
        "public/technical-debt-dashboard.html"
    ]

    for html_file in html_files:
        print(f"\n{html_file}:")
        analysis = analyze_html(html_file)
        if not analysis.get('exists', True):
            print("  File does not exist")
        elif 'error' in analysis:
            print(f"  Error: {analysis['error']}")
        else:
            print(f"  Category refs: {analysis.get('category_refs', [])}")

    # Show current diff summary
    print("\n" + "=" * 80)
    print("CURRENT CHANGES SUMMARY")
    print("=" * 80)

    for f in relevant_files:
        diff = get_file_diff(f)
        additions = len([l for l in diff.split('\n') if l.startswith('+')])
        deletions = len([l for l in diff.split('\n') if l.startswith('-')])
        print(f"\n{f}:")
        print(f"  +{additions} / -{deletions} lines")

if __name__ == '__main__':
    main()
