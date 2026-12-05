/**
 * Knowledge Pack Loader for Healthcare Graph
 *
 * Loads clinical knowledge packs into the Gremlin graph:
 * - NICE Guidelines (diabetes, hypertension, asthma, cardiovascular, diabetic foot)
 * - Healthcare Clinical Knowledge (treatment protocols, drug interactions, reference ranges)
 *
 * Creates vertices:
 * - ClinicalGuideline: Treatment pathways, screening requirements
 * - Protocol: Step-by-step treatment protocols
 * - DrugInteraction: Known drug-drug interactions
 * - ReferenceRange: Lab value reference ranges
 * - CareGapDefinition: Care gap detection rules
 * - KnowledgeEntry: General knowledge entries
 */

import { CosmosGremlinClient } from '../src/database/CosmosGremlinClient.js';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

class KnowledgePackLoader {
  constructor(gremlinEndpoint = 'ws://localhost:8902/gremlin') {
    this.client = new CosmosGremlinClient({
      endpoint: gremlinEndpoint,
      database: 'synthetic',
      container: 'healthcare-knowledge',
      alias: 'secondary'
    });
    this.stats = {
      guidelines: 0,
      protocols: 0,
      drugInteractions: 0,
      referenceRanges: 0,
      careGapDefinitions: 0,
      knowledgeEntries: 0,
      edges: 0
    };
    this.vertexIds = new Map();
  }

  async initialize() {
    await this.client.initialize();
    console.log('Connected to Gremlin server for knowledge loading');
  }

  generateId(prefix) {
    return `${prefix}_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }

  async createVertex(label, properties) {
    const id = properties.id || this.generateId(label.toLowerCase());
    const vertexProps = {
      id,
      ...properties,
      createdAt: new Date().toISOString(),
      source: 'knowledge-pack'
    };

    try {
      await this.client.addVertex(label, vertexProps);
      this.vertexIds.set(id, { label, properties: vertexProps });
      return id;
    } catch (error) {
      console.error(`Failed to create ${label} vertex:`, error.message);
      return null;
    }
  }

  async createEdge(fromId, toId, label, properties = {}) {
    try {
      await this.client.addEdge(fromId, toId, label, {
        ...properties,
        createdAt: new Date().toISOString()
      });
      this.stats.edges++;
      return true;
    } catch (error) {
      console.error(`Failed to create ${label} edge:`, error.message);
      return false;
    }
  }

  /**
   * Load NICE Guidelines knowledge pack
   */
  async loadNICEGuidelines(filePath) {
    console.log('\n📚 Loading NICE Guidelines...');

    const content = fs.readFileSync(filePath, 'utf8');
    const niceData = JSON.parse(content);

    // Create master knowledge pack vertex
    const packId = await this.createVertex('KnowledgeEntry', {
      id: niceData.id,
      name: niceData.name,
      version: niceData.version,
      description: niceData.description,
      source: niceData.source,
      type: 'knowledge-pack',
      lastUpdated: niceData.metadata.lastUpdated
    });
    this.stats.knowledgeEntries++;

    // Load Diabetes Management Guidelines
    if (niceData.categories.diabetes_management) {
      await this.loadDiabetesGuidelines(niceData.categories.diabetes_management, packId);
    }

    // Load Hypertension Guidelines
    if (niceData.categories.hypertension) {
      await this.loadHypertensionGuidelines(niceData.categories.hypertension, packId);
    }

    // Load Asthma Guidelines
    if (niceData.categories.asthma) {
      await this.loadAsthmaGuidelines(niceData.categories.asthma, packId);
    }

    // Load Cardiovascular Risk Guidelines
    if (niceData.categories.cardiovascular_risk) {
      await this.loadCardiovascularGuidelines(niceData.categories.cardiovascular_risk, packId);
    }

    // Load Diabetic Foot Guidelines
    if (niceData.categories.diabetic_foot) {
      await this.loadDiabeticFootGuidelines(niceData.categories.diabetic_foot, packId);
    }

    console.log(`  ✅ NICE Guidelines loaded`);
  }

  async loadDiabetesGuidelines(data, packId) {
    console.log('  Loading diabetes management guidelines...');

    // Annual checks guideline
    if (data.annual_checks) {
      const checksId = await this.createVertex('ClinicalGuideline', {
        id: 'nice-diabetes-annual-checks',
        name: 'Diabetes Annual Review Requirements',
        category: 'diabetes_management',
        subcategory: 'annual_checks',
        source: data.annual_checks.source,
        description: data.annual_checks.description,
        requirements: JSON.stringify(data.annual_checks.requirements),
        patientEducation: JSON.stringify(data.annual_checks.patient_education),
        conditionCode: 'E11',
        conditionName: 'Type 2 Diabetes'
      });
      this.stats.guidelines++;
      await this.createEdge(packId, checksId, 'CONTAINS_GUIDELINE');

      // Create individual check entries
      for (const req of data.annual_checks.requirements) {
        const checkId = await this.createVertex('Protocol', {
          name: req.check,
          type: 'screening',
          frequency: req.frequency,
          target: req.target || null,
          action: req.action || null,
          components: req.components ? JSON.stringify(req.components) : null,
          notes: req.notes || null,
          conditionCode: 'E11'
        });
        this.stats.protocols++;
        await this.createEdge(checksId, checkId, 'REQUIRES_CHECK');
      }
    }

    // Type 2 treatment pathway
    if (data.type2_treatment_pathway) {
      const pathwayId = await this.createVertex('ClinicalGuideline', {
        id: 'nice-diabetes-t2-pathway',
        name: 'Type 2 Diabetes Treatment Pathway',
        category: 'diabetes_management',
        subcategory: 'treatment_pathway',
        conditionCode: 'E11',
        conditionName: 'Type 2 Diabetes',
        firstLineDrug: data.type2_treatment_pathway.firstLine.drug,
        firstLineStartDose: data.type2_treatment_pathway.firstLine.startDose,
        firstLineTitration: data.type2_treatment_pathway.firstLine.titration
      });
      this.stats.guidelines++;
      await this.createEdge(packId, pathwayId, 'CONTAINS_GUIDELINE');

      // First line protocol
      const firstLineId = await this.createVertex('Protocol', {
        name: 'Metformin First Line Therapy',
        type: 'treatment',
        step: 1,
        drug: data.type2_treatment_pathway.firstLine.drug,
        startDose: data.type2_treatment_pathway.firstLine.startDose,
        titration: data.type2_treatment_pathway.firstLine.titration,
        contraindications: JSON.stringify(data.type2_treatment_pathway.firstLine.contraindications),
        sideEffects: data.type2_treatment_pathway.firstLine.sideEffects
      });
      this.stats.protocols++;
      await this.createEdge(pathwayId, firstLineId, 'HAS_STEP');

      // Second line options
      for (const option of data.type2_treatment_pathway.secondLine.options) {
        const optionId = await this.createVertex('Protocol', {
          name: `${option.drug} Second Line Therapy`,
          type: 'treatment',
          step: 2,
          drug: option.drug,
          indication: option.indication,
          examples: option.examples ? JSON.stringify(option.examples) : null,
          caution: option.caution || null,
          cautions: option.cautions ? JSON.stringify(option.cautions) : null
        });
        this.stats.protocols++;
        await this.createEdge(pathwayId, optionId, 'HAS_STEP');
      }

      // Insulin protocol
      const insulinId = await this.createVertex('Protocol', {
        name: 'Insulin Initiation Protocol',
        type: 'treatment',
        step: 3,
        indication: data.type2_treatment_pathway.insulin.indication,
        startingRegimen: data.type2_treatment_pathway.insulin.startingRegimen,
        alternatives: JSON.stringify(data.type2_treatment_pathway.insulin.alternatives)
      });
      this.stats.protocols++;
      await this.createEdge(pathwayId, insulinId, 'HAS_STEP');
    }
  }

  async loadHypertensionGuidelines(data, packId) {
    console.log('  Loading hypertension guidelines...');

    const htId = await this.createVertex('ClinicalGuideline', {
      id: 'nice-hypertension-management',
      name: 'Hypertension Management Guideline',
      category: 'hypertension',
      source: data.source,
      conditionCode: 'I10',
      conditionName: 'Essential Hypertension',
      diagnosisStage1: data.diagnosis.clinicBP.stage1,
      diagnosisStage2: data.diagnosis.clinicBP.stage2,
      diagnosisStage3: data.diagnosis.clinicBP.stage3,
      confirmationMethod: data.diagnosis.confirmation.method,
      abpmThreshold: data.diagnosis.confirmation.ABPMThreshold,
      hbpmThreshold: data.diagnosis.confirmation.HBPMThreshold
    });
    this.stats.guidelines++;
    await this.createEdge(packId, htId, 'CONTAINS_GUIDELINE');

    // Drug therapy steps
    const drugTherapy = data.treatment.drugTherapy;

    const step1Id = await this.createVertex('Protocol', {
      name: 'Hypertension Drug Therapy Step 1',
      type: 'treatment',
      step: 1,
      ageUnder55NonBlack: drugTherapy.step1.age_55_nonBlack || drugTherapy.step1['age<55_nonBlack'],
      age55OrBlack: drugTherapy.step1.age_55_or_Black || drugTherapy.step1['age>=55_or_Black'],
      ifCCBNotSuitable: drugTherapy.step1.ifCCBNotSuitable
    });
    this.stats.protocols++;
    await this.createEdge(htId, step1Id, 'HAS_STEP');

    const step2Id = await this.createVertex('Protocol', {
      name: 'Hypertension Drug Therapy Step 2',
      type: 'treatment',
      step: 2,
      combination: drugTherapy.step2.combination
    });
    this.stats.protocols++;
    await this.createEdge(htId, step2Id, 'HAS_STEP');

    const step3Id = await this.createVertex('Protocol', {
      name: 'Hypertension Drug Therapy Step 3',
      type: 'treatment',
      step: 3,
      tripleCombination: drugTherapy.step3.tripleCombination
    });
    this.stats.protocols++;
    await this.createEdge(htId, step3Id, 'HAS_STEP');

    const step4Id = await this.createVertex('Protocol', {
      name: 'Resistant Hypertension Step 4',
      type: 'treatment',
      step: 4,
      options: JSON.stringify(drugTherapy.step4_resistant.options),
      refer: drugTherapy.step4_resistant.refer
    });
    this.stats.protocols++;
    await this.createEdge(htId, step4Id, 'HAS_STEP');

    // Targets
    const targetsId = await this.createVertex('Protocol', {
      name: 'Hypertension BP Targets',
      type: 'target',
      targetUnder80: data.treatment.targets['age<80'],
      targetOver80: data.treatment.targets['age>=80'],
      targetWithDiabetes: data.treatment.targets.withDiabetes
    });
    this.stats.protocols++;
    await this.createEdge(htId, targetsId, 'HAS_TARGET');

    // Lifestyle interventions
    const lifestyleId = await this.createVertex('Protocol', {
      name: 'Hypertension Lifestyle Interventions',
      type: 'lifestyle',
      interventions: JSON.stringify(data.treatment.lifestyle)
    });
    this.stats.protocols++;
    await this.createEdge(htId, lifestyleId, 'HAS_LIFESTYLE');
  }

  async loadAsthmaGuidelines(data, packId) {
    console.log('  Loading asthma guidelines...');

    const asthmaId = await this.createVertex('ClinicalGuideline', {
      id: 'nice-asthma-management',
      name: 'Asthma Diagnosis and Management',
      category: 'asthma',
      source: data.source,
      conditionCode: 'J45',
      conditionName: 'Asthma',
      objectiveTests: JSON.stringify(data.diagnosis.objectiveTests),
      clinicalAssessment: JSON.stringify(data.diagnosis.clinicalAssessment)
    });
    this.stats.guidelines++;
    await this.createEdge(packId, asthmaId, 'CONTAINS_GUIDELINE');

    // Treatment steps
    const treatment = data.treatment_adults;

    const relieverStep = await this.createVertex('Protocol', {
      name: 'Asthma Step 1 - Reliever',
      type: 'treatment',
      step: 1,
      drug: treatment.step1_reliever.drug,
      use: treatment.step1_reliever.use,
      review: treatment.step1_reliever.review
    });
    this.stats.protocols++;
    await this.createEdge(asthmaId, relieverStep, 'HAS_STEP');

    const preventerStep = await this.createVertex('Protocol', {
      name: 'Asthma Step 2 - Regular Preventer',
      type: 'treatment',
      step: 2,
      drug: treatment.step2_regular_preventer.drug,
      examples: JSON.stringify(treatment.step2_regular_preventer.examples),
      indication: treatment.step2_regular_preventer.indication
    });
    this.stats.protocols++;
    await this.createEdge(asthmaId, preventerStep, 'HAS_STEP');

    const addOnStep = await this.createVertex('Protocol', {
      name: 'Asthma Step 3 - Initial Add-on',
      type: 'treatment',
      step: 3,
      option1: treatment.step3_initial_add_on.option1,
      option2: treatment.step3_initial_add_on.option2,
      review: treatment.step3_initial_add_on.review
    });
    this.stats.protocols++;
    await this.createEdge(asthmaId, addOnStep, 'HAS_STEP');

    const poorControlStep = await this.createVertex('Protocol', {
      name: 'Asthma Step 4 - Poor Control',
      type: 'treatment',
      step: 4,
      options: JSON.stringify(treatment.step4_poor_control.options)
    });
    this.stats.protocols++;
    await this.createEdge(asthmaId, poorControlStep, 'HAS_STEP');

    const oralStep = await this.createVertex('Protocol', {
      name: 'Asthma Step 5 - Continuous Oral',
      type: 'treatment',
      step: 5,
      refer: treatment.step5_continuous_oral.refer,
      options: JSON.stringify(treatment.step5_continuous_oral.options)
    });
    this.stats.protocols++;
    await this.createEdge(asthmaId, oralStep, 'HAS_STEP');

    // Monitoring
    const monitoringId = await this.createVertex('Protocol', {
      name: 'Asthma Monitoring Protocol',
      type: 'monitoring',
      reviewFrequency: data.monitoring.reviewFrequency,
      assessments: JSON.stringify(data.monitoring.assessments),
      wellControlledScore: data.monitoring.asthmaControlTest.wellControlled,
      poorlyControlledScore: data.monitoring.asthmaControlTest.poorlyControlled
    });
    this.stats.protocols++;
    await this.createEdge(asthmaId, monitoringId, 'HAS_MONITORING');
  }

  async loadCardiovascularGuidelines(data, packId) {
    console.log('  Loading cardiovascular risk guidelines...');

    const cvId = await this.createVertex('ClinicalGuideline', {
      id: 'nice-cardiovascular-risk',
      name: 'Cardiovascular Disease Risk Assessment',
      category: 'cardiovascular_risk',
      source: data.source,
      riskTool: data.riskTool,
      assessmentPopulation: data.assessment.who,
      assessmentFrequency: data.assessment.frequency,
      riskFactors: JSON.stringify(data.assessment.factors),
      lowRiskThreshold: data.thresholds.lowRisk,
      moderateRiskThreshold: data.thresholds.moderateRisk,
      highRiskThreshold: data.thresholds.highRisk
    });
    this.stats.guidelines++;
    await this.createEdge(packId, cvId, 'CONTAINS_GUIDELINE');

    // Statin therapy protocol
    const statinId = await this.createVertex('Protocol', {
      name: 'Statin Therapy for CVD Prevention',
      type: 'treatment',
      indication: data.management.statinTherapy.indication,
      firstLine: data.management.statinTherapy.firstLine,
      highIntensity: data.management.statinTherapy.highIntensity,
      target: data.management.statinTherapy.target
    });
    this.stats.protocols++;
    await this.createEdge(cvId, statinId, 'HAS_TREATMENT');

    // Lifestyle interventions
    const lifestyleId = await this.createVertex('Protocol', {
      name: 'CVD Lifestyle Interventions',
      type: 'lifestyle',
      interventions: JSON.stringify(data.management.lifestyle_all)
    });
    this.stats.protocols++;
    await this.createEdge(cvId, lifestyleId, 'HAS_LIFESTYLE');
  }

  async loadDiabeticFootGuidelines(data, packId) {
    console.log('  Loading diabetic foot guidelines...');

    const footId = await this.createVertex('ClinicalGuideline', {
      id: 'nice-diabetic-foot',
      name: 'Diabetic Foot Problems Prevention and Management',
      category: 'diabetic_foot',
      source: data.source,
      conditionCode: 'E11.6',
      conditionName: 'Diabetic Foot',
      examinationSensation: data.examination.sensation,
      examinationPulses: data.examination.pulses,
      examinationDeformity: data.examination.deformity,
      examinationSkin: data.examination.skin,
      prevention: JSON.stringify(data.prevention)
    });
    this.stats.guidelines++;
    await this.createEdge(packId, footId, 'CONTAINS_GUIDELINE');

    // Risk stratification protocols
    const lowRiskId = await this.createVertex('Protocol', {
      name: 'Diabetic Foot Low Risk Management',
      type: 'risk_stratification',
      riskLevel: 'low',
      criteria: data.riskStratification.lowRisk.criteria,
      review: data.riskStratification.lowRisk.review
    });
    this.stats.protocols++;
    await this.createEdge(footId, lowRiskId, 'HAS_RISK_PROTOCOL');

    const modRiskId = await this.createVertex('Protocol', {
      name: 'Diabetic Foot Moderate Risk Management',
      type: 'risk_stratification',
      riskLevel: 'moderate',
      criteria: data.riskStratification.moderateRisk.criteria,
      review: data.riskStratification.moderateRisk.review
    });
    this.stats.protocols++;
    await this.createEdge(footId, modRiskId, 'HAS_RISK_PROTOCOL');

    const highRiskId = await this.createVertex('Protocol', {
      name: 'Diabetic Foot High Risk Management',
      type: 'risk_stratification',
      riskLevel: 'high',
      criteria: data.riskStratification.highRisk.criteria,
      review: data.riskStratification.highRisk.review
    });
    this.stats.protocols++;
    await this.createEdge(footId, highRiskId, 'HAS_RISK_PROTOCOL');

    const activeUlcerId = await this.createVertex('Protocol', {
      name: 'Diabetic Foot Active Ulcer Protocol',
      type: 'urgent',
      riskLevel: 'critical',
      action: data.riskStratification.activeUlcer.action
    });
    this.stats.protocols++;
    await this.createEdge(footId, activeUlcerId, 'HAS_RISK_PROTOCOL');

    // Ulcer management
    const ulcerMgmtId = await this.createVertex('Protocol', {
      name: 'Diabetic Foot Ulcer Management',
      type: 'treatment',
      assessment: JSON.stringify(data.ulcer_management.assessment),
      offloading: data.ulcer_management.treatment.offloading,
      debridement: data.ulcer_management.treatment.debridement,
      dressings: data.ulcer_management.treatment.dressings,
      infection: data.ulcer_management.treatment.infection,
      urgentReferral: data.ulcer_management.referral.urgent_24hr
    });
    this.stats.protocols++;
    await this.createEdge(footId, ulcerMgmtId, 'HAS_TREATMENT');
  }

  /**
   * Load Healthcare Clinical Knowledge pack
   */
  async loadHealthcareClinical(filePath) {
    console.log('\n📚 Loading Healthcare Clinical Knowledge...');

    const content = fs.readFileSync(filePath, 'utf8');
    const clinicalData = JSON.parse(content);

    // Create master knowledge pack vertex
    const packId = await this.createVertex('KnowledgeEntry', {
      id: clinicalData.id,
      name: clinicalData.name,
      version: clinicalData.version,
      description: clinicalData.description,
      type: 'knowledge-pack',
      sources: JSON.stringify(clinicalData.metadata.sources),
      lastUpdated: clinicalData.metadata.lastUpdated
    });
    this.stats.knowledgeEntries++;

    // Load treatment protocols
    if (clinicalData.categories.treatment_protocols) {
      await this.loadTreatmentProtocols(clinicalData.categories.treatment_protocols, packId);
    }

    // Load drug interactions
    if (clinicalData.categories.drug_interactions) {
      await this.loadDrugInteractions(clinicalData.categories.drug_interactions, packId);
    }

    // Load reference ranges
    if (clinicalData.categories.reference_ranges) {
      await this.loadReferenceRanges(clinicalData.categories.reference_ranges, packId);
    }

    // Load care gap definitions
    if (clinicalData.categories.care_gap_definitions) {
      await this.loadCareGapDefinitions(clinicalData.categories.care_gap_definitions, packId);
    }

    console.log(`  ✅ Healthcare Clinical Knowledge loaded`);
  }

  async loadTreatmentProtocols(protocols, packId) {
    console.log('  Loading treatment protocols...');

    for (const [key, protocol] of Object.entries(protocols)) {
      const protocolId = await this.createVertex('Protocol', {
        id: `protocol-${key}`,
        name: key.replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase()),
        type: 'treatment',
        firstLine: protocol.firstLine,
        targets: JSON.stringify(protocol.targets),
        monitoring: JSON.stringify(protocol.monitoring),
        escalation: JSON.stringify(protocol.escalation),
        contraindications: protocol.contraindications ? JSON.stringify(protocol.contraindications) : null,
        source: protocol.source
      });
      this.stats.protocols++;
      await this.createEdge(packId, protocolId, 'CONTAINS_PROTOCOL');
    }
  }

  async loadDrugInteractions(interactions, packId) {
    console.log('  Loading drug interactions...');

    for (const [key, interaction] of Object.entries(interactions)) {
      const drugs = key.split('_');
      const interactionId = await this.createVertex('DrugInteraction', {
        id: `interaction-${key}`,
        name: key.replace(/_/g, ' + '),
        drug1: drugs[0],
        drug2: drugs[1],
        severity: interaction.severity,
        effect: interaction.effect,
        recommendation: interaction.recommendation,
        source: 'clinical-knowledge-pack'
      });
      this.stats.drugInteractions++;
      await this.createEdge(packId, interactionId, 'CONTAINS_INTERACTION');
    }
  }

  async loadReferenceRanges(ranges, packId) {
    console.log('  Loading reference ranges...');

    for (const [key, range] of Object.entries(ranges)) {
      const rangeId = await this.createVertex('ReferenceRange', {
        id: `range-${key}`,
        name: key.replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase()),
        testName: key,
        normal: range.normal,
        prediabetes: range.prediabetes || null,
        diabetes: range.diabetes || null,
        optimal: range.optimal || null,
        nearOptimal: range.near_optimal || null,
        borderlineHigh: range.borderline_high || null,
        high: range.high || null,
        elevated: range.elevated || null,
        stage1: range.stage1 || null,
        stage2: range.stage2 || null,
        mildDecrease: range.mild_decrease || null,
        moderateDecrease: range.moderate_decrease || null,
        severeDecrease: range.severe_decrease || null,
        kidneyFailure: range.kidney_failure || null,
        low: range.low || null
      });
      this.stats.referenceRanges++;
      await this.createEdge(packId, rangeId, 'CONTAINS_REFERENCE');
    }
  }

  async loadCareGapDefinitions(gaps, packId) {
    console.log('  Loading care gap definitions...');

    for (const [key, gap] of Object.entries(gaps)) {
      const gapId = await this.createVertex('CareGapDefinition', {
        id: `caregap-def-${key}`,
        name: key.replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase()),
        gapCode: key,
        condition: gap.condition,
        requirement: gap.requirement,
        lookback: gap.lookback,
        cptCodes: gap.cptCodes ? JSON.stringify(gap.cptCodes) : null,
        loincCodes: gap.loincCodes ? JSON.stringify(gap.loincCodes) : null,
        source: 'clinical-knowledge-pack'
      });
      this.stats.careGapDefinitions++;
      await this.createEdge(packId, gapId, 'CONTAINS_GAP_DEFINITION');
    }
  }

  printStats() {
    console.log('\n' + '='.repeat(50));
    console.log('📊 Knowledge Pack Load Statistics');
    console.log('='.repeat(50));
    console.log(`Knowledge Entries:    ${this.stats.knowledgeEntries}`);
    console.log(`Clinical Guidelines:  ${this.stats.guidelines}`);
    console.log(`Protocols:            ${this.stats.protocols}`);
    console.log(`Drug Interactions:    ${this.stats.drugInteractions}`);
    console.log(`Reference Ranges:     ${this.stats.referenceRanges}`);
    console.log(`Care Gap Definitions: ${this.stats.careGapDefinitions}`);
    console.log(`Total Edges:          ${this.stats.edges}`);
    console.log('='.repeat(50));
  }

  async close() {
    await this.client.close();
  }
}

// Main execution
async function main() {
  const loader = new KnowledgePackLoader('ws://localhost:8902/gremlin');

  try {
    await loader.initialize();

    // Load knowledge packs
    const packsDir = path.join(__dirname, '..', 'src', 'healthcare', 'packs', 'knowledge');

    const niceGuidelinesPath = path.join(packsDir, 'nice-guidelines.knowledge.json');
    const healthcareClinicalPath = path.join(packsDir, 'healthcare-clinical.knowledge.json');

    if (fs.existsSync(niceGuidelinesPath)) {
      await loader.loadNICEGuidelines(niceGuidelinesPath);
    } else {
      console.log('NICE guidelines file not found');
    }

    if (fs.existsSync(healthcareClinicalPath)) {
      await loader.loadHealthcareClinical(healthcareClinicalPath);
    } else {
      console.log('Healthcare clinical file not found');
    }

    loader.printStats();

    // Verify data loaded
    console.log('\n✅ Verifying knowledge data in Gremlin...');
    const stats = await loader.client.getStats();
    console.log(`  Total Vertices: ${stats.vertices}`);
    console.log(`  Total Edges: ${stats.edges}`);
    console.log('  Vertex Labels:', stats.vertexLabels);

  } catch (error) {
    console.error('❌ Error:', error.message);
    console.error(error.stack);
    process.exit(1);
  } finally {
    await loader.close();
  }
}

main();
