// Formula Parser - Extract field references from Salesforce formulas
// Handles formulas from formula fields, validation rules, workflow criteria

export class FormulaParser {
  /**
   * Extract field references from a formula expression
   * @param {string} formula - The formula text (e.g., "Account.Name + ' - ' + Account.Rating")
   * @param {string} contextObject - The object this formula is on (e.g., "Opportunity")
   * @returns {Array} - Array of field references {object, field, qualifiedName}
   */
  static extractFieldReferences(formula, contextObject) {
    if (!formula || typeof formula !== 'string') {
      return [];
    }

    const references = [];
    const seen = new Set();

    // Pattern 1: ObjectName.FieldName (explicit object reference)
    // Example: Account.Name, Opportunity.Amount
    const explicitPattern = /\b([A-Z][A-Za-z0-9_]*?)\.([A-Za-z][A-Za-z0-9_]*?)\b/g;
    let match;
    while ((match = explicitPattern.exec(formula)) !== null) {
      const objectName = match[1];
      const fieldName = match[2];
      const qualifiedName = `${objectName}.${fieldName}`;

      // Skip function calls like Math.floor, Text.format
      if (this.isBuiltInFunction(objectName)) {
        continue;
      }

      if (!seen.has(qualifiedName)) {
        references.push({
          object: objectName,
          field: fieldName,
          qualifiedName,
          explicit: true
        });
        seen.add(qualifiedName);
      }
    }

    // Pattern 2: FieldName (implicit - assumes current object)
    // Example: Amount, StageName, CloseDate
    // But skip if it's part of an explicit reference we already found
    const implicitPattern = /\b([A-Z][A-Za-z0-9_]*?(?:__c)?)\b/g;
    const formulaWithoutExplicit = formula.replace(explicitPattern, ''); // Remove explicit refs

    while ((match = implicitPattern.exec(formulaWithoutExplicit)) !== null) {
      const fieldName = match[1];
      const qualifiedName = `${contextObject}.${fieldName}`;

      // Skip if it's a function, keyword, or operator
      if (this.isFormulaKeyword(fieldName) ||
          this.isBuiltInFunction(fieldName) ||
          seen.has(qualifiedName)) {
        continue;
      }

      // Only add if it looks like a field name (starts with uppercase or has __c)
      if (fieldName.match(/^[A-Z]/) || fieldName.endsWith('__c')) {
        references.push({
          object: contextObject,
          field: fieldName,
          qualifiedName,
          explicit: false
        });
        seen.add(qualifiedName);
      }
    }

    // Pattern 3: $ObjectType references (special Salesforce syntax)
    // Example: $ObjectType.Account.Fields.Rating
    const objectTypePattern = /\$ObjectType\.([A-Za-z0-9_]+)\.Fields\.([A-Za-z0-9_]+)/g;
    while ((match = objectTypePattern.exec(formula)) !== null) {
      const objectName = match[1];
      const fieldName = match[2];
      const qualifiedName = `${objectName}.${fieldName}`;

      if (!seen.has(qualifiedName)) {
        references.push({
          object: objectName,
          field: fieldName,
          qualifiedName,
          explicit: true,
          type: 'metadata'
        });
        seen.add(qualifiedName);
      }
    }

    return references;
  }

  /**
   * Check if a name is a Salesforce formula keyword
   */
  static isFormulaKeyword(name) {
    const keywords = new Set([
      'IF', 'AND', 'OR', 'NOT', 'TRUE', 'FALSE', 'NULL', 'BLANK',
      'ISBLANK', 'ISNULL', 'ISNUMBER', 'ISCHANGED', 'ISNEW', 'PRIORVALUE',
      'TEXT', 'VALUE', 'DATE', 'DATETIME', 'TIME', 'TODAY', 'NOW',
      'YEAR', 'MONTH', 'DAY', 'HOUR', 'MINUTE', 'SECOND',
      'MOD', 'ABS', 'CEILING', 'FLOOR', 'MAX', 'MIN', 'ROUND', 'SQRT',
      'CASE', 'CONTAINS', 'BEGINS', 'ENDS', 'FIND', 'LEFT', 'RIGHT', 'MID',
      'LEN', 'SUBSTITUTE', 'TRIM', 'UPPER', 'LOWER', 'INITCAP',
      'CONCAT', 'BR', 'HYPERLINK', 'IMAGE', 'INCLUDE',
      'DISTANCE', 'GEOLOCATION', 'ISPICKVAL', 'INCLUDES',
      'SUM', 'AVG', 'COUNT', 'VLOOKUP'
    ]);
    return keywords.has(name.toUpperCase());
  }

  /**
   * Check if a name is a built-in function/namespace
   */
  static isBuiltInFunction(name) {
    const builtIns = new Set([
      'Math', 'Text', 'Date', 'DateTime', 'Time', 'String'
    ]);
    return builtIns.has(name);
  }

  /**
   * Extract field references from validation rule formula
   * @param {string} errorConditionFormula - The validation rule formula
   * @param {string} objectName - The object the validation rule is on
   * @returns {Array} - Array of field references
   */
  static extractValidationReferences(errorConditionFormula, objectName) {
    return this.extractFieldReferences(errorConditionFormula, objectName);
  }

  /**
   * Extract field references from workflow rule formula
   * @param {string} criteriaFormula - The workflow rule criteria formula
   * @param {string} objectName - The object the workflow rule is on
   * @returns {Array} - Array of field references
   */
  static extractWorkflowReferences(criteriaFormula, objectName) {
    return this.extractFieldReferences(criteriaFormula, objectName);
  }

  /**
   * Extract field references from calculated formula field
   * @param {string} calculatedFormula - The formula field formula
   * @param {string} objectName - The object the formula field is on
   * @returns {Array} - Array of field references
   */
  static extractFormulaFieldReferences(calculatedFormula, objectName) {
    return this.extractFieldReferences(calculatedFormula, objectName);
  }
}
