#!/bin/bash
# scripts/generate-ai-bp-services.sh
# Batch generation of AI Business Process Assistant services

echo "🚀 Generating AI Business Process Assistant services..."
echo ""

# Phase 1: AI Services
echo "Phase 1: Core AI Services (4 services)"
echo "======================================="

echo "1/10: BusinessProcessDesignService..."
node scripts/generate-service.js <<EOF
BusinessProcessDesign
ai
AI-powered business process design from natural language
y
/api/ai/process-design
EOF

echo ""
echo "2/10: ProcessRefinementService..."
node scripts/generate-service.js <<EOF
ProcessRefinement
ai
AI-powered process refinement based on customer feedback
y
/api/ai/process-refinement
EOF

echo ""
echo "3/10: ServiceOptimizationService..."
node scripts/generate-service.js <<EOF
ServiceOptimization
ai
AI-powered service optimization using execution metrics
y
/api/ai/service-optimization
EOF

echo ""
echo "4/10: BusinessIntelligenceService..."
node scripts/generate-service.js <<EOF
BusinessIntelligence
ai
AI-powered business intelligence for process usage
y
/api/ai/business-intelligence
EOF

echo ""
echo "Phase 2: BPDL Management Services (3 services)"
echo "==============================================="

echo "5/10: BPDLValidationService..."
node scripts/generate-service.js <<EOF
BPDLValidation
business
Validates BPDL definitions for syntax and semantic correctness
y
/api/bpdl/validate
EOF

echo ""
echo "6/10: ProcessTemplateLibraryService..."
node scripts/generate-service.js <<EOF
ProcessTemplateLibrary
business
Library of pre-built process templates
y
/api/process-templates
EOF

echo ""
echo "7/10: ProcessVersionControlService..."
node scripts/generate-service.js <<EOF
ProcessVersionControl
business
Version control for BPDL definitions
y
/api/process-versions
EOF

echo ""
echo "Phase 3: Haven Layer Analytics Services (3 services)"
echo "===================================================="

echo "8/10: ProcessTechnicalDebtService..."
node scripts/generate-service.js <<EOF
ProcessTechnicalDebt
haven
Technical debt analysis for business processes
y
/api/haven/process-debt
EOF

echo ""
echo "9/10: ProcessImpactAnalysisService..."
node scripts/generate-service.js <<EOF
ProcessImpactAnalysis
haven
Impact analysis for process changes
y
/api/haven/process-impact
EOF

echo ""
echo "10/10: ProcessPerformanceMonitorService..."
node scripts/generate-service.js <<EOF
ProcessPerformanceMonitor
haven
Real-time process performance monitoring
y
/api/haven/process-performance
EOF

echo ""
echo "✅ All 10 services generated!"
echo ""
echo "Next steps:"
echo "  1. Review generated services in src/services/"
echo "  2. Implement business logic for each service"
echo "  3. Run: npm run build"
echo "  4. Test: npm run dev"
echo ""
echo "Generated services:"
echo "  - BusinessProcessDesignService (AI)"
echo "  - ProcessRefinementService (AI)"
echo "  - ServiceOptimizationService (AI)"
echo "  - BusinessIntelligenceService (AI)"
echo "  - BPDLValidationService (Business)"
echo "  - ProcessTemplateLibraryService (Business)"
echo "  - ProcessVersionControlService (Business)"
echo "  - ProcessTechnicalDebtService (Haven Layer)"
echo "  - ProcessImpactAnalysisService (Haven Layer)"
echo "  - ProcessPerformanceMonitorService (Haven Layer)"
echo ""
echo "🎉 AI Business Process Assistant infrastructure ready!"
