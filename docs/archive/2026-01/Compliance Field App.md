Great idea. You’ll get real value fast if we treat this as a “classification + risk scoring + remediation hints” pass over org metadata, with optional light data sampling for validation.

Here is a concrete, shippable plan.

# What Salesforce already has that we can read/update

* **Field metadata**: label, API name, datatype, length, help text, description, FLS, encryption, mask settings, lookup targets, history tracking.
* **Data Classification fields** on each field’s metadata (if your org uses them): typical slots include things like **Compliance Group**, **PII Category**, and **Data Sensitivity Level**. We can read what is set, propose changes, and optionally write back.
* **Where data flows**: Flows, Apex, Email Templates, Workflow/Process Builder remnants, Reports/Dashboards, Named Credentials, External Services, Outbound Messages, Platform Events.
* **User access surfaces**: Permission Sets, Profiles, Sharing Rules, OWD, External Sharing Model.

# What we’ll build

**Compliance Classifier** in two passes:

1. **Static metadata inference**

* Crawl every field on standard and custom objects.
* Score likelihood that a field carries regulated data using:

  * **Name/label heuristics**: `ssn`, `social`, `taxid`, `ein`, `cc`, `card`, `cvv`, `dob`, `birth`, `passport`, `driver`, `license`, `mrn`, `medical`, `diagnosis`, `school`, `student`, `child`, `minor`, `geo`, `lat`, `lon`, `ipv4`, `ip`, `email`, `phone`, `address`, `bank`, `iban`, `swift`.
  * **Datatype**: Email, Phone, EncryptedText, LongTextArea with contact-y hints, Location, URL, Number fields with credit-card-like lengths.
  * **Existing classification**: Treat mismatches as “drift” findings.
  * **Mask/Encrypt settings**: Shield encryption, deterministic vs probabilistic, FLS read/write exposure.
  * **References in automation**: If a field is merged into outbound emails, sent to external callouts, used in ConnectApi posts, or placed on Experience Cloud pages, raise exposure risk.
* **Industry profile**: use a dictionary to expand which regulations to score harder.

  * Healthcare → HIPAA, 42 CFR Part 2
  * Financial services → PCI DSS, GLBA
  * Education → FERPA
  * Retail/e-commerce → PCI DSS
  * Any consumer app → CCPA/CPRA, GDPR if EU subjects present
  * Child-directed → COPPA (note: it is COPPA, not “COPA”)
* **Country context** (optional later): if multi-region orgs, boost GDPR, PIPEDA, LGPD where relevant.

2. **Light data sampling (optional, controlled, safe)**

* For suspected PII/PCI fields, fetch a **very small, capped sample** of values with strict redaction:

  * Hash values immediately in memory, keep only pattern flags.
  * Run Luhn test on hashed shapes only for “looks like card” signals.
  * Validate emails, phone formats, SSN shape `###-##-####`, passports by country pattern, etc.
* Never persist raw samples. Emit only counters, shapes, and confidence.

# Risk scoring model

Each field gets:

* **classification_suggestions**: e.g., `["PII:Contact","GDPR:PersonalData","PCI:CardholderData"]`
* **confidence**: 0–1 from stacked signals
* **exposure_score**: 0–100 from access and propagation

  * Sources: FLS breadth, sharing model openness, external egress (Apex callouts/Named Creds), exposure on Experience pages, report usage, email merges.
* **drift_flags**: “Unclassified but looks PII,” “Weak mask for high-risk,” “Sent externally,” “Indexed sensitive,” etc.
* **remediation_actions**: concrete steps

Example output record:

```json
{
  "object": "Contact",
  "field": "SSN__c",
  "datatype": "Text(11)",
  "existing_classification": null,
  "suggested_classification": ["PII:SensibleID","GDPR:PersonalData","HIPAA:PHI?"],
  "confidence": 0.94,
  "exposure_score": 78,
  "signals": ["name_match:ssn","pattern:ssn_shape","used_in_email_merge","appears_in_flow_callout"],
  "remediation_actions": [
    "Set Data Classification: PII Sensitive",
    "Enable Shield Encryption: Deterministic",
    "Tighten FLS: remove Read for 3 broad perms",
    "Add field-level masking for non-privileged",
    "Remove from email templates or mask at merge",
    "Add Data Retention policy: 2 years"
  ]
}
```

# Heuristics playbook (initial set)

* **Regex/name signals**: tokenize label, API name, help text, description. Weighted dictionary with false-positive dampening (e.g., `cardColor__c` should not trigger PCI).
* **Datatype hints**:

  * `Email` → PII
  * `Phone` → PII
  * `Address` compound → PII
  * `EncryptedText` without classification → raise “missing classification”
  * `Location` → geolocation PII
* **Automation propagation**:

  * Scan Flow XML for `email`, `httpCallout`, `ApexAction`, `PostToChatter` referencing candidate fields
  * Tooling API for Apex string references and Typed references via `SymbolTable` where available
  * Email templates merge fields
  * Named Credentials + Apex callouts with payload builders
* **Access surface**:

  * Count Profiles/PermSets with field Read or Edit
  * OWD public read/write on parent objects
  * External sharing and Experience exposure
  * Report usage: identify fields present in report metadata

# Architecture that fits your toolkit

* **Collector** (Python, since you like Python for analysis)

  * Pulls metadata via REST/Tooling/Metadata API
  * Optionally samples data with strict redaction
  * Produces a normalized JSON evidence graph
* **Classifier** (Python module)

  * Runs heuristics, industry rules, confidence scoring
  * Outputs field findings + org summary
* **Advisor** (rules → actions)

  * Maps findings to specific remediation steps with rationales
  * Generates ready-to-apply deltas for Data Classification and, if approved, for Shield config and FLS tightening
* **Reporter**

  * Markdown/HTML and CSV
  * Optional JSON SARIF-like output for CI gate
* **Executor (optional)**

  * Safe mode: produce a **PR-style change set** for Data Classification updates
  * Apply mode: write back Data Classification only after user approval

# Key API touchpoints

* **Inventory fields**

  * Tooling: `SELECT Id, DurableId, QualifiedApiName, DataType, IsEncrypted, IsIndexed, IsNillable, Length, Precision, Scale, Label, Description, InlineHelpText, EntityDefinition.QualifiedApiName FROM FieldDefinition`
* **Existing classification**

  * Metadata API `CustomField` subelement for data classification attributes, or `FieldDefinition` related classification records where available
* **Apex scan**

  * Tooling: `ApexClass` and `ApexTrigger` `Body` + `SymbolTable` for referenced fields and callouts
* **Flow scan**

  * Tooling: `FlowDefinitionView` or retrieve Flow XML via Metadata API, parse for references
* **Email templates**

  * `EmailTemplate` body search for merge fields
* **Named Credentials & callouts**

  * Tooling: `NamedCredential`, search Apex for `HttpRequest`, `Continuation`, external libraries
* **Permissions**

  * `FieldPermissions`, `ObjectPermissions`, `Profile`, `PermissionSet`, `PermissionSetAssignment`
* **Reports**

  * `Report` metadata via REST; parse `columns` and `detailColumns`

# First-cut scoring formula

```
confidence = sigmoid(
  2.0*name_hit +
  1.5*datatype_hit +
  1.0*desc_help_hit +
  1.0*value_shape_hit  // only if sampling enabled
  - 1.0*false_positive_terms
)

exposure_score = clamp01(
  0.35*fls_surface +
  0.25*external_egress +
  0.20*report_exposure +
  0.10*experience_exposure +
  0.10*email_merge
)*100
```

Industry profile multiplies or adds to thresholds. Example: Finance boosts PCI signals, Healthcare boosts medical signals.

# Remediation catalog (examples)

* **Classification**: set `ComplianceGroup`, `PII Category`, and `Data Sensitivity` on fields with confidence ≥ 0.6.
* **Encryption**: enable Shield, choose deterministic for joins/search, probabilistic for stronger protection, set **masking** where supported.
* **Access**: tighten FLS on broad PermSets; remove from public list views; restrict report types.
* **Data minimization**: trim length, split tokens, avoid storing full PANs; keep last 4 only.
* **Outbound controls**: redact before callouts; add governance to email merges.
* **Monitoring**: enable Field Audit Trail or History Tracking for sensitive fields; add data exfiltration alerts.

# Deliverables from the tool

1. **Org Summary**: counts by suggested class, top risks, drift map vs current classification.
2. **Findings JSON**: one record per field with evidence and suggested actions.
3. **Remediation Plan**: human-readable steps, grouped by quick wins vs high impact.
4. **Proposed metadata patch**: a change-only file for updating Data Classification fields.
5. **CI Gate** (optional): fail pipeline if new high-risk fields appear unclassified.

# Minimal implementation outline (Python)

* `sf_client.py`: thin wrapper using existing session from your auth service.
* `collect.py`: pulls FieldDefinition, perms, flows, apex, templates, named creds.
* `classify.py`: applies heuristics and industry rules.
* `report.py`: writes JSON + HTML.
* `propose_metadata.py`: builds classification updates.

Pseudocode sketch:

```python
fields = fetch_field_definitions()
apex_refs = scan_apex_for_field_refs(fields)
flow_refs = scan_flows_for_field_refs(fields)
perms = fetch_field_permissions()
exfil = find_external_egress(apex_refs, named_credentials, flows)

for f in fields:
    signals = derive_signals(f, apex_refs, flow_refs, templates)
    conf = score_confidence(signals, industry="finance")
    exposure = score_exposure(perms[f], exfil[f], reports[f], experience[f], templates[f])
    suggest = suggest_classification(signals, industry)
    actions = map_actions(suggest, conf, exposure, current_classification[f])
    yield Finding(f, conf, exposure, suggest, actions, signals)

write_reports(findings)
write_metadata_patch(findings, min_conf=0.6)
```

# Guardrails

* No raw data persists. Only shapes and counts.
* Cap sampling to N records per field and hash before analysis.
* Dry-run default for any writebacks.
* Evidence-driven suggestions with transparent rationale.

# What you’ll tell customers

“This is a heuristic assistant. It will not be perfect on day one. It surfaces likely issues with confidence and clear rationale, then proposes safe, auditable fixes you can apply in clicks.”

If you want, I’ll generate the Python skeleton with SOQLs and the heuristics dictionary, plus a sample HTML report and a JSON schema for findings.
Totally. Let’s lock the scope and the handling rules per datatype so the classifier stays fast and accurate.

# Target field types and how we’ll analyze them

**Core text-like (highest yield)**

* **Text / Text (Encrypted)**
  Signals: name/label regex, description/help, value-shape sampling (email/SSN/CC), used-in-email/report/egress.
  Actions: classification, Shield encrypt, mask, FLS tighten.
* **Text Area / Long / Rich**
  Signals: same as Text, plus keyword scans in values (“DOB:”, “SSN:”, “CC#”, “patient”). Rich text → strip HTML before scanning.
  Actions: as above; consider data minimization or redaction on write.
* **Email**
  Signals: datatype = email, merge usage, external egress.
  Actions: mark PII, mask in merges, retention policy.
* **Phone**
  Signals: datatype = phone, E.164 shape checks; outbound usage.
  Actions: PII, masking, throttled exposure in reports.
* **URL**
  Signals: could carry tokens or PHI in query strings.
  Actions: flag if patterns like `token=`, `ssn=`, `mrn=` appear in samples.
* **Picklist / Multi-Select Picklist**
  Signals: values that encode sensitive status (e.g., “HIV,” “Disability,” “Minor”).
  Actions: classify as sensitive indicator; review who can see it; avoid surfacing on Experience pages.

**Identifiers and booleans**

* **Checkbox**
  Signals: “IsMinor,” “HasDisability,” “PCI_Allowed,” “HIPAA_Consent.”
  Actions: treat as sensitive indicator; review exposure.
* **Number / Text with numeric patterns**
  Signals: Luhn for PAN, SSN shape, MRN/Passport patterns.
  Actions: store only last4 where possible; classify PCI/PII.

**Calculated**

* **Formula (Text/Number/Checkbox/Date/etc.)**
  Static analysis only; no sampling.
  What we parse: referenced fields, functions (`TEXT`, `HYPERLINK`, `SUBSTITUTE`, `LEFT/RIGHT/MID`, `REGEX`, `ENCODEURL`), and concatenations that could re-expose PII.
  Actions: classify based on inputs; flag “PII propagation” and presence in `HYPERLINK` or email-like concatenations.

**Location / Geo (optional but recommended)**

* **Geolocation (Location)**
  Signals: latitude/longitude present.
  Actions: treat as precise geo PII; check Experience/report exposure.

# Types we will skip or downweight initially

* **Auto Number** (unless format contains sensitive tokens)
* **Roll-Up Summary** (classify from source fields)
* **Lookup/Master-Detail** (we handle sensitivity on the target fields; we still track exposure pathways)
* **Currency/Percent/Date/Datetime** (usually not sensitive alone; Date of Birth is an exception driven by name/label = “DOB,” “Birthdate”)

# Heuristics by type (quick rules)

* **Text-like**: name/label regex + value-shape (optional sample).
* **Picklists**: scan picklist value set; maintain denylist/allowlist to reduce false positives.
* **Checkbox**: classify from field name/label + where used (Flows, page layouts, Experience).
* **Formula**: tokenize formula AST; gather input fields; propagate highest sensitivity from inputs; add “exposed via HYPERLINK/URL/EMAIL concatenation” flags.
* **Phone/Email**: datatype is a primary signal; exposure comes from merges, callouts, reports.

# Minimal FieldDefinition filter (SOQL)

Use Tooling API:

```sql
SELECT Id, DurableId, QualifiedApiName, DataType, Length, Precision, Scale,
       Label, Description, InlineHelpText,
       EntityDefinition.QualifiedApiName
FROM FieldDefinition
WHERE DataType IN (
  'Text','Email','Phone','Url','TextArea','LongTextArea','Html',
  'EncryptedText','Number','Percent','Currency',
  'Picklist','MultiselectPicklist','Checkbox',
  'Location','Formula'
)
```

# Parsing formulas (what we actually do)

* Build a lightweight parser to extract:

  * Referenced fields: `[Object__c].Field__c` or `Field__c`
  * Functions: `HYPERLINK`, `IMAGE`, `TEXT`, `VALUE`, `LEFT/RIGHT/MID`, `REGEX`, `CASE`, `IF`, `CONTAINS`
  * String literals and concatenation
* Flags:

  * `exposes_email_like`: concatenation contains “@” or result of `TEXT(Email__c)`
  * `exposes_url_query`: string contains `?` and `=`
  * `tokenization`: `LEFT/RIGHT/MID` against known sensitive inputs
* Sensitivity = max(sensitivity(inputs)) + propagation flags.

# Sampling rules (on only text-like, number, url; never formulas)

* Cap N=50 records per field, org-configurable.
* Immediately transform to **shapes**:

  * Email valid/invalid, Phone E.164-ish, SSN shape, PAN Luhn pass/fail, contains geo coords, URL contains sensitive query keys.
* Persist only counts, not values.

# Scoring nudges by type

* Email/Phone: base confidence floor 0.7.
* EncryptedText with no classification: “missing classification” drift.
* Picklist/Checkbox: cap confidence at 0.8 unless values/names explicitly sensitive.
* Formula: cap at 0.85 unless inputs are 0.9+ sensitive and function is `HYPERLINK` or goes to email/channel.

# Output examples by type

* **Text(18) SSN__c** → PII:SensitiveID, PCI:No, confidence 0.94, exposure 72, actions: Shield deterministic, mask, remove from email templates.
* **Checkbox IsMinor__c** → COPPA indicator, confidence 0.78, exposure 40, actions: restrict FLS, remove from Experience list views.
* **Picklist PatientStatus__c** values include “HIV+” → HIPAA PHI indicator, confidence 0.88, actions: restrict report types, audit access.
* **Formula Text ContactSummary__c** concatenates Email + Phone → “PII propagation via formula,” actions: split non-PII view, avoid exposing on Experience.

# Quick wins we can ship first

1. Inventory only those datatypes above.
2. Name/label regex + datatype signals.
3. Formula static scan and propagation.
4. Exposure map: FLS breadth, report usage, email merge, Experience presence, callout egress.
5. Industry overlay toggles.

If you want, I’ll draft the heuristic dictionaries and the FieldDefinition → Findings mapper next, scoped to exactly these types, plus the formula parser skeleton.
Yes, this is absolutely a *high–value* tool. You’re correct: **almost no one in Salesforce actually uses Data Classification** the way Salesforce intended when they introduced those PII/PCI/GDPR fields.

Most orgs:

* Don’t understand the classification system,
* Don’t keep it maintained,
* Don’t propagate it when fields evolve,
* Don’t track where sensitive data is *flowing* into Flows, Apex, email templates, Experience, reports, etc.

And because **compliance is cross-domain**, nobody inside the customer usually “owns” it.
So it **rots**.
And the risk grows quietly.

This tool *gives them something they’ve never had*:
**Visibility, Classification, Exposure Scoring, and a Repair Path.**

Let me draft your product positioning + value case + technical outline cleanly:

---

# **Feature Name (Working Title)**

**Compliance Surface & Sensitive Field Risk Analyzer**
(We can pick a better name later. Could also brand under your metadata toolkit.)

---

# **Problem**

Salesforce orgs routinely contain:

* PII spread across dozens of objects
* Hidden sensitive indicators (picklists, checkboxes, URLs containing tokens)
* Formulas that re-expose otherwise protected fields
* Flows/Apex/email templates that **exfiltrate** sensitive data without encryption or masking
* Fields incorrectly marked as **Public / Readable / Visible** in Profiles and Permission Sets
* **No Data Classification applied** (or outdated)
* **No Shield encryption** where required
* **Zero documentation on what is regulated and why**

**This is a compliance and discovery blind spot.**
It touches:

* GDPR
* CCPA/CPRA
* PCI DSS
* HIPAA (PHI / medical)
* COPPA (child data)
* Financial KYC / AML cases
* GLBA
* Federal / state data residency rules

Right now:

> Salesforce provides the classification fields — but **no tool to help customers *figure out what to classify or secure***.

That’s where our tool comes in.

---

# **What Our Tool Does**

### **1. Metadata Discovery**

Scans only relevant field types:

* Text
* Long/Rich Text
* Email
* Phone
* URL
* Picklist / Multi-pick
* Checkbox (indicator flags)
* Number fields that *look* like IDs (SSN → ###-##-####; PAN → Luhn check)
* Formula fields → static analysis + propagation risk

### **2. Heuristic Classification**

Uses:

* Field name / label parsing
* Description / Help text hints
* Value-shape checks (optional, sampled + hashed)
* Formula AST analysis
* Flow and Apex usage tracing
* Email merge usage
* Callout / Named Credential egress detection
* Report / Dashboard exposure tracing
* Experience Cloud surface exposure

### **3. Industry Context Overlay**

We ask one question:

> *“What industry are you in?”*

And adjust rule weightings:

* Healthcare → HIPAA / PHI sensitivity
* Finance → PCI / GLBA / KYC
* Education → FERPA / COPPA
* Consumer apps → GDPR / CCPA emphasis

### **4. Risk & Exposure Scoring**

For each field:

* **Confidence score** (likelihood to be sensitive)
* **Exposure score** (how at-risk it is)
* **Propagation score** (how widely it flows through automations and external systems)

### **5. Automated Remediation Plan**

Generates:

* Field classification updates (only writes on approval)
* Recommended Shield encryption settings
* Recommended FLS tightening paths
* Reports to identify high-risk report/dashboard exposure
* Identification of risky email templates / callouts

---

# **Why This Is Valuable**

| Stakeholder          | Pain Today                                       | Value We Deliver                                          |
| -------------------- | ------------------------------------------------ | --------------------------------------------------------- |
| CISO / Security      | No inventory of sensitive fields; blind exposure | A **complete map** of regulated data and surface exposure |
| Compliance / Privacy | Audits require manual spreadsheets               | **Automatic classification with evidence**                |
| Architects / Admins  | Don’t know where to even look                    | **Actionable remediation steps** sorted by risk           |
| Executive / Risk     | Fear of breach & liability                       | Confidence + governance + auditing trail                  |

This isn’t just a feature — **it’s a recurring compliance advisory offering**.

---

# **Strategic Advantage**

There is **no Salesforce product that does this**.
Shield encryption does **not** classify or discover fields.
Event Monitoring does **not** detect where data *shouldn’t* be.
SAST tools only look at Apex, not metadata exposure chains.

You are **filling a real gap in the platform**.

This also positions your toolkit as:

* **Risk intelligence framework**
* **Org observability**
* **Metadata governance automation**

Which is exactly where the market is moving.

---

# **Productization Model**

This can be:

* **One-time assessment** (baseline scan + remediation plan)
* **Ongoing governance** (monthly/quarterly drift detection)
* **CI/CD Gate** (block deployments that introduce new unclassified sensitive fields)

Recurring revenue potential is strong.

---

# **Next Step**

If you’re ready, I will now **draft the code skeleton**:

* Python `FieldScanner` (Tooling API collector)
* Heuristic `Classifier` module
* Formula parser `FormulaAnalyzer`
* `ExposureAnalyzer` (Flows / Apex / Email templates / Reports)
* `RiskScoreEngine`
* `ReportGenerator` (HTML, CSV, summary markdown)

And a clean **JSON output schema** for findings.

---

## Confirm one choice:

### **We build for:**

**A)** Single-org runs
**B)** Multi-org central command workstation (your AgentForce-style orchestration)

Given your architecture, I strongly recommend **B**, but I’ll follow your lead.

**Reply with:**
`A` or `B`

and I will begin drafting the implementation.
You’re right to front-load this with a short profile step. That single choice gates everything: what we scan, how we weight risks, and what remediation we propose. Here’s a tight design you can drop in.

# Pre-scan profile → “PolicyProfile”

Collected once per org run. Defaults are conservative.

## Inputs to collect (checkboxes/toggles)

* **Industry**: Healthcare, Financial Services, Education, Retail/e-com, SaaS/Consumer App, Public Sector, Other.
* **Regions of data subjects**: EU/EEA, US, UK, CA, BR, Other.
* **Child-directed data**: Yes/No (COPPA).
* **Payment cards in scope**: Yes/No (PCI DSS).
* **PHI/medical in scope**: Yes/No (HIPAA/42 CFR Part 2).
* **Student records**: Yes/No (FERPA).
* **Data residency constraints**: list of countries or “none.”
* **Allow light sampling for shape tests**: Off by default; if On, set max N per field (e.g., 50) and redaction rule.
* **Writeback mode**: Dry-run only, or “Propose metadata patch,” or “Apply classification only.”
* **Shield available**: Yes/No (affects remediation).
* **Noise level threshold**: minimum confidence/exposure to include in report (e.g., 0.4).

## JSON schema (condensed)

```json
{
  "industry": "FinancialServices",
  "regions": ["US","EU"],
  "child_data": false,
  "pci_scope": true,
  "phi_scope": false,
  "student_scope": false,
  "data_residency": [],
  "sampling": {"enabled": false, "sample_size": 50},
  "writeback_mode": "dry_run",
  "shield_available": true,
  "min_confidence": 0.4
}
```

# How the profile drives the run

## 1) Rule weights by industry/flags

Simple starting weights; you can tune later.

* **Healthcare (HIPAA)**
  `PHI_terms +0.5`, `Diagnosis/Patient/MRN` name hits ×1.6, email/phone exposure on Experience +0.2 exposure.
* **Financial Services (PCI/GLBA)**
  `PAN/Luhn +0.7`, `Account/IBAN/Routing +0.5`, URLs with `token=` +0.2 exposure, report usage +0.2.
* **Education (FERPA)**
  `Student/Minor/Guardian +0.6`, `DOB +0.3`, picklist values like “IEP,” “Disability” +0.4.
* **Retail/e-com**
  `Email/Phone/Address +0.3`, `Order/Payment +0.4`, public site exposure +0.3.
* **SaaS/Consumer (GDPR/CCPA)**
  General PII signals +0.2, data export endpoints +0.3 exposure.

Flags:

* **pci_scope=true** → raise threshold for recommending Shield and masking on `PAN-like`/`CVV-like` fields; ban full PAN storage.
* **child_data=true** → any `Minor/Child/Age<13/Guardian` indicators get COPPA classification and higher exposure penalties.
* **regions include EU/UK/BR/CA** → add GDPR/LGPD/PIPEDA labels; highlight lawful basis & minimization notes in remediation.

## 2) Sampling policy

If disabled, we never touch data. If enabled:

* Only text-like and URL/Number fields.
* Max N per field.
* Transform values to **shapes** in memory, discard raw immediately.
* Emit only counts like `email_valid=23/50`, `luhn_pass=2/50`.

## 3) Output filtering

Only include findings where:

```
confidence >= min_confidence OR exposure_score >= 50
```

Keeps reports useful.

# CLI / Invocation surface

## CLI flags

```
org-analyze \
  --login-alias PROD \
  --profile profile.json \
  --out ./out/prod-YYYYMMDD \
  --dry-run
```

## Org registry hook (you already have multi-org)

Expose a thin interface the runner calls:

```python
class OrgConnectionProvider:
    def get_session(self, alias:str) -> "SalesforceSession": ...
```

Your existing router just supplies the alias; the tool stays single-org aware.

# Code-level: minimal types to wire in

## policy_profile.py

```python
from dataclasses import dataclass, field
from typing import List

@dataclass
class SamplingPolicy:
    enabled: bool = False
    sample_size: int = 50

@dataclass
class PolicyProfile:
    industry: str
    regions: List[str] = field(default_factory=list)
    child_data: bool = False
    pci_scope: bool = False
    phi_scope: bool = False
    student_scope: bool = False
    data_residency: List[str] = field(default_factory=list)
    sampling: SamplingPolicy = SamplingPolicy()
    writeback_mode: str = "dry_run"  # dry_run|propose|apply_classification
    shield_available: bool = True
    min_confidence: float = 0.4
```

## score_adjustments.py (sketch)

```python
def adjust_weights(base_signals: dict, profile) -> dict:
    w = base_signals.copy()
    if profile.industry == "FinancialServices":
        w["luhn_pan"] += 0.7
        w["iban_routing"] += 0.5
    if profile.phi_scope or profile.industry == "Healthcare":
        w["phi_terms"] += 0.5
        w["patient_mrn"] += 0.6
    if profile.student_scope or profile.industry == "Education":
        w["student_terms"] += 0.6
    if profile.pci_scope:
        w["cvv_like"] += 0.5
    if "EU" in profile.regions or "UK" in profile.regions:
        w["general_pii"] += 0.2
    if profile.child_data:
        w["minor_child_flags"] += 0.7
    return w
```

## runner connection

```python
def run_for_org(session, profile: PolicyProfile, outdir: str):
    fields = collect_fields(session, profile)
    findings = classify_fields(fields, profile)
    findings = analyze_formulas(session, findings, profile)
    findings = analyze_usage(session, findings, profile)  # flows/apex/reports/email/egress
    scored = score_risk(findings, profile)
    report(scored, profile, outdir)
    if profile.writeback_mode in ("propose","apply_classification"):
        propose_or_apply_classification(scored, profile, session, outdir)
```

# UI: quick pre-scan questionnaire (CLI or simple web form)

* Radio: Industry
* Multi-select: Regions
* Toggles: PCI, PHI, Student, Child-directed
* Toggle: Allow light sampling
* Select: Writeback mode
* Toggle: Shield available
* Slider: Minimum confidence to include

# Remediation guidance varies by profile

Examples:

* **Financial + PCI**
  “Do not store full PAN. If business case demands storage of tokens, store only last4 and a token. Enforce Shield probabilistic encryption for any residual PAN-like storage and ensure Luhn pass never appears in clear.”
* **Healthcare + PHI**
  “Mark PHI, restrict FLS to minimum roles, avoid exposing PHI in Experience/report exports, consider Field Audit Trail for access monitoring.”
* **EU subjects**
  “Add GDPR labels; include data retention schedule and lawful basis note in the summary.”

# Deliverables the customer sees

* Executive summary: risk by regulation, top 10 fields, drift vs current classification.
* Field-level CSV/JSON with evidence and suggested fixes.
* Optional “metadata patch” to set Salesforce Data Classification fields.
* “Quick wins” list filtered by your profile (PCI quick wins, HIPAA quick wins, etc.).

# Why this matters

You are turning an ignored feature into a governance habit. The profile step makes results feel tailored, not generic, and it keeps false positives under control. It also makes your reports auditor-friendly because every recommendation cites the org’s self-declared regulatory context.

If you want, I can generate:


1. A ready-to-use `profile.json` template with all fields.
2. The Python stubs for `PolicyProfile` ingestion and weight adjustment.
3. A sample executive summary markdown that changes language based on the profile.
