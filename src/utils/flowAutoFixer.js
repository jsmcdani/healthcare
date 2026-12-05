// flowAutoFixer.js - Auto-fix common Flow XML issues before validation

function normalizeAssignmentsOrder(xml) {
  return xml.replace(
    /<assignments>([\s\S]*?)<\/assignments>/g,
    (block) => {
      const name = (block.match(/<name>[\s\S]*?<\/name>/) || [''])[0];
      const label = (block.match(/<label>[\s\S]*?<\/label>/) || [''])[0];
      const locX = (block.match(/<locationX>[\s\S]*?<\/locationX>/) || ['<locationX>176</locationX>'])[0];
      const locY = (block.match(/<locationY>[\s\S]*?<\/locationY>/) || ['<locationY>335</locationY>'])[0];
      const items = [...block.matchAll(/<assignmentItems>[\s\S]*?<\/assignmentItems>/g)]
        .map(m => m[0]).join('\n        ');
      return `<assignments>\n        ${name}\n        ${label}\n        ${locX}\n        ${locY}\n        ${items}\n    </assignments>`;
    }
  );
}

export function autoFixFlowXml(xml) {
  const fixes = [];
  let fixedXml = xml;

  // 1. Trim whitespace in all <targetReference> elements
  const targetRefRegex = /<targetReference>\s*(.*?)\s*<\/targetReference>/g;
  fixedXml = fixedXml.replace(targetRefRegex, (match, content) => {
    const trimmed = content.trim();
    if (trimmed !== content) {
      fixes.push(`Trimmed whitespace in targetReference: "${content}" → "${trimmed}"`);
    }
    return `<targetReference>${trimmed}</targetReference>`;
  });

  // 2. Remove {!...} bindings from filterFormula (change to $Record.Field syntax)
  const formulaRegex = /<filterFormula>([\s\S]*?)<\/filterFormula>/g;
  fixedXml = fixedXml.replace(formulaRegex, (match, content) => {
    if (content.includes('{!')) {
      let fixed = content;
      // Remove {! and } wrapping
      fixed = fixed.replace(/\{!\$Record\./g, '$Record.');
      fixed = fixed.replace(/\}/g, '');

      if (fixed !== content) {
        fixes.push(`Removed {!...} binding from filterFormula`);
      }
      return `<filterFormula>${fixed}</filterFormula>`;
    }
    return match;
  });

  // 3. Fix actionType casing
  const actionTypeRegex = /<actionType>(OutboundMessage|EmailAlert)<\/actionType>/g;
  fixedXml = fixedXml.replace(actionTypeRegex, (match, type) => {
    const fixed = type === 'OutboundMessage' ? 'outboundMessage' :
                  type === 'EmailAlert' ? 'emailAlert' : type;
    if (fixed !== type) {
      fixes.push(`Fixed actionType casing: ${type} → ${fixed}`);
    }
    return `<actionType>${fixed}</actionType>`;
  });

  // 4. Fix processType for record-triggered flows
  // If processType=Flow but has triggerType, change to AutoLaunchedFlow
  const hasProcessTypeFlow = fixedXml.includes('<processType>Flow</processType>');
  const hasTriggerType = fixedXml.includes('<triggerType>Record');

  if (hasProcessTypeFlow && hasTriggerType) {
    fixedXml = fixedXml.replace(
      /<processType>Flow<\/processType>/,
      '<processType>AutoLaunchedFlow</processType>'
    );
    fixes.push('Fixed processType: Flow → AutoLaunchedFlow (record-triggered flow)');
  }

  // 5. Remove leading/trailing whitespace from element names
  const nameRegex = /<name>\s*(.*?)\s*<\/name>/g;
  fixedXml = fixedXml.replace(nameRegex, (match, content) => {
    const trimmed = content.trim();
    if (trimmed !== content) {
      fixes.push(`Trimmed whitespace in element name: "${content}" → "${trimmed}"`);
    }
    return `<name>${trimmed}</name>`;
  });

  // 6. Ensure offsetUnit uses proper casing (Hours/Days, not hours/days)
  const offsetUnitRegex = /<offsetUnit>(hours|days|HOURS|DAYS)<\/offsetUnit>/gi;
  fixedXml = fixedXml.replace(offsetUnitRegex, (match, unit) => {
    const normalized = unit.toLowerCase();
    const fixed = normalized === 'hours' ? 'Hours' :
                  normalized === 'days' ? 'Days' : unit;
    if (fixed !== unit) {
      fixes.push(`Fixed offsetUnit casing: ${unit} → ${fixed}`);
    }
    return `<offsetUnit>${fixed}</offsetUnit>`;
  });

  // 7. Normalize assignments element order (coordinates before assignmentItems)
  const beforeNormalize = fixedXml;
  fixedXml = normalizeAssignmentsOrder(fixedXml);
  if (fixedXml !== beforeNormalize) {
    fixes.push('Reordered <assignments> elements: coordinates before assignmentItems');
  }

  return {
    fixedXml,
    fixes,
    wasFixed: fixes.length > 0
  };
}
