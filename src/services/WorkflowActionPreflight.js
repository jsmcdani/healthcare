// src/services/WorkflowActionPreflight.js
// Purpose: Resolve and enrich Workflow action references (Alert, OutboundMessage, Task assignees/queues)
// so your emitter can deterministically choose emailAlert/outboundMessage vs fallbacks.

import { Logger } from '../utils/logger.js';

export class WorkflowActionPreflight {
  constructor(salesforceService, orgId) {
    this.sf = salesforceService;
    this.orgId = orgId;
    this.logger = new Logger('WorkflowActionPreflight');
  }

  /** Entry: resolve all actions in-place; returns enriched shallow copy */
  async resolveAll(actions, opts = {}) {
    const out = [];
    for (const a of actions) {
      if (a.type === 'Alert') {
        out.push(await this.resolveAlert(a, opts));
      } else if (a.type === 'OutboundMessage') {
        out.push(await this.resolveOutbound(a, opts));
      } else if (a.type === 'Task') {
        out.push(await this.resolveTask(a));
      } else {
        out.push(a);
      }
    }
    return out;
  }

  /** Use before emission: tells emitter whether to reference native action or fallback */
  static emitterDecision(a) {
    if (a.type === 'Alert') {
      return a.resolved?.exists
        ? { kind: 'emailAlert', actionName: a.resolved.developerName }
        : { kind: 'fallbackSendEmail' };
    }
    if (a.type === 'OutboundMessage') {
      return a.resolved?.exists
        ? { kind: 'outboundMessage', actionName: a.resolved.developerName }
        : { kind: 'fallbackHttpCallout' };
    }
    if (a.type === 'Task') {
      // always create Task; use resolved.ownerId strategy to set OwnerId
      return { kind: 'taskCreate', ownerStrategy: a.resolved?.ownerIdStrategy };
    }
    return { kind: 'unknown' };
  }

  // -------------------------
  // Resolvers
  // -------------------------

  async resolveAlert(a, opts = {}) {
    const name = a.name?.trim();
    if (!name) {
      return {
        ...a,
        resolved: {
          exists: false,
          suggestions: []
        }
      };
    }

    const esc = (s) => s.replace(/'/g, "\\'");
    const whereEntity = opts.objectDurableId ? ` AND EntityDefinitionId='${esc(opts.objectDurableId)}'` : '';

    this.logger.info(`Resolving WorkflowAlert: ${name}`);

    try {
      // Exact by DeveloperName
      const exact1 = await this.sf.toolingQuery(
        `SELECT Id, DeveloperName, EntityDefinitionId, TemplateId, SenderType
         FROM WorkflowAlert
         WHERE DeveloperName='${esc(name)}'${whereEntity} LIMIT 5`,
        { orgId: this.orgId }
      );

      let rec = exact1.records?.[0];

      if (rec) {
        this.logger.info(`✅ WorkflowAlert found: ${rec.DeveloperName}`);
        return {
          ...a,
          resolved: {
            exists: true,
            developerName: rec.DeveloperName,
            entityDefinitionId: rec.EntityDefinitionId,
            templateId: rec.TemplateId
          }
        };
      }

      // Fuzzy to surface probable typos
      const likePrefix = name.slice(0, Math.max(6, Math.min(12, name.length)));
      const fuzzy = await this.sf.toolingQuery(
        `SELECT DeveloperName
         FROM WorkflowAlert
         WHERE DeveloperName LIKE '${esc(likePrefix)}%'
         LIMIT 10`,
        { orgId: this.orgId }
      );

      const suggestions = (fuzzy.records || []).map(r => r.DeveloperName);
      this.logger.warn(`❌ WorkflowAlert not found: ${name}. Suggestions: ${suggestions.join(', ') || 'none'}`);

      return {
        ...a,
        resolved: {
          exists: false,
          suggestions
        }
      };

    } catch (error) {
      this.logger.error(`Error resolving WorkflowAlert ${name}:`, error);
      return {
        ...a,
        resolved: {
          exists: false,
          suggestions: [],
          error: error.message
        }
      };
    }
  }

  async resolveOutbound(a, opts = {}) {
    const name = a.name?.trim();
    if (!name) {
      return {
        ...a,
        resolved: {
          exists: false,
          suggestions: []
        }
      };
    }

    const esc = (s) => s.replace(/'/g, "\\'");
    const whereEntity = opts.objectDurableId ? ` AND EntityDefinitionId='${esc(opts.objectDurableId)}'` : '';

    this.logger.info(`Resolving WorkflowOutboundMessage: ${name}`);

    try {
      const exact1 = await this.sf.toolingQuery(
        `SELECT Id, Name, EntityDefinitionId
         FROM WorkflowOutboundMessage
         WHERE Name='${esc(name)}'${whereEntity} LIMIT 5`,
        { orgId: this.orgId }
      );

      let rec = exact1.records?.[0];

      if (rec) {
        this.logger.info(`✅ WorkflowOutboundMessage found: ${rec.Name}`);
        return {
          ...a,
          resolved: {
            exists: true,
            developerName: rec.Name,
            entityDefinitionId: rec.EntityDefinitionId
          }
        };
      }

      const likePrefix = name.slice(0, Math.max(6, Math.min(12, name.length)));
      const fuzzy = await this.sf.toolingQuery(
        `SELECT Name
         FROM WorkflowOutboundMessage
         WHERE Name LIKE '${esc(likePrefix)}%'
         LIMIT 10`,
        { orgId: this.orgId }
      );

      const suggestions = (fuzzy.records || []).map(r => r.Name);
      this.logger.warn(`❌ WorkflowOutboundMessage not found: ${name}. Suggestions: ${suggestions.join(', ') || 'none'}`);

      return {
        ...a,
        resolved: {
          exists: false,
          suggestions
        }
      };

    } catch (error) {
      this.logger.error(`Error resolving WorkflowOutboundMessage ${name}:`, error);
      return {
        ...a,
        resolved: {
          exists: false,
          suggestions: [],
          error: error.message
        }
      };
    }
  }

  async resolveTask(a) {
    const warnings = [];
    let ownerIdStrategy = 'owner';
    let ownerId = undefined;
    let ownerIdSource = 'Record';

    switch (a.assignedToType) {
      case 'creator':
        ownerIdStrategy = 'creator';
        ownerIdSource = 'Record';
        break;

      case 'user':
        if (a.assignedTo) {
          ownerIdStrategy = 'user';
          ownerIdSource = 'User';
          try {
            ownerId = await this.resolveUserId(a.assignedTo);
            if (!ownerId) {
              warnings.push(`User not resolved from "${a.assignedTo}". Will default to $Record.OwnerId at emit time.`);
            }
          } catch (error) {
            warnings.push(`Error resolving user "${a.assignedTo}": ${error.message}`);
          }
        } else {
          warnings.push('assignedToType=user but no assignedTo provided; defaulting to owner.');
        }
        break;

      case 'queue':
        if (a.assignedTo) {
          ownerIdStrategy = 'queue';
          ownerIdSource = 'Group';
          try {
            ownerId = await this.resolveQueueId(a.assignedTo);
            if (!ownerId) {
              warnings.push(`Queue not resolved from "${a.assignedTo}". Will default to $Record.OwnerId at emit time.`);
            }
          } catch (error) {
            warnings.push(`Error resolving queue "${a.assignedTo}": ${error.message}`);
          }
        } else {
          warnings.push('assignedToType=queue but no assignedTo provided; defaulting to owner.');
        }
        break;

      case 'owner':
      default:
        ownerIdStrategy = 'owner';
        ownerIdSource = 'Record';
    }

    return {
      ...a,
      resolved: { ownerIdStrategy, ownerId, ownerIdSource, warnings }
    };
  }

  // -------------------------
  // Helpers
  // -------------------------

  async resolveUserId(hint) {
    const esc = (s) => s.replace(/'/g, "\\'");
    // try by Id, Username, Email
    const q = `
      SELECT Id FROM User
      WHERE Id='${esc(hint)}' OR Username='${esc(hint)}' OR Email='${esc(hint)}'
      LIMIT 1`;
    const r = await this.sf.query(q, { orgId: this.orgId });
    return r.records?.[0]?.Id;
  }

  async resolveQueueId(hint) {
    const esc = (s) => s.replace(/'/g, "\\'");
    const q = `
      SELECT Id FROM Group
      WHERE Type='Queue' AND (DeveloperName='${esc(hint)}' OR Name='${esc(hint)}')
      LIMIT 1`;
    const r = await this.sf.query(q, { orgId: this.orgId });
    return r.records?.[0]?.Id;
  }
}
