/**
 * Load Synthetic Healthcare Data for Schema v2
 *
 * Creates sample data for testing the enhanced healthcare graph schema:
 * - Patients with demographics
 * - Encounters, Diagnoses, Medications
 * - CareGaps (HEDIS measures)
 * - TreatmentPlans with CarePlanGoals
 * - DrugInteractions (reference data)
 * - Consent records
 * - FamilyHistory
 * - ImmunizationRecords
 * - ReferralOrders
 *
 * Usage:
 *   node scripts/load-synthetic-healthcare-data.js [--gremlin-host localhost] [--gremlin-port 8182]
 *
 * @version 2.0.0
 */

import Gremlin from 'gremlin';

// Parse command line arguments
const args = process.argv.slice(2);
const options = {
  host: process.env.GREMLIN_HOST || 'localhost',
  port: process.env.GREMLIN_PORT || 8182
};

for (let i = 0; i < args.length; i++) {
  if (args[i] === '--gremlin-host') options.host = args[++i];
  if (args[i] === '--gremlin-port') options.port = parseInt(args[++i], 10);
}

const GREMLIN_URL = `ws://${options.host}:${options.port}/gremlin`;

// ============================================================================
// SYNTHETIC DATA DEFINITIONS
// ============================================================================

const PATIENTS = [
  {
    id: 'P001', patientId: 'P001', firstName: 'John', lastName: 'Smith',
    dateOfBirth: '1966-03-15', gender: 'Male', age: 58,
    address: '123 Main St', city: 'Chicago', state: 'IL', zip: '60601',
    phone: '312-555-0101', email: 'john.smith@email.com',
    primaryLanguage: 'English', maritalStatus: 'Married', race: 'White', ethnicity: 'Non-Hispanic'
  },
  {
    id: 'P002', patientId: 'P002', firstName: 'Maria', lastName: 'Garcia',
    dateOfBirth: '1975-08-22', gender: 'Female', age: 49,
    address: '456 Oak Ave', city: 'Chicago', state: 'IL', zip: '60602',
    phone: '312-555-0102', email: 'maria.garcia@email.com',
    primaryLanguage: 'Spanish', maritalStatus: 'Single', race: 'Hispanic', ethnicity: 'Hispanic'
  },
  {
    id: 'P003', patientId: 'P003', firstName: 'Robert', lastName: 'Johnson',
    dateOfBirth: '1958-11-30', gender: 'Male', age: 66,
    address: '789 Pine Rd', city: 'Evanston', state: 'IL', zip: '60201',
    phone: '847-555-0103', email: 'robert.j@email.com',
    primaryLanguage: 'English', maritalStatus: 'Widowed', race: 'Black', ethnicity: 'Non-Hispanic'
  },
  {
    id: 'P004', patientId: 'P004', firstName: 'Susan', lastName: 'Williams',
    dateOfBirth: '1970-05-10', gender: 'Female', age: 54,
    address: '321 Elm St', city: 'Skokie', state: 'IL', zip: '60076',
    phone: '847-555-0104', email: 'susan.w@email.com',
    primaryLanguage: 'English', maritalStatus: 'Married', race: 'Asian', ethnicity: 'Non-Hispanic'
  },
  {
    id: 'P005', patientId: 'P005', firstName: 'James', lastName: 'Brown',
    dateOfBirth: '1962-09-05', gender: 'Male', age: 62,
    address: '654 Maple Dr', city: 'Chicago', state: 'IL', zip: '60603',
    phone: '312-555-0105', email: 'james.brown@email.com',
    primaryLanguage: 'English', maritalStatus: 'Divorced', race: 'White', ethnicity: 'Non-Hispanic'
  }
];

const DIAGNOSES = [
  // P001 - Diabetes, Hypertension, Hyperlipidemia
  { id: 'D001', diagnosisId: 'D001', patientId: 'P001', icdCode: 'E11.9', description: 'Type 2 diabetes mellitus without complications', status: 'active', severity: 'moderate', isPrimary: true, diagnosisDate: '2018-05-15' },
  { id: 'D002', diagnosisId: 'D002', patientId: 'P001', icdCode: 'I10', description: 'Essential hypertension', status: 'active', severity: 'mild', isPrimary: false, diagnosisDate: '2015-03-20' },
  { id: 'D003', diagnosisId: 'D003', patientId: 'P001', icdCode: 'E78.5', description: 'Hyperlipidemia, unspecified', status: 'active', severity: 'mild', isPrimary: false, diagnosisDate: '2016-08-10' },
  // P002 - Asthma, Anxiety
  { id: 'D004', diagnosisId: 'D004', patientId: 'P002', icdCode: 'J45.20', description: 'Mild intermittent asthma, uncomplicated', status: 'active', severity: 'mild', isPrimary: true, diagnosisDate: '2010-02-14' },
  { id: 'D005', diagnosisId: 'D005', patientId: 'P002', icdCode: 'F41.1', description: 'Generalized anxiety disorder', status: 'active', severity: 'moderate', isPrimary: false, diagnosisDate: '2019-11-22' },
  // P003 - CHF, COPD, Atrial Fibrillation
  { id: 'D006', diagnosisId: 'D006', patientId: 'P003', icdCode: 'I50.9', description: 'Heart failure, unspecified', status: 'active', severity: 'moderate', isPrimary: true, diagnosisDate: '2020-06-15' },
  { id: 'D007', diagnosisId: 'D007', patientId: 'P003', icdCode: 'J44.1', description: 'COPD with acute exacerbation', status: 'active', severity: 'moderate', isPrimary: false, diagnosisDate: '2017-09-30' },
  { id: 'D008', diagnosisId: 'D008', patientId: 'P003', icdCode: 'I48.91', description: 'Unspecified atrial fibrillation', status: 'active', severity: 'moderate', isPrimary: false, diagnosisDate: '2019-04-12' },
  // P004 - Breast cancer survivor, Osteoporosis
  { id: 'D009', diagnosisId: 'D009', patientId: 'P004', icdCode: 'Z85.3', description: 'Personal history of malignant neoplasm of breast', status: 'resolved', severity: 'severe', isPrimary: false, diagnosisDate: '2015-07-20' },
  { id: 'D010', diagnosisId: 'D010', patientId: 'P004', icdCode: 'M81.0', description: 'Age-related osteoporosis without pathological fracture', status: 'active', severity: 'mild', isPrimary: true, diagnosisDate: '2021-03-15' },
  // P005 - CAD, Diabetes
  { id: 'D011', diagnosisId: 'D011', patientId: 'P005', icdCode: 'I25.10', description: 'Atherosclerotic heart disease of native coronary artery', status: 'active', severity: 'moderate', isPrimary: true, diagnosisDate: '2019-08-25' },
  { id: 'D012', diagnosisId: 'D012', patientId: 'P005', icdCode: 'E11.65', description: 'Type 2 diabetes with hyperglycemia', status: 'active', severity: 'moderate', isPrimary: false, diagnosisDate: '2017-01-10' }
];

const MEDICATIONS = [
  // P001 medications
  { id: 'M001', medicationId: 'M001', patientId: 'P001', rxNormCode: '860975', name: 'Metformin 500mg', genericName: 'metformin', dosage: '500', unit: 'mg', frequency: 'twice daily', route: 'oral', status: 'active', startDate: '2018-05-20' },
  { id: 'M002', medicationId: 'M002', patientId: 'P001', rxNormCode: '314076', name: 'Lisinopril 10mg', genericName: 'lisinopril', dosage: '10', unit: 'mg', frequency: 'once daily', route: 'oral', status: 'active', startDate: '2015-03-25' },
  { id: 'M003', medicationId: 'M003', patientId: 'P001', rxNormCode: '617311', name: 'Atorvastatin 20mg', genericName: 'atorvastatin', dosage: '20', unit: 'mg', frequency: 'once daily at bedtime', route: 'oral', status: 'active', startDate: '2016-08-15' },
  // P002 medications
  { id: 'M004', medicationId: 'M004', patientId: 'P002', rxNormCode: '745679', name: 'Albuterol inhaler', genericName: 'albuterol', dosage: '90', unit: 'mcg', frequency: 'as needed', route: 'inhalation', status: 'active', startDate: '2010-02-20' },
  { id: 'M005', medicationId: 'M005', patientId: 'P002', rxNormCode: '312938', name: 'Sertraline 50mg', genericName: 'sertraline', dosage: '50', unit: 'mg', frequency: 'once daily', route: 'oral', status: 'active', startDate: '2019-12-01' },
  // P003 medications
  { id: 'M006', medicationId: 'M006', patientId: 'P003', rxNormCode: '979092', name: 'Furosemide 40mg', genericName: 'furosemide', dosage: '40', unit: 'mg', frequency: 'once daily', route: 'oral', status: 'active', startDate: '2020-06-20' },
  { id: 'M007', medicationId: 'M007', patientId: 'P003', rxNormCode: '855332', name: 'Warfarin 5mg', genericName: 'warfarin', dosage: '5', unit: 'mg', frequency: 'once daily', route: 'oral', status: 'active', startDate: '2019-04-15' },
  { id: 'M008', medicationId: 'M008', patientId: 'P003', rxNormCode: '746762', name: 'Tiotropium inhaler', genericName: 'tiotropium', dosage: '18', unit: 'mcg', frequency: 'once daily', route: 'inhalation', status: 'active', startDate: '2017-10-05' },
  // P004 medications
  { id: 'M009', medicationId: 'M009', patientId: 'P004', rxNormCode: '904420', name: 'Alendronate 70mg', genericName: 'alendronate', dosage: '70', unit: 'mg', frequency: 'once weekly', route: 'oral', status: 'active', startDate: '2021-03-20' },
  { id: 'M010', medicationId: 'M010', patientId: 'P004', rxNormCode: '311700', name: 'Calcium + Vitamin D', genericName: 'calcium carbonate', dosage: '600', unit: 'mg', frequency: 'twice daily', route: 'oral', status: 'active', startDate: '2021-03-20' },
  // P005 medications
  { id: 'M011', medicationId: 'M011', patientId: 'P005', rxNormCode: '198211', name: 'Aspirin 81mg', genericName: 'aspirin', dosage: '81', unit: 'mg', frequency: 'once daily', route: 'oral', status: 'active', startDate: '2019-08-30' },
  { id: 'M012', medicationId: 'M012', patientId: 'P005', rxNormCode: '860975', name: 'Metformin 1000mg', genericName: 'metformin', dosage: '1000', unit: 'mg', frequency: 'twice daily', route: 'oral', status: 'active', startDate: '2017-01-15' },
  { id: 'M013', medicationId: 'M013', patientId: 'P005', rxNormCode: '617311', name: 'Atorvastatin 40mg', genericName: 'atorvastatin', dosage: '40', unit: 'mg', frequency: 'once daily at bedtime', route: 'oral', status: 'active', startDate: '2019-09-01' }
];

// NEW v2 SCHEMA DATA

const CARE_GAPS = [
  // P001 - Diabetic patient care gaps
  { id: 'CG001', gapId: 'CG001', patientId: 'P001', measureCode: 'CDC-HbA1c', measureName: 'HbA1c Test', category: 'Diabetes Care', priority: 'high', status: 'open', dueDate: '2024-03-15', hedisCode: 'CDC', nqfCode: '0059' },
  { id: 'CG002', gapId: 'CG002', patientId: 'P001', measureCode: 'CDC-EYE', measureName: 'Diabetic Eye Exam', category: 'Diabetes Care', priority: 'high', status: 'open', dueDate: '2024-06-01', hedisCode: 'CDC', nqfCode: '0055' },
  { id: 'CG003', gapId: 'CG003', patientId: 'P001', measureCode: 'CDC-NEPH', measureName: 'Nephropathy Screening', category: 'Diabetes Care', priority: 'medium', status: 'closed', dueDate: '2024-01-15', closedDate: '2024-01-10', hedisCode: 'CDC', nqfCode: '0062' },
  // P002 - Breast cancer screening
  { id: 'CG004', gapId: 'CG004', patientId: 'P002', measureCode: 'BCS', measureName: 'Breast Cancer Screening', category: 'Cancer Screening', priority: 'high', status: 'open', dueDate: '2024-08-22', hedisCode: 'BCS', nqfCode: '2372' },
  // P003 - CHF patient care gaps
  { id: 'CG005', gapId: 'CG005', patientId: 'P003', measureCode: 'CBP', measureName: 'Blood Pressure Control', category: 'Cardiovascular', priority: 'high', status: 'open', dueDate: '2024-02-28', hedisCode: 'CBP', nqfCode: '0018' },
  { id: 'CG006', gapId: 'CG006', patientId: 'P003', measureCode: 'COL', measureName: 'Colorectal Cancer Screening', category: 'Cancer Screening', priority: 'medium', status: 'open', dueDate: '2024-11-30', hedisCode: 'COL', nqfCode: '0034' },
  // P004 - Breast cancer survivor
  { id: 'CG007', gapId: 'CG007', patientId: 'P004', measureCode: 'BCS', measureName: 'Breast Cancer Screening', category: 'Cancer Screening', priority: 'high', status: 'closed', dueDate: '2024-05-10', closedDate: '2024-04-15', hedisCode: 'BCS', nqfCode: '2372' },
  { id: 'CG008', gapId: 'CG008', patientId: 'P004', measureCode: 'OMW', measureName: 'Osteoporosis Management', category: 'Bone Health', priority: 'medium', status: 'open', dueDate: '2024-03-15', hedisCode: 'OMW', nqfCode: '0053' },
  // P005 - CAD patient
  { id: 'CG009', gapId: 'CG009', patientId: 'P005', measureCode: 'SPR', measureName: 'Statin Therapy Adherence', category: 'Cardiovascular', priority: 'high', status: 'open', dueDate: '2024-02-15', hedisCode: 'SPR', nqfCode: '0543' },
  { id: 'CG010', gapId: 'CG010', patientId: 'P005', measureCode: 'CDC-HbA1c', measureName: 'HbA1c Test', category: 'Diabetes Care', priority: 'high', status: 'open', dueDate: '2024-04-10', hedisCode: 'CDC', nqfCode: '0059' }
];

const TREATMENT_PLANS = [
  { id: 'TP001', planId: 'TP001', patientId: 'P001', status: 'active', title: 'Diabetes Management Plan', description: 'Comprehensive diabetes management with diet, exercise, and medication', startDate: '2024-01-01', targetEndDate: '2024-12-31', conditionId: 'D001', category: 'chronic_disease' },
  { id: 'TP002', planId: 'TP002', patientId: 'P003', status: 'active', title: 'Heart Failure Management', description: 'CHF management with medication optimization and lifestyle modifications', startDate: '2024-01-15', targetEndDate: '2024-06-30', conditionId: 'D006', category: 'chronic_disease' },
  { id: 'TP003', planId: 'TP003', patientId: 'P005', status: 'active', title: 'Cardiac Rehabilitation', description: 'Post-CAD diagnosis cardiac rehabilitation program', startDate: '2024-02-01', targetEndDate: '2024-05-01', conditionId: 'D011', category: 'rehabilitation' }
];

const CARE_PLAN_GOALS = [
  // P001 Diabetes goals
  { id: 'CPG001', goalId: 'CPG001', planId: 'TP001', description: 'Achieve HbA1c below 7%', targetValue: '7', targetDate: '2024-06-30', status: 'in_progress', priority: 'high', measureCode: 'HbA1c', currentValue: '7.8' },
  { id: 'CPG002', goalId: 'CPG002', planId: 'TP001', description: 'Blood pressure below 130/80', targetValue: '130/80', targetDate: '2024-03-31', status: 'achieved', priority: 'high', measureCode: 'BP', currentValue: '128/78', achievedDate: '2024-02-15' },
  { id: 'CPG003', goalId: 'CPG003', planId: 'TP001', description: 'Weight loss of 10 lbs', targetValue: '190', targetDate: '2024-06-30', status: 'in_progress', priority: 'medium', measureCode: 'Weight', currentValue: '198' },
  // P003 CHF goals
  { id: 'CPG004', goalId: 'CPG004', planId: 'TP002', description: 'Reduce fluid retention - daily weight monitoring', targetValue: 'stable', targetDate: '2024-03-31', status: 'in_progress', priority: 'high', measureCode: 'Weight', currentValue: 'fluctuating' },
  { id: 'CPG005', goalId: 'CPG005', planId: 'TP002', description: 'Sodium intake below 2000mg/day', targetValue: '2000', targetDate: '2024-02-28', status: 'in_progress', priority: 'medium', measureCode: 'Sodium', currentValue: '2200' },
  // P005 Cardiac rehab goals
  { id: 'CPG006', goalId: 'CPG006', planId: 'TP003', description: 'Complete 36 supervised exercise sessions', targetValue: '36', targetDate: '2024-05-01', status: 'in_progress', priority: 'high', measureCode: 'Sessions', currentValue: '12' },
  { id: 'CPG007', goalId: 'CPG007', planId: 'TP003', description: 'LDL cholesterol below 70 mg/dL', targetValue: '70', targetDate: '2024-04-15', status: 'in_progress', priority: 'high', measureCode: 'LDL', currentValue: '85' }
];

const CONSENTS = [
  { id: 'CON001', consentId: 'CON001', patientId: 'P001', consentType: 'TREATMENT', status: 'active', grantedDate: '2023-01-15', expirationDate: '2025-01-15', scope: 'general_treatment' },
  { id: 'CON002', consentId: 'CON002', patientId: 'P001', consentType: 'HIE', status: 'active', grantedDate: '2023-01-15', expirationDate: '2025-01-15', scope: 'health_information_exchange' },
  { id: 'CON003', consentId: 'CON003', patientId: 'P002', consentType: 'TREATMENT', status: 'active', grantedDate: '2022-06-20', expirationDate: '2024-06-20', scope: 'general_treatment' },
  { id: 'CON004', consentId: 'CON004', patientId: 'P003', consentType: 'TREATMENT', status: 'active', grantedDate: '2023-03-10', expirationDate: '2025-03-10', scope: 'general_treatment' },
  { id: 'CON005', consentId: 'CON005', patientId: 'P003', consentType: 'RESEARCH', status: 'active', grantedDate: '2023-06-01', expirationDate: '2025-06-01', scope: 'clinical_research' },
  { id: 'CON006', consentId: 'CON006', patientId: 'P004', consentType: 'TREATMENT', status: 'active', grantedDate: '2021-07-15', expirationDate: '2025-07-15', scope: 'general_treatment' },
  { id: 'CON007', consentId: 'CON007', patientId: 'P005', consentType: 'TREATMENT', status: 'active', grantedDate: '2023-08-01', expirationDate: '2025-08-01', scope: 'general_treatment' }
];

const FAMILY_HISTORY = [
  // P001 - Family history of diabetes and heart disease
  { id: 'FH001', patientId: 'P001', relationship: 'Father', condition: 'Type 2 Diabetes', icdCode: 'E11.9', onsetAge: 55, isDeceased: true, ageAtDeath: 72, causeOfDeath: 'Myocardial infarction' },
  { id: 'FH002', patientId: 'P001', relationship: 'Mother', condition: 'Hypertension', icdCode: 'I10', onsetAge: 50, isDeceased: false },
  // P003 - Family history of heart disease
  { id: 'FH003', patientId: 'P003', relationship: 'Father', condition: 'Heart Failure', icdCode: 'I50.9', onsetAge: 60, isDeceased: true, ageAtDeath: 68, causeOfDeath: 'Congestive heart failure' },
  { id: 'FH004', patientId: 'P003', relationship: 'Brother', condition: 'Atrial Fibrillation', icdCode: 'I48.91', onsetAge: 58, isDeceased: false },
  // P004 - Family history of breast cancer
  { id: 'FH005', patientId: 'P004', relationship: 'Mother', condition: 'Breast Cancer', icdCode: 'C50.9', onsetAge: 52, isDeceased: true, ageAtDeath: 61, causeOfDeath: 'Metastatic breast cancer' },
  { id: 'FH006', patientId: 'P004', relationship: 'Sister', condition: 'Breast Cancer', icdCode: 'C50.9', onsetAge: 48, isDeceased: false },
  // P005 - Family history of CAD
  { id: 'FH007', patientId: 'P005', relationship: 'Father', condition: 'Coronary Artery Disease', icdCode: 'I25.10', onsetAge: 58, isDeceased: true, ageAtDeath: 65, causeOfDeath: 'Myocardial infarction' }
];

const IMMUNIZATION_RECORDS = [
  // P001 immunizations
  { id: 'IMM001', immunizationId: 'IMM001', patientId: 'P001', vaccineCode: '141', vaccineName: 'Influenza Vaccine', administrationDate: '2023-10-15', manufacturer: 'Sanofi', lotNumber: 'FL2023-456' },
  { id: 'IMM002', immunizationId: 'IMM002', patientId: 'P001', vaccineCode: '33', vaccineName: 'Pneumococcal (PPSV23)', administrationDate: '2022-03-20', manufacturer: 'Merck', lotNumber: 'PN2022-123' },
  // P002 immunizations
  { id: 'IMM003', immunizationId: 'IMM003', patientId: 'P002', vaccineCode: '141', vaccineName: 'Influenza Vaccine', administrationDate: '2023-11-01', manufacturer: 'GlaxoSmithKline', lotNumber: 'FL2023-789' },
  // P003 immunizations - higher risk, more vaccines
  { id: 'IMM004', immunizationId: 'IMM004', patientId: 'P003', vaccineCode: '141', vaccineName: 'Influenza Vaccine', administrationDate: '2023-09-20', manufacturer: 'Sanofi', lotNumber: 'FL2023-321' },
  { id: 'IMM005', immunizationId: 'IMM005', patientId: 'P003', vaccineCode: '33', vaccineName: 'Pneumococcal (PPSV23)', administrationDate: '2021-05-10', manufacturer: 'Merck', lotNumber: 'PN2021-654' },
  { id: 'IMM006', immunizationId: 'IMM006', patientId: 'P003', vaccineCode: '212', vaccineName: 'COVID-19 Vaccine (Moderna Bivalent)', administrationDate: '2023-10-05', manufacturer: 'Moderna', lotNumber: 'CV2023-987' },
  // P004 immunizations
  { id: 'IMM007', immunizationId: 'IMM007', patientId: 'P004', vaccineCode: '141', vaccineName: 'Influenza Vaccine', administrationDate: '2023-10-20', manufacturer: 'Sanofi', lotNumber: 'FL2023-654' },
  { id: 'IMM008', immunizationId: 'IMM008', patientId: 'P004', vaccineCode: '121', vaccineName: 'Zoster Vaccine (Shingrix)', administrationDate: '2023-02-15', manufacturer: 'GlaxoSmithKline', lotNumber: 'ZV2023-111' },
  // P005 immunizations
  { id: 'IMM009', immunizationId: 'IMM009', patientId: 'P005', vaccineCode: '141', vaccineName: 'Influenza Vaccine', administrationDate: '2023-10-25', manufacturer: 'Sanofi', lotNumber: 'FL2023-852' }
];

const REFERRAL_ORDERS = [
  // P001 - Referral to ophthalmologist for diabetic eye exam
  { id: 'REF001', referralId: 'REF001', patientId: 'P001', referringProviderId: 'DR001', receivingProviderId: 'DR010', specialty: 'Ophthalmology', priority: 'routine', status: 'scheduled', reason: 'Annual diabetic eye exam', diagnosisId: 'D001', requestDate: '2024-01-15', scheduledDate: '2024-02-20' },
  // P003 - Referral to cardiologist
  { id: 'REF002', referralId: 'REF002', patientId: 'P003', referringProviderId: 'DR001', receivingProviderId: 'DR020', specialty: 'Cardiology', priority: 'urgent', status: 'completed', reason: 'CHF optimization', diagnosisId: 'D006', requestDate: '2024-01-10', scheduledDate: '2024-01-18', completedDate: '2024-01-18' },
  // P004 - Referral to oncologist for survivorship care
  { id: 'REF003', referralId: 'REF003', patientId: 'P004', referringProviderId: 'DR001', receivingProviderId: 'DR030', specialty: 'Oncology', priority: 'routine', status: 'pending', reason: 'Annual survivorship visit', diagnosisId: 'D009', requestDate: '2024-02-01' },
  // P005 - Referral to cardiac rehab
  { id: 'REF004', referralId: 'REF004', patientId: 'P005', referringProviderId: 'DR020', receivingProviderId: 'DR040', specialty: 'Cardiac Rehabilitation', priority: 'routine', status: 'active', reason: 'Post-CAD cardiac rehabilitation', diagnosisId: 'D011', requestDate: '2024-01-25', scheduledDate: '2024-02-01' }
];

// ============================================================================
// DATA LOADER CLASS
// ============================================================================

class SyntheticDataLoader {
  constructor() {
    this.connection = null;
    this.g = null;
    this.stats = { vertices: 0, edges: 0 };
  }

  async connect() {
    console.log(`Connecting to Gremlin server at ${GREMLIN_URL}...`);

    // Use Client API (same as CosmosGremlinClient)
    const authenticator = new Gremlin.driver.auth.PlainTextSaslAuthenticator(
      '/dbs/metalligent/colls/healthcare-graph',
      'C2y6yDjf5/R+ob0N8A7Cgv30VRDJIWEHLM+4QDU5DE2nQ9nDuVTqobD4b8mGGyPMbIZnqyMsEcaGQy67XIw/Jw==' // Emulator key
    );

    this.client = new Gremlin.driver.Client(GREMLIN_URL, {
      authenticator,
      traversalSource: 'g',
      rejectUnauthorized: false,
      mimeType: 'application/vnd.gremlin-v3.0+json'
    });

    await this.client.open();
    const result = await this.client.submit('g.V().count()');
    const count = result.first();
    console.log(`Connected successfully. Current vertex count: ${count}`);
  }

  async disconnect() {
    if (this.client) {
      await this.client.close();
      console.log('Disconnected from Gremlin server.');
    }
  }

  async addVertex(label, properties) {
    // Build Gremlin query string
    let query = `g.addV('${label}')`;
    for (const [key, value] of Object.entries(properties)) {
      if (value !== undefined && value !== null) {
        const escaped = String(value).replace(/'/g, "\\'");
        query += `.property('${key}', '${escaped}')`;
      }
    }
    await this.client.submit(query);
    this.stats.vertices++;
  }

  async addEdge(fromLabel, fromId, toLabel, toId, edgeLabel, properties = {}) {
    try {
      // Use as('from') pattern to avoid nested traversal issues with TinkerPop
      // Pattern: g.V().has(fromLabel, 'id', fromId).as('from').V().has(toLabel, 'id', toId).addE(label).from('from')
      let query = `g.V().has('${fromLabel}', 'id', '${fromId}').as('from').V().has('${toLabel}', 'id', '${toId}').addE('${edgeLabel}').from('from')`;
      for (const [key, value] of Object.entries(properties)) {
        if (value !== undefined && value !== null) {
          const escaped = String(value).replace(/'/g, "\\'");
          query += `.property('${key}', '${escaped}')`;
        }
      }
      await this.client.submit(query);
      this.stats.edges++;
    } catch (error) {
      console.warn(`  Warning: Could not create edge ${fromId} -[${edgeLabel}]-> ${toId}: ${error.message}`);
    }
  }

  async loadPatients() {
    console.log('\n=== Loading Patients ===');
    for (const patient of PATIENTS) {
      await this.addVertex('Patient', patient);
      console.log(`  Created patient: ${patient.patientId} - ${patient.firstName} ${patient.lastName}`);
    }
  }

  async loadDiagnoses() {
    console.log('\n=== Loading Diagnoses ===');
    for (const diagnosis of DIAGNOSES) {
      await this.addVertex('Diagnosis', diagnosis);
      await this.addEdge('Patient', diagnosis.patientId, 'Diagnosis', diagnosis.id, 'HAS_DIAGNOSIS');
      console.log(`  Created diagnosis: ${diagnosis.icdCode} for ${diagnosis.patientId}`);
    }
  }

  async loadMedications() {
    console.log('\n=== Loading Medications ===');
    for (const medication of MEDICATIONS) {
      await this.addVertex('Medication', medication);
      await this.addEdge('Patient', medication.patientId, 'Medication', medication.id, 'PRESCRIBED');
      console.log(`  Created medication: ${medication.name} for ${medication.patientId}`);
    }
  }

  async loadCareGaps() {
    console.log('\n=== Loading Care Gaps ===');
    for (const gap of CARE_GAPS) {
      await this.addVertex('CareGap', gap);
      await this.addEdge('CareGap', gap.id, 'Patient', gap.patientId, 'IDENTIFIED_GAP');
      console.log(`  Created care gap: ${gap.measureName} for ${gap.patientId} (${gap.status})`);
    }
  }

  async loadTreatmentPlans() {
    console.log('\n=== Loading Treatment Plans ===');
    for (const plan of TREATMENT_PLANS) {
      await this.addVertex('TreatmentPlan', plan);
      await this.addEdge('Patient', plan.patientId, 'TreatmentPlan', plan.id, 'HAS_PLAN');
      if (plan.conditionId) {
        await this.addEdge('TreatmentPlan', plan.id, 'Diagnosis', plan.conditionId, 'ADDRESSES');
      }
      console.log(`  Created treatment plan: ${plan.title} for ${plan.patientId}`);
    }
  }

  async loadCarePlanGoals() {
    console.log('\n=== Loading Care Plan Goals ===');
    for (const goal of CARE_PLAN_GOALS) {
      await this.addVertex('CarePlanGoal', goal);
      await this.addEdge('TreatmentPlan', goal.planId, 'CarePlanGoal', goal.id, 'HAS_GOAL');
      console.log(`  Created goal: ${goal.description.substring(0, 40)}...`);
    }
  }

  async loadConsents() {
    console.log('\n=== Loading Consent Records ===');
    for (const consent of CONSENTS) {
      await this.addVertex('Consent', consent);
      await this.addEdge('Patient', consent.patientId, 'Consent', consent.id, 'CONSENTED_TO');
      console.log(`  Created consent: ${consent.consentType} for ${consent.patientId}`);
    }
  }

  async loadFamilyHistory() {
    console.log('\n=== Loading Family History ===');
    for (const fh of FAMILY_HISTORY) {
      await this.addVertex('FamilyHistory', fh);
      await this.addEdge('Patient', fh.patientId, 'FamilyHistory', fh.id, 'HAS_FAMILY_HISTORY');
      console.log(`  Created family history: ${fh.relationship} - ${fh.condition} for ${fh.patientId}`);
    }
  }

  async loadImmunizations() {
    console.log('\n=== Loading Immunization Records ===');
    for (const imm of IMMUNIZATION_RECORDS) {
      await this.addVertex('ImmunizationRecord', imm);
      await this.addEdge('Patient', imm.patientId, 'ImmunizationRecord', imm.id, 'HAS_IMMUNIZATION');
      console.log(`  Created immunization: ${imm.vaccineName} for ${imm.patientId}`);
    }
  }

  async loadReferrals() {
    console.log('\n=== Loading Referral Orders ===');
    for (const ref of REFERRAL_ORDERS) {
      await this.addVertex('ReferralOrder', ref);
      await this.addEdge('Patient', ref.patientId, 'ReferralOrder', ref.id, 'HAS_REFERRAL');
      if (ref.diagnosisId) {
        await this.addEdge('ReferralOrder', ref.id, 'Diagnosis', ref.diagnosisId, 'REFERRED_FOR');
      }
      console.log(`  Created referral: ${ref.specialty} for ${ref.patientId} (${ref.status})`);
    }
  }

  printSummary() {
    console.log('\n========================================');
    console.log('Synthetic Data Loading Complete');
    console.log('========================================');
    console.log(`Total vertices created: ${this.stats.vertices}`);
    console.log(`Total edges created: ${this.stats.edges}`);
    console.log('\nData breakdown:');
    console.log(`  - Patients: ${PATIENTS.length}`);
    console.log(`  - Diagnoses: ${DIAGNOSES.length}`);
    console.log(`  - Medications: ${MEDICATIONS.length}`);
    console.log(`  - Care Gaps: ${CARE_GAPS.length}`);
    console.log(`  - Treatment Plans: ${TREATMENT_PLANS.length}`);
    console.log(`  - Care Plan Goals: ${CARE_PLAN_GOALS.length}`);
    console.log(`  - Consents: ${CONSENTS.length}`);
    console.log(`  - Family History: ${FAMILY_HISTORY.length}`);
    console.log(`  - Immunizations: ${IMMUNIZATION_RECORDS.length}`);
    console.log(`  - Referrals: ${REFERRAL_ORDERS.length}`);
    console.log('========================================\n');
  }

  async loadAll() {
    try {
      await this.connect();

      // Load in order (patients first, then related entities)
      await this.loadPatients();
      await this.loadDiagnoses();
      await this.loadMedications();
      await this.loadCareGaps();
      await this.loadTreatmentPlans();
      await this.loadCarePlanGoals();
      await this.loadConsents();
      await this.loadFamilyHistory();
      await this.loadImmunizations();
      await this.loadReferrals();

      this.printSummary();
      console.log('Synthetic healthcare data loaded successfully!');
    } catch (error) {
      console.error('Data loading failed:', error);
      throw error;
    } finally {
      await this.disconnect();
    }
  }
}

// Run loader
const loader = new SyntheticDataLoader();
loader.loadAll().catch(error => {
  console.error('Fatal error:', error);
  process.exit(1);
});
