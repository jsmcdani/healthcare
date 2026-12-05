/**
 * CCDA Parser
 *
 * Parses C-CDA (Consolidated Clinical Document Architecture) files
 * in both XML and JSON formats to extract patient data for testing
 * confidence models and healthcare workflows.
 */

import { readFileSync } from 'fs';
import { Logger } from '../../utils/logger.js';

export class CCDAParser {
  constructor() {
    this.logger = new Logger('CCDAParser');
  }

  /**
   * Parse a CCDA file (auto-detects JSON vs XML)
   * @param {string} filePath - Path to CCDA file
   * @returns {Object} Normalized patient data
   */
  async parseFile(filePath) {
    const content = readFileSync(filePath, 'utf-8');

    if (filePath.endsWith('.json')) {
      return this.parseJSON(content);
    } else if (filePath.endsWith('.xml')) {
      return this.parseXML(content);
    } else {
      // Try to auto-detect
      const trimmed = content.trim();
      if (trimmed.startsWith('{')) {
        return this.parseJSON(content);
      } else if (trimmed.startsWith('<?xml') || trimmed.startsWith('<')) {
        return this.parseXML(content);
      }
      throw new Error('Unknown file format');
    }
  }

  /**
   * Parse CCDA JSON format
   */
  parseJSON(content) {
    const doc = JSON.parse(content);
    const clinicalDoc = doc.ClinicalDocument || doc;

    return this.extractPatientData(clinicalDoc, 'json');
  }

  /**
   * Parse CCDA XML format (simplified regex-based parsing)
   */
  parseXML(content) {
    // Extract key sections using regex (simplified - for production use xml2js)
    const patient = {
      format: 'xml',
      demographics: this.extractXMLDemographics(content),
      medications: this.extractXMLMedications(content),
      allergies: this.extractXMLAllergies(content),
      diagnoses: this.extractXMLDiagnoses(content),
      procedures: this.extractXMLProcedures(content),
      vitalSigns: this.extractXMLVitalSigns(content),
      labResults: this.extractXMLLabResults(content)
    };

    return patient;
  }

  /**
   * Extract patient data from parsed CCDA JSON
   */
  extractPatientData(doc, format) {
    const patient = {
      format,
      demographics: {},
      medications: [],
      allergies: [],
      diagnoses: [],
      procedures: [],
      encounters: [],
      vitalSigns: [],
      labResults: []
    };

    // Extract demographics
    const recordTarget = doc.recordTarget?.patientRole || doc.recordTarget;
    if (recordTarget) {
      const patientInfo = recordTarget.patient || {};
      const name = patientInfo.name || {};

      patient.demographics = {
        id: this.extractId(recordTarget.id),
        name: {
          given: this.extractValue(name.given),
          family: this.extractValue(name.family)
        },
        gender: this.extractCodeValue(patientInfo.administrativeGenderCode),
        birthDate: this.extractDateValue(patientInfo.birthTime),
        race: this.extractCodeValue(patientInfo.raceCode),
        ethnicity: this.extractCodeValue(patientInfo.ethnicGroupCode),
        address: this.extractAddress(recordTarget.addr),
        phone: this.extractTelecom(recordTarget.telecom)
      };
    }

    // Extract components from structuredBody
    const components = this.findComponents(doc);
    for (const component of components) {
      this.extractComponentData(component, patient);
    }

    return patient;
  }

  /**
   * Find all components in the document
   */
  findComponents(doc) {
    const components = [];

    // Navigate to structuredBody
    const body = doc.component?.structuredBody ||
                 doc.component?.component?.structuredBody;

    if (body?.component) {
      const comps = Array.isArray(body.component) ? body.component : [body.component];
      components.push(...comps);
    }

    return components;
  }

  /**
   * Extract data from a component based on its template
   */
  extractComponentData(component, patient) {
    const section = component.section;
    if (!section) return;

    const code = section.code?._code || section.code?.code;
    const templateId = this.extractTemplateId(section.templateId);

    // Medications section
    if (code === '10160-0' || templateId.includes('2.16.840.1.113883.10.20.22.2.1')) {
      patient.medications = this.extractMedications(section);
    }

    // Allergies section
    if (code === '48765-2' || templateId.includes('2.16.840.1.113883.10.20.22.2.6')) {
      patient.allergies = this.extractAllergies(section);
    }

    // Problems/Diagnoses section
    if (code === '11450-4' || templateId.includes('2.16.840.1.113883.10.20.22.2.5')) {
      patient.diagnoses = this.extractDiagnoses(section);
    }

    // Procedures section
    if (code === '47519-4' || templateId.includes('2.16.840.1.113883.10.20.22.2.7')) {
      patient.procedures = this.extractProcedures(section);
    }

    // Vital Signs section
    if (code === '8716-3' || templateId.includes('2.16.840.1.113883.10.20.22.2.4')) {
      patient.vitalSigns = this.extractVitalSigns(section);
    }

    // Results/Labs section
    if (code === '30954-2' || templateId.includes('2.16.840.1.113883.10.20.22.2.3')) {
      patient.labResults = this.extractLabResults(section);
    }
  }

  /**
   * Extract medications from section
   */
  extractMedications(section) {
    const meds = [];
    const entries = this.getEntries(section);

    for (const entry of entries) {
      const substanceAdmin = entry.substanceAdministration ||
                              entry.entry?.substanceAdministration;
      if (!substanceAdmin) continue;

      const consumable = substanceAdmin.consumable?.manufacturedProduct?.manufacturedMaterial;
      const code = consumable?.code;

      meds.push({
        name: code?._displayName || code?.displayName || 'Unknown',
        code: code?._code || code?.code,
        codeSystem: code?._codeSystemName || code?.codeSystemName || 'RxNorm',
        startDate: this.extractDateValue(substanceAdmin.effectiveTime?.low),
        endDate: this.extractDateValue(substanceAdmin.effectiveTime?.high),
        status: substanceAdmin.statusCode?._code || 'active'
      });
    }

    return meds;
  }

  /**
   * Extract allergies from section
   */
  extractAllergies(section) {
    const allergies = [];

    // Check for nullFlavor indicating no allergies
    if (section._nullFlavor || section.nullFlavor) {
      return allergies;
    }

    const entries = this.getEntries(section);
    for (const entry of entries) {
      const act = entry.act || entry.entry?.act;
      if (!act) continue;

      const observation = act.entryRelationship?.observation;
      if (!observation) continue;

      const allergen = observation.participant?.participantRole?.playingEntity?.code;
      const reaction = observation.entryRelationship?.observation;

      allergies.push({
        allergen: allergen?._displayName || allergen?.displayName || 'Unknown',
        code: allergen?._code || allergen?.code,
        reaction: reaction?.value?._displayName || 'Unknown',
        severity: reaction?.entryRelationship?.observation?.value?._displayName || 'Unknown'
      });
    }

    return allergies;
  }

  /**
   * Extract diagnoses from section
   */
  extractDiagnoses(section) {
    const diagnoses = [];
    const entries = this.getEntries(section);

    for (const entry of entries) {
      const act = entry.act || entry.entry?.act;
      const observation = act?.entryRelationship?.observation ||
                          entry.observation ||
                          entry.entry?.observation;
      if (!observation) continue;

      const code = observation.value || observation.code;

      diagnoses.push({
        description: code?._displayName || code?.displayName || 'Unknown',
        code: code?._code || code?.code,
        codeSystem: code?._codeSystemName || code?.codeSystemName || 'ICD-10',
        onsetDate: this.extractDateValue(observation.effectiveTime?.low),
        status: observation.statusCode?._code || 'active'
      });
    }

    return diagnoses;
  }

  /**
   * Extract procedures from section
   */
  extractProcedures(section) {
    const procedures = [];
    const entries = this.getEntries(section);

    for (const entry of entries) {
      const procedure = entry.procedure || entry.entry?.procedure;
      if (!procedure) continue;

      const code = procedure.code;

      procedures.push({
        description: code?._displayName || code?.displayName || 'Unknown',
        code: code?._code || code?.code,
        codeSystem: code?._codeSystemName || code?.codeSystemName || 'CPT',
        date: this.extractDateValue(procedure.effectiveTime),
        status: procedure.statusCode?._code || 'completed'
      });
    }

    return procedures;
  }

  /**
   * Extract vital signs from section
   */
  extractVitalSigns(section) {
    const vitals = [];
    const entries = this.getEntries(section);

    for (const entry of entries) {
      const organizer = entry.organizer || entry.entry?.organizer;
      if (!organizer) continue;

      const components = Array.isArray(organizer.component)
        ? organizer.component
        : [organizer.component].filter(Boolean);

      const vitalSet = {
        date: this.extractDateValue(organizer.effectiveTime),
        measurements: []
      };

      for (const comp of components) {
        const obs = comp.observation;
        if (!obs) continue;

        vitalSet.measurements.push({
          type: obs.code?._displayName || obs.code?.displayName,
          value: obs.value?._value || obs.value?.value,
          unit: obs.value?._unit || obs.value?.unit
        });
      }

      if (vitalSet.measurements.length > 0) {
        vitals.push(vitalSet);
      }
    }

    return vitals;
  }

  /**
   * Extract lab results from section
   */
  extractLabResults(section) {
    const results = [];
    const entries = this.getEntries(section);

    for (const entry of entries) {
      const organizer = entry.organizer || entry.entry?.organizer;
      if (!organizer) continue;

      const components = Array.isArray(organizer.component)
        ? organizer.component
        : [organizer.component].filter(Boolean);

      for (const comp of components) {
        const obs = comp.observation;
        if (!obs) continue;

        results.push({
          testName: obs.code?._displayName || obs.code?.displayName,
          loincCode: obs.code?._code || obs.code?.code,
          value: obs.value?._value || obs.value?.value,
          unit: obs.value?._unit || obs.value?.unit,
          referenceRange: obs.referenceRange?.observationRange?.text,
          date: this.extractDateValue(obs.effectiveTime),
          status: obs.statusCode?._code || 'completed'
        });
      }
    }

    return results;
  }

  // XML extraction helpers (regex-based)
  extractXMLDemographics(content) {
    const demographics = {};

    // Extract name
    const givenMatch = content.match(/<given>([^<]+)<\/given>/);
    const familyMatch = content.match(/<family>([^<]+)<\/family>/);
    demographics.name = {
      given: givenMatch ? givenMatch[1] : null,
      family: familyMatch ? familyMatch[1] : null
    };

    // Extract gender
    const genderMatch = content.match(/administrativeGenderCode[^>]*code="([^"]+)"/);
    demographics.gender = genderMatch ? genderMatch[1] : null;

    // Extract birth date
    const birthMatch = content.match(/birthTime[^>]*value="(\d+)"/);
    demographics.birthDate = birthMatch ? this.parseHL7Date(birthMatch[1]) : null;

    // Extract address
    const cityMatch = content.match(/<city>([^<]+)<\/city>/);
    const stateMatch = content.match(/<state>([^<]+)<\/state>/);
    demographics.address = {
      city: cityMatch ? cityMatch[1] : null,
      state: stateMatch ? stateMatch[1] : null
    };

    return demographics;
  }

  extractXMLMedications(content) {
    const meds = [];
    const medSection = content.match(/Medications[\s\S]*?<\/component>/i);
    if (!medSection) return meds;

    const rows = medSection[0].match(/<tr>[\s\S]*?<\/tr>/gi) || [];
    for (const row of rows.slice(1)) { // Skip header row
      const cells = row.match(/<td[^>]*>([^<]*)<\/td>/gi) || [];
      if (cells.length >= 3) {
        const desc = cells[2]?.match(/>([^<]*)</)?.[1] || '';
        const codeMatch = cells[3]?.match(/RxNorm (\d+)/);
        meds.push({
          name: desc,
          code: codeMatch ? codeMatch[1] : null,
          codeSystem: 'RxNorm'
        });
      }
    }

    return meds;
  }

  extractXMLAllergies(content) {
    // Check for "no allergies" indication
    if (content.includes('no current allergies') || content.includes('nullFlavor="NI"')) {
      return [];
    }
    // Would need more complex parsing for actual allergies
    return [];
  }

  extractXMLDiagnoses(content) {
    const diagnoses = [];
    // Look for ICD codes
    const icdMatches = content.matchAll(/code="([A-Z]\d+\.?\d*)"\s+[^>]*displayName="([^"]+)"/gi);
    for (const match of icdMatches) {
      if (match[1].match(/^[A-Z]\d/)) { // ICD-10 pattern
        diagnoses.push({
          code: match[1],
          description: match[2],
          codeSystem: 'ICD-10'
        });
      }
    }
    return diagnoses;
  }

  extractXMLProcedures(content) {
    const procedures = [];
    const cptMatches = content.matchAll(/code="(\d{5})"\s+[^>]*displayName="([^"]+)"/gi);
    for (const match of cptMatches) {
      procedures.push({
        code: match[1],
        description: match[2],
        codeSystem: 'CPT'
      });
    }
    return procedures;
  }

  extractXMLVitalSigns(content) {
    // Simplified - would need proper XML parsing for full extraction
    return [];
  }

  extractXMLLabResults(content) {
    // Simplified - would need proper XML parsing for full extraction
    return [];
  }

  // Utility methods
  getEntries(section) {
    if (!section.entry) return [];
    return Array.isArray(section.entry) ? section.entry : [section.entry];
  }

  extractId(id) {
    if (!id) return null;
    if (Array.isArray(id)) {
      return id.map(i => i._extension || i.extension).filter(Boolean)[0];
    }
    return id._extension || id.extension;
  }

  extractValue(val) {
    if (!val) return null;
    if (typeof val === 'string') return val;
    if (Array.isArray(val)) return val[0];
    return val._value || val.value || val;
  }

  extractCodeValue(code) {
    if (!code) return null;
    return code._displayName || code.displayName || code._code || code.code;
  }

  extractDateValue(date) {
    if (!date) return null;
    const val = date._value || date.value || date;
    if (typeof val === 'string') {
      return this.parseHL7Date(val);
    }
    return null;
  }

  extractAddress(addr) {
    if (!addr) return null;
    return {
      street: addr.streetAddressLine,
      city: addr.city,
      state: addr.state,
      zip: addr.postalCode || addr.zip,
      country: addr.country
    };
  }

  extractTelecom(telecom) {
    if (!telecom) return null;
    const val = telecom._value || telecom.value;
    if (val && val.startsWith('tel:')) {
      return val.replace('tel:', '');
    }
    return val;
  }

  extractTemplateId(templateId) {
    if (!templateId) return [];
    const ids = Array.isArray(templateId) ? templateId : [templateId];
    return ids.map(t => t._root || t.root).filter(Boolean);
  }

  parseHL7Date(hl7Date) {
    if (!hl7Date || hl7Date.length < 8) return null;
    const year = hl7Date.substring(0, 4);
    const month = hl7Date.substring(4, 6);
    const day = hl7Date.substring(6, 8);
    return `${year}-${month}-${day}`;
  }

  /**
   * Convert patient data to confidence test context
   * Returns data suitable for testing confidence calculations
   */
  toConfidenceTestContext(patientData) {
    const context = {
      dataCompleteness: this.calculateDataCompleteness(patientData),
      dataQuality: this.assessDataQuality(patientData),
      conditions: [],
      metadata: {
        patientId: patientData.demographics?.id,
        patientName: `${patientData.demographics?.name?.given || ''} ${patientData.demographics?.name?.family || ''}`.trim(),
        dataSource: 'CCDA'
      }
    };

    // Add conditions based on data state
    if (context.dataCompleteness < 0.5) {
      context.conditions.push('missing_critical_data');
    }
    if (patientData.medications?.length === 0 && patientData.diagnoses?.length > 0) {
      context.conditions.push('incomplete_medication_list');
    }
    if (patientData.allergies?.length === 0) {
      context.conditions.push('missing_patient_allergies');
    }

    return context;
  }

  /**
   * Calculate data completeness score
   */
  calculateDataCompleteness(patientData) {
    let score = 0;
    let total = 0;

    // Demographics
    total += 5;
    if (patientData.demographics?.name?.given) score++;
    if (patientData.demographics?.name?.family) score++;
    if (patientData.demographics?.birthDate) score++;
    if (patientData.demographics?.gender) score++;
    if (patientData.demographics?.address) score++;

    // Clinical data presence
    total += 5;
    if (patientData.medications?.length > 0) score++;
    if (patientData.allergies !== undefined) score++; // Even empty is data
    if (patientData.diagnoses?.length > 0) score++;
    if (patientData.vitalSigns?.length > 0) score++;
    if (patientData.labResults?.length > 0) score++;

    return total > 0 ? score / total : 0;
  }

  /**
   * Assess data quality
   */
  assessDataQuality(patientData) {
    let score = 0.5; // Start at baseline

    // Coded data is higher quality
    const hasCodes = patientData.medications?.some(m => m.code) ||
                     patientData.diagnoses?.some(d => d.code);
    if (hasCodes) score += 0.2;

    // Recent data is higher quality
    const hasRecentData = patientData.vitalSigns?.some(v => {
      if (!v.date) return false;
      const date = new Date(v.date);
      const monthsAgo = (Date.now() - date.getTime()) / (1000 * 60 * 60 * 24 * 30);
      return monthsAgo < 6;
    });
    if (hasRecentData) score += 0.2;

    // Complete medication info
    const completeMeds = patientData.medications?.every(m => m.name && m.code);
    if (completeMeds && patientData.medications?.length > 0) score += 0.1;

    return Math.min(1.0, score);
  }
}

/**
 * Parse all CCDA files in a directory
 */
export async function parseCCDADirectory(dirPath) {
  const { readdirSync } = await import('fs');
  const { join } = await import('path');

  const parser = new CCDAParser();
  const patients = [];

  const files = readdirSync(dirPath);
  for (const file of files) {
    if (file.endsWith('.xml') || file.endsWith('.json')) {
      try {
        const filePath = join(dirPath, file);
        const patient = await parser.parseFile(filePath);
        patient.sourceFile = file;
        patients.push(patient);
      } catch (error) {
        console.error(`Failed to parse ${file}:`, error.message);
      }
    }
  }

  return patients;
}

export default CCDAParser;
