/**
 * Healthcare Graph V2 Schema Loader
 *
 * Parses CCDA XML files and loads into Gremlin using the v2 schema:
 * - Patient, Provider, Organization, Facility, Insurance
 * - Diagnosis, Medication, Procedure, LabResult, VitalSign, Allergy
 * - CareGap, TreatmentPlan, CarePlanGoal, DrugInteraction
 * - Consent, FamilyHistory, ImmunizationRecord, ReferralOrder
 * - Clinical guidelines and protocols
 */

import { CosmosGremlinClient } from '../src/database/CosmosGremlinClient.js';
import { CCDAParser, parseCCDADirectory } from '../src/healthcare/data/CCDAParser.js';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// V2 Schema Definition
const V2_SCHEMA = {
  vertexLabels: [
    'Patient', 'Provider', 'Organization', 'Facility', 'Insurance',
    'Diagnosis', 'Medication', 'Procedure', 'LabResult', 'VitalSign', 'Allergy',
    'CareGap', 'TreatmentPlan', 'CarePlanGoal', 'DrugInteraction',
    'Consent', 'FamilyHistory', 'ImmunizationRecord', 'ReferralOrder',
    'ClinicalGuideline', 'Protocol', 'Encounter'
  ],
  edgeLabels: [
    'HAS_DIAGNOSIS', 'TAKES_MEDICATION', 'HAD_PROCEDURE', 'HAS_LAB_RESULT',
    'HAS_VITAL_SIGN', 'HAS_ALLERGY', 'TREATED_BY', 'INSURED_BY',
    'WORKS_AT', 'AFFILIATED_WITH', 'HAS_ENCOUNTER',
    'INTERACTS_WITH', 'SUPERSEDES', 'RESULTED_FROM', 'INDICATES',
    'ADDRESSES', 'HAS_GOAL', 'ACHIEVED_BY', 'IDENTIFIED_GAP', 'CLOSES_GAP',
    'REFERRED_FOR', 'HAS_FAMILY_HISTORY', 'HAS_IMMUNIZATION', 'CONSENTED_TO',
    'FOLLOWS_GUIDELINE', 'TRIGGERS_PROTOCOL'
  ]
};

// Drug interaction database (common interactions)
const DRUG_INTERACTIONS = [
  { drug1: 'warfarin', drug2: 'aspirin', severity: 'high', description: 'Increased bleeding risk' },
  { drug1: 'lisinopril', drug2: 'potassium', severity: 'moderate', description: 'Risk of hyperkalemia' },
  { drug1: 'metformin', drug2: 'contrast dye', severity: 'high', description: 'Risk of lactic acidosis' },
  { drug1: 'simvastatin', drug2: 'grapefruit', severity: 'moderate', description: 'Increased statin levels' },
  { drug1: 'clopidogrel', drug2: 'omeprazole', severity: 'moderate', description: 'Reduced antiplatelet effect' }
];

// Care gap templates
const CARE_GAP_TEMPLATES = [
  { type: 'screening', code: 'DIAB-EYE', description: 'Annual diabetic eye exam overdue', priority: 'high' },
  { type: 'screening', code: 'DIAB-FOOT', description: 'Diabetic foot exam needed', priority: 'medium' },
  { type: 'vaccination', code: 'FLU-VAX', description: 'Annual flu vaccination needed', priority: 'medium' },
  { type: 'lab', code: 'HBA1C-3M', description: 'HbA1c test overdue (>3 months)', priority: 'high' },
  { type: 'medication', code: 'STATIN-CVD', description: 'Statin therapy recommended for CVD risk', priority: 'high' }
];

class HealthcareV2Loader {
  constructor(gremlinEndpoint = 'ws://localhost:8902/gremlin') {
    this.client = new CosmosGremlinClient({
      endpoint: gremlinEndpoint,
      database: 'synthetic',
      container: 'healthcare-v2',
      alias: 'secondary'
    });
    this.parser = new CCDAParser();
    this.vertexIds = new Map(); // Track created vertices for edge creation
    this.stats = {
      patients: 0,
      diagnoses: 0,
      medications: 0,
      procedures: 0,
      labResults: 0,
      vitalSigns: 0,
      allergies: 0,
      careGaps: 0,
      treatmentPlans: 0,
      goals: 0,
      interactions: 0,
      immunizations: 0,
      familyHistory: 0,
      encounters: 0,
      providers: 0,
      edges: 0
    };
  }

  async initialize() {
    await this.client.initialize();
    console.log('Connected to secondary Gremlin server (8902)');
  }

  /**
   * Generate unique ID
   */
  generateId(prefix) {
    return `${prefix}_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }

  /**
   * Create a vertex with v2 schema properties
   */
  async createVertex(label, properties) {
    const id = properties.id || this.generateId(label.toLowerCase());
    const vertexProps = { id, ...properties, createdAt: new Date().toISOString() };

    try {
      const result = await this.client.addVertex(label, vertexProps);
      this.vertexIds.set(id, { label, result });
      return id;
    } catch (error) {
      console.error(`Failed to create ${label} vertex:`, error.message);
      return null;
    }
  }

  /**
   * Create an edge between vertices
   */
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
   * Load a patient from CCDA data
   */
  async loadPatient(patientData, sourceFile) {
    console.log(`\n📋 Loading patient from ${sourceFile}...`);

    const demographics = patientData.demographics || {};
    const patientId = this.generateId('patient');

    // Create Patient vertex
    await this.createVertex('Patient', {
      id: patientId,
      mrn: demographics.id || patientId,
      firstName: demographics.name?.given || 'Unknown',
      lastName: demographics.name?.family || 'Unknown',
      birthDate: demographics.birthDate,
      gender: demographics.gender,
      race: demographics.race,
      ethnicity: demographics.ethnicity,
      city: demographics.address?.city,
      state: demographics.address?.state,
      phone: demographics.phone,
      sourceFile: sourceFile
    });
    this.stats.patients++;

    // Create Provider (synthetic)
    const providerId = await this.createSyntheticProvider(patientId);

    // Create Insurance (synthetic)
    const insuranceId = await this.createSyntheticInsurance(patientId);

    // Create Encounter
    const encounterId = await this.createEncounter(patientId, providerId);

    // Load diagnoses
    for (const dx of (patientData.diagnoses || [])) {
      await this.loadDiagnosis(patientId, dx, encounterId);
    }

    // Load medications
    const medIds = [];
    for (const med of (patientData.medications || [])) {
      const medId = await this.loadMedication(patientId, med, encounterId);
      if (medId) medIds.push({ id: medId, name: med.name });
    }

    // Check for drug interactions
    await this.checkAndCreateDrugInteractions(patientId, medIds);

    // Load procedures
    for (const proc of (patientData.procedures || [])) {
      await this.loadProcedure(patientId, proc, encounterId);
    }

    // Load allergies
    for (const allergy of (patientData.allergies || [])) {
      await this.loadAllergy(patientId, allergy);
    }

    // Load vital signs
    for (const vital of (patientData.vitalSigns || [])) {
      await this.loadVitalSign(patientId, vital, encounterId);
    }

    // Load lab results
    for (const lab of (patientData.labResults || [])) {
      await this.loadLabResult(patientId, lab, encounterId);
    }

    // Generate synthetic v2 data based on patient conditions
    await this.generateV2SyntheticData(patientId, patientData);

    return patientId;
  }

  /**
   * Create synthetic provider
   */
  async createSyntheticProvider(patientId) {
    const providerNames = [
      { first: 'Sarah', last: 'Johnson', specialty: 'Internal Medicine' },
      { first: 'Michael', last: 'Chen', specialty: 'Family Medicine' },
      { first: 'Emily', last: 'Williams', specialty: 'Cardiology' },
      { first: 'Robert', last: 'Martinez', specialty: 'Endocrinology' }
    ];

    const provider = providerNames[Math.floor(Math.random() * providerNames.length)];
    const providerId = this.generateId('provider');

    await this.createVertex('Provider', {
      id: providerId,
      npi: `NPI${Math.floor(1000000000 + Math.random() * 9000000000)}`,
      firstName: provider.first,
      lastName: provider.last,
      specialty: provider.specialty,
      licenseNumber: `MD${Math.floor(100000 + Math.random() * 900000)}`
    });
    this.stats.providers++;

    await this.createEdge(patientId, providerId, 'TREATED_BY', {
      relationship: 'primary_care',
      since: '2020-01-01'
    });

    return providerId;
  }

  /**
   * Create synthetic insurance
   */
  async createSyntheticInsurance(patientId) {
    const insurers = [
      { name: 'Blue Cross Blue Shield', planType: 'PPO' },
      { name: 'Aetna', planType: 'HMO' },
      { name: 'United Healthcare', planType: 'EPO' },
      { name: 'Medicare', planType: 'Medicare Advantage' }
    ];

    const insurance = insurers[Math.floor(Math.random() * insurers.length)];
    const insuranceId = this.generateId('insurance');

    await this.createVertex('Insurance', {
      id: insuranceId,
      payerName: insurance.name,
      planType: insurance.planType,
      memberId: `MEM${Math.floor(100000000 + Math.random() * 900000000)}`,
      groupNumber: `GRP${Math.floor(10000 + Math.random() * 90000)}`,
      effectiveDate: '2024-01-01',
      status: 'active'
    });

    await this.createEdge(patientId, insuranceId, 'INSURED_BY', {
      isPrimary: true
    });

    return insuranceId;
  }

  /**
   * Create encounter
   */
  async createEncounter(patientId, providerId) {
    const encounterId = this.generateId('encounter');
    const encounterDate = new Date();
    encounterDate.setDate(encounterDate.getDate() - Math.floor(Math.random() * 90));

    await this.createVertex('Encounter', {
      id: encounterId,
      type: 'outpatient',
      date: encounterDate.toISOString().split('T')[0],
      reason: 'Routine follow-up',
      status: 'completed'
    });
    this.stats.encounters++;

    await this.createEdge(patientId, encounterId, 'HAS_ENCOUNTER');
    if (providerId) {
      await this.createEdge(encounterId, providerId, 'TREATED_BY');
    }

    return encounterId;
  }

  /**
   * Load diagnosis
   */
  async loadDiagnosis(patientId, dx, encounterId) {
    const dxId = this.generateId('diagnosis');

    await this.createVertex('Diagnosis', {
      id: dxId,
      icdCode: dx.code,
      description: dx.description,
      codeSystem: dx.codeSystem || 'ICD-10',
      onsetDate: dx.onsetDate,
      status: dx.status || 'active',
      severity: this.assessDiagnosisSeverity(dx.code)
    });
    this.stats.diagnoses++;

    await this.createEdge(patientId, dxId, 'HAS_DIAGNOSIS', {
      diagnosedDate: dx.onsetDate,
      isPrimary: this.stats.diagnoses === 1
    });

    if (encounterId) {
      await this.createEdge(dxId, encounterId, 'RESULTED_FROM');
    }

    return dxId;
  }

  /**
   * Assess diagnosis severity based on code
   */
  assessDiagnosisSeverity(code) {
    if (!code) return 'moderate';
    // Simplified severity assessment
    const highSeverityCodes = ['E11', 'I50', 'C', 'N18', 'J44'];
    const isHighSeverity = highSeverityCodes.some(prefix => code.startsWith(prefix));
    return isHighSeverity ? 'high' : 'moderate';
  }

  /**
   * Load medication
   */
  async loadMedication(patientId, med, encounterId) {
    const medId = this.generateId('medication');

    await this.createVertex('Medication', {
      id: medId,
      name: med.name,
      rxnormCode: med.code,
      codeSystem: med.codeSystem || 'RxNorm',
      startDate: med.startDate,
      endDate: med.endDate,
      status: med.status || 'active',
      dosage: med.dosage || 'As prescribed',
      frequency: med.frequency || 'Daily'
    });
    this.stats.medications++;

    await this.createEdge(patientId, medId, 'TAKES_MEDICATION', {
      startDate: med.startDate,
      isActive: med.status !== 'completed'
    });

    return medId;
  }

  /**
   * Check and create drug interactions
   */
  async checkAndCreateDrugInteractions(patientId, medications) {
    for (let i = 0; i < medications.length; i++) {
      for (let j = i + 1; j < medications.length; j++) {
        const med1 = medications[i].name?.toLowerCase() || '';
        const med2 = medications[j].name?.toLowerCase() || '';

        for (const interaction of DRUG_INTERACTIONS) {
          if ((med1.includes(interaction.drug1) && med2.includes(interaction.drug2)) ||
              (med1.includes(interaction.drug2) && med2.includes(interaction.drug1))) {

            const interactionId = this.generateId('interaction');
            await this.createVertex('DrugInteraction', {
              id: interactionId,
              drug1: medications[i].name,
              drug2: medications[j].name,
              severity: interaction.severity,
              description: interaction.description,
              clinicalSignificance: interaction.severity === 'high' ? 'Monitor closely' : 'Be aware'
            });
            this.stats.interactions++;

            await this.createEdge(medications[i].id, interactionId, 'INTERACTS_WITH');
            await this.createEdge(medications[j].id, interactionId, 'INTERACTS_WITH');
            await this.createEdge(interactionId, patientId, 'INDICATES');
          }
        }
      }
    }
  }

  /**
   * Load procedure
   */
  async loadProcedure(patientId, proc, encounterId) {
    const procId = this.generateId('procedure');

    await this.createVertex('Procedure', {
      id: procId,
      cptCode: proc.code,
      description: proc.description,
      codeSystem: proc.codeSystem || 'CPT',
      date: proc.date,
      status: proc.status || 'completed'
    });
    this.stats.procedures++;

    await this.createEdge(patientId, procId, 'HAD_PROCEDURE', {
      date: proc.date
    });

    return procId;
  }

  /**
   * Load allergy
   */
  async loadAllergy(patientId, allergy) {
    const allergyId = this.generateId('allergy');

    await this.createVertex('Allergy', {
      id: allergyId,
      allergen: allergy.allergen,
      code: allergy.code,
      reaction: allergy.reaction,
      severity: allergy.severity || 'moderate',
      status: 'active'
    });
    this.stats.allergies++;

    await this.createEdge(patientId, allergyId, 'HAS_ALLERGY');

    return allergyId;
  }

  /**
   * Load vital sign
   */
  async loadVitalSign(patientId, vital, encounterId) {
    const vitalId = this.generateId('vital');

    const measurements = vital.measurements || [];
    const bp = measurements.find(m => m.type?.includes('Blood Pressure'));
    const hr = measurements.find(m => m.type?.includes('Heart Rate'));
    const temp = measurements.find(m => m.type?.includes('Temperature'));
    const weight = measurements.find(m => m.type?.includes('Weight'));

    await this.createVertex('VitalSign', {
      id: vitalId,
      date: vital.date,
      bloodPressureSystolic: bp?.value?.split('/')[0],
      bloodPressureDiastolic: bp?.value?.split('/')[1],
      heartRate: hr?.value,
      temperature: temp?.value,
      weight: weight?.value,
      measurementCount: measurements.length
    });
    this.stats.vitalSigns++;

    await this.createEdge(patientId, vitalId, 'HAS_VITAL_SIGN', {
      date: vital.date
    });

    return vitalId;
  }

  /**
   * Load lab result
   */
  async loadLabResult(patientId, lab, encounterId) {
    const labId = this.generateId('lab');

    await this.createVertex('LabResult', {
      id: labId,
      testName: lab.testName,
      loincCode: lab.loincCode,
      value: lab.value,
      unit: lab.unit,
      referenceRange: lab.referenceRange,
      date: lab.date,
      status: lab.status || 'final',
      isAbnormal: this.isLabAbnormal(lab)
    });
    this.stats.labResults++;

    await this.createEdge(patientId, labId, 'HAS_LAB_RESULT', {
      date: lab.date
    });

    return labId;
  }

  /**
   * Check if lab result is abnormal
   */
  isLabAbnormal(lab) {
    // Simplified abnormal check
    if (!lab.value || !lab.referenceRange) return false;
    const value = parseFloat(lab.value);
    if (isNaN(value)) return false;

    const rangeMatch = lab.referenceRange?.match(/([\d.]+)\s*-\s*([\d.]+)/);
    if (rangeMatch) {
      const low = parseFloat(rangeMatch[1]);
      const high = parseFloat(rangeMatch[2]);
      return value < low || value > high;
    }
    return false;
  }

  /**
   * Generate V2 synthetic data (CareGaps, TreatmentPlans, etc.)
   */
  async generateV2SyntheticData(patientId, patientData) {
    console.log('  Generating v2 synthetic data...');

    // Analyze patient conditions
    const hasDiabetes = patientData.diagnoses?.some(d =>
      d.code?.startsWith('E11') || d.description?.toLowerCase().includes('diabetes'));
    const hasHeartDisease = patientData.diagnoses?.some(d =>
      d.code?.startsWith('I') || d.description?.toLowerCase().includes('heart'));

    // Generate care gaps based on conditions
    if (hasDiabetes) {
      await this.createCareGap(patientId, CARE_GAP_TEMPLATES[0]); // Eye exam
      await this.createCareGap(patientId, CARE_GAP_TEMPLATES[1]); // Foot exam
      await this.createCareGap(patientId, CARE_GAP_TEMPLATES[3]); // HbA1c
    }

    // Create flu vaccination gap for all patients
    await this.createCareGap(patientId, CARE_GAP_TEMPLATES[2]);

    // Create treatment plan if conditions exist
    if (hasDiabetes || hasHeartDisease) {
      await this.createTreatmentPlan(patientId, hasDiabetes, hasHeartDisease);
    }

    // Create synthetic family history
    await this.createFamilyHistory(patientId, hasDiabetes, hasHeartDisease);

    // Create immunization records
    await this.createImmunizationRecords(patientId);

    // Create consent record
    await this.createConsent(patientId);
  }

  /**
   * Create care gap
   */
  async createCareGap(patientId, template) {
    const gapId = this.generateId('caregap');

    await this.createVertex('CareGap', {
      id: gapId,
      gapType: template.type,
      gapCode: template.code,
      description: template.description,
      priority: template.priority,
      status: 'open',
      identifiedDate: new Date().toISOString().split('T')[0],
      dueDate: this.calculateDueDate(template.priority)
    });
    this.stats.careGaps++;

    await this.createEdge(patientId, gapId, 'IDENTIFIED_GAP');

    return gapId;
  }

  /**
   * Calculate due date based on priority
   */
  calculateDueDate(priority) {
    const date = new Date();
    switch (priority) {
      case 'high': date.setDate(date.getDate() + 14); break;
      case 'medium': date.setDate(date.getDate() + 30); break;
      default: date.setDate(date.getDate() + 60);
    }
    return date.toISOString().split('T')[0];
  }

  /**
   * Create treatment plan with goals
   */
  async createTreatmentPlan(patientId, hasDiabetes, hasHeartDisease) {
    const planId = this.generateId('treatmentplan');

    let planName = 'Chronic Disease Management';
    if (hasDiabetes && hasHeartDisease) {
      planName = 'Diabetes & Cardiovascular Care Plan';
    } else if (hasDiabetes) {
      planName = 'Diabetes Management Plan';
    } else if (hasHeartDisease) {
      planName = 'Cardiovascular Care Plan';
    }

    await this.createVertex('TreatmentPlan', {
      id: planId,
      name: planName,
      status: 'active',
      startDate: new Date().toISOString().split('T')[0],
      targetEndDate: this.calculateDueDate('low'),
      category: 'chronic-disease-management'
    });
    this.stats.treatmentPlans++;

    await this.createEdge(patientId, planId, 'ADDRESSES');

    // Create goals for the treatment plan
    const goals = [];

    if (hasDiabetes) {
      goals.push({
        description: 'Maintain HbA1c below 7.0%',
        targetValue: '< 7.0%',
        measure: 'HbA1c'
      });
      goals.push({
        description: 'Monitor blood glucose daily',
        targetValue: 'Fasting < 130 mg/dL',
        measure: 'Blood Glucose'
      });
    }

    if (hasHeartDisease) {
      goals.push({
        description: 'Control blood pressure',
        targetValue: '< 130/80 mmHg',
        measure: 'Blood Pressure'
      });
      goals.push({
        description: 'Maintain healthy cholesterol levels',
        targetValue: 'LDL < 100 mg/dL',
        measure: 'LDL Cholesterol'
      });
    }

    for (const goal of goals) {
      const goalId = this.generateId('goal');
      await this.createVertex('CarePlanGoal', {
        id: goalId,
        description: goal.description,
        targetValue: goal.targetValue,
        measure: goal.measure,
        status: 'in-progress',
        progress: Math.floor(Math.random() * 50) + 30 // 30-80% progress
      });
      this.stats.goals++;

      await this.createEdge(planId, goalId, 'HAS_GOAL');
    }

    return planId;
  }

  /**
   * Create family history
   */
  async createFamilyHistory(patientId, hasDiabetes, hasHeartDisease) {
    const familyConditions = [];

    // 60% chance to have family history of diabetes if patient has it
    if (hasDiabetes && Math.random() > 0.4) {
      familyConditions.push({
        relationship: 'parent',
        condition: 'Type 2 Diabetes',
        icdCode: 'E11',
        ageAtOnset: 45 + Math.floor(Math.random() * 20)
      });
    }

    // 50% chance to have family history of heart disease if patient has it
    if (hasHeartDisease && Math.random() > 0.5) {
      familyConditions.push({
        relationship: 'parent',
        condition: 'Coronary Artery Disease',
        icdCode: 'I25',
        ageAtOnset: 55 + Math.floor(Math.random() * 15)
      });
    }

    // Add general family history for variety
    if (Math.random() > 0.6) {
      familyConditions.push({
        relationship: 'grandparent',
        condition: 'Hypertension',
        icdCode: 'I10',
        ageAtOnset: 50 + Math.floor(Math.random() * 20)
      });
    }

    for (const fhx of familyConditions) {
      const fhxId = this.generateId('familyhx');
      await this.createVertex('FamilyHistory', {
        id: fhxId,
        relationship: fhx.relationship,
        condition: fhx.condition,
        icdCode: fhx.icdCode,
        ageAtOnset: fhx.ageAtOnset,
        isDeceased: Math.random() > 0.7
      });
      this.stats.familyHistory++;

      await this.createEdge(patientId, fhxId, 'HAS_FAMILY_HISTORY');
    }
  }

  /**
   * Create immunization records
   */
  async createImmunizationRecords(patientId) {
    const immunizations = [
      { name: 'Influenza', cvxCode: '141', date: this.randomPastDate(365) },
      { name: 'COVID-19', cvxCode: '208', date: this.randomPastDate(180) },
      { name: 'Tdap', cvxCode: '115', date: this.randomPastDate(3650) }, // ~10 years
      { name: 'Pneumococcal', cvxCode: '133', date: this.randomPastDate(1825) } // ~5 years
    ];

    for (const imm of immunizations) {
      // 70% chance to have each immunization
      if (Math.random() > 0.3) {
        const immId = this.generateId('immunization');
        await this.createVertex('ImmunizationRecord', {
          id: immId,
          vaccineName: imm.name,
          cvxCode: imm.cvxCode,
          administrationDate: imm.date,
          status: 'completed',
          lotNumber: `LOT${Math.floor(100000 + Math.random() * 900000)}`
        });
        this.stats.immunizations++;

        await this.createEdge(patientId, immId, 'HAS_IMMUNIZATION');
      }
    }
  }

  /**
   * Generate random past date
   */
  randomPastDate(maxDaysAgo) {
    const date = new Date();
    date.setDate(date.getDate() - Math.floor(Math.random() * maxDaysAgo));
    return date.toISOString().split('T')[0];
  }

  /**
   * Create consent record
   */
  async createConsent(patientId) {
    const consentId = this.generateId('consent');

    await this.createVertex('Consent', {
      id: consentId,
      consentType: 'treatment',
      status: 'active',
      scope: 'general-medical-care',
      grantedDate: this.randomPastDate(365),
      expirationDate: this.calculateDueDate('low')
    });

    await this.createEdge(patientId, consentId, 'CONSENTED_TO');

    // Data sharing consent
    const dataSharingId = this.generateId('consent');
    await this.createVertex('Consent', {
      id: dataSharingId,
      consentType: 'data-sharing',
      status: 'active',
      scope: 'health-information-exchange',
      grantedDate: this.randomPastDate(365),
      expirationDate: this.calculateDueDate('low')
    });

    await this.createEdge(patientId, dataSharingId, 'CONSENTED_TO');
  }

  /**
   * Load all CCDA files from directory
   */
  async loadFromDirectory(dirPath) {
    console.log(`\n🏥 Loading CCDA files from: ${dirPath}`);
    console.log('Using Healthcare Graph V2 Schema\n');

    const patients = await parseCCDADirectory(dirPath);
    console.log(`Found ${patients.length} patient files\n`);

    for (const patient of patients) {
      try {
        await this.loadPatient(patient, patient.sourceFile);
      } catch (error) {
        console.error(`Failed to load patient from ${patient.sourceFile}:`, error.message);
      }
    }

    return this.stats;
  }

  /**
   * Print statistics
   */
  printStats() {
    console.log('\n' + '='.repeat(50));
    console.log('📊 Healthcare V2 Schema Load Statistics');
    console.log('='.repeat(50));
    console.log(`Patients:        ${this.stats.patients}`);
    console.log(`Providers:       ${this.stats.providers}`);
    console.log(`Encounters:      ${this.stats.encounters}`);
    console.log(`Diagnoses:       ${this.stats.diagnoses}`);
    console.log(`Medications:     ${this.stats.medications}`);
    console.log(`Procedures:      ${this.stats.procedures}`);
    console.log(`Lab Results:     ${this.stats.labResults}`);
    console.log(`Vital Signs:     ${this.stats.vitalSigns}`);
    console.log(`Allergies:       ${this.stats.allergies}`);
    console.log('--- V2 Schema Types ---');
    console.log(`Care Gaps:       ${this.stats.careGaps}`);
    console.log(`Treatment Plans: ${this.stats.treatmentPlans}`);
    console.log(`Goals:           ${this.stats.goals}`);
    console.log(`Interactions:    ${this.stats.interactions}`);
    console.log(`Immunizations:   ${this.stats.immunizations}`);
    console.log(`Family History:  ${this.stats.familyHistory}`);
    console.log('--- Edges ---');
    console.log(`Total Edges:     ${this.stats.edges}`);
    console.log('='.repeat(50));
  }

  async close() {
    await this.client.close();
  }
}

// Main execution
async function main() {
  const loader = new HealthcareV2Loader('ws://localhost:8902/gremlin');

  try {
    await loader.initialize();

    // Load CCDA files from data directory
    const dataDir = path.join(__dirname, '..', 'data');
    await loader.loadFromDirectory(dataDir);

    loader.printStats();

    // Verify data loaded
    console.log('\n✅ Verifying data in secondary Gremlin (8902)...');
    const stats = await loader.client.getStats();
    console.log(`  Vertices: ${stats.vertices}`);
    console.log(`  Edges: ${stats.edges}`);
    console.log('  Vertex Labels:', stats.vertexLabels);
    console.log('  Edge Labels:', stats.edgeLabelCounts);

  } catch (error) {
    console.error('❌ Error:', error.message);
    process.exit(1);
  } finally {
    await loader.close();
  }
}

main();
