#!/usr/bin/env node
/**
 * Generate Realistic 20-Year Synthetic Healthcare Data
 *
 * Realistic patterns:
 * - Healthy adults: sporadic visits every 1-3 years
 * - Chronic conditions: regular follow-ups once diagnosed
 * - Aging: visit frequency increases with age
 * - Life events: pregnancy, surgery, injuries create clustered visits
 * - Gaps: patients disappear for years, switch providers, move
 *
 * Run: node scripts/generate-synthetic-data.js
 */

import { CosmosGraphService } from '../src/database/CosmosGraphService.js';
import dotenv from 'dotenv';

dotenv.config();

// ============================================
// CONFIGURATION
// ============================================

const START_YEAR = 2005;
const END_YEAR = 2025;
const NUM_PATIENTS = parseInt(process.env.NUM_PATIENTS) || 10; // Use smaller number for emulator testing
const THROTTLE_MS = parseInt(process.env.THROTTLE_MS) || 100; // Increased delay for emulator rate limits

// Throttle helper
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

// ============================================
// REFERENCE DATA
// ============================================

const FIRST_NAMES_MALE = ['James', 'John', 'Robert', 'Michael', 'William', 'David', 'Richard', 'Joseph',
  'Thomas', 'Charles', 'Christopher', 'Daniel', 'Matthew', 'Anthony', 'Mark', 'Donald', 'Steven', 'Paul',
  'Jose', 'Carlos', 'Juan', 'Luis', 'Miguel', 'Wei', 'Ahmed', 'Mohammad', 'Raj', 'Hiroshi'];

const FIRST_NAMES_FEMALE = ['Mary', 'Patricia', 'Jennifer', 'Linda', 'Elizabeth', 'Barbara', 'Susan', 'Jessica',
  'Sarah', 'Karen', 'Lisa', 'Nancy', 'Betty', 'Margaret', 'Sandra', 'Ashley', 'Dorothy', 'Kimberly',
  'Maria', 'Rosa', 'Ana', 'Carmen', 'Fatima', 'Aisha', 'Priya', 'Mei', 'Yuki', 'Soo-Jin'];

const LAST_NAMES = ['Smith', 'Johnson', 'Williams', 'Brown', 'Jones', 'Garcia', 'Miller', 'Davis',
  'Rodriguez', 'Martinez', 'Hernandez', 'Lopez', 'Wilson', 'Anderson', 'Thomas', 'Taylor',
  'Moore', 'Jackson', 'Martin', 'Lee', 'Patel', 'Kim', 'Chen', 'Singh', 'Nguyen', 'O\'Brien',
  'Washington', 'White', 'Harris', 'Clark', 'Lewis', 'Robinson', 'Walker', 'Young'];

const CITIES = [
  { city: 'Boston', state: 'MA', zips: ['02101', '02108', '02115', '02120', '02134'] },
  { city: 'Cambridge', state: 'MA', zips: ['02138', '02139', '02140', '02141', '02142'] },
  { city: 'Worcester', state: 'MA', zips: ['01601', '01602', '01603', '01604', '01605'] },
  { city: 'Springfield', state: 'MA', zips: ['01101', '01103', '01104', '01105', '01107'] }
];

const STREETS = ['Main St', 'Oak Ave', 'Maple Dr', 'Cedar Ln', 'Pine Rd', 'Elm St', 'Washington Blvd',
  'Park Ave', 'Lake Dr', 'Hill Rd', 'River Rd', 'Forest Ave', 'Sunset Blvd', 'Spring St',
  'Church St', 'School St', 'Court St', 'High St', 'Mill Rd', 'Pleasant St'];

// Chronic conditions with typical onset ages and management patterns
const CHRONIC_CONDITIONS = [
  { icd: 'E11.9', desc: 'Type 2 diabetes mellitus', onsetAgeMin: 35, onsetAgeMax: 70, followUpMonths: 3 },
  { icd: 'I10', desc: 'Essential hypertension', onsetAgeMin: 30, onsetAgeMax: 65, followUpMonths: 6 },
  { icd: 'E78.5', desc: 'Hyperlipidemia', onsetAgeMin: 35, onsetAgeMax: 60, followUpMonths: 6 },
  { icd: 'J45.909', desc: 'Asthma', onsetAgeMin: 5, onsetAgeMax: 40, followUpMonths: 12 },
  { icd: 'F32.9', desc: 'Major depressive disorder', onsetAgeMin: 18, onsetAgeMax: 55, followUpMonths: 3 },
  { icd: 'M54.5', desc: 'Chronic low back pain', onsetAgeMin: 25, onsetAgeMax: 60, followUpMonths: 6 },
  { icd: 'K21.0', desc: 'GERD', onsetAgeMin: 25, onsetAgeMax: 65, followUpMonths: 12 },
  { icd: 'G43.909', desc: 'Migraine', onsetAgeMin: 15, onsetAgeMax: 45, followUpMonths: 6 }
];

// Acute conditions (episodic, one-time or short duration)
const ACUTE_CONDITIONS = [
  { icd: 'J06.9', desc: 'Acute upper respiratory infection' },
  { icd: 'N39.0', desc: 'Urinary tract infection' },
  { icd: 'J02.9', desc: 'Acute pharyngitis' },
  { icd: 'H66.90', desc: 'Otitis media' },
  { icd: 'K52.9', desc: 'Gastroenteritis' },
  { icd: 'S93.40', desc: 'Ankle sprain' },
  { icd: 'S61.0', desc: 'Laceration of hand' },
  { icd: 'J18.9', desc: 'Pneumonia' },
  { icd: 'L03.90', desc: 'Cellulitis' },
  { icd: 'M25.50', desc: 'Joint pain' }
];

// Medications mapped to conditions
const MEDICATIONS_BY_CONDITION = {
  'E11.9': [ // Diabetes
    { rxnorm: '860975', name: 'Metformin 500mg', generic: 'Metformin', route: 'oral', freq: 'twice daily' },
    { rxnorm: '847910', name: 'Metformin 1000mg', generic: 'Metformin', route: 'oral', freq: 'twice daily' },
    { rxnorm: '1368001', name: 'Jardiance 10mg', generic: 'Empagliflozin', route: 'oral', freq: 'once daily' }
  ],
  'I10': [ // Hypertension
    { rxnorm: '197361', name: 'Lisinopril 10mg', generic: 'Lisinopril', route: 'oral', freq: 'once daily' },
    { rxnorm: '197319', name: 'Amlodipine 5mg', generic: 'Amlodipine', route: 'oral', freq: 'once daily' },
    { rxnorm: '866924', name: 'Losartan 50mg', generic: 'Losartan', route: 'oral', freq: 'once daily' }
  ],
  'E78.5': [ // Hyperlipidemia
    { rxnorm: '310965', name: 'Atorvastatin 20mg', generic: 'Atorvastatin', route: 'oral', freq: 'once daily' },
    { rxnorm: '859751', name: 'Rosuvastatin 10mg', generic: 'Rosuvastatin', route: 'oral', freq: 'once daily' }
  ],
  'J45.909': [ // Asthma
    { rxnorm: '746762', name: 'Albuterol Inhaler', generic: 'Albuterol', route: 'inhalation', freq: 'as needed' },
    { rxnorm: '896188', name: 'Flovent HFA', generic: 'Fluticasone', route: 'inhalation', freq: 'twice daily' }
  ],
  'F32.9': [ // Depression
    { rxnorm: '312961', name: 'Sertraline 50mg', generic: 'Sertraline', route: 'oral', freq: 'once daily' },
    { rxnorm: '283407', name: 'Escitalopram 10mg', generic: 'Escitalopram', route: 'oral', freq: 'once daily' }
  ],
  'K21.0': [ // GERD
    { rxnorm: '836395', name: 'Omeprazole 20mg', generic: 'Omeprazole', route: 'oral', freq: 'once daily' },
    { rxnorm: '757703', name: 'Pantoprazole 40mg', generic: 'Pantoprazole', route: 'oral', freq: 'once daily' }
  ],
  'G43.909': [ // Migraine
    { rxnorm: '313820', name: 'Sumatriptan 50mg', generic: 'Sumatriptan', route: 'oral', freq: 'as needed' },
    { rxnorm: '864706', name: 'Topiramate 25mg', generic: 'Topiramate', route: 'oral', freq: 'twice daily' }
  ]
};

// Acute medications
const ACUTE_MEDICATIONS = [
  { rxnorm: '197517', name: 'Amoxicillin 500mg', generic: 'Amoxicillin', route: 'oral', freq: 'three times daily', days: 10 },
  { rxnorm: '308182', name: 'Azithromycin 250mg', generic: 'Azithromycin', route: 'oral', freq: 'once daily', days: 5 },
  { rxnorm: '859437', name: 'Ibuprofen 400mg', generic: 'Ibuprofen', route: 'oral', freq: 'every 6 hours', days: 7 },
  { rxnorm: '313002', name: 'Prednisone 10mg', generic: 'Prednisone', route: 'oral', freq: 'once daily', days: 5 },
  { rxnorm: '197806', name: 'Ciprofloxacin 500mg', generic: 'Ciprofloxacin', route: 'oral', freq: 'twice daily', days: 7 }
];

const LAB_PANELS = {
  annual_wellness: [
    { loinc: '2345-7', name: 'Glucose', unit: 'mg/dL', normalLow: 70, normalHigh: 100 },
    { loinc: '2093-3', name: 'Cholesterol Total', unit: 'mg/dL', normalLow: 0, normalHigh: 200 },
    { loinc: '718-7', name: 'Hemoglobin', unit: 'g/dL', normalLow: 12.0, normalHigh: 17.5 },
    { loinc: '2160-0', name: 'Creatinine', unit: 'mg/dL', normalLow: 0.7, normalHigh: 1.3 }
  ],
  diabetes_monitoring: [
    { loinc: '4548-4', name: 'Hemoglobin A1c', unit: '%', normalLow: 4.0, normalHigh: 5.6, diabeticTarget: 7.0 },
    { loinc: '2345-7', name: 'Glucose', unit: 'mg/dL', normalLow: 70, normalHigh: 100 },
    { loinc: '2160-0', name: 'Creatinine', unit: 'mg/dL', normalLow: 0.7, normalHigh: 1.3 }
  ],
  lipid_panel: [
    { loinc: '2093-3', name: 'Cholesterol Total', unit: 'mg/dL', normalLow: 0, normalHigh: 200 },
    { loinc: '2571-8', name: 'Triglycerides', unit: 'mg/dL', normalLow: 0, normalHigh: 150 },
    { loinc: '2085-9', name: 'HDL Cholesterol', unit: 'mg/dL', normalLow: 40, normalHigh: 999 },
    { loinc: '13457-7', name: 'LDL Cholesterol', unit: 'mg/dL', normalLow: 0, normalHigh: 100 }
  ]
};

const PROVIDERS = [
  { first: 'Sarah', last: 'Mitchell', cred: 'MD', specialty: 'Internal Medicine', dept: 'Primary Care' },
  { first: 'James', last: 'Chen', cred: 'MD', specialty: 'Cardiology', dept: 'Cardiology' },
  { first: 'Emily', last: 'Rodriguez', cred: 'DO', specialty: 'Family Medicine', dept: 'Primary Care' },
  { first: 'Michael', last: 'Patel', cred: 'MD', specialty: 'Endocrinology', dept: 'Endocrinology' },
  { first: 'Jennifer', last: 'Thompson', cred: 'NP', specialty: 'Primary Care', dept: 'Primary Care' },
  { first: 'David', last: 'Kim', cred: 'MD', specialty: 'Psychiatry', dept: 'Behavioral Health' },
  { first: 'Lisa', last: 'Johnson', cred: 'PA', specialty: 'Urgent Care', dept: 'Urgent Care' },
  { first: 'Robert', last: 'Williams', cred: 'MD', specialty: 'Pulmonology', dept: 'Pulmonology' },
  { first: 'Angela', last: 'Brown', cred: 'MD', specialty: 'OB/GYN', dept: 'Women\'s Health' },
  { first: 'Kevin', last: 'O\'Brien', cred: 'MD', specialty: 'Orthopedics', dept: 'Orthopedics' }
];

const FACILITIES = [
  { name: 'Metro General Hospital', type: 'hospital', hasER: true },
  { name: 'Riverside Medical Center', type: 'hospital', hasER: true },
  { name: 'Community Health Clinic - Downtown', type: 'clinic', hasER: false },
  { name: 'Community Health Clinic - Westside', type: 'clinic', hasER: false },
  { name: 'Urgent Care Plus', type: 'urgent_care', hasER: false },
  { name: 'LabCorp Diagnostics', type: 'lab', hasER: false }
];

const ALLERGIES = [
  { allergen: 'Penicillin', reaction: 'Hives, rash', severity: 'moderate', prevalence: 0.10 },
  { allergen: 'Sulfa drugs', reaction: 'Skin rash', severity: 'mild', prevalence: 0.03 },
  { allergen: 'Aspirin', reaction: 'Difficulty breathing', severity: 'severe', prevalence: 0.02 },
  { allergen: 'NSAIDs', reaction: 'GI upset, rash', severity: 'mild', prevalence: 0.02 },
  { allergen: 'Codeine', reaction: 'Nausea, itching', severity: 'mild', prevalence: 0.02 },
  { allergen: 'Latex', reaction: 'Contact dermatitis', severity: 'mild', prevalence: 0.01 },
  { allergen: 'Iodine contrast', reaction: 'Rash, itching', severity: 'moderate', prevalence: 0.01 },
  { allergen: 'Peanuts', reaction: 'Anaphylaxis', severity: 'life-threatening', prevalence: 0.02 },
  { allergen: 'Shellfish', reaction: 'Swelling, hives', severity: 'moderate', prevalence: 0.02 }
];

// ============================================
// UTILITY FUNCTIONS
// ============================================

function random(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function randomInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function randomFloat(min, max, decimals = 1) {
  return parseFloat((Math.random() * (max - min) + min).toFixed(decimals));
}

function formatDate(date) {
  return date.toISOString().split('T')[0];
}

function addMonths(date, months) {
  const d = new Date(date);
  d.setMonth(d.getMonth() + months);
  return d;
}

function addDays(date, days) {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d;
}

// Counter for unique IDs within session
let idCounter = 0;
function generateId(prefix) {
  idCounter++;
  return `${prefix}${Date.now()}${idCounter}${randomInt(100, 999)}`;
}

function generateSSN() {
  return `${randomInt(100, 999)}-${randomInt(10, 99)}-${randomInt(1000, 9999)}`;
}

function generateMRN() {
  return `MRN${randomInt(100000, 999999)}`;
}

function generateNPI() {
  return `${randomInt(1000000000, 9999999999)}`;
}

function generatePhone() {
  return `(${randomInt(508, 978)}) ${randomInt(200, 999)}-${randomInt(1000, 9999)}`;
}

function calculateAge(birthDate, asOfDate) {
  const birth = new Date(birthDate);
  const asOf = new Date(asOfDate);
  let age = asOf.getFullYear() - birth.getFullYear();
  const monthDiff = asOf.getMonth() - birth.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && asOf.getDate() < birth.getDate())) {
    age--;
  }
  return age;
}

// ============================================
// PATIENT PROFILE GENERATION
// ============================================

function generatePatientProfile(index) {
  const gender = Math.random() > 0.5 ? 'Male' : 'Female';
  const firstName = gender === 'Male' ? random(FIRST_NAMES_MALE) : random(FIRST_NAMES_FEMALE);
  const location = random(CITIES);

  // Birth year distribution: more middle-aged and elderly
  let birthYear;
  const roll = Math.random();
  if (roll < 0.15) birthYear = randomInt(2000, 2015);      // Pediatric/young adult
  else if (roll < 0.40) birthYear = randomInt(1980, 1999); // Young/middle adult
  else if (roll < 0.70) birthYear = randomInt(1960, 1979); // Middle-aged
  else birthYear = randomInt(1940, 1959);                   // Senior

  const birthMonth = randomInt(1, 12);
  const birthDay = randomInt(1, 28);
  const dateOfBirth = new Date(birthYear, birthMonth - 1, birthDay);

  // Determine patient "type" for visit patterns
  const healthStatus = Math.random();
  let patientType;
  if (healthStatus < 0.30) patientType = 'healthy';           // Sporadic visits
  else if (healthStatus < 0.60) patientType = 'minor_chronic'; // 1 chronic condition
  else if (healthStatus < 0.85) patientType = 'multi_chronic'; // 2-3 chronic conditions
  else patientType = 'complex';                                 // 3+ conditions, frequent visits

  return {
    id: `Patient:${generateMRN()}`,
    label: 'Patient',
    patientId: generateMRN(),
    firstName,
    lastName: random(LAST_NAMES),
    dateOfBirth: formatDate(dateOfBirth),
    gender,
    ssn: generateSSN(),
    address: `${randomInt(1, 999)} ${random(STREETS)}`,
    city: location.city,
    state: location.state,
    zip: random(location.zips),
    phone: generatePhone(),
    email: `${firstName.toLowerCase()}.patient${index}@email.com`,
    maritalStatus: random(['Single', 'Married', 'Divorced', 'Widowed']),
    primaryLanguage: Math.random() > 0.85 ? random(['Spanish', 'Portuguese', 'Chinese', 'Vietnamese']) : 'English',
    sensitivity: 'PHI',
    // Metadata for generation
    _birthDate: dateOfBirth,
    _patientType: patientType,
    _assignedPCP: null, // Will be set later
    _chronicConditions: [],
    _allergies: []
  };
}

// ============================================
// VISIT PATTERN GENERATORS
// ============================================

function generateVisitDatesForPatient(patient, startYear, endYear) {
  const visits = [];
  const birthDate = patient._birthDate;
  const patientType = patient._patientType;

  // Determine when patient "enters" the system (may not be start year)
  const patientStartYear = Math.max(startYear, birthDate.getFullYear() + randomInt(0, 5));
  if (patientStartYear > endYear) return visits;

  // Some patients leave the system (move away, change insurance, etc.)
  const patientEndYear = Math.random() > 0.15 ? endYear : randomInt(patientStartYear + 2, endYear);

  let currentDate = new Date(patientStartYear, randomInt(0, 11), randomInt(1, 28));

  // Healthy patients: sporadic visits
  if (patientType === 'healthy') {
    while (currentDate.getFullYear() <= patientEndYear) {
      const age = calculateAge(birthDate, currentDate);

      // Visit probability based on age
      let visitProbability = 0.3; // Base 30% chance per "check"
      if (age < 18) visitProbability = 0.5; // Kids see doctors more
      else if (age > 50) visitProbability = 0.6; // Older adults
      else if (age > 65) visitProbability = 0.75;

      if (Math.random() < visitProbability) {
        visits.push({
          date: new Date(currentDate),
          type: age < 18 ? 'well_child' : 'annual_wellness',
          isChronicFollowUp: false
        });
      }

      // Random acute visits (illness, injury)
      if (Math.random() < 0.15) {
        const acuteDate = addDays(currentDate, randomInt(30, 300));
        if (acuteDate.getFullYear() <= patientEndYear) {
          visits.push({
            date: acuteDate,
            type: 'acute',
            isChronicFollowUp: false
          });
        }
      }

      // Next check in 12-24 months
      currentDate = addMonths(currentDate, randomInt(12, 24));
    }
  }

  // Chronic condition patients: regular follow-ups + acute visits
  else {
    // Determine when chronic conditions develop
    const numConditions = patientType === 'minor_chronic' ? 1 :
                          patientType === 'multi_chronic' ? randomInt(2, 3) :
                          randomInt(3, 5);

    const conditions = [];
    for (let i = 0; i < numConditions; i++) {
      const condition = random(CHRONIC_CONDITIONS);
      const age = calculateAge(birthDate, currentDate);

      // Check if age-appropriate for this condition
      if (age >= condition.onsetAgeMin) {
        const onsetYear = Math.max(
          patientStartYear,
          birthDate.getFullYear() + randomInt(condition.onsetAgeMin, Math.min(condition.onsetAgeMax, age))
        );
        if (onsetYear <= patientEndYear) {
          conditions.push({
            ...condition,
            onsetDate: new Date(onsetYear, randomInt(0, 11), randomInt(1, 28))
          });
        }
      }
    }

    patient._chronicConditions = conditions;

    // Generate visits based on conditions
    while (currentDate.getFullYear() <= patientEndYear) {
      const age = calculateAge(birthDate, currentDate);

      // Annual wellness (if no recent visit)
      const recentVisit = visits.find(v =>
        Math.abs(v.date - currentDate) < 180 * 24 * 60 * 60 * 1000
      );

      if (!recentVisit && Math.random() < 0.7) {
        visits.push({
          date: new Date(currentDate),
          type: 'annual_wellness',
          isChronicFollowUp: false
        });
      }

      // Chronic follow-ups
      for (const condition of conditions) {
        if (currentDate >= condition.onsetDate) {
          // Initial diagnosis visit
          if (!visits.find(v => v.diagnosisCondition === condition.icd)) {
            visits.push({
              date: new Date(condition.onsetDate),
              type: 'new_diagnosis',
              isChronicFollowUp: false,
              diagnosisCondition: condition.icd,
              condition
            });
          }

          // Regular follow-ups
          let followUpDate = addMonths(condition.onsetDate, condition.followUpMonths);
          while (followUpDate <= currentDate && followUpDate.getFullYear() <= patientEndYear) {
            // Some variance in follow-up timing (±2 weeks) and some missed appointments
            if (Math.random() < 0.85) { // 15% no-show/reschedule rate
              const actualDate = addDays(followUpDate, randomInt(-14, 14));
              if (!visits.find(v => Math.abs(v.date - actualDate) < 14 * 24 * 60 * 60 * 1000)) {
                visits.push({
                  date: actualDate,
                  type: 'chronic_followup',
                  isChronicFollowUp: true,
                  condition
                });
              }
            }
            followUpDate = addMonths(followUpDate, condition.followUpMonths);
          }
        }
      }

      // Acute visits (more common in complex patients)
      const acuteProbability = patientType === 'complex' ? 0.25 : 0.12;
      if (Math.random() < acuteProbability) {
        visits.push({
          date: addDays(currentDate, randomInt(30, 200)),
          type: 'acute',
          isChronicFollowUp: false
        });
      }

      currentDate = addMonths(currentDate, 6);
    }
  }

  // Sort by date
  visits.sort((a, b) => a.date - b.date);

  // Filter out future dates and duplicates
  const filtered = [];
  const endDate = new Date(patientEndYear, 11, 31);
  for (const visit of visits) {
    if (visit.date <= endDate && visit.date >= birthDate) {
      const isDupe = filtered.find(v =>
        Math.abs(v.date - visit.date) < 7 * 24 * 60 * 60 * 1000 && v.type === visit.type
      );
      if (!isDupe) {
        filtered.push(visit);
      }
    }
  }

  return filtered;
}

// ============================================
// DATA GENERATION FUNCTIONS
// ============================================

function generateVitals(patientId, encounterId, encounterDate, patientAge) {
  // Age-appropriate vitals with some realistic variation
  let systolic, diastolic;

  if (patientAge < 18) {
    systolic = randomInt(90, 120);
    diastolic = randomInt(55, 75);
  } else if (patientAge < 40) {
    systolic = randomInt(100, 130);
    diastolic = randomInt(60, 85);
  } else if (patientAge < 60) {
    systolic = randomInt(110, 145);
    diastolic = randomInt(70, 92);
  } else {
    systolic = randomInt(115, 160);
    diastolic = randomInt(65, 95);
  }

  return {
    id: `Vitals:${generateId('VS')}`,
    label: 'VitalSigns',
    vitalId: generateId('VS'),
    measurementDate: formatDate(encounterDate),
    bloodPressureSystolic: systolic,
    bloodPressureDiastolic: diastolic,
    heartRate: randomInt(55, 100),
    temperature: randomFloat(97.0, 99.0),
    respiratoryRate: randomInt(12, 20),
    oxygenSaturation: randomInt(95, 100),
    weight: patientAge < 18 ? randomInt(40, 150) : randomInt(110, 280),
    height: patientAge < 18 ? randomInt(48, 70) : randomInt(60, 76),
    patientId,
    encounterId,
    sensitivity: 'PHI'
  };
}

function generateLabResults(patientId, encounterId, encounterDate, providerId, panel, hasCondition = false) {
  const labs = [];
  const panelTests = LAB_PANELS[panel] || LAB_PANELS.annual_wellness;

  for (const test of panelTests) {
    let value;

    if (hasCondition && test.diabeticTarget) {
      // Diabetic patient - A1c might be elevated
      value = randomFloat(5.5, 9.5);
    } else if (hasCondition && test.name === 'Glucose') {
      // Diabetic fasting glucose
      value = randomFloat(90, 180);
    } else {
      // Normal range with 15% chance of slightly abnormal
      if (Math.random() < 0.15) {
        value = randomFloat(test.normalLow * 0.85, test.normalHigh * 1.25);
      } else {
        value = randomFloat(test.normalLow, test.normalHigh);
      }
    }

    const status = value >= test.normalLow && value <= test.normalHigh ? 'normal' :
                   value > test.normalHigh * 1.2 || value < test.normalLow * 0.8 ? 'critical' : 'abnormal';

    labs.push({
      id: `LabResult:${generateId('LAB')}`,
      label: 'LabResult',
      labResultId: generateId('LAB'),
      loincCode: test.loinc,
      testName: test.name,
      value: value.toFixed(1),
      unit: test.unit,
      referenceRange: `${test.normalLow}-${test.normalHigh}`,
      status,
      collectionDate: formatDate(encounterDate),
      resultDate: formatDate(addDays(encounterDate, randomInt(1, 3))),
      patientId,
      encounterId,
      orderingProviderId: providerId,
      sensitivity: 'PHI'
    });
  }

  return labs;
}

// ============================================
// MAIN GENERATION
// ============================================

async function generateSyntheticData() {
  console.log('='.repeat(70));
  console.log('Metalligent Healthcare - 20-Year Realistic Data Generator');
  console.log('='.repeat(70));
  console.log(`\nGenerating ${NUM_PATIENTS} patients from ${START_YEAR} to ${END_YEAR}\n`);

  const graphService = new CosmosGraphService();

  try {
    console.log('Connecting to Cosmos DB emulator...');
    await graphService.initialize();
    console.log('Connected!\n');

    const stats = {
      facilities: 0, providers: 0, patients: 0, encounters: 0,
      diagnoses: 0, medications: 0, labResults: 0, allergies: 0, vitals: 0, edges: 0
    };

    // Generate facilities
    console.log('Creating facilities...');
    const facilityIds = [];
    for (let i = 0; i < FACILITIES.length; i++) {
      const loc = random(CITIES);
      const facility = {
        id: `Facility:FAC${1000 + i}`,
        label: 'Facility',
        facilityId: `FAC${1000 + i}`,
        name: FACILITIES[i].name,
        type: FACILITIES[i].type,
        hasER: FACILITIES[i].hasER,
        address: `${randomInt(1, 500)} Medical Center Dr`,
        city: loc.city,
        state: loc.state,
        zip: random(loc.zips),
        phone: generatePhone(),
        npi: generateNPI(),
        sensitivity: 'PUBLIC'
      };
      await graphService.client.addVertex('Facility', facility);
      await delay(THROTTLE_MS);
      facilityIds.push(facility.id);
      stats.facilities++;
    }

    // Generate providers
    console.log('Creating providers...');
    const providerMap = new Map(); // specialty -> [providerId]
    for (const p of PROVIDERS) {
      const facilityId = random(facilityIds.filter(f => !f.includes('LabCorp')));
      const provider = {
        id: `Provider:${generateNPI()}`,
        label: 'Provider',
        providerId: generateNPI(),
        npi: generateNPI(),
        firstName: p.first,
        lastName: p.last,
        credentials: p.cred,
        specialty: p.specialty,
        department: p.dept,
        facilityId,
        sensitivity: 'INTERNAL'
      };
      await graphService.client.addVertex('Provider', provider);
      await delay(THROTTLE_MS);
      await graphService.client.addEdge(provider.id, facilityId, 'WORKS_AT', {});
      await delay(THROTTLE_MS);

      if (!providerMap.has(p.specialty)) providerMap.set(p.specialty, []);
      providerMap.get(p.specialty).push(provider.id);
      stats.providers++;
      stats.edges++;
    }

    const pcpProviders = [
      ...(providerMap.get('Internal Medicine') || []),
      ...(providerMap.get('Family Medicine') || []),
      ...(providerMap.get('Primary Care') || [])
    ];

    // Generate patients
    console.log(`\nGenerating ${NUM_PATIENTS} patients with 20-year histories...\n`);

    for (let i = 0; i < NUM_PATIENTS; i++) {
      const patient = generatePatientProfile(i);
      patient._assignedPCP = random(pcpProviders);

      // Generate allergies based on prevalence
      for (const allergy of ALLERGIES) {
        if (Math.random() < allergy.prevalence) {
          patient._allergies.push(allergy);
        }
      }

      await graphService.client.addVertex('Patient', {
        ...patient,
        _birthDate: undefined,
        _patientType: undefined,
        _assignedPCP: undefined,
        _chronicConditions: undefined,
        _allergies: undefined
      });
      await delay(THROTTLE_MS);
      stats.patients++;

      // Create allergies
      for (const allergy of patient._allergies) {
        const allergyVertex = {
          id: `Allergy:${generateId('ALG')}`,
          label: 'Allergy',
          allergyId: generateId('ALG'),
          allergen: allergy.allergen,
          reaction: allergy.reaction,
          severity: allergy.severity,
          status: 'active',
          patientId: patient.id,
          sensitivity: 'PHI'
        };
        await graphService.client.addVertex('Allergy', allergyVertex);
        await delay(THROTTLE_MS);
        await graphService.client.addEdge(patient.id, allergyVertex.id, 'HAS_ALLERGY', {});
        await delay(THROTTLE_MS);
        stats.allergies++;
        stats.edges++;
      }

      // Generate visit timeline
      const visits = generateVisitDatesForPatient(patient, START_YEAR, END_YEAR);

      for (const visit of visits) {
        const age = calculateAge(patient._birthDate, visit.date);

        // Determine provider and facility
        let providerId = patient._assignedPCP;
        let facilityId = random(facilityIds.filter(f => f.includes('Clinic') || f.includes('Hospital')));

        if (visit.type === 'acute') {
          // Acute visits might be urgent care or ER
          if (Math.random() < 0.3) {
            providerId = random(providerMap.get('Urgent Care') || [providerId]);
            facilityId = random(facilityIds.filter(f => f.includes('Urgent'))) || facilityId;
          }
        }

        // Create encounter
        const encounter = {
          id: `Encounter:${generateId('ENC')}`,
          label: 'Encounter',
          encounterId: generateId('ENC'),
          encounterType: visit.type === 'acute' ? random(['outpatient', 'urgent_care']) : 'outpatient',
          admitDate: formatDate(visit.date),
          dischargeDate: formatDate(visit.date),
          chiefComplaint: visit.type === 'acute' ? random(ACUTE_CONDITIONS).desc :
                          visit.type === 'chronic_followup' ? `Follow-up: ${visit.condition?.desc}` :
                          'Annual wellness visit',
          status: 'completed',
          patientId: patient.id,
          providerId,
          facilityId,
          sensitivity: 'PHI'
        };

        await graphService.client.addVertex('Encounter', encounter);
        await delay(THROTTLE_MS);
        await graphService.client.addEdge(patient.id, encounter.id, 'HAS_ENCOUNTER', {});
        await graphService.client.addEdge(encounter.id, facilityId, 'AT_FACILITY', {});
        await graphService.client.addEdge(encounter.id, providerId, 'ATTENDED_BY', {});
        await delay(THROTTLE_MS);
        stats.encounters++;
        stats.edges += 3;

        // Vitals
        const vitals = generateVitals(patient.id, encounter.id, visit.date, age);
        await graphService.client.addVertex('VitalSigns', vitals);
        await delay(THROTTLE_MS);
        await graphService.client.addEdge(patient.id, vitals.id, 'HAS_VITALS', {});
        await graphService.client.addEdge(encounter.id, vitals.id, 'RECORDED', {});
        await delay(THROTTLE_MS);
        stats.vitals++;
        stats.edges += 2;

        // Diagnoses
        if (visit.type === 'new_diagnosis' && visit.condition) {
          const diagnosis = {
            id: `Diagnosis:${generateId('DX')}`,
            label: 'Diagnosis',
            diagnosisId: generateId('DX'),
            icdCode: visit.condition.icd,
            description: visit.condition.desc,
            diagnosisDate: formatDate(visit.date),
            status: 'active',
            severity: 'moderate',
            isPrimary: true,
            patientId: patient.id,
            encounterId: encounter.id,
            sensitivity: 'PHI'
          };
          await graphService.client.addVertex('Diagnosis', diagnosis);
          await delay(THROTTLE_MS);
          await graphService.client.addEdge(patient.id, diagnosis.id, 'HAS_DIAGNOSIS', {});
          await graphService.client.addEdge(encounter.id, diagnosis.id, 'RESULTED_IN', {});
          await delay(THROTTLE_MS);
          stats.diagnoses++;
          stats.edges += 2;

          // Medications for chronic condition
          const meds = MEDICATIONS_BY_CONDITION[visit.condition.icd];
          if (meds) {
            const med = random(meds);
            const medication = {
              id: `Medication:${generateId('RX')}`,
              label: 'Medication',
              medicationId: generateId('RX'),
              rxNormCode: med.rxnorm,
              name: med.name,
              genericName: med.generic,
              route: med.route,
              frequency: med.freq,
              startDate: formatDate(visit.date),
              status: 'active',
              patientId: patient.id,
              prescriberId: providerId,
              forDiagnosisId: diagnosis.id,
              sensitivity: 'PHI'
            };
            await graphService.client.addVertex('Medication', medication);
            await delay(THROTTLE_MS);
            await graphService.client.addEdge(patient.id, medication.id, 'PRESCRIBED', {});
            await graphService.client.addEdge(diagnosis.id, medication.id, 'TREATED_WITH', {});
            await graphService.client.addEdge(providerId, medication.id, 'PRESCRIBED', {});
            await delay(THROTTLE_MS);
            stats.medications++;
            stats.edges += 3;
          }
        }

        // Acute diagnoses
        if (visit.type === 'acute') {
          const acuteCondition = random(ACUTE_CONDITIONS);
          const diagnosis = {
            id: `Diagnosis:${generateId('DX')}`,
            label: 'Diagnosis',
            diagnosisId: generateId('DX'),
            icdCode: acuteCondition.icd,
            description: acuteCondition.desc,
            diagnosisDate: formatDate(visit.date),
            status: 'resolved',
            severity: 'mild',
            isPrimary: true,
            patientId: patient.id,
            encounterId: encounter.id,
            sensitivity: 'PHI'
          };
          await graphService.client.addVertex('Diagnosis', diagnosis);
          await delay(THROTTLE_MS);
          await graphService.client.addEdge(patient.id, diagnosis.id, 'HAS_DIAGNOSIS', {});
          await graphService.client.addEdge(encounter.id, diagnosis.id, 'RESULTED_IN', {});
          await delay(THROTTLE_MS);
          stats.diagnoses++;
          stats.edges += 2;

          // Sometimes prescribe medication for acute
          if (Math.random() < 0.6) {
            const med = random(ACUTE_MEDICATIONS);
            const medication = {
              id: `Medication:${generateId('RX')}`,
              label: 'Medication',
              medicationId: generateId('RX'),
              rxNormCode: med.rxnorm,
              name: med.name,
              genericName: med.generic,
              route: med.route,
              frequency: med.freq,
              startDate: formatDate(visit.date),
              endDate: formatDate(addDays(visit.date, med.days)),
              status: 'completed',
              patientId: patient.id,
              prescriberId: providerId,
              forDiagnosisId: diagnosis.id,
              sensitivity: 'PHI'
            };
            await graphService.client.addVertex('Medication', medication);
            await delay(THROTTLE_MS);
            await graphService.client.addEdge(patient.id, medication.id, 'PRESCRIBED', {});
            await graphService.client.addEdge(diagnosis.id, medication.id, 'TREATED_WITH', {});
            await delay(THROTTLE_MS);
            stats.medications++;
            stats.edges += 2;
          }
        }

        // Labs for wellness visits or chronic follow-ups
        if (visit.type === 'annual_wellness' || visit.type === 'chronic_followup') {
          const hasDiabetes = patient._chronicConditions.some(c => c.icd === 'E11.9');
          const panel = hasDiabetes && visit.isChronicFollowUp ? 'diabetes_monitoring' :
                        Math.random() < 0.5 ? 'annual_wellness' : 'lipid_panel';

          const labs = generateLabResults(patient.id, encounter.id, visit.date, providerId, panel, hasDiabetes);
          for (const lab of labs) {
            await graphService.client.addVertex('LabResult', lab);
            await delay(THROTTLE_MS);
            await graphService.client.addEdge(patient.id, lab.id, 'HAS_LAB_RESULT', {});
            await graphService.client.addEdge(encounter.id, lab.id, 'ORDERED', {});
            await delay(THROTTLE_MS);
            stats.labResults++;
            stats.edges += 2;
          }
        }
      }

      if ((i + 1) % 10 === 0) {
        console.log(`  Processed ${i + 1}/${NUM_PATIENTS} patients (${visits.length} visits for last patient)`);
      }
    }

    console.log('\n' + '='.repeat(70));
    console.log('Generation Complete!');
    console.log('='.repeat(70));
    console.log('\nStatistics:');
    console.log(`  Facilities:   ${stats.facilities}`);
    console.log(`  Providers:    ${stats.providers}`);
    console.log(`  Patients:     ${stats.patients}`);
    console.log(`  Encounters:   ${stats.encounters}`);
    console.log(`  Diagnoses:    ${stats.diagnoses}`);
    console.log(`  Medications:  ${stats.medications}`);
    console.log(`  Lab Results:  ${stats.labResults}`);
    console.log(`  Allergies:    ${stats.allergies}`);
    console.log(`  Vital Signs:  ${stats.vitals}`);
    console.log(`  Edges:        ${stats.edges}`);

    const totalVertices = stats.facilities + stats.providers + stats.patients +
                          stats.encounters + stats.diagnoses + stats.medications +
                          stats.labResults + stats.allergies + stats.vitals;
    console.log(`\n  Total Vertices: ${totalVertices}`);
    console.log(`  Total Edges:    ${stats.edges}`);

    console.log('\n  Date Range: ' + START_YEAR + ' - ' + END_YEAR + ' (20 years)');

  } catch (error) {
    console.error('\nError:', error.message);
    if (error.code === 'ECONNREFUSED') {
      console.log('\nMake sure the Cosmos DB Emulator is running!');
    }
  } finally {
    await graphService.close();
  }
}

generateSyntheticData().catch(console.error);
