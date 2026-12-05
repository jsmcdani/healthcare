// src/ui/MetadataIngestionConfigUI.js - Configuration Management Interface
import { Logger } from '../utils/logger.js';
import { AppError } from '../utils/errors.js';

export class MetadataIngestionConfigUI {
  constructor(config = {}) {
    this.logger = new Logger('MetadataIngestionConfigUI');
    this.config = config;
    
    // UI Framework (React/Vue/Vanilla JS)
    this.framework = config.framework || 'react';
    this.apiEndpoint = config.apiEndpoint || '/api/metadata-ingestion';
    
    // UI State Management
    this.state = {
      customerProfiles: new Map(),
      organizationData: new Map(),
      ingestionConfig: null,
      activeSchedules: new Map(),
      systemStatus: null,
      uiMode: 'overview' // overview, configure, monitor, analytics
    };
    
    // UI Components
    this.components = {
      dashboard: null,
      customerProfileManager: null,
      scheduleConfigManager: null,
      orgManagement: null,
      performanceMonitor: null,
      alertsManager: null
    };
    
    // Real-time updates
    this.websocket = null;
    this.updateInterval = null;
    
    // User permissions
    this.userPermissions = config.userPermissions || {
      canEditSchedules: true,
      canViewAllCustomers: true,
      canModifyApiLimits: false,
      canManageOrgs: true
    };
  }

  /**
   * Initialize the configuration UI
   */
  async initialize() {
    try {
      this.logger.info('Initializing Metadata Ingestion Configuration UI');

      // Load initial data
      await this.loadInitialData();

      // Setup UI framework
      await this.setupUIFramework();

      // Initialize components
      await this.initializeComponents();

      // Setup real-time updates
      await this.setupRealTimeUpdates();

      // Setup event handlers
      this.setupEventHandlers();

      this.logger.info('Configuration UI initialized successfully');

      return {
        success: true,
        framework: this.framework,
        components: Object.keys(this.components),
        permissions: this.userPermissions
      };

    } catch (error) {
      this.logger.error('Failed to initialize configuration UI:', error);
      throw new AppError(
        `Failed to initialize configuration UI: ${error.message}`,
        500,
        'CONFIG_UI_INIT_FAILED'
      );
    }
  }

  /**
   * Render main dashboard interface
   */
  renderDashboard() {
    return {
      type: 'Dashboard',
      props: {
        title: 'Multi-Org Metadata Ingestion Control Center',
        layout: 'grid',
        sections: [
          this.renderSystemOverview(),
          this.renderCustomerProfiles(),
          this.renderActiveIngestion(),
          this.renderPerformanceMetrics(),
          this.renderRecentAlerts(),
          this.renderQuickActions()
        ]
      }
    };
  }

  /**
   * System Overview Section
   */
  renderSystemOverview() {
    const status = this.state.systemStatus || {};
    
    return {
      type: 'Card',
      props: {
        title: 'System Overview',
        className: 'system-overview',
        content: {
          type: 'MetricsGrid',
          props: {
            metrics: [
              {
                label: 'Total Customers',
                value: status.totalCustomers || 0,
                trend: status.customerTrend || 'stable',
                icon: 'users'
              },
              {
                label: 'Total Organizations',
                value: status.totalOrgs || 0,
                trend: status.orgTrend || 'stable',
                icon: 'building'
              },
              {
                label: 'Active Ingestion Jobs',
                value: status.activeJobs || 0,
                trend: status.jobTrend || 'stable',
                icon: 'refresh',
                color: status.activeJobs > 0 ? 'blue' : 'gray'
              },
              {
                label: 'API Efficiency Score',
                value: `${Math.round((status.apiEfficiency || 0.85) * 100)}%`,
                trend: status.efficiencyTrend || 'stable',
                icon: 'zap',
                color: status.apiEfficiency > 0.8 ? 'green' : 'yellow'
              },
              {
                label: 'System Health',
                value: status.systemHealth || 'Healthy',
                icon: 'heart',
                color: this.getHealthColor(status.systemHealth)
              },
              {
                label: 'Last Detection Run',
                value: this.formatTimeAgo(status.lastDetectionRun),
                icon: 'search',
                color: 'gray'
              }
            ]
          }
        }
      }
    };
  }

  /**
   * Customer Profiles Management Section
   */
  renderCustomerProfiles() {
    const profiles = Array.from(this.state.customerProfiles.values());
    
    return {
      type: 'Card',
      props: {
        title: 'Customer Profiles',
        className: 'customer-profiles',
        actions: [
          {
            label: 'Refresh Detection',
            icon: 'refresh',
            onClick: () => this.triggerCustomerDetection(),
            variant: 'primary'
          },
          {
            label: 'Add Customer',
            icon: 'plus',
            onClick: () => this.openAddCustomerModal(),
            variant: 'secondary'
          }
        ],
        content: {
          type: 'CustomerProfileTable',
          props: {
            profiles: profiles.map(profile => ({
              id: profile.customerId,
              name: profile.name || profile.customerId,
              tier: profile.tier,
              orgCount: profile.orgCount,
              partitionStrategy: profile.partitionStrategy,
              apiEfficiency: profile.apiEfficiency || 'N/A',
              lastIngestion: this.formatTimeAgo(profile.lastIngestion),
              status: profile.ingestionEnabled ? 'Active' : 'Paused',
              actions: [
                {
                  label: 'Configure',
                  icon: 'settings',
                  onClick: () => this.openCustomerConfig(profile.customerId)
                },
                {
                  label: 'View Details',
                  icon: 'eye',
                  onClick: () => this.viewCustomerDetails(profile.customerId)
                },
                {
                  label: profile.ingestionEnabled ? 'Pause' : 'Resume',
                  icon: profile.ingestionEnabled ? 'pause' : 'play',
                  onClick: () => this.toggleCustomerIngestion(profile.customerId)
                }
              ]
            })),
            columns: [
              { key: 'name', label: 'Customer Name', sortable: true },
              { key: 'tier', label: 'Tier', sortable: true, render: this.renderTierBadge },
              { key: 'orgCount', label: 'Orgs', sortable: true },
              { key: 'partitionStrategy', label: 'Strategy', sortable: true },
              { key: 'apiEfficiency', label: 'API Efficiency', sortable: true },
              { key: 'lastIngestion', label: 'Last Ingestion', sortable: true },
              { key: 'status', label: 'Status', render: this.renderStatusBadge },
              { key: 'actions', label: 'Actions', render: this.renderActions }
            ],
            pagination: true,
            filtering: true,
            groupBy: 'tier'
          }
        }
      }
    };
  }

  /**
   * Active Ingestion Jobs Section
   */
  renderActiveIngestion() {
    const activeJobs = this.state.activeSchedules ? Array.from(this.state.activeSchedules.values()) : [];
    
    return {
      type: 'Card',
      props: {
        title: 'Active Ingestion & Schedules',
        className: 'active-ingestion',
        actions: [
          {
            label: 'Trigger Manual Ingestion',
            icon: 'play',
            onClick: () => this.openManualIngestionModal(),
            variant: 'primary'
          },
          {
            label: 'View All Jobs',
            icon: 'list',
            onClick: () => this.navigateToJobHistory(),
            variant: 'secondary'
          }
        ],
        content: {
          type: 'TabContainer',
          props: {
            tabs: [
              {
                id: 'active-jobs',
                label: 'Active Jobs',
                content: this.renderActiveJobsList(activeJobs.filter(j => j.status === 'running'))
              },
              {
                id: 'scheduled-jobs',
                label: 'Scheduled Jobs',
                content: this.renderScheduledJobsList(activeJobs.filter(j => j.status === 'scheduled'))
              },
              {
                id: 'global-schedules',
                label: 'Global Schedules',
                content: this.renderGlobalScheduleConfig()
              }
            ]
          }
        }
      }
    };
  }

  /**
   * Performance Metrics Section
   */
  renderPerformanceMetrics() {
    return {
      type: 'Card',
      props: {
        title: 'Performance Analytics',
        className: 'performance-metrics',
        content: {
          type: 'TabContainer',
          props: {
            tabs: [
              {
                id: 'api-usage',
                label: 'API Usage',
                content: this.renderAPIUsageCharts()
              },
              {
                id: 'ingestion-speed',
                label: 'Ingestion Speed',
                content: this.renderIngestionSpeedCharts()
              },
              {
                id: 'error-rates',
                label: 'Error Rates',
                content: this.renderErrorRateCharts()
              },
              {
                id: 'efficiency-trends',
                label: 'Efficiency Trends',
                content: this.renderEfficiencyTrends()
              }
            ]
          }
        }
      }
    };
  }

  /**
   * Customer Configuration Modal
   */
  renderCustomerConfigModal(customerId) {
    const customer = this.state.customerProfiles.get(customerId);
    if (!customer) return null;

    return {
      type: 'Modal',
      props: {
        title: `Configure ${customer.name || customer.customerId}`,
        size: 'large',
        className: 'customer-config-modal',
        content: {
          type: 'Form',
          props: {
            initialValues: {
              tier: customer.tier,
              apiBudget: customer.apiBudget || {},
              schedulingStrategy: customer.schedulingStrategy || {},
              partitionStrategy: customer.partitionStrategy,
              ingestionEnabled: customer.ingestionEnabled !== false,
              customSettings: customer.customSettings || {}
            },
            sections: [
              {
                title: 'Customer Profile',
                fields: [
                  {
                    name: 'tier',
                    type: 'select',
                    label: 'Customer Tier',
                    options: [
                      { value: 'small_customer', label: 'Small Customer' },
                      { value: 'medium_customer', label: 'Medium Customer' },
                      { value: 'enterprise_customer', label: 'Enterprise Customer' },
                      { value: 'enterprise_large', label: 'Large Enterprise' }
                    ],
                    helpText: 'Override auto-detected customer tier',
                    disabled: !this.userPermissions.canEditTiers
                  },
                  {
                    name: 'partitionStrategy',
                    type: 'select',
                    label: 'Partition Strategy',
                    options: [
                      { value: 'functional', label: 'Functional (Prod/Staging/Dev)' },
                      { value: 'geographic', label: 'Geographic (Regions)' },
                      { value: 'business_unit', label: 'Business Unit' },
                      { value: 'size_based', label: 'Size Based' }
                    ],
                    helpText: 'How to group organizations for ingestion'
                  }
                ]
              },
              {
                title: 'API Budget Configuration',
                fields: [
                  {
                    name: 'apieBudget.budgetPercentage',
                    type: 'slider',
                    label: 'API Budget Percentage',
                    min: 0.05,
                    max: 0.5,
                    step: 0.05,
                    formatValue: (value) => `${Math.round(value * 100)}%`,
                    helpText: 'Percentage of daily API limit to use for ingestion',
                    disabled: !this.userPermissions.canModifyApiLimits
                  },
                  {
                    name: 'apieBudget.maxConcurrentOrgs',
                    type: 'number',
                    label: 'Max Concurrent Orgs',
                    min: 1,
                    max: 20,
                    helpText: 'Maximum organizations to process simultaneously'
                  },
                  {
                    name: 'apieBudget.throttlingEnabled',
                    type: 'switch',
                    label: 'Enable Adaptive Throttling',
                    helpText: 'Automatically adjust ingestion speed based on API usage'
                  }
                ]
              },
              {
                title: 'Scheduling Configuration',
                fields: [
                  {
                    name: 'schedulingStrategy.incrementalFrequency',
                    type: 'select',
                    label: 'Incremental Sync Frequency',
                    options: [
                      { value: '30m', label: 'Every 30 minutes' },
                      { value: '1h', label: 'Every hour' },
                      { value: '2h', label: 'Every 2 hours' },
                      { value: '4h', label: 'Every 4 hours' },
                      { value: '6h', label: 'Every 6 hours' },
                      { value: '12h', label: 'Every 12 hours' },
                      { value: '24h', label: 'Daily' }
                    ]
                  },
                  {
                    name: 'schedulingStrategy.fullSyncFrequency',
                    type: 'select',
                    label: 'Full Sync Frequency',
                    options: [
                      { value: '12h', label: 'Every 12 hours' },
                      { value: 'daily', label: 'Daily' },
                      { value: 'weekly', label: 'Weekly' },
                      { value: 'monthly', label: 'Monthly' }
                    ]
                  },
                  {
                    name: 'schedulingStrategy.timeZoneAware',
                    type: 'switch',
                    label: 'Time Zone Aware Scheduling',
                    helpText: 'Distribute ingestion across time zones for better performance'
                  }
                ]
              },
              {
                title: 'Advanced Settings',
                collapsible: true,
                fields: [
                  {
                    name: 'customSettings.metadataTypes',
                    type: 'multiselect',
                    label: 'Metadata Types to Ingest',
                    options: [
                      { value: 'CustomObject', label: 'Custom Objects' },
                      { value: 'CustomField', label: 'Custom Fields' },
                      { value: 'ValidationRule', label: 'Validation Rules' },
                      { value: 'WorkflowRule', label: 'Workflow Rules' },
                      { value: 'Flow', label: 'Flows' },
                      { value: 'ApexClass', label: 'Apex Classes' },
                      { value: 'ApexTrigger', label: 'Apex Triggers' },
                      { value: 'PermissionSet', label: 'Permission Sets' },
                      { value: 'Profile', label: 'Profiles' },
                      { value: 'Report', label: 'Reports' },
                      { value: 'Dashboard', label: 'Dashboards' }
                    ],
                    defaultValue: ['CustomObject', 'CustomField', 'Flow', 'ApexClass']
                  },
                  {
                    name: 'customSettings.retryAttempts',
                    type: 'number',
                    label: 'Retry Attempts',
                    min: 1,
                    max: 10,
                    defaultValue: 3
                  },
                  {
                    name: 'customSettings.notificationsEnabled',
                    type: 'switch',
                    label: 'Enable Notifications',
                    helpText: 'Receive notifications for ingestion events'
                  }
                ]
              }
            ],
            actions: [
              {
                label: 'Save Configuration',
                type: 'submit',
                variant: 'primary',
                onClick: (values) => this.saveCustomerConfiguration(customerId, values)
              },
              {
                label: 'Reset to Auto-Detected',
                variant: 'secondary',
                onClick: () => this.resetCustomerConfiguration(customerId)
              },
              {
                label: 'Cancel',
                variant: 'ghost',
                onClick: () => this.closeModal()
              }
            ]
          }
        }
      }
    };
  }

  /**
   * Organization Management Interface
   */
  renderOrganizationManagement(customerId) {
    const customer = this.state.customerProfiles.get(customerId);
    const orgs = this.state.organizationData.get(customerId) || [];

    return {
      type: 'Card',
      props: {
        title: `Organizations - ${customer?.name || customerId}`,
        className: 'org-management',
        actions: [
          {
            label: 'Add Organization',
            icon: 'plus',
            onClick: () => this.openAddOrgModal(customerId),
            variant: 'primary',
            disabled: !this.userPermissions.canManageOrgs
          },
          {
            label: 'Sync All Orgs',
            icon: 'refresh',
            onClick: () => this.syncAllOrgs(customerId),
            variant: 'secondary'
          }
        ],
        content: {
          type: 'OrganizationTable',
          props: {
            organizations: orgs.map(org => ({
              id: org.id,
              name: org.name,
              type: org.type,
              partition: org.partition,
              salesforceOrgId: org.salesforceOrgId,
              userCount: org.userCount,
              customObjectCount: org.customObjectCount,
              lastIngested: this.formatTimeAgo(org.lastIngested),
              apiUsage: org.apiUsage || 'N/A',
              connectionStatus: org.connectionStatus || 'Unknown',
              ingestionEnabled: org.ingestionEnabled !== false,
              actions: [
                {
                  label: 'Test Connection',
                  icon: 'link',
                  onClick: () => this.testOrgConnection(org.id)
                },
                {
                  label: 'Manual Sync',
                  icon: 'refresh',
                  onClick: () => this.triggerOrgSync(org.id)
                },
                {
                  label: 'Configure',
                  icon: 'settings',
                  onClick: () => this.openOrgConfig(org.id)
                },
                {
                  label: org.ingestionEnabled ? 'Disable' : 'Enable',
                  icon: org.ingestionEnabled ? 'pause' : 'play',
                  onClick: () => this.toggleOrgIngestion(org.id),
                  variant: org.ingestionEnabled ? 'danger' : 'success'
                }
              ]
            })),
            columns: [
              { key: 'name', label: 'Organization Name', sortable: true },
              { key: 'type', label: 'Type', sortable: true, render: this.renderOrgTypeBadge },
              { key: 'partition', label: 'Partition', sortable: true },
              { key: 'userCount', label: 'Users', sortable: true },
              { key: 'customObjectCount', label: 'Custom Objects', sortable: true },
              { key: 'lastIngested', label: 'Last Ingested', sortable: true },
              { key: 'connectionStatus', label: 'Connection', render: this.renderConnectionStatus },
              { key: 'ingestionEnabled', label: 'Status', render: this.renderIngestionStatus },
              { key: 'actions', label: 'Actions', render: this.renderActions }
            ],
            groupBy: 'partition',
            filtering: true,
            bulkActions: [
              {
                label: 'Enable Selected',
                icon: 'play',
                onClick: (selectedIds) => this.bulkEnableOrgs(selectedIds)
              },
              {
                label: 'Disable Selected',
                icon: 'pause',
                onClick: (selectedIds) => this.bulkDisableOrgs(selectedIds)
              },
              {
                label: 'Sync Selected',
                icon: 'refresh',
                onClick: (selectedIds) => this.bulkSyncOrgs(selectedIds)
              }
            ]
          }
        }
      }
    };
  }

  /**
   * Global Schedule Configuration
   */
  renderGlobalScheduleConfig() {
    return {
      type: 'ScheduleConfigPanel',
      props: {
        title: 'Global Ingestion Schedules',
        schedules: [
          {
            id: 'incremental_hourly',
            name: 'Hourly Incremental Sync',
            description: 'Quick sync of recently changed metadata',
            frequency: '1h',
            enabled: true,
            lastRun: '2025-01-31T10:00:00Z',
            nextRun: '2025-01-31T11:00:00Z',
            avgDuration: '5m',
            successRate: 0.98,
            metadataTypes: ['Flow', 'ValidationRule', 'Report', 'Dashboard']
          },
          {
            id: 'incremental_periodic',
            name: '6-Hour Incremental Sync',
            description: 'Broader incremental sync for development changes',
            frequency: '6h',
            enabled: true,
            lastRun: '2025-01-31T06:00:00Z',
            nextRun: '2025-01-31T12:00:00Z',
            avgDuration: '25m',
            successRate: 0.95,
            metadataTypes: ['CustomField', 'ApexClass', 'ApexTrigger', 'PermissionSet']
          },
          {
            id: 'full_daily',
            name: 'Daily Full Sync',
            description: 'Complete metadata synchronization',
            frequency: '24h',
            enabled: true,
            lastRun: '2025-01-31T02:00:00Z',
            nextRun: '2025-02-01T02:00:00Z',
            avgDuration: '90m',
            successRate: 0.92,
            metadataTypes: 'all'
          }
        ],
        onScheduleToggle: (scheduleId, enabled) => this.toggleGlobalSchedule(scheduleId, enabled),
        onScheduleEdit: (scheduleId) => this.editGlobalSchedule(scheduleId),
        onScheduleRun: (scheduleId) => this.runGlobalSchedule(scheduleId)
      }
    };
  }

  /**
   * Real-time monitoring and alerts
   */
  renderRealTimeMonitor() {
    return {
      type: 'Card',
      props: {
        title: 'Real-Time Monitoring',
        className: 'realtime-monitor',
        content: {
          type: 'MonitoringDashboard',
          props: {
            metrics: [
              {
                name: 'Active Ingestion Jobs',
                current: this.state.systemStatus?.activeJobs || 0,
                threshold: 10,
                status: 'normal'
              },
              {
                name: 'API Calls Per Minute',
                current: this.state.systemStatus?.apiCallsPerMinute || 0,
                threshold: 100,
                status: 'normal'
              },
              {
                name: 'Error Rate',
                current: this.state.systemStatus?.errorRate || 0,
                threshold: 0.05,
                status: this.state.systemStatus?.errorRate > 0.05 ? 'warning' : 'normal',
                format: 'percentage'
              },
              {
                name: 'Queue Depth',
                current: this.state.systemStatus?.queueDepth || 0,
                threshold: 50,
                status: 'normal'
              }
            ],
            alerts: this.state.recentAlerts || [],
            timeRange: '1h',
            autoRefresh: true,
            refreshInterval: 30000
          }
        }
      }
    };
  }

  /**
   * Event handlers and actions
   */
  async saveCustomerConfiguration(customerId, configValues) {
    try {
      this.logger.info('Saving customer configuration', { customerId });

      const response = await this.apiRequest('PUT', `/customers/${customerId}/config`, configValues);
      
      if (response.success) {
        // Update local state
        const customer = this.state.customerProfiles.get(customerId);
        if (customer) {
          Object.assign(customer, configValues);
          this.state.customerProfiles.set(customerId, customer);
        }

        this.showNotification({
          type: 'success',
          title: 'Configuration Saved',
          message: `Customer configuration updated successfully`
        });

        this.closeModal();
        await this.refreshCustomerData();
      }

    } catch (error) {
      this.logger.error('Failed to save customer configuration:', error);
      this.showNotification({
        type: 'error',
        title: 'Save Failed',
        message: `Failed to save configuration: ${error.message}`
      });
    }
  }

  async triggerCustomerDetection() {
    try {
      this.showNotification({
        type: 'info',
        title: 'Detection Started',
        message: 'Running customer profile detection...'
      });

      const response = await this.apiRequest('POST', '/system/detect-customers');
      
      if (response.success) {
        this.showNotification({
          type: 'success',
          title: 'Detection Complete',
          message: `Updated ${response.updatedProfiles} customer profiles`
        });

        await this.refreshCustomerData();
      }

    } catch (error) {
      this.logger.error('Failed to trigger customer detection:', error);
      this.showNotification({
        type: 'error',
        title: 'Detection Failed',
        message: error.message
      });
    }
  }

  async triggerManualIngestion(ingestionConfig) {
    try {
      this.logger.info('Triggering manual ingestion', ingestionConfig);

      const response = await this.apiRequest('POST', '/ingestion/manual', ingestionConfig);
      
      if (response.success) {
        this.showNotification({
          type: 'success',
          title: 'Ingestion Started',
          message: `Manual ingestion job ${response.jobId} started successfully`
        });

        // Navigate to job monitoring
        this.navigateToJobMonitoring(response.jobId);
      }

    } catch (error) {
      this.logger.error('Failed to trigger manual ingestion:', error);
      this.showNotification({
        type: 'error',
        title: 'Ingestion Failed',
        message: error.message
      });
    }
  }

  /**
   * Data loading and API integration
   */
  async loadInitialData() {
    try {
      this.logger.info('Loading initial configuration data');

      const [systemStatus, customerProfiles, organizationData, schedules] = await Promise.all([
        this.apiRequest('GET', '/system/status'),
        this.apiRequest('GET', '/customers'),
        this.apiRequest('GET', '/organizations'),
        this.apiRequest('GET', '/schedules')
      ]);

      // Update state
      this.state.systemStatus = systemStatus.data;
      
      if (customerProfiles.success) {
        customerProfiles.data.forEach(profile => {
          this.state.customerProfiles.set(profile.customerId, profile);
        });
      }

      if (organizationData.success) {
        organizationData.data.forEach(org => {
          const customerOrgs = this.state.organizationData.get(org.customerId) || [];
          customerOrgs.push(org);
          this.state.organizationData.set(org.customerId, customerOrgs);
        });
      }

      if (schedules.success) {
        schedules.data.forEach(schedule => {
          this.state.activeSchedules.set(schedule.id, schedule);
        });
      }

      this.logger.info('Initial data loaded successfully');

    } catch (error) {
      this.logger.error('Failed to load initial data:', error);
      throw error;
    }
  }

  async apiRequest(method, endpoint, data = null) {
    const options = {
      method,
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${this.getAuthToken()}`
      }
    };

    if (data && ['POST', 'PUT', 'PATCH'].includes(method)) {
      options.body = JSON.stringify(data);
    }

    const response = await fetch(`${this.apiEndpoint}${endpoint}`, options);
    
    if (!response.ok) {
      throw new Error(`API request failed: ${response.status} ${response.statusText}`);
    }

    return await response.json();
  }

  /**
   * Utility methods
   */
  formatTimeAgo(timestamp) {
    if (!timestamp) return 'Never';
    const now = new Date();
    const time = new Date(timestamp);
    const diff = now - time;
    
    const minutes = Math.floor(diff / 60000);
    const hours = Math.floor(diff / 3600000);
    const days = Math.floor(diff / 86400000);
    
    if (days > 0) return `${days}d ago`;
    if (hours > 0) return `${hours}h ago`;
    if (minutes > 0) return `${minutes}m ago`;
    return 'Just now';
  }

  getHealthColor(health) {
    switch (health?.toLowerCase()) {
      case 'healthy': return 'green';
      case 'warning': return 'yellow';
      case 'critical': return 'red';
      default: return 'gray';
    }
  }

  renderTierBadge(tier) {
    const colors = {
      'small_customer': 'blue',
      'medium_customer': 'green',
      'enterprise_customer': 'purple',
      'enterprise_large': 'gold'
    };
    
    return {
      type: 'Badge',
      props: {
        color: colors[tier] || 'gray',
        text: tier.replace('_', ' ').toUpperCase()
      }
    };
  }

  renderStatusBadge(status) {
    const colors = {
      'Active': 'green',
      'Paused': 'yellow',
      'Error': 'red',
      'Unknown': 'gray'
    };
    
    return {
      type: 'Badge',
      props: {
        color: colors[status] || 'gray',
        text: status
      }
    };
  }

  showNotification(notification) {
    // Integration with notification system
    console.log('Notification:', notification);
  }

  getAuthToken() {
    return localStorage.getItem('auth_token') || 'demo_token';
  }

  // Placeholder methods for complex UI operations
  async setupUIFramework() { this.logger.debug('UI framework setup'); }
  async initializeComponents() { this.logger.debug('Components initialized'); }
  async setupRealTimeUpdates() { this.logger.debug('Real-time updates setup'); }
  setupEventHandlers() { this.logger.debug('Event handlers setup'); }
  async refreshCustomerData() { this.logger.debug('Customer data refreshed'); }
  closeModal() { this.logger.debug('Modal closed'); }
  navigateToJobMonitoring(jobId) { this.logger.debug(`Navigate to job ${jobId}`); }
  openCustomerConfig(customerId) { this.logger.debug(`Open config for ${customerId}`); }
  toggleCustomerIngestion(customerId) { this.logger.debug(`Toggle ingestion for ${customerId}`); }
  testOrgConnection(orgId) { this.logger.debug(`Test connection for ${orgId}`); }
  
  // Additional placeholder methods...
  renderActiveJobsList(jobs) { return { type: 'JobsList', props: { jobs } }; }
  renderScheduledJobsList(jobs) { return { type: 'SchedulesList', props: { jobs } }; }
  renderAPIUsageCharts() { return { type: 'APIUsageChart' }; }
  renderIngestionSpeedCharts() { return { type: 'SpeedChart' }; }
  renderErrorRateCharts() { return { type: 'ErrorChart' }; }
  renderEfficiencyTrends() { return { type: 'EfficiencyChart' }; }
  renderRecentAlerts() { return { type: 'AlertsList' }; }
  renderQuickActions() { return { type: 'QuickActions' }; }
}