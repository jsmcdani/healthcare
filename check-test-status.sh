#!/bin/bash
# Quick status checker for workflow transformation tests

echo "==================================="
echo "Workflow Transformation Test Status"
echo "==================================="
echo ""

# Check if test is running
if pgrep -f "test-all-workflows" > /dev/null; then
    echo "✅ Test process: RUNNING"
else
    echo "❌ Test process: NOT RUNNING"
fi

echo ""
echo "Last 5 workflow tests:"
grep -E "\[.*/.* Testing:" test-output.log 2>/dev/null | tail -5

echo ""
echo "Success/Failure counts:"
echo "  SUCCESS: $(grep -c "✅ SUCCESS:" test-output.log 2>/dev/null || echo 0)"
echo "  FAILED:  $(grep -c "❌ FAILED:" test-output.log 2>/dev/null || echo 0)"

echo ""
echo "Recent activity (last 10 seconds):"
tail -20 test-output.log 2>/dev/null | grep -E "(BulkWorkflowTest|SUCCESS|FAILED|Testing:)" | tail -3

echo ""
echo "==================================="
