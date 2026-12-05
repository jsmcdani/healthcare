# Compliance Field Exposure Scoring Methodology

## Research-Based Approach

Based on industry frameworks:
- **FAIR (Factor Analysis of Information Risk)**: Risk = Frequency × Magnitude
- **CVSS v4.0**: Multi-metric scoring with base/threat/environmental factors
- **Google Cloud Sensitive Data Protection**: Risk = Sensitivity × Access Control Weakness
- **GDPR Article 32**: Risk = Likelihood × Impact with appropriate security measures

---

## Our Formula: Field Exposure Score (0-100)

```
Exposure Score = (Data Sensitivity × Access Exposure Factor) + Risk Modifiers
```

### Component 1: Data Sensitivity (Confidence × Classification Multiplier)

**Base Sensitivity (0-50 points)**:
```javascript
baseSensitivity = field.confidence × 50

// Examples:
// - Email (80% confidence) = 40 pts
// - SSN (100% confidence) = 50 pts
// - Generic "Status" (20% confidence) = 10 pts
```

**Classification Multipliers**:
- **Restricted** (SSN, Credit Card, Health): 1.0× (no change)
- **Confidential** (PII, Contact Info): 0.8×
- **Internal** (Business Data): 0.6×
- **Public** (Non-sensitive): 0.3×

### Component 2: Access Exposure Factor (0-50 points)

Uses **logarithmic scaling** to handle large organizations:

#### Read Access (0-30 points)
```javascript
readExposure = 10 + (Math.log10(readCount + 1) × 10)

// Distribution:
// 1 user:     10 pts (isolated access)
// 5 users:    17 pts (team access)
// 10 users:   20 pts (department access)
// 50 users:   27 pts (division access)
// 100+ users: 30 pts (org-wide access)
```

#### Edit Access (0-20 points)
```javascript
editExposure = 5 + (Math.log10(editCount + 1) × 8)

// Distribution:
// 1 user:     5 pts (controlled editing)
// 5 users:    10 pts (team editing)
// 10 users:   13 pts (department editing)
// 50 users:   18 pts (division editing)
// 100+ users: 20 pts (broad editing)
```

**Why Logarithmic?**
- Linear scales penalize large orgs unfairly (100 users shouldn't be 10× worse than 10 users)
- Logarithmic reflects real-world risk: 10→20 users is a bigger jump than 100→110 users
- Standard in CVSS and FAIR frameworks for scaling metrics

### Component 3: Risk Modifiers (-20 to +30 points)

#### Positive Modifiers (Increase Risk):
- **Indexed + Sensitive**: +8 pts (faster queries = easier extraction)
- **External ID**: +5 pts (used in integrations)
- **Formula with Sensitive Fields**: +10 pts (propagates PII)
- **Formula with HYPERLINK/IMAGE**: +15 pts (data leakage via URLs)
- **Cross-Object Formula**: +5 pts (pulls from related objects)

#### Negative Modifiers (Reduce Risk):
- **Encrypted (Shield/PE)**: -20 pts (strong protection)
- **Not Readable**: -30 pts (no FLS grants)
- **Audit Trail Enabled**: -5 pts (tracking access)

---

## Example Calculations

### Example 1: SSN Field with Broad Access
```javascript
// Field: Account.SSN__c
confidence = 1.0       // 100% confident it's SSN
classification = 1.0   // Restricted data

baseSensitivity = 1.0 × 50 × 1.0 = 50 pts

// FLS: 80 profiles can read, 3 can edit
readExposure = 10 + (Math.log10(81) × 10) = 10 + 19 = 29 pts
editExposure = 5 + (Math.log10(4) × 8) = 5 + 5 = 10 pts
accessExposure = 29 + 10 = 39 pts

// Modifiers:
encrypted = false → 0 pts
indexed = true → +8 pts

TOTAL = 50 + 39 + 8 = 97/100 (CRITICAL)
```

### Example 2: Email Field with Moderate Access
```javascript
// Field: Contact.Email
confidence = 0.95      // 95% confident
classification = 0.8   // Confidential (PII)

baseSensitivity = 0.95 × 50 × 0.8 = 38 pts

// FLS: 25 profiles can read, 8 can edit
readExposure = 10 + (Math.log10(26) × 10) = 10 + 14 = 24 pts
editExposure = 5 + (Math.log10(9) × 8) = 5 + 8 = 13 pts
accessExposure = 24 + 13 = 37 pts

// Modifiers:
encrypted = false → 0 pts
indexed = true → +8 pts

TOTAL = 38 + 37 + 8 = 83/100 (HIGH)
```

### Example 3: Encrypted Credit Card
```javascript
// Field: Account.Credit_Card__c (encrypted)
confidence = 1.0       // 100% confident
classification = 1.0   // Restricted (PCI)

baseSensitivity = 1.0 × 50 × 1.0 = 50 pts

// FLS: 50 profiles can read, 10 can edit
readExposure = 10 + (Math.log10(51) × 10) = 10 + 17 = 27 pts
editExposure = 5 + (Math.log10(11) × 8) = 5 + 8 = 13 pts
accessExposure = 27 + 13 = 40 pts

// Modifiers:
encrypted = true → -20 pts
indexed = false → 0 pts

TOTAL = 50 + 40 - 20 = 70/100 (MEDIUM-HIGH)
```

### Example 4: Formula Leaking SSN
```javascript
// Field: Account.Customer_Summary__c (formula with SSN reference)
confidence = 0.3       // Not obviously sensitive by name
classification = 0.6   // Internal data by default

baseSensitivity = 0.3 × 50 × 0.6 = 9 pts

// FLS: 100 profiles can read, 0 can edit (formula)
readExposure = 10 + (Math.log10(101) × 10) = 10 + 20 = 30 pts
editExposure = 0 pts (formulas aren't editable)
accessExposure = 30 pts

// Modifiers:
formula references SSN__c → +10 pts
formula uses HYPERLINK → +15 pts
indexed = true → +8 pts

TOTAL = 9 + 30 + 33 = 72/100 (MEDIUM-HIGH)
```

---

## Risk Score Bands

Based on final exposure score:

- **90-100**: 🔴 **CRITICAL** - Immediate action required
  - Restrict FLS, enable encryption, review necessity

- **70-89**: 🟠 **HIGH** - Priority remediation
  - Tighten FLS, consider encryption, audit usage

- **50-69**: 🟡 **MEDIUM** - Review and improve
  - Evaluate FLS grants, add to shield if appropriate

- **30-49**: 🔵 **LOW** - Monitor
  - Acceptable risk, periodic review

- **0-29**: ⚪ **MINIMAL** - No immediate action
  - Well-controlled or non-sensitive

---

## Advantages of This Approach

1. **Industry-Aligned**: Based on FAIR, CVSS, GDPR standards
2. **Fair to Large Orgs**: Logarithmic scaling doesn't unfairly penalize companies with many profiles
3. **Sensitivity-First**: Weights data classification heavily (50 pts)
4. **Access-Aware**: Considers both breadth (how many) and depth (read vs edit)
5. **Context-Rich**: Formula analysis detects hidden PII propagation
6. **Encryption Credit**: Properly rewards security controls (-20 pts)

---

## Future Enhancements

1. **Workflow/Flow Usage**: +10-20 pts if field used in external integrations
2. **Report Exposure**: +5-15 pts if included in public reports
3. **Experience Cloud**: +15-25 pts if exposed to unauthenticated users
4. **Email Template Usage**: +5-10 pts if merged into emails
5. **Apex Callout Detection**: +15-20 pts if sent to external APIs
6. **User Activity**: Weight by actual usage (not just grants)

---

## References

- FAIR Institute: https://www.fairinstitute.org
- CVSS v4.0: https://www.first.org/cvss/v4-0/
- Google Cloud Sensitive Data Protection: https://cloud.google.com/sensitive-data-protection
- GDPR Article 32: https://gdpr-info.eu/art-32-gdpr/
