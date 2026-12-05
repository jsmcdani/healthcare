// flowLinter.js - Local Flow XML validation (no Salesforce calls)
import { XMLParser } from 'fast-xml-parser';

export function lintFlowXml(xml, { maxFilterFormulaLen = 1300 } = {}) {
  const parser = new XMLParser({ ignoreAttributes: false, preserveOrder: false });
  const f = parser.parse(xml)?.Flow;
  const errors = [];
  const warns = [];

  if (!f) return { ok: false, errors: ['Root <Flow> not found'], warns };

  // 1) processType vs triggers
  const processType = f.processType;
  const start = f.start;
  if (!start) errors.push('<start> element is required for record-triggered flows');

  const triggerType = start?.triggerType;
  const recordTriggerType = start?.recordTriggerType;
  const hasTrigger = !!triggerType || !!recordTriggerType;

  if (hasTrigger && processType !== 'AutoLaunchedFlow') {
    errors.push('Record-triggered flows must use <processType>AutoLaunchedFlow</processType>.');
  }

  // 2) start object
  if (!start?.object) errors.push('<start><object> is required.');

  // 3) collect element names
  const names = new Set();
  const collectNames = (node, tag) => {
    const arr = Array.isArray(node?.[tag]) ? node[tag] : (node?.[tag] ? [node[tag]] : []);
    arr.forEach(e => { if (e?.name) names.add(e.name); });
    return arr;
  };
  const assignments   = collectNames(f, 'assignments');
  const recordCreates = collectNames(f, 'recordCreates');
  const recordUpdates = collectNames(f, 'recordUpdates');
  const actionCalls   = collectNames(f, 'actionCalls');
  const decisions     = collectNames(f, 'decisions');

  // 4) connectors must target an existing <name>
  const checkConnector = (node, contextLabel) => {
    const target = node?.connector?.targetReference;
    if (target != null) {
      const trimmed = String(target).trim();
      if (!names.has(trimmed)) errors.push(`${contextLabel} connector target "${trimmed}" not found among element <name>s.`);
      if (trimmed !== target) warns.push(`${contextLabel} targetReference has leading/trailing spaces; trim it.`);
    }
  };
  checkConnector(start, '<start>');
  [...assignments, ...recordCreates, ...recordUpdates, ...actionCalls].forEach(e => checkConnector(e, `<${e?.['@_xsi:type'] ?? 'element'} name=${e?.name}>`));

  // decisions: rules[].connector.targetReference
  (Array.isArray(decisions) ? decisions : []).forEach(d => {
    const rules = Array.isArray(d.rules) ? d.rules : (d.rules ? [d.rules] : []);
    rules.forEach(r => {
      if (r?.connector?.targetReference) {
        const t = String(r.connector.targetReference).trim();
        if (!names.has(t)) errors.push(`<decisions:${d.name}> rule "${r.name}" connector target "${t}" not found.`);
      }
    });
  });

  // 5) action type tokens
  const checkActionTypeToken = (arr) => {
    arr.forEach(a => {
      const t = a?.actionType;
      if (t === 'OutboundMessage') errors.push('<actionType> must be "outboundMessage" (lowercase).');
      if (t === 'EmailAlert') errors.push('<actionType> must be "emailAlert" (lowercase).');
    });
  };
  checkActionTypeToken(actionCalls);

  // 6) scheduledPaths rules
  const sp = start?.scheduledPaths;
  const paths = Array.isArray(sp) ? sp : (sp ? [sp] : []);
  paths.forEach(p => {
    const unit = p?.offsetUnit;
    if (unit && !['Hours', 'Days'].includes(unit)) {
      errors.push(`<scheduledPaths name=${p?.name}> offsetUnit must be Hours or Days.`);
    }
    const ts = p?.timeSource;
    if (ts === 'RecordField' && !p?.recordField) {
      errors.push(`<scheduledPaths name=${p?.name}> timeSource=RecordField requires <recordField>.`);
    }
    if (ts === 'RecordTriggerEvent' && p?.recordField) {
      warns.push(`<scheduledPaths name=${p?.name}> timeSource=RecordTriggerEvent should not include <recordField>.`);
    }
  });

  // 7) filterFormula hygiene
  const ff = start?.filterFormula;
  if (typeof ff === 'string') {
    if (ff.includes('{!')) errors.push('<filterFormula> must not use {!...} binding; use $Record.Field syntax.');
    if (ff.length > maxFilterFormulaLen) warns.push(`<filterFormula> length ${ff.length} exceeds ${maxFilterFormulaLen}; risk of server rejection (limit ~1333).`);
  }

  // 8) trigger timing heuristic
  const hasNonUpdateAction = recordCreates.length > 0 || actionCalls.length > 0;
  if (triggerType === 'RecordBeforeSave' && hasNonUpdateAction) {
    errors.push('RecordBeforeSave cannot create tasks or call actions; use RecordAfterSave.');
  }

  return { ok: errors.length === 0, errors, warns };
}
