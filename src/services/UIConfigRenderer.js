/**
 * UIConfigRenderer - Generic renderer for recipe uiConfig to markdown
 *
 * This replaces the hardcoded formatAppResponse function in routes.js
 * by reading the recipe's uiConfig and generating appropriate markdown.
 *
 * Supported section types:
 * - summary, markdown, text
 * - table, data-table, command-list
 * - list, cards, grid
 * - counter, scoreCard, stats-grid
 * - chart, graph
 * - alert, alert-list
 * - analysis-card, execution-timeline
 */

import { Logger } from '../utils/logger.js';

const logger = new Logger('UIConfigRenderer');

/**
 * Resolve variable references in uiConfig
 * Variables like "$fieldName" or "${fieldName}" are replaced with actual data values
 */
function resolveVariable(template, data) {
  if (typeof template !== 'string') return template;

  // Handle ${variable} syntax
  let result = template.replace(/\$\{(\w+(?:\.\w+)*)\}/g, (match, path) => {
    return getNestedValue(data, path) ?? match;
  });

  // Handle $variable syntax (simple variables)
  result = result.replace(/\$(\w+(?:\.\w+)*)/g, (match, path) => {
    const value = getNestedValue(data, path);
    return value !== undefined ? value : match;
  });

  return result;
}

/**
 * Get nested value from object using dot notation
 */
function getNestedValue(obj, path) {
  if (!obj || !path) return undefined;

  const parts = path.split('.');
  let current = obj;

  for (const part of parts) {
    if (current === null || current === undefined) return undefined;
    current = current[part];
  }

  return current;
}

/**
 * Resolve data reference - can be a variable string or the actual data
 */
function resolveData(dataRef, data) {
  if (typeof dataRef === 'string' && dataRef.startsWith('$')) {
    const path = dataRef.slice(1); // Remove $
    return getNestedValue(data, path);
  }
  return dataRef;
}

/**
 * Convert a section to markdown based on its type
 */
function sectionToMarkdown(section, data) {
  const type = section.type?.toLowerCase() || 'unknown';
  const title = section.title ? resolveVariable(section.title, data) : null;
  const sectionData = resolveData(section.data, data);

  let markdown = '';

  if (title) {
    markdown += `**${title}**\n\n`;
  }

  switch (type) {
    case 'summary':
    case 'text':
      markdown += renderSummary(section, data);
      break;

    case 'markdown':
      markdown += renderMarkdown(section, data);
      break;

    case 'table':
    case 'data-table':
      markdown += renderTable(sectionData, section.columns);
      break;

    case 'command-list':
      markdown += renderCommandList(sectionData);
      break;

    case 'list':
      markdown += renderList(sectionData, section.itemTemplate);
      break;

    case 'cards':
    case 'grid':
      markdown += renderCards(sectionData, section.items);
      break;

    case 'counter':
      markdown += renderCounter(section, data);
      break;

    case 'scorecard':
    case 'stats-grid':
      markdown += renderStatsGrid(section, data);
      break;

    case 'chart':
      markdown += renderChart(section, data);
      break;

    case 'graph':
      markdown += renderGraph(section, data);
      break;

    case 'alert':
    case 'alert-list':
      markdown += renderAlerts(sectionData, section.severity);
      break;

    case 'analysis-card':
      markdown += renderAnalysis(sectionData);
      break;

    case 'execution-timeline':
      markdown += renderTimeline(sectionData);
      break;

    case 'header':
      // Headers are handled by title above
      break;

    default:
      // Generic object rendering
      if (sectionData && typeof sectionData === 'object') {
        markdown += renderGenericObject(sectionData);
      }
  }

  return markdown;
}

/**
 * Render summary/text section
 */
function renderSummary(section, data) {
  const content = section.content || section.text;
  if (content) {
    return resolveVariable(content, data) + '\n\n';
  }
  return '';
}

/**
 * Render markdown section
 */
function renderMarkdown(section, data) {
  const content = section.content || '';
  return resolveVariable(content, data) + '\n\n';
}

/**
 * Render table section
 */
function renderTable(items, columns) {
  if (!Array.isArray(items) || items.length === 0) {
    return '_No data available_\n\n';
  }

  // Limit to 10 rows for chat display
  const displayItems = items.slice(0, 10);
  let markdown = '';

  // If columns specified, use them
  if (columns && Array.isArray(columns)) {
    const headers = columns.map(c => typeof c === 'string' ? c : c.label || c.field);
    const fields = columns.map(c => typeof c === 'string' ? c : c.field);

    displayItems.forEach(item => {
      const values = fields.map(f => item[f] ?? '-').join(' | ');
      markdown += `- ${values}\n`;
    });
  } else {
    // Auto-detect columns from first item
    displayItems.forEach(item => {
      const firstKey = Object.keys(item)[0];
      const displayValue = item.name || item.label || item[firstKey] || '-';
      markdown += `- ${displayValue}\n`;
    });
  }

  if (items.length > 10) {
    markdown += `\n_...and ${items.length - 10} more_\n`;
  }

  return markdown + '\n';
}

/**
 * Render command list (for help)
 */
function renderCommandList(commands) {
  if (!Array.isArray(commands) || commands.length === 0) {
    return '';
  }

  let markdown = '';
  commands.forEach(cmd => {
    markdown += `- **${cmd.command}** - ${cmd.description}\n`;
  });

  return markdown + '\n';
}

/**
 * Render list section
 */
function renderList(items, template) {
  if (!Array.isArray(items) || items.length === 0) {
    return '_No items_\n\n';
  }

  let markdown = '';
  items.slice(0, 10).forEach(item => {
    if (typeof item === 'string') {
      markdown += `- ${item}\n`;
    } else if (template) {
      markdown += `- ${resolveVariable(template, item)}\n`;
    } else {
      markdown += `- ${item.name || item.label || item.text || JSON.stringify(item)}\n`;
    }
  });

  if (items.length > 10) {
    markdown += `\n_...and ${items.length - 10} more_\n`;
  }

  return markdown + '\n';
}

/**
 * Render cards/grid section
 */
function renderCards(items, itemDefs) {
  if (!Array.isArray(items) && !Array.isArray(itemDefs)) {
    return '';
  }

  // If itemDefs provided (static items), render those
  if (Array.isArray(itemDefs)) {
    let markdown = '';
    itemDefs.forEach(item => {
      const label = item.label || '';
      const value = item.value || '';
      markdown += `- **${label}:** ${value}\n`;
    });
    return markdown + '\n';
  }

  // Dynamic items
  if (Array.isArray(items)) {
    return renderList(items);
  }

  return '';
}

/**
 * Render counter section
 */
function renderCounter(section, data) {
  const value = resolveVariable(section.value, data);
  const label = section.label || '';
  return `- **${label}:** ${value}\n\n`;
}

/**
 * Render stats grid / scoreCard
 */
function renderStatsGrid(section, data) {
  const items = section.items || [];
  if (!Array.isArray(items) || items.length === 0) {
    return '';
  }

  let markdown = '';
  items.forEach(item => {
    const label = item.label || '';
    let value = item.value;

    // Resolve variable references
    if (typeof value === 'string' && value.startsWith('$')) {
      value = resolveVariable(value, data);
    }

    markdown += `- **${label}:** ${value ?? 0}\n`;
  });

  return markdown + '\n';
}

/**
 * Render chart section (text representation)
 */
function renderChart(section, data) {
  const chartData = resolveData(section.data, data);
  if (!chartData) return '';

  if (Array.isArray(chartData)) {
    let markdown = '';
    chartData.slice(0, 5).forEach(item => {
      const label = item.name || item.label || item.category || 'Item';
      const value = item.value || item.count || 0;
      markdown += `- ${label}: ${value}\n`;
    });
    return markdown + '\n';
  }

  return '';
}

/**
 * Render graph section (simplified)
 */
function renderGraph(section, data) {
  const graphData = resolveData(section.data, data);
  if (!graphData) return '_Graph visualization available in UI_\n\n';

  let markdown = '_Graph visualization available in UI_\n';

  // Add node/edge counts if available
  if (graphData.nodes) {
    markdown += `Nodes: ${Array.isArray(graphData.nodes) ? graphData.nodes.length : 0}\n`;
  }
  if (graphData.edges) {
    markdown += `Edges: ${Array.isArray(graphData.edges) ? graphData.edges.length : 0}\n`;
  }

  return markdown + '\n';
}

/**
 * Render alerts
 */
function renderAlerts(alerts, severity) {
  if (!Array.isArray(alerts) || alerts.length === 0) {
    return severity === 'warning' ? '_No issues found_\n\n' : '';
  }

  let markdown = '';
  alerts.slice(0, 5).forEach(alert => {
    const icon = severity === 'critical' ? '!' : severity === 'warning' ? '?' : '-';
    const text = typeof alert === 'string' ? alert : alert.message || alert.text || alert.finding || JSON.stringify(alert);
    markdown += `${icon} ${text}\n`;
  });

  if (alerts.length > 5) {
    markdown += `\n_...and ${alerts.length - 5} more_\n`;
  }

  return markdown + '\n';
}

/**
 * Render analysis card (LLM output)
 */
function renderAnalysis(analysis) {
  if (!analysis) return '';

  let markdown = '';

  // Common LLM output fields
  if (analysis.summary) {
    markdown += `${analysis.summary}\n\n`;
  }
  if (analysis.analysis) {
    markdown += `${analysis.analysis}\n\n`;
  }
  if (analysis.recommendations && Array.isArray(analysis.recommendations)) {
    markdown += '**Recommendations:**\n';
    analysis.recommendations.slice(0, 5).forEach(rec => {
      markdown += `- ${typeof rec === 'string' ? rec : rec.text || rec.recommendation}\n`;
    });
    markdown += '\n';
  }
  if (analysis.risks && Array.isArray(analysis.risks)) {
    markdown += '**Risks:**\n';
    analysis.risks.slice(0, 5).forEach(risk => {
      markdown += `- ${typeof risk === 'string' ? risk : risk.text || risk.description}\n`;
    });
    markdown += '\n';
  }

  return markdown;
}

/**
 * Render timeline (execution order)
 */
function renderTimeline(steps) {
  if (!Array.isArray(steps) || steps.length === 0) {
    return '_No timeline data_\n\n';
  }

  let markdown = '';
  steps.forEach((step, i) => {
    const name = step.name || step.label || `Step ${i + 1}`;
    const phase = step.phase || step.type || '';
    markdown += `${i + 1}. ${name}${phase ? ` (${phase})` : ''}\n`;
  });

  return markdown + '\n';
}

/**
 * Render generic object
 */
function renderGenericObject(obj) {
  if (!obj || typeof obj !== 'object') return '';

  let markdown = '';
  Object.entries(obj).forEach(([key, value]) => {
    if (typeof value !== 'object' && typeof value !== 'function') {
      const label = key.replace(/([A-Z])/g, ' $1').trim();
      markdown += `- **${label}:** ${value}\n`;
    }
  });

  return markdown + '\n';
}

/**
 * Main render function - converts uiConfig + data to markdown
 */
export function toMarkdown(uiConfig, data) {
  if (!uiConfig) {
    // Fallback: render data directly
    if (data && typeof data === 'object') {
      return renderGenericObject(data);
    }
    return 'Query processed successfully.';
  }

  let markdown = '';

  // Add title if present
  if (uiConfig.title) {
    const title = resolveVariable(uiConfig.title, data);
    markdown += `**${title}**\n\n`;
  }

  // Process sections
  const sections = uiConfig.sections || [];
  for (const section of sections) {
    try {
      markdown += sectionToMarkdown(section, data);
    } catch (error) {
      logger.warn(`Failed to render section ${section.type}:`, error.message);
    }
  }

  // If no sections rendered anything, try generic data rendering
  if (!markdown.trim() && data) {
    // Check for common LLM response fields
    if (data.summary) markdown += `**Summary**\n\n${data.summary}\n\n`;
    if (data.analysis) markdown += `${data.analysis}\n\n`;
    if (data.actionPlan) markdown += `**Action Plan**\n\n${data.actionPlan}\n\n`;
    if (data.recommendations) markdown += `**Recommendations**\n\n${data.recommendations}\n\n`;
    if (data.quickWins) markdown += `**Quick Wins**\n\n${data.quickWins}\n\n`;

    // Still nothing? Generic render
    if (!markdown.trim()) {
      markdown = renderGenericObject(data);
    }
  }

  return markdown.trim() || 'Query processed successfully.';
}

/**
 * Render for fallback/error cases
 */
export function renderFallback(message, suggestions) {
  let markdown = message || "I'm not sure how to help with that.";

  if (suggestions && Array.isArray(suggestions) && suggestions.length > 0) {
    markdown += '\n\n**Try:**\n';
    suggestions.forEach(s => {
      markdown += `- ${s}\n`;
    });
  }

  return markdown;
}

// Export as object for easier importing
export const UIConfigRenderer = {
  toMarkdown,
  renderFallback,
  resolveVariable,
  resolveData
};

export default UIConfigRenderer;
