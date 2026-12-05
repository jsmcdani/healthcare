/**
 * Permission Analytics AI Assistant
 * Natural Language interface for HAVEN permission cache queries
 */

let currentOrgId = null;
let conversationHistory = [];

/**
 * Execute permission NL query against HAVEN cache
 */
async function executePermissionQuery() {
    const queryInput = document.getElementById('permissionQuery');
    const query = queryInput.value.trim();

    if (!query) {
        alert('Please enter a query');
        return;
    }

    const orgSelector = document.getElementById('orgSelector');
    const orgId = orgSelector ? orgSelector.value : currentOrgId;

    if (!orgId) {
        alert('Please select an organization first');
        return;
    }

    const startTime = performance.now();

    // Add user message to conversation
    addMessageToConversation('user', query);
    queryInput.value = '';

    try {
        const response = await fetch('/api/ai/nl/command', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'X-Org-Id': orgId
            },
            body: JSON.stringify({
                command: query,
                context: {
                    currentTab: 'permission-security-audit',
                    orgId: orgId,
                    conversationHistory: conversationHistory.slice(-5) // Last 5 messages for context
                }
            })
        });

        const result = await response.json();
        const duration = Math.round(performance.now() - startTime);

        if (result.success) {
            const data = result.data || result;
            addMessageToConversation('assistant', data.response || data.message, {
                dataSource: data.dataSource,
                duration: duration,
                suggestions: data.suggestions
            });
        } else {
            addMessageToConversation('error', result.error || 'Query failed');
        }

    } catch (error) {
        console.error('Permission query error:', error);
        addMessageToConversation('error', `Connection error: ${error.message}`);
    }
}

/**
 * Add message to conversation display
 */
function addMessageToConversation(role, content, metadata = {}) {
    const conversationContainer = document.getElementById('permissionConversation');
    if (!conversationContainer) return;

    const messageDiv = document.createElement('div');
    messageDiv.className = `message ${role}-message`;

    if (role === 'user') {
        messageDiv.innerHTML = `
            <div class="message-header">
                <strong>You</strong>
            </div>
            <div class="message-content">${escapeHtml(content)}</div>
        `;
        conversationHistory.push({ role: 'user', content });
    } else if (role === 'assistant') {
        const badges = [];
        if (metadata.dataSource === 'cache') {
            badges.push('<span class="badge badge-success">Cache</span>');
        }
        if (metadata.duration) {
            badges.push(`<span class="badge badge-info">${metadata.duration}ms</span>`);
        }

        messageDiv.innerHTML = `
            <div class="message-header">
                <strong>AI Assistant</strong>
                ${badges.join(' ')}
            </div>
            <div class="message-content">${renderMarkdown(content)}</div>
            ${metadata.suggestions ? renderSuggestions(metadata.suggestions) : ''}
        `;
        conversationHistory.push({ role: 'assistant', content });
    } else if (role === 'error') {
        messageDiv.innerHTML = `
            <div class="message-header">
                <strong>Error</strong>
            </div>
            <div class="message-content error-content">${escapeHtml(content)}</div>
        `;
    }

    conversationContainer.appendChild(messageDiv);
    conversationContainer.scrollTop = conversationContainer.scrollHeight;
}

/**
 * Render suggestion chips
 */
function renderSuggestions(suggestions) {
    if (!suggestions || suggestions.length === 0) return '';

    const chips = suggestions.map(s =>
        `<button class="suggestion-chip" onclick="executeSuggestion('${escapeHtml(s)}')">${escapeHtml(s)}</button>`
    ).join('');

    return `<div class="suggestions">${chips}</div>`;
}

/**
 * Execute a suggested command
 */
function executeSuggestion(suggestion) {
    const queryInput = document.getElementById('permissionQuery');
    if (queryInput) {
        queryInput.value = suggestion;
        executePermissionQuery();
    }
}

/**
 * Execute quick command
 */
function executeQuickCommand(command) {
    const queryInput = document.getElementById('permissionQuery');
    if (queryInput) {
        queryInput.value = command;
        executePermissionQuery();
    }
}

/**
 * Clear conversation
 */
function clearPermissionConversation() {
    const conversationContainer = document.getElementById('permissionConversation');
    if (conversationContainer) {
        conversationContainer.innerHTML = '';
    }
    conversationHistory = [];
}

/**
 * Simple markdown renderer
 */
function renderMarkdown(text) {
    return text
        .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
        .replace(/\*(.*?)\*/g, '<em>$1</em>')
        .replace(/`(.*?)`/g, '<code>$1</code>')
        .replace(/\n/g, '<br>')
        .replace(/^- (.*?)$/gm, '<li>$1</li>')
        .replace(/(<li>.*<\/li>)/s, '<ul>$1</ul>');
}

/**
 * Escape HTML
 */
function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

/**
 * Initialize permission analytics on page load
 */
document.addEventListener('DOMContentLoaded', () => {
    // Set up Enter key handler
    const queryInput = document.getElementById('permissionQuery');
    if (queryInput) {
        queryInput.addEventListener('keypress', (e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                executePermissionQuery();
            }
        });
    }

    // Store org ID if available
    const orgSelector = document.getElementById('orgSelector');
    if (orgSelector) {
        currentOrgId = orgSelector.value;
        orgSelector.addEventListener('change', (e) => {
            currentOrgId = e.target.value;
            clearPermissionConversation();
        });
    }

    console.log('Permission Analytics AI Assistant initialized');
});
