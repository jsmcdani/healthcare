/**
 * ComplianceFieldAnalysisService
 *
 * Analyzes Salesforce fields for compliance risk using heuristics-based classification.
 * Supports HIPAA, PCI DSS, GDPR, CCPA, FERPA, COPPA, and GLBA regulations.
 *
 * Features:
 * - Field classification by name/label/datatype heuristics
 * - Industry profile support (Healthcare, Finance, Education, Retail)
 * - Exposure scoring (FLS + workflow/flow/email usage)
 * - Formula field propagation analysis
 * - Remediation action generation
 */

class ComplianceFieldAnalysisService {
  constructor(logger, db, cache, orchestrator) {
    this.logger = logger;
    this.db = db;
    this.cache = cache;
    this.orchestrator = orchestrator;

    // Heuristics dictionaries
    this.heuristics = {
      // PII/Personal Data patterns
      pii_high: {
        patterns: [
          /\b(ssn|social.?security|tax.?id|ein|national.?id)\b/i,
          /\b(passport|driver.?lic|license.?num|government.?id)\b/i,
          /\b(birth.?certificate|mrn|medical.?record)\b/i
        ],
        weight: 2.0
      },
      pii_contact: {
        patterns: [
          /\b(email|e.?mail|contact.?email)\b/i,
          /\b(phone|mobile|cell|telephone|fax)\b/i,
          /\b(address|street|city|postal|zip|country)\b/i,
          /\b(home|mailing|billing|shipping)\b/i
        ],
        weight: 1.5
      },
      pii_demographic: {
        patterns: [
          /\b(dob|date.?of.?birth|birth.?date|birthday)\b/i,
          /\b(age|gender|sex|race|ethnicity|nationality)\b/i,
          /\b(marital|married|spouse|dependent)\b/i
        ],
        weight: 1.0
      },

      // Financial patterns (PCI, GLBA)
      financial_payment: {
        patterns: [
          /\b(card|credit.?card|debit|cc|pan|payment.?card)\b/i,
          /\b(cvv|cvc|security.?code|card.?code)\b/i,
          /\b(account.?num|bank.?account|routing|iban|swift)\b/i,
          /\b(transaction|payment|invoice|billing)\b/i
        ],
        weight: 2.0
      },
      financial_identity: {
        patterns: [
          /\b(income|salary|wage|earnings|compensation)\b/i,
          /\b(credit.?score|fico|financial.?status)\b/i,
          /\b(loan|mortgage|debt|balance)\b/i
        ],
        weight: 1.5
      },

      // Healthcare patterns (HIPAA, PHI)
      phi_medical: {
        patterns: [
          /\b(diagnosis|condition|disease|illness|symptom)\b/i,
          /\b(treatment|medication|prescription|drug|therapy)\b/i,
          /\b(lab|test.?result|procedure|surgery|hospital)\b/i,
          /\b(physician|doctor|provider|clinic|patient)\b/i,
          /\b(health|medical|clinical|hipaa)\b/i
        ],
        weight: 2.0
      },
      phi_identifier: {
        patterns: [
          /\b(mrn|patient.?id|member.?id|subscriber)\b/i,
          /\b(insurance|policy.?num|group.?num|carrier)\b/i
        ],
        weight: 1.8
      },

      // Education patterns (FERPA)
      ferpa_student: {
        patterns: [
          /\b(student|pupil|learner|enrollee)\b/i,
          /\b(grade|gpa|score|transcript|academic)\b/i,
          /\b(school|education|course|class|teacher)\b/i,
          /\b(guardian|parent|emergency.?contact)\b/i,
          /\b(iep|disability|accommodation|special.?ed)\b/i
        ],
        weight: 1.8
      },

      // Child data patterns (COPPA)
      coppa_minor: {
        patterns: [
          /\b(child|minor|kid|under.?13|juvenile)\b/i,
          /\b(parent.?consent|guardian.?approval)\b/i,
          /\b(birth.?year|age.?verification)\b/i
        ],
        weight: 2.0
      },

      // Sensitive indicators (ENHANCED with biometric)
      sensitive_status: {
        patterns: [
          /\b(hiv|aids|std|sti|sexual)\b/i,
          /\b(mental.?health|psych|counseling|substance)\b/i,
          /\b(disability|handicap|impair)\b/i,
          /\b(immigrant|visa|citizenship|refugee)\b/i,
          /\b(criminal|arrest|conviction|offense)\b/i,
          /\b(genetic|biometric|fingerprint|facial)\b/i,
          // ENHANCED: Additional biometric patterns
          /\b(voice.?print|voice.?record|audio.?record)\b/i,
          /\b(iris|retina|eye.?scan)\b/i,
          /\b(dna|genome|genetic.?marker)\b/i,
          /\b(signature|handwriting)\b/i,
          /\b(gait|behavior|keystroke)\b/i
        ],
        weight: 2.5
      },

      // Geolocation patterns
      geo_location: {
        patterns: [
          /\b(lat|latitude|long|longitude|geo|gps|location)\b/i,
          /\b(coordinates|geocode|mapping)\b/i
        ],
        weight: 1.2
      },

      // PHASE 1: Digital Identifiers (GDPR/CCPA Personal Data)
      digital_identifiers: {
        patterns: [
          /\b(ip.?address|ipv4|ipv6|ip.?addr)\b/i,
          /\b(mac.?address|device.?id|udid|imei)\b/i,
          /\b(cookie|tracking|pixel|tracker)\b/i,
          /\b(session.?id|session.?token)\b/i,
          /\b(user.?agent|browser.?id)\b/i
        ],
        weight: 1.5
      },

      // PHASE 1: Authentication & Security Credentials (SOC2/PCI)
      auth_security: {
        patterns: [
          /\b(api.?key|secret.?key|private.?key)\b/i,
          /\b(access.?token|refresh.?token|bearer)\b/i,
          /\b(password|passwd|pwd|credentials)\b/i,
          /\b(security.?question|security.?answer)\b/i,
          /\b(2fa|mfa|otp|verification.?code)\b/i
        ],
        weight: 2.5
      },

      // PHASE 1: Consent & Privacy Tracking (GDPR/CCPA)
      consent_privacy: {
        patterns: [
          /\b(consent|opt.?in|opt.?out|agree|permission)\b/i,
          /\b(marketing|newsletter|communication.?pref)\b/i,
          /\b(right.?to.?be.?forgotten|delete|erasure)\b/i,
          /\b(do.?not.?sell|do.?not.?share|ccpa)\b/i,
          /\b(retention|expiry|purge|archive)\b/i
        ],
        weight: 1.2
      },

      // PHASE 1: GDPR Special Categories (Article 9)
      gdpr_special_category: {
        patterns: [
          /\b(religion|religious|faith|church|mosque|temple)\b/i,
          /\b(political|party.?affiliation|voter|election)\b/i,
          /\b(trade.?union|labor.?union|union.?member)\b/i,
          /\b(philosophical|belief|ideology)\b/i
        ],
        weight: 2.0
      },

      // PHASE 1: Unstructured Data (Hidden PII Risk)
      unstructured_data: {
        patterns: [
          /\b(comment|note|remark|memo)\b/i,
          /\b(description|details|summary)\b/i,
          /\b(attachment|document|file|upload)\b/i,
          /\b(transcript|conversation|chat|message)\b/i,
          /\b(free.?text|rich.?text|html)\b/i
        ],
        weight: 0.8
      },

      // False positive dampeners (ENHANCED)
      false_positive: {
        patterns: [
          /\b(color|colour|background|theme)\b/i,
          /\b(title|subject|description|notes?)\b/i,
          /\b(name|label|category|type)$/i,  // ending with these
          /\b(status|stage|phase|step)\b/i,
          // ENHANCED: Additional false positive dampeners
          /\b(priority|severity|level|rank)$/i,
          /\b(count|total|sum|average)$/i,
          /\b(template|sample|example|demo)$/i,
          /\b(test|dummy|placeholder)$/i
        ],
        weight: -1.0
      }
    };

    // Datatype signals
    this.datatypeSignals = {
      'Email': { weight: 1.5, classification: ['PII:Contact', 'GDPR:PersonalData'] },
      'Phone': { weight: 1.5, classification: ['PII:Contact', 'GDPR:PersonalData'] },
      'EncryptedText': { weight: 1.2, classification: ['Sensitive:Encrypted'] },
      'Location': { weight: 1.5, classification: ['PII:Geolocation', 'GDPR:PersonalData'] },
      'Url': { weight: 0.5, classification: [] },  // Check for tokens in URLs
      'Picklist': { weight: 0.3, classification: [] },  // Depends on values
      'MultiselectPicklist': { weight: 0.3, classification: [] },
      'Checkbox': { weight: 0.3, classification: [] }  // Depends on field name
    };

    // Industry profiles
    this.industryProfiles = {
      Healthcare: {
        boost: { phi_medical: 0.5, phi_identifier: 0.6, pii_high: 0.3 },
        regulations: ['HIPAA', '42CFR2', 'GDPR'],
        min_confidence: 0.6
      },
      FinancialServices: {
        boost: { financial_payment: 0.7, financial_identity: 0.5, pii_high: 0.4 },
        regulations: ['PCI DSS', 'GLBA', 'CCPA'],
        min_confidence: 0.7
      },
      Education: {
        boost: { ferpa_student: 0.6, pii_demographic: 0.4, coppa_minor: 0.5 },
        regulations: ['FERPA', 'COPPA', 'CCPA'],
        min_confidence: 0.5
      },
      Retail: {
        boost: { financial_payment: 0.6, pii_contact: 0.3 },
        regulations: ['PCI DSS', 'CCPA', 'GDPR'],
        min_confidence: 0.6
      },
      SaaS: {
        boost: { pii_contact: 0.3, pii_demographic: 0.2 },
        regulations: ['GDPR', 'CCPA', 'SOC2'],
        min_confidence: 0.5
      }
    };
  }

  /**
   * Main entry point: Analyze org compliance for fields
   */
  async analyzeOrgCompliance(orgId, policyProfile = {}) {
    const startTime = Date.now();
    this.logger.info(`[ComplianceFieldAnalysis] Starting compliance analysis for org ${orgId}`);

    try {
      // Set defaults for policy profile
      const profile = {
        industry: policyProfile.industry || 'SaaS',
        regions: policyProfile.regions || ['US'],
        pci_scope: policyProfile.pci_scope || false,
        phi_scope: policyProfile.phi_scope || false,
        student_scope: policyProfile.student_scope || false,
        child_data: policyProfile.child_data || false,
        shield_available: policyProfile.shield_available !== false,
        min_confidence: policyProfile.min_confidence || 0.4,
        sampling: { enabled: false, sample_size: 50 }  // Disabled for now
      };

      this.logger.info(`[ComplianceFieldAnalysis] Policy profile:`, JSON.stringify(profile));

      // Phase 1: Get field metadata
      const fields = await this.getFieldMetadata(orgId);
      this.logger.info(`[ComplianceFieldAnalysis] Found ${fields.length} fields to analyze`);

      // Phase 2: Classify fields using heuristics
      const classified = await this.classifyFields(fields, profile);
      this.logger.info(`[ComplianceFieldAnalysis] Classified ${classified.length} fields`);

      // Phase 3: Calculate exposure scores
      const withExposure = await this.calculateExposureScores(orgId, classified, profile);
      this.logger.info(`[ComplianceFieldAnalysis] Calculated exposure for ${withExposure.length} fields`);

      // Phase 4: Generate remediation actions
      const findings = await this.generateRemediationActions(withExposure, profile);

      // Phase 5: Filter by confidence/exposure threshold
      const filteredFindings = findings.filter(f =>
        f.confidence >= profile.min_confidence || f.exposure_score >= 50
      );

      this.logger.info(`[ComplianceFieldAnalysis] Generated ${filteredFindings.length} findings (filtered from ${findings.length})`);

      // Phase 6: Generate summary statistics
      const summary = this.generateSummary(filteredFindings, profile);

      const durationMs = Date.now() - startTime;

      return {
        success: true,
        orgId,
        profile,
        summary,
        findings: filteredFindings,
        durationMs,
        timestamp: new Date().toISOString()
      };

    } catch (error) {
      this.logger.error(`[ComplianceFieldAnalysis] Error:`, error);
      throw error;
    }
  }

  /**
   * Get field metadata - CACHE FIRST, ArangoDB fallback
   */
  async getFieldMetadata(orgId) {
    const fields = [];

    try {
      // STEP 1: Try Redis cache first (metadata:business:fields:{orgId}:{objectName})
      if (this.cache) {
        // Get list of all objects first
        const objectsKey = `metadata:business:objects:${orgId}`;
        const objectsData = await this.cache.getJSON(objectsKey);

        if (objectsData?.objects) {
          this.logger.info(`[ComplianceFieldAnalysis] Found ${objectsData.objects.length} objects in cache`);

          // Get fields for each object from cache
          for (const obj of objectsData.objects) {
            const fieldsKey = `metadata:business:fields:${orgId}:${obj.name}`;
            const fieldsData = await this.cache.getJSON(fieldsKey);

            if (fieldsData?.fields) {
              // Filter for compliance-relevant field types
              const relevantFields = fieldsData.fields.filter(f =>
                ['string', 'email', 'phone', 'picklist', 'multipicklist', 'textarea', 'boolean'].includes(f.type?.toLowerCase()) ||
                f.calculated === true
              );

              // Map to compliance structure
              relevantFields.forEach(f => {
                fields.push({
                  id: f.name,
                  object: obj.name,
                  apiName: f.name,
                  label: f.label,
                  dataType: f.type,
                  length: f.length,
                  precision: f.precision,
                  scale: f.scale,
                  formula: f.calculatedFormula
                });
              });
            }
          }

          if (fields.length > 0) {
            this.logger.info(`[ComplianceFieldAnalysis] Retrieved ${fields.length} fields from CACHE`);
            return fields;
          }
        }
      }

      // STEP 2: Fallback to ArangoDB (Haven Layer)
      if (this.orchestrator?.metadataGraph?.db) {
        const db = this.orchestrator.metadataGraph.db;

        const query = `
          FOR field IN metadata_fields
            FILTER field.orgId == @orgId
            FILTER (
              field.type IN ['string', 'email', 'phone', 'picklist', 'multipicklist', 'textarea', 'boolean']
              OR field.calculated == true
            )
            RETURN {
              id: field._key,
              object: field.parentObject,
              apiName: field.name,
              label: field.label,
              dataType: field.type,
              length: field.length,
              precision: field.precision,
              scale: field.scale,
              formula: field.calculatedFormula
            }
        `;

        const cursor = await db.query(query, { orgId });
        const results = await cursor.all();

        fields.push(...results);
        this.logger.info(`[ComplianceFieldAnalysis] Retrieved ${fields.length} fields from ArangoDB (fallback)`);
      } else {
        this.logger.error(`[ComplianceFieldAnalysis] No cache data and metadataGraph.db not available`);
      }

    } catch (error) {
      this.logger.error(`[ComplianceFieldAnalysis] Failed to get field metadata:`, error);
    }

    return fields;
  }

  /**
   * Classify fields using heuristics
   */
  async classifyFields(fields, profile) {
    const classified = [];

    for (const field of fields) {
      const signals = this.deriveSignals(field, profile);
      const confidence = this.scoreConfidence(signals, profile);
      const classifications = this.deriveClassifications(signals, field.dataType, profile);

      classified.push({
        ...field,
        signals,
        confidence,
        suggested_classification: classifications,
        existing_classification: null  // TODO: read from Salesforce metadata
      });
    }

    return classified;
  }

  /**
   * Derive signals from field metadata
   */
  deriveSignals(field, profile) {
    const signals = {};
    const searchText = [
      field.apiName || '',
      field.label || '',
      field.description || '',
      field.helpText || ''
    ].join(' ').toLowerCase();

    // Apply heuristic patterns
    for (const [category, config] of Object.entries(this.heuristics)) {
      let matchCount = 0;

      for (const pattern of config.patterns) {
        if (pattern.test(searchText)) {
          matchCount++;
        }
      }

      if (matchCount > 0) {
        let weight = config.weight * matchCount;

        // Apply industry boosts
        const industryProfile = this.industryProfiles[profile.industry];
        if (industryProfile?.boost?.[category]) {
          weight += industryProfile.boost[category];
        }

        signals[category] = weight;
      }
    }

    // Datatype signals
    if (this.datatypeSignals[field.dataType]) {
      signals.datatype = this.datatypeSignals[field.dataType].weight;
    }

    // Encrypted but no classification = drift
    if (field.isEncrypted && !field.existing_classification) {
      signals.encrypted_unclassified = 1.5;
    }

    // Formula field propagation (basic check)
    if (field.dataType === 'Formula' && field.formula) {
      signals.formula_propagation = this.analyzeFormula(field.formula);
    }

    return signals;
  }

  /**
   * Analyze formula for PII propagation (ENHANCED with field reference parsing)
   */
  analyzeFormula(formula) {
    let risk = 0;

    if (!formula) return risk;

    const formulaLower = formula.toLowerCase();

    // Risky functions (0.3-0.6 each)
    if (formulaLower.includes('hyperlink')) risk += 0.5;
    if (formulaLower.includes('@') || formulaLower.includes('email')) risk += 0.4;
    if (formulaLower.includes('text(')) risk += 0.3;
    if (formulaLower.includes('?') && formulaLower.includes('=')) risk += 0.4;
    if (formulaLower.includes('image(')) risk += 0.6;  // URL data leakage
    if (formulaLower.includes('getrecordids')) risk += 0.4;  // ID exposure
    if (formulaLower.includes('http')) risk += 0.5;  // External URLs
    if (formulaLower.includes('concatenate') || formulaLower.includes('&')) risk += 0.3;  // PII concatenation

    // ENHANCED: Parse field references and check if they're sensitive
    // Matches patterns like: FieldName__c, Account.FieldName__c, $User.Email
    const fieldReferencePattern = /\b(?:([A-Z][a-z]+)\.)?([A-Za-z_][A-Za-z0-9_]*__[cr]|[A-Z][a-z]+)\b/g;
    const matches = formula.match(fieldReferencePattern) || [];

    let sensitiveFieldCount = 0;
    let crossObjectCount = 0;

    for (const match of matches) {
      const parts = match.split('.');
      const fieldName = parts.length > 1 ? parts[1] : parts[0];
      const objectPrefix = parts.length > 1 ? parts[0] : null;

      // Count cross-object references (Account.X, Contact.Y, etc.)
      if (objectPrefix) {
        crossObjectCount++;
      }

      // Check if field name matches sensitive patterns
      const fieldLower = fieldName.toLowerCase();

      // Check against all heuristic patterns
      for (const [category, heuristic] of Object.entries(this.heuristics)) {
        for (const pattern of heuristic.patterns) {
          if (pattern.test(fieldLower)) {
            sensitiveFieldCount++;
            this.logger?.debug(`[Formula] Found sensitive field reference: ${match} (category: ${category})`);
            break;
          }
        }
      }
    }

    // Add risk based on sensitive field references (0.2 per field, max 1.0)
    if (sensitiveFieldCount > 0) {
      const fieldRisk = Math.min(1.0, sensitiveFieldCount * 0.2);
      risk += fieldRisk;
      this.logger?.debug(`[Formula] Sensitive field propagation risk: +${fieldRisk} (${sensitiveFieldCount} fields)`);
    }

    // Add risk for cross-object propagation (0.1 per reference, max 0.5)
    if (crossObjectCount > 0) {
      const crossObjectRisk = Math.min(0.5, crossObjectCount * 0.1);
      risk += crossObjectRisk;
      this.logger?.debug(`[Formula] Cross-object propagation risk: +${crossObjectRisk} (${crossObjectCount} references)`);
    }

    return risk;
  }

  /**
   * Score confidence (0-1) using sigmoid function
   */
  scoreConfidence(signals, profile) {
    let score = 0;

    for (const [category, weight] of Object.entries(signals)) {
      score += weight;
    }

    // Sigmoid: 1 / (1 + e^(-x))
    const confidence = 1 / (1 + Math.exp(-score));

    return Math.round(confidence * 100) / 100;  // Round to 2 decimals
  }

  /**
   * Derive classification labels (ENHANCED with Phase 1 categories)
   */
  deriveClassifications(signals, dataType, profile) {
    const classifications = new Set();

    // Add regulations based on industry
    const industryProfile = this.industryProfiles[profile.industry];
    const regulations = industryProfile?.regulations || [];

    // Map signals to classifications
    if (signals.pii_high || signals.pii_contact || signals.pii_demographic) {
      classifications.add('PII:PersonalData');
      if (regulations.includes('GDPR')) classifications.add('GDPR:PersonalData');
      if (regulations.includes('CCPA')) classifications.add('CCPA:PersonalInformation');
    }

    if (signals.financial_payment) {
      classifications.add('PCI:CardholderData');
      if (profile.pci_scope) classifications.add('PCI:Scope');
    }

    if (signals.financial_identity) {
      classifications.add('Financial:Sensitive');
      if (regulations.includes('GLBA')) classifications.add('GLBA:NPI');
    }

    if (signals.phi_medical || signals.phi_identifier) {
      classifications.add('HIPAA:PHI');
      if (profile.phi_scope) classifications.add('HIPAA:InScope');
    }

    if (signals.ferpa_student) {
      classifications.add('FERPA:EducationRecord');
      if (profile.student_scope) classifications.add('FERPA:InScope');
    }

    if (signals.coppa_minor) {
      classifications.add('COPPA:ChildData');
      if (profile.child_data) classifications.add('COPPA:InScope');
    }

    if (signals.sensitive_status) {
      classifications.add('Sensitive:SpecialCategory');
      if (regulations.includes('GDPR')) classifications.add('GDPR:SpecialCategory');
    }

    if (signals.geo_location) {
      classifications.add('PII:Geolocation');
    }

    // PHASE 1: New classification mappings
    if (signals.digital_identifiers) {
      classifications.add('PII:DigitalIdentifier');
      if (regulations.includes('GDPR')) classifications.add('GDPR:PersonalData');
      if (regulations.includes('CCPA')) classifications.add('CCPA:PersonalInformation');
    }

    if (signals.auth_security) {
      classifications.add('Security:Credentials');
      classifications.add('SOC2:Sensitive');
      if (regulations.includes('PCI DSS')) classifications.add('PCI:AuthenticationData');
    }

    if (signals.consent_privacy) {
      classifications.add('Privacy:ConsentTracking');
      if (regulations.includes('GDPR')) classifications.add('GDPR:LawfulBasis');
      if (regulations.includes('CCPA')) classifications.add('CCPA:RightToOptOut');
    }

    if (signals.gdpr_special_category) {
      classifications.add('GDPR:SpecialCategory:Article9');
      classifications.add('Sensitive:SpecialCategory');
    }

    if (signals.unstructured_data) {
      classifications.add('Unstructured:PotentialPII');
      classifications.add('Review:ManualAudit');  // Flag for manual review
    }

    // Datatype-based
    if (this.datatypeSignals[dataType]) {
      this.datatypeSignals[dataType].classification.forEach(c => classifications.add(c));
    }

    return Array.from(classifications);
  }

  /**
   * Calculate exposure scores (0-100)
   */
  async calculateExposureScores(orgId, classifiedFields, profile) {
    // Get FLS data from ArangoDB
    const flsData = await this.getFieldLevelSecurity(orgId, classifiedFields);

    const withExposure = classifiedFields.map(field => {
      const fieldKey = `${field.object}.${field.apiName}`;
      const exposure = this.calculateFieldExposure(field, flsData[fieldKey] || {});

      return {
        ...field,
        exposure_score: exposure.score,
        exposure_factors: exposure.factors
      };
    });

    return withExposure;
  }

  /**
   * Get field-level security data - CACHE FIRST, ArangoDB fallback
   */
  async getFieldLevelSecurity(orgId, fields) {
    const flsData = {};

    try {
      let fieldPermissions = [];

      // STEP 1: Try Redis cache first
      if (this.cache) {
        const cacheKey = `sf:field_permissions:${orgId}`;
        this.logger.info(`[ComplianceFieldAnalysis] Checking cache key: ${cacheKey}`);

        const cached = await this.cache.getJSON(cacheKey);

        if (cached && Array.isArray(cached)) {
          fieldPermissions = cached;
          this.logger.info(`[ComplianceFieldAnalysis] ✅ Retrieved ${fieldPermissions.length} field permissions from CACHE`);
          if (fieldPermissions.length > 0) {
            this.logger.info(`[ComplianceFieldAnalysis] Sample permission: ${JSON.stringify(fieldPermissions[0])}`);
          }
        } else {
          this.logger.warn(`[ComplianceFieldAnalysis] Cache miss or invalid data for key: ${cacheKey}`);
        }
      } else {
        this.logger.warn(`[ComplianceFieldAnalysis] No cache available`);
      }

      // STEP 2: Fallback to ArangoDB if cache miss
      if (fieldPermissions.length === 0 && this.db) {
        this.logger.info(`[ComplianceFieldAnalysis] Falling back to ArangoDB...`);

        const query = `
          FOR fp IN org_${orgId}_field_permissions
            RETURN fp
        `;

        const cursor = await this.db.query(query);
        fieldPermissions = await cursor.all();
        this.logger.info(`[ComplianceFieldAnalysis] ✅ Retrieved ${fieldPermissions.length} field permissions from ArangoDB (fallback)`);

        if (fieldPermissions.length > 0) {
          this.logger.info(`[ComplianceFieldAnalysis] Sample permission: ${JSON.stringify(fieldPermissions[0])}`);
        }
      }

      // STEP 3: Aggregate by field key
      const aggregated = {};

      for (const perm of fieldPermissions) {
        // Field is already fully qualified (e.g., "Account.BillingStreet")
        const fieldKey = perm.Field;

        if (!aggregated[fieldKey]) {
          aggregated[fieldKey] = {
            profileCount: 0,
            readCount: 0,
            editCount: 0
          };
        }

        aggregated[fieldKey].profileCount++;
        if (perm.PermissionsRead) aggregated[fieldKey].readCount++;
        if (perm.PermissionsEdit) aggregated[fieldKey].editCount++;
      }

      this.logger.info(`[ComplianceFieldAnalysis] Aggregated FLS data for ${Object.keys(aggregated).length} unique fields`);

      return aggregated;

    } catch (error) {
      this.logger.warn(`[ComplianceFieldAnalysis] Could not get FLS data:`, error.message);
      // Return empty object so analysis continues without FLS data
      return {};
    }
  }

  /**
   * Calculate exposure score using FAIR model: Risk = Sensitivity × Exposure
   * Based on research: FAIR, CVSS v4.0, Google Cloud Sensitive Data Protection
   *
   * Formula: Exposure = (Data Sensitivity) + (Access Exposure) + (Risk Modifiers)
   * Range: 0-100 points
   */
  calculateFieldExposure(field, flsInfo) {
    const factors = [];
    let score = 0;

    const readCount = flsInfo.readCount || 0;
    const editCount = flsInfo.editCount || 0;

    // COMPONENT 1: Data Sensitivity (0-50 points)
    // Based on field confidence score (our heuristic classification)
    const sensitivityPoints = Math.round(field.confidence * 50);
    score += sensitivityPoints;
    factors.push({
      type: 'data_sensitivity',
      value: field.confidence,
      points: sensitivityPoints,
      description: `${Math.round(field.confidence * 100)}% confidence sensitive data`
    });

    // COMPONENT 2: READ Access Exposure (0-30 points) - Logarithmic scaling
    // Formula: 10 + (log10(count+1) × 10)
    // Distribution: 1=10pts, 5=17pts, 10=20pts, 50=27pts, 100+=30pts
    if (readCount > 0) {
      const readPoints = Math.min(30, Math.round(10 + (Math.log10(readCount + 1) * 10)));
      score += readPoints;
      factors.push({
        type: 'fls_read_access',
        value: readCount,
        points: readPoints,
        description: `${readCount} profile(s) can read`
      });
    }

    // COMPONENT 3: EDIT Access Exposure (0-20 points) - Logarithmic scaling
    // Formula: 5 + (log10(count+1) × 8)
    // Distribution: 1=5pts, 5=10pts, 10=13pts, 50=18pts, 100+=20pts
    if (editCount > 0) {
      const editPoints = Math.min(20, Math.round(5 + (Math.log10(editCount + 1) * 8)));
      score += editPoints;
      factors.push({
        type: 'fls_edit_access',
        value: editCount,
        points: editPoints,
        description: `${editCount} profile(s) can edit`
      });
    }

    // COMPONENT 4: Risk Modifiers

    // NEGATIVE MODIFIERS (reduce exposure):

    // Encryption: -20 points (strong security control)
    if (field.isEncrypted) {
      score -= 20;
      factors.push({
        type: 'encrypted',
        value: true,
        points: -20,
        description: 'Shield/Platform Encryption enabled'
      });
    }

    // POSITIVE MODIFIERS (increase exposure):

    // Indexed + Sensitive: +8 points (faster queries = easier extraction)
    if (field.isIndexed && field.confidence > 0.6) {
      score += 8;
      factors.push({
        type: 'indexed_sensitive',
        value: true,
        points: 8,
        description: 'Indexed sensitive field (query performance risk)'
      });
    }

    // Formula propagation: 0-25 points based on risk level
    // Includes: HYPERLINK(), IMAGE(), sensitive field refs, cross-object refs
    if (field.signals?.formula_propagation > 0) {
      const formulaRisk = field.signals.formula_propagation;
      const points = Math.min(25, Math.round(formulaRisk * 20));
      score += points;

      let description = 'Formula risk: ';
      if (formulaRisk > 2.0) description += 'CRITICAL data leakage';
      else if (formulaRisk > 1.0) description += 'High propagation risk';
      else if (formulaRisk > 0.5) description += 'Moderate propagation risk';
      else description += 'Low propagation risk';

      factors.push({
        type: 'formula_propagation',
        value: formulaRisk,
        points,
        description
      });
    }

    // TODO: Future enhancements (when workflow service integrated)
    // - External callouts (Flows/Apex): +15-20 points
    // - Public reports: +10-15 points
    // - Email templates: +5-10 points
    // - Experience Cloud (unauthenticated): +20-25 points

    // Cap score at 0-100
    const finalScore = Math.max(0, Math.min(100, score));

    return {
      score: finalScore,
      factors
    };
  }

  /**
   * Generate remediation actions
   */
  async generateRemediationActions(fieldsWithExposure, profile) {
    return fieldsWithExposure.map(field => {
      const actions = [];

      // Classification action
      if (field.suggested_classification.length > 0 && !field.existing_classification) {
        actions.push({
          priority: 'high',
          action: 'Set Data Classification',
          detail: `Apply: ${field.suggested_classification.join(', ')}`,
          rationale: `Field matches patterns for ${field.suggested_classification[0]}`
        });
      }

      // Encryption action
      if (field.confidence >= 0.7 && !field.isEncrypted && profile.shield_available) {
        actions.push({
          priority: 'high',
          action: 'Enable Shield Encryption',
          detail: field.dataType === 'Text' ? 'Deterministic (for search/joins)' : 'Probabilistic',
          rationale: `High-confidence sensitive field (${field.confidence}) should be encrypted`
        });
      }

      // FLS tightening
      if (field.exposure_score > 70) {
        actions.push({
          priority: 'medium',
          action: 'Review Field-Level Security',
          detail: 'Reduce FLS grants to minimum necessary profiles/permission sets',
          rationale: `Field has high exposure score (${field.exposure_score})`
        });
      }

      // Masking recommendation
      if (field.confidence >= 0.8 && field.suggested_classification.some(c => c.includes('PCI') || c.includes('PII'))) {
        actions.push({
          priority: 'medium',
          action: 'Enable Field Masking',
          detail: 'Mask for non-privileged users',
          rationale: 'Contains regulated personal/payment data'
        });
      }

      // Formula propagation warning
      if (field.signals?.formula_propagation > 0.5) {
        actions.push({
          priority: 'medium',
          action: 'Review Formula Field',
          detail: 'Formula may expose sensitive data via HYPERLINK or concatenation',
          rationale: 'Formula propagates potentially sensitive information'
        });
      }

      return {
        ...field,
        remediation_actions: actions
      };
    });
  }

  /**
   * Generate summary statistics
   */
  generateSummary(findings, profile) {
    const summary = {
      total_fields_analyzed: findings.length,
      high_confidence_count: findings.filter(f => f.confidence >= 0.7).length,
      high_exposure_count: findings.filter(f => f.exposure_score >= 70).length,
      critical_findings: findings.filter(f => f.confidence >= 0.7 && f.exposure_score >= 70).length,
      by_classification: {},
      by_object: {},
      top_risks: []
    };

    // Group by classification
    for (const finding of findings) {
      for (const classification of finding.suggested_classification) {
        summary.by_classification[classification] = (summary.by_classification[classification] || 0) + 1;
      }
    }

    // Group by object
    for (const finding of findings) {
      summary.by_object[finding.object] = (summary.by_object[finding.object] || 0) + 1;
    }

    // Top 10 risks (highest confidence × exposure)
    summary.top_risks = findings
      .map(f => ({
        object: f.object,
        field: f.apiName,
        label: f.label,
        confidence: f.confidence,
        exposure_score: f.exposure_score,
        risk_score: f.confidence * f.exposure_score,
        classifications: f.suggested_classification
      }))
      .sort((a, b) => b.risk_score - a.risk_score)
      .slice(0, 10);

    return summary;
  }
}

export default ComplianceFieldAnalysisService;
