// src/utils/logger.js
import winston from 'winston';

const { combine, timestamp, json, printf, colorize, errors } = winston.format;

// Safe JSON stringify that handles circular references
function safeStringify(obj) {
  const seen = new Set();
  return JSON.stringify(obj, (key, val) => {
    if (val != null && typeof val === 'object') {
      if (seen.has(val)) {
        return '[Circular]';
      }
      seen.add(val);
    }
    return val;
  });
}

// Custom format for console output
const consoleFormat = printf(({ level, message, timestamp, service, ...metadata }) => {
  let msg = `${timestamp} [${service}] ${level}: ${message}`;
  
  if (Object.keys(metadata).length > 0) {
    try {
      msg += ` ${safeStringify(metadata)}`;
    } catch (error) {
      msg += ` [Error logging metadata: ${error.message}]`;
    }
  }
  
  return msg;
});

// Create base logger configuration
const loggerConfig = {
  level: process.env.LOG_LEVEL || 'info',
  format: combine(
    errors({ stack: true }),
    timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
    json()
  ),
  defaultMeta: { 
    environment: process.env.NODE_ENV || 'development',
    app: 'servient'
  },
  transports: []
};

// Console transport
if (process.env.NODE_ENV !== 'production') {
  loggerConfig.transports.push(
    new winston.transports.Console({
      format: combine(
        colorize(),
        timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
        consoleFormat
      )
    })
  );
} else {
  loggerConfig.transports.push(
    new winston.transports.Console({
      format: json()
    })
  );
}

// Create the base logger
const baseLogger = winston.createLogger(loggerConfig);

// Logger class wrapper for service-specific logging
export class Logger {
  constructor(service = 'General') {
    this.service = service;
    this.logger = baseLogger.child({ service });
  }
  
  info(message, meta = {}) {
    this.logger.info(message, meta);
  }
  
  warn(message, meta = {}) {
    this.logger.warn(message, meta);
  }
  
  error(message, error = null, meta = {}) {
    if (error instanceof Error) {
      this.logger.error(message, {
        ...meta,
        error: {
          message: error.message,
          stack: error.stack,
          ...error
        }
      });
    } else {
      this.logger.error(message, meta);
    }
  }
  
  debug(message, meta = {}) {
    this.logger.debug(message, meta);
  }
  
  // Performance logging
  startTimer() {
    return Date.now();
  }
  
  endTimer(startTime, operation, meta = {}) {
    const duration = Date.now() - startTime;
    this.info(`${operation} completed`, {
      ...meta,
      duration,
      operation
    });
    return duration;
  }
}

// Export singleton for general use
export default new Logger();