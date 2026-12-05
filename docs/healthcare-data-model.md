# Healthcare Data Model

## Core Entities (Vertices)

### Patient
Primary entity - represents a healthcare consumer
- `patientId` (MRN - Medical Record Number)
- `firstName`, `lastName`, `middleName`
- `dateOfBirth`
- `gender`
- `ssn` (PHI - encrypted)
- `address`, `city`, `state`, `zip`
- `phone`, `email`
- `emergencyContact`
- `primaryLanguage`
- `maritalStatus`
- `race`, `ethnicity`

### Encounter
A patient visit/interaction with healthcare system
- `encounterId`
- `encounterType` (inpatient, outpatient, emergency, telehealth)
- `admitDate`, `dischargeDate`
- `chiefComplaint`
- `status` (scheduled, in-progress, completed, cancelled)
- `facilityId`
- `attendingProviderId`

### Diagnosis
Clinical diagnosis assigned to patient
- `diagnosisId`
- `icdCode` (ICD-10)
- `description`
- `diagnosisDate`
- `status` (active, resolved, chronic)
- `severity` (mild, moderate, severe)
- `isPrimary` (boolean)

### Medication
Prescribed or administered medications
- `medicationId`
- `rxNormCode`
- `name`, `genericName`
- `dosage`, `unit`
- `frequency`
- `route` (oral, IV, topical, etc.)
- `startDate`, `endDate`
- `status` (active, completed, discontinued)
- `prescriberId`

### LabResult
Laboratory test results
- `labResultId`
- `loincCode`
- `testName`
- `value`, `unit`
- `referenceRange`
- `status` (normal, abnormal, critical)
- `collectionDate`, `resultDate`
- `orderingProviderId`

### Procedure
Medical procedures performed
- `procedureId`
- `cptCode`
- `description`
- `procedureDate`
- `status`
- `performingProviderId`
- `facilityId`

### Provider
Healthcare providers (doctors, nurses, etc.)
- `providerId`
- `npi` (National Provider Identifier)
- `firstName`, `lastName`
- `credentials` (MD, DO, NP, RN, etc.)
- `specialty`
- `department`
- `facilityId`

### Facility
Healthcare facilities
- `facilityId`
- `name`
- `type` (hospital, clinic, lab, pharmacy)
- `address`, `city`, `state`, `zip`
- `phone`
- `npi`

### Insurance
Insurance/payer information
- `insuranceId`
- `payerName`
- `planType` (HMO, PPO, Medicare, Medicaid)
- `memberId`
- `groupNumber`
- `effectiveDate`, `terminationDate`
- `copay`, `deductible`

### Allergy
Patient allergies
- `allergyId`
- `allergen`
- `reaction`
- `severity` (mild, moderate, severe, life-threatening)
- `onsetDate`
- `status` (active, inactive)

### VitalSigns
Patient vital measurements
- `vitalId`
- `measurementDate`
- `bloodPressureSystolic`, `bloodPressureDiastolic`
- `heartRate`
- `temperature`
- `respiratoryRate`
- `oxygenSaturation`
- `weight`, `height`
- `bmi`

### ClinicalNote
Clinical documentation
- `noteId`
- `noteType` (progress, admission, discharge, consultation)
- `content` (PHI)
- `authorId`
- `signedDate`
- `status` (draft, signed, amended)

### Appointment
Scheduled appointments
- `appointmentId`
- `appointmentDate`, `appointmentTime`
- `duration`
- `type` (follow-up, new patient, procedure, telehealth)
- `status` (scheduled, confirmed, checked-in, completed, no-show)
- `providerId`
- `facilityId`

---

## Relationships (Edges)

### Patient-centric
- `Patient` --HAS_ENCOUNTER--> `Encounter`
- `Patient` --HAS_DIAGNOSIS--> `Diagnosis`
- `Patient` --PRESCRIBED--> `Medication`
- `Patient` --HAS_LAB_RESULT--> `LabResult`
- `Patient` --UNDERWENT--> `Procedure`
- `Patient` --HAS_ALLERGY--> `Allergy`
- `Patient` --HAS_VITALS--> `VitalSigns`
- `Patient` --HAS_INSURANCE--> `Insurance`
- `Patient` --HAS_APPOINTMENT--> `Appointment`
- `Patient` --HAS_NOTE--> `ClinicalNote`

### Encounter-centric
- `Encounter` --AT_FACILITY--> `Facility`
- `Encounter` --ATTENDED_BY--> `Provider`
- `Encounter` --RESULTED_IN--> `Diagnosis`
- `Encounter` --INCLUDED--> `Procedure`
- `Encounter` --ORDERED--> `LabResult`

### Provider relationships
- `Provider` --WORKS_AT--> `Facility`
- `Provider` --PRESCRIBED--> `Medication`
- `Provider` --ORDERED--> `LabResult`
- `Provider` --PERFORMED--> `Procedure`
- `Provider` --AUTHORED--> `ClinicalNote`

### Clinical relationships
- `Diagnosis` --TREATED_WITH--> `Medication`
- `Diagnosis` --MONITORED_BY--> `LabResult`
- `Medication` --CONTRAINDICATED_BY--> `Allergy`
- `Procedure` --REQUIRES--> `Diagnosis` (medical necessity)

---

## PHI Classification

### Direct Identifiers (must be encrypted/protected)
- Patient name
- SSN
- Medical Record Number
- Address
- Phone/Email
- Date of Birth
- Insurance Member ID

### Clinical PHI (protected but may be used in aggregate)
- Diagnoses
- Medications
- Lab Results
- Procedures
- Clinical Notes

### Non-PHI (can be used freely)
- Facility information
- Provider credentials (public)
- Generic medication info
- Reference ranges

---

## Common Healthcare Standards

### Code Systems
- **ICD-10**: Diagnosis codes
- **CPT**: Procedure codes
- **LOINC**: Lab test codes
- **RxNorm**: Medication codes
- **SNOMED-CT**: Clinical terminology
- **NPI**: Provider identifiers
- **HCPCS**: Healthcare supplies/services

### Data Exchange
- **HL7 FHIR**: Modern healthcare interoperability
- **HL7 v2**: Legacy message format
- **CDA**: Clinical Document Architecture
- **CCDA**: Consolidated CDA (patient summaries)

---

## Analytics Use Cases

1. **Population Health**: Identify at-risk patients
2. **Care Gaps**: Find missing preventive care
3. **Medication Adherence**: Track prescription patterns
4. **Readmission Risk**: Predict hospital readmissions
5. **Cost Analysis**: Analyze care costs by condition
6. **Quality Measures**: HEDIS, CMS Stars ratings
7. **Clinical Decision Support**: Drug interactions, alerts
