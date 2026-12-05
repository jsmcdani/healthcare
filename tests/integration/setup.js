// tests/integration/setup.js
/**
 * Integration Test Setup
 * Global setup for all integration tests
 */

import { Logger } from '../../src/utils/logger.js';

// Setup global test logger
global.testLogger = new Logger('IntegrationTest');

// Setup global timeout handler
const originalTimeout = setTimeout;
global.setTimeout = (fn, delay) => originalTimeout(fn, Math.min(delay, 10000));

// Setup test environment variables
process.env.NODE_ENV = 'test';
process.env.LOG_LEVEL = 'warn';
process.env.TEST_MODE = 'integration';

console.log('🧪 Integration test environment initialized');