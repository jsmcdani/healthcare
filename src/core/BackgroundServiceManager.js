// src/core/BackgroundServiceManager.js - Manages Background Processes
import { Logger } from '../utils/logger.js';
import { AppError } from '../utils/errors.js';

export class BackgroundServiceManager {
  constructor(orchestrator, config = {}) {
    this.logger = new Logger('BackgroundServiceManager');
    this.orchestrator = orchestrator;
    this.config = config;
    
    // Process management
    this.registeredProcesses = new Map();
    this.activeProcesses = new Map();
    this.processQueue = [];
    
    // Scheduler
    this.schedulerInterval = null;
    this.isRunning = false;
    
    // Settings
    this.maxConcurrentProcesses = config.maxConcurrentProcesses || 5;
    this.checkInterval = config.checkInterval || 30000; // 30 seconds
    this.processTimeout = config.processTimeout || 3600000; // 1 hour
  }

  async initialize() {
    this.logger.info('Initializing BackgroundServiceManager');
    return { success: true };
  }

  async registerProcess(processConfig) {
    this.logger.info('Registering background process', { name: processConfig.name });

    const nextRun = this.calculateNextRun(processConfig.schedule, true); // isFirstRun=true

    this.registeredProcesses.set(processConfig.name, {
      ...processConfig,
      registeredAt: new Date().toISOString(),
      lastRun: null,
      nextRun,
      failures: 0,
      totalRuns: 0
    });

    this.logger.info(`Process ${processConfig.name} scheduled for next run: ${nextRun}`);
  }

  async start() {
    this.logger.info('Starting BackgroundServiceManager');
    this.isRunning = true;

    // Log all registered processes and their next run times
    this.logger.info('📋 Registered background processes:');
    for (const [name, config] of this.registeredProcesses) {
      this.logger.info(`  • ${name}: schedule=${config.schedule}, enabled=${config.enabled}, nextRun=${config.nextRun}`);
    }

    // Start scheduler
    this.schedulerInterval = setInterval(() => {
      this.checkAndExecuteScheduledProcesses();
    }, this.checkInterval);

    this.logger.info(`⏰ Scheduler started - checking every ${this.checkInterval/1000}s`);
  }

  async stop() {
    this.logger.info('Stopping BackgroundServiceManager');
    this.isRunning = false;
    
    if (this.schedulerInterval) {
      clearInterval(this.schedulerInterval);
    }
    
    // Wait for active processes to complete or timeout
    await this.waitForActiveProcesses();
  }

  async checkAndExecuteScheduledProcesses() {
    if (!this.isRunning) return;
    
    const now = new Date();
    
    for (const [processName, processConfig] of this.registeredProcesses) {
      if (!processConfig.enabled) continue;
      if (this.activeProcesses.has(processName)) continue;
      
      // Check if process should run
      if (this.shouldProcessRun(processConfig, now)) {
        await this.executeProcess(processName, processConfig);
      }
    }
  }

  shouldProcessRun(processConfig, now) {
    if (processConfig.schedule === 'continuous') {
      return !this.activeProcesses.has(processConfig.name);
    }

    if (!processConfig.nextRun) return false;

    // Check if process is restricted to off-hours only
    if (processConfig.offHoursOnly) {
      const hour = now.getHours();
      // Business hours: 6 AM to 8 PM (6-20)
      if (hour >= 6 && hour < 20) {
        return false; // Don't run during business hours
      }
    }

    return now >= new Date(processConfig.nextRun);
  }

  async executeProcess(processName, processConfig) {
    try {
      this.logger.debug(`Starting background process: ${processName}`);
      
      const execution = {
        processName,
        startTime: new Date().toISOString(),
        status: 'running'
      };
      
      this.activeProcesses.set(processName, execution);
      
      // Execute the process method
      const service = processConfig.service;
      const method = processConfig.method;
      
      if (service && service[method]) {
        await service[method]();
        execution.status = 'completed';
      } else {
        throw new Error(`Method ${method} not found on service`);
      }
      
      // Update process stats
      processConfig.lastRun = execution.startTime;
      processConfig.nextRun = this.calculateNextRun(processConfig.schedule);
      processConfig.totalRuns++;
      processConfig.failures = 0;
      
    } catch (error) {
      this.logger.error(`Background process ${processName} failed:`, error);
      
      processConfig.failures++;
      processConfig.lastError = error.message;
      
      // Disable process if too many failures
      if (processConfig.failures >= 3) {
        processConfig.enabled = false;
        this.logger.warn(`Disabling background process ${processName} due to repeated failures`);
      }
      
    } finally {
      this.activeProcesses.delete(processName);
    }
  }

  calculateNextRun(schedule, isFirstRun = false) {
    const now = new Date();

    switch (schedule) {
      case 'continuous':
        return null; // Runs continuously

      case 'hourly':
        // Next hour on the hour
        const nextHour = new Date(now);
        nextHour.setMinutes(0, 0, 0);
        nextHour.setHours(nextHour.getHours() + 1);
        return nextHour.toISOString();

      case 'daily':
        // Run at 2 AM local time
        const nextDaily = new Date(now);
        nextDaily.setHours(2, 0, 0, 0); // 2:00 AM

        // If it's already past 2 AM today, schedule for tomorrow
        if (now >= nextDaily) {
          nextDaily.setDate(nextDaily.getDate() + 1);
        }

        // On first run, if we're within 5 minutes of scheduled time, run now
        if (isFirstRun) {
          const fiveMinutes = 5 * 60 * 1000;
          const timeSinceScheduled = now.getTime() - new Date(nextDaily).setDate(nextDaily.getDate() - 1);
          if (timeSinceScheduled >= 0 && timeSinceScheduled < fiveMinutes) {
            return now.toISOString(); // Run immediately
          }
        }

        return nextDaily.toISOString();

      default:
        return new Date(now.getTime() + 3600000).toISOString();
    }
  }

  getActiveProcesses() {
    return Array.from(this.activeProcesses.keys());
  }

  getStatus() {
    return {
      isRunning: this.isRunning,
      registeredProcesses: this.registeredProcesses.size,
      activeProcesses: this.activeProcesses.size,
      processes: Array.from(this.registeredProcesses.entries()).map(([name, config]) => ({
        name,
        enabled: config.enabled,
        schedule: config.schedule,
        lastRun: config.lastRun,
        nextRun: config.nextRun,
        totalRuns: config.totalRuns,
        failures: config.failures,
        lastError: config.lastError,
        status: this.activeProcesses.has(name) ? 'running' : 'idle'
      }))
    };
  }

  /**
   * Re-enable a disabled process and reset its failure count
   */
  enableProcess(processName) {
    const process = this.registeredProcesses.get(processName);
    if (!process) {
      return { success: false, error: `Process not found: ${processName}` };
    }

    process.enabled = true;
    process.failures = 0;
    process.lastError = null;
    process.nextRun = this.calculateNextRun(process.schedule);

    this.logger.info(`✅ Re-enabled process: ${processName}, nextRun: ${process.nextRun}`);

    return {
      success: true,
      process: processName,
      nextRun: process.nextRun
    };
  }

  /**
   * Re-enable all disabled processes
   */
  enableAllProcesses() {
    const results = [];
    for (const [name, config] of this.registeredProcesses) {
      if (!config.enabled) {
        const result = this.enableProcess(name);
        results.push({ name, ...result });
      }
    }
    return {
      success: true,
      reenabledCount: results.length,
      processes: results
    };
  }

  /**
   * Trigger a process to run immediately (for testing/manual runs)
   */
  async triggerProcess(processName) {
    const process = this.registeredProcesses.get(processName);
    if (!process) {
      return { success: false, error: `Process not found: ${processName}` };
    }

    if (this.activeProcesses.has(processName)) {
      return { success: false, error: `Process already running: ${processName}` };
    }

    this.logger.info(`🔧 Manually triggering process: ${processName}`);
    await this.executeProcess(processName, process);

    return {
      success: true,
      process: processName,
      lastRun: process.lastRun,
      nextRun: process.nextRun
    };
  }

  async waitForActiveProcesses() {
    const timeout = 30000; // 30 seconds
    const start = Date.now();
    
    while (this.activeProcesses.size > 0 && (Date.now() - start) < timeout) {
      await new Promise(resolve => setTimeout(resolve, 1000));
    }
    
    if (this.activeProcesses.size > 0) {
      this.logger.warn('Some background processes did not complete during shutdown');
    }
  }
}