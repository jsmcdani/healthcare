#!/bin/bash
# Test Flow deployment via API endpoint

# Read the test Flow XML
FLOW_XML=$(cat test/test-flow.xml | sed 's/"/\\"/g' | tr '\n' ' ')

# Create request payload
cat > test/deployment-request.json <<EOF
{
  "action": "workflow/deployFlow",
  "orgId": "default",
  "userId": "test-user",
  "body": {
    "flowXML": "$FLOW_XML",
    "flowName": "Test_Account_Update_Flow_API",
    "objectName": "Account",
    "targetOrgId": "default"
  }
}
EOF

# Send deployment request
echo "Sending Flow deployment request..."
curl -X POST http://localhost:3001/api/orchestrator/request \
  -H "Content-Type: application/json" \
  -d @test/deployment-request.json \
  | python -m json.tool

echo ""
echo "Deployment request sent. Check server logs for details."