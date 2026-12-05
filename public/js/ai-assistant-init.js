/**
 * AI Assistant Panel Initialization
 */

// Initialize agent conversation
let agentConversation;

// Update cache status indicator
function updateCacheStatus(isReady = false, data = null) {
    const alertElement = document.getElementById('cacheStatusAlert');
    if (!alertElement) return;

    if (isReady && data) {
        alertElement.className = 'alert alert-success d-flex align-items-center mb-3';
        alertElement.innerHTML = `
            <i class="bi bi-check-circle-fill me-2"></i>
            <div>
                <strong>Cache Ready!</strong> - Workflow data loaded with ${data.totalRules || 0} rules
                (${data.activeRules || 0} active, ${data.inactiveRules || 0} inactive) across
                ${data.objectCount || Object.keys(data.byObject || {}).length} objects.
                AI Assistant will use cached data for instant analysis.
            </div>
        `;
    }
}

// Initialize AI Assistant on load
function initializeAIAssistant() {
    console.log('🤖 Initializing AI Assistant Panel');
    agentConversation = new AgentConversationManager();
}

// Export for global use
window.agentConversation = agentConversation;
window.updateCacheStatus = updateCacheStatus;
window.initializeAIAssistant = initializeAIAssistant;
