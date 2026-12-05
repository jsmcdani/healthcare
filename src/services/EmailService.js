// src/services/EmailService.js
// Production-ready email service with multiple provider support

import { Logger } from '../utils/logger.js';

const logger = new Logger('EmailService');

/**
 * EmailService - Sends transactional emails
 *
 * Supports multiple providers:
 * - SendGrid (SENDGRID_API_KEY)
 * - AWS SES (AWS_SES_REGION, AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY)
 * - SMTP (SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS)
 * - Console (development - just logs emails)
 */
export class EmailService {
  constructor(config = {}) {
    this.config = {
      provider: config.provider || process.env.EMAIL_PROVIDER || 'console',
      from: config.from || process.env.EMAIL_FROM || 'noreply@agentservient.com',
      fromName: config.fromName || process.env.EMAIL_FROM_NAME || 'OrgAgent',
      baseUrl: config.baseUrl || process.env.APP_BASE_URL || 'http://localhost:3001',
      ...config
    };

    this.provider = null;
    this.initialized = false;
  }

  async initialize() {
    const provider = this.config.provider.toLowerCase();

    switch (provider) {
      case 'resend':
        await this.initResend();
        break;
      case 'sendgrid':
        await this.initSendGrid();
        break;
      case 'ses':
      case 'aws':
        await this.initAWSSES();
        break;
      case 'smtp':
        await this.initSMTP();
        break;
      case 'console':
      default:
        this.provider = 'console';
        logger.info('Email service initialized in CONSOLE mode (emails will be logged, not sent)');
        break;
    }

    this.initialized = true;
  }

  async initResend() {
    const apiKey = process.env.RESEND_API_KEY;
    if (!apiKey) {
      throw new Error('RESEND_API_KEY environment variable required');
    }

    const { Resend } = await import('resend');
    this.resend = new Resend(apiKey);
    this.provider = 'resend';
    logger.info('Email service initialized with Resend');
  }

  async initSendGrid() {
    const apiKey = process.env.SENDGRID_API_KEY;
    if (!apiKey) {
      throw new Error('SENDGRID_API_KEY environment variable required');
    }

    // Dynamic import to avoid requiring sendgrid if not used
    const sgMail = await import('@sendgrid/mail');
    sgMail.default.setApiKey(apiKey);
    this.sgMail = sgMail.default;
    this.provider = 'sendgrid';
    logger.info('Email service initialized with SendGrid');
  }

  async initAWSSES() {
    const region = process.env.AWS_SES_REGION || 'us-east-1';

    // Dynamic import
    const { SESClient, SendEmailCommand } = await import('@aws-sdk/client-ses');
    this.sesClient = new SESClient({ region });
    this.SendEmailCommand = SendEmailCommand;
    this.provider = 'ses';
    logger.info('Email service initialized with AWS SES');
  }

  async initSMTP() {
    const nodemailer = await import('nodemailer');

    this.transporter = nodemailer.default.createTransport({
      host: process.env.SMTP_HOST,
      port: parseInt(process.env.SMTP_PORT) || 587,
      secure: process.env.SMTP_SECURE === 'true',
      auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS
      }
    });

    this.provider = 'smtp';
    logger.info('Email service initialized with SMTP');
  }

  /**
   * Send an email
   */
  async send({ to, subject, html, text }) {
    if (!this.initialized) {
      await this.initialize();
    }

    const email = {
      from: `${this.config.fromName} <${this.config.from}>`,
      to,
      subject,
      html,
      text: text || this.htmlToText(html)
    };

    try {
      switch (this.provider) {
        case 'resend':
          await this.sendViaResend(email);
          break;
        case 'sendgrid':
          await this.sendViaSendGrid(email);
          break;
        case 'ses':
          await this.sendViaSES(email);
          break;
        case 'smtp':
          await this.sendViaSMTP(email);
          break;
        case 'console':
        default:
          this.logEmail(email);
          break;
      }

      logger.info('Email sent', { to, subject, provider: this.provider });
      return { success: true };

    } catch (error) {
      logger.error('Failed to send email', { to, subject, error: error.message });
      throw error;
    }
  }

  async sendViaResend(email) {
    const result = await this.resend.emails.send({
      from: email.from,
      to: email.to,
      subject: email.subject,
      html: email.html,
      text: email.text
    });

    if (result.error) {
      throw new Error(result.error.message);
    }

    return result;
  }

  async sendViaSendGrid(email) {
    await this.sgMail.send({
      to: email.to,
      from: email.from,
      subject: email.subject,
      text: email.text,
      html: email.html
    });
  }

  async sendViaSES(email) {
    const command = new this.SendEmailCommand({
      Destination: {
        ToAddresses: [email.to]
      },
      Message: {
        Body: {
          Html: { Data: email.html },
          Text: { Data: email.text }
        },
        Subject: { Data: email.subject }
      },
      Source: email.from
    });

    await this.sesClient.send(command);
  }

  async sendViaSMTP(email) {
    await this.transporter.sendMail(email);
  }

  logEmail(email) {
    console.log('\n' + '='.repeat(60));
    console.log('📧 EMAIL (Console Mode - Not Actually Sent)');
    console.log('='.repeat(60));
    console.log(`To: ${email.to}`);
    console.log(`From: ${email.from}`);
    console.log(`Subject: ${email.subject}`);
    console.log('-'.repeat(60));
    console.log(email.text || 'No text version');
    console.log('='.repeat(60) + '\n');
  }

  htmlToText(html) {
    return html
      .replace(/<style[^>]*>.*?<\/style>/gis, '')
      .replace(/<script[^>]*>.*?<\/script>/gis, '')
      .replace(/<[^>]+>/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  // ============================================
  // TRANSACTIONAL EMAIL TEMPLATES
  // ============================================

  /**
   * Send verification email
   */
  async sendVerificationEmail(to, token, userName = null) {
    const verifyUrl = `${this.config.baseUrl}/verify-email.html?token=${token}`;

    const html = `
      <!DOCTYPE html>
      <html>
      <head>
        <style>
          body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; line-height: 1.6; color: #333; }
          .container { max-width: 600px; margin: 0 auto; padding: 20px; }
          .header { background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); color: white; padding: 30px; text-align: center; border-radius: 8px 8px 0 0; }
          .content { background: #f9f9f9; padding: 30px; border-radius: 0 0 8px 8px; }
          .button { display: inline-block; background: #667eea; color: white; padding: 14px 28px; text-decoration: none; border-radius: 8px; font-weight: 600; }
          .footer { text-align: center; margin-top: 20px; color: #666; font-size: 12px; }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <h1>Verify Your Email</h1>
          </div>
          <div class="content">
            <p>Hi${userName ? ` ${userName}` : ''},</p>
            <p>Thanks for signing up! Please verify your email address by clicking the button below:</p>
            <p style="text-align: center; margin: 30px 0;">
              <a href="${verifyUrl}" class="button">Verify Email Address</a>
            </p>
            <p>Or copy and paste this link into your browser:</p>
            <p style="word-break: break-all; color: #667eea;">${verifyUrl}</p>
            <p>This link will expire in 24 hours.</p>
            <p>If you didn't create an account, you can safely ignore this email.</p>
          </div>
          <div class="footer">
            <p>&copy; ${new Date().getFullYear()} OrgAgent. All rights reserved.</p>
          </div>
        </div>
      </body>
      </html>
    `;

    return this.send({
      to,
      subject: 'Verify your email address - OrgAgent',
      html
    });
  }

  /**
   * Send password reset email
   */
  async sendPasswordResetEmail(to, token, userName = null) {
    const resetUrl = `${this.config.baseUrl}/reset-password.html?token=${token}`;

    const html = `
      <!DOCTYPE html>
      <html>
      <head>
        <style>
          body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; line-height: 1.6; color: #333; }
          .container { max-width: 600px; margin: 0 auto; padding: 20px; }
          .header { background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); color: white; padding: 30px; text-align: center; border-radius: 8px 8px 0 0; }
          .content { background: #f9f9f9; padding: 30px; border-radius: 0 0 8px 8px; }
          .button { display: inline-block; background: #667eea; color: white; padding: 14px 28px; text-decoration: none; border-radius: 8px; font-weight: 600; }
          .footer { text-align: center; margin-top: 20px; color: #666; font-size: 12px; }
          .warning { background: #fff3cd; border: 1px solid #ffc107; padding: 12px; border-radius: 4px; margin: 20px 0; }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <h1>Reset Your Password</h1>
          </div>
          <div class="content">
            <p>Hi${userName ? ` ${userName}` : ''},</p>
            <p>We received a request to reset your password. Click the button below to create a new password:</p>
            <p style="text-align: center; margin: 30px 0;">
              <a href="${resetUrl}" class="button">Reset Password</a>
            </p>
            <p>Or copy and paste this link into your browser:</p>
            <p style="word-break: break-all; color: #667eea;">${resetUrl}</p>
            <div class="warning">
              <strong>This link will expire in 1 hour.</strong>
            </div>
            <p>If you didn't request a password reset, you can safely ignore this email. Your password will remain unchanged.</p>
          </div>
          <div class="footer">
            <p>&copy; ${new Date().getFullYear()} OrgAgent. All rights reserved.</p>
          </div>
        </div>
      </body>
      </html>
    `;

    return this.send({
      to,
      subject: 'Reset your password - OrgAgent',
      html
    });
  }

  /**
   * Send welcome email after verification
   */
  async sendWelcomeEmail(to, userName = null) {
    const loginUrl = `${this.config.baseUrl}/login`;

    const html = `
      <!DOCTYPE html>
      <html>
      <head>
        <style>
          body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; line-height: 1.6; color: #333; }
          .container { max-width: 600px; margin: 0 auto; padding: 20px; }
          .header { background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); color: white; padding: 30px; text-align: center; border-radius: 8px 8px 0 0; }
          .content { background: #f9f9f9; padding: 30px; border-radius: 0 0 8px 8px; }
          .button { display: inline-block; background: #667eea; color: white; padding: 14px 28px; text-decoration: none; border-radius: 8px; font-weight: 600; }
          .footer { text-align: center; margin-top: 20px; color: #666; font-size: 12px; }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <h1>Welcome to OrgAgent!</h1>
          </div>
          <div class="content">
            <p>Hi${userName ? ` ${userName}` : ''},</p>
            <p>Your email has been verified and your account is now active. You're all set to start using OrgAgent!</p>
            <p style="text-align: center; margin: 30px 0;">
              <a href="${loginUrl}" class="button">Log In Now</a>
            </p>
            <p>If you have any questions, feel free to reach out to our support team.</p>
          </div>
          <div class="footer">
            <p>&copy; ${new Date().getFullYear()} OrgAgent. All rights reserved.</p>
          </div>
        </div>
      </body>
      </html>
    `;

    return this.send({
      to,
      subject: 'Welcome to OrgAgent!',
      html
    });
  }

  /**
   * Send user invite email
   */
  async sendInviteEmail(to, inviteToken, orgName, inviterName = null) {
    const registerUrl = `${this.config.baseUrl}/register.html?invite=${inviteToken}`;

    const html = `
      <!DOCTYPE html>
      <html>
      <head>
        <style>
          body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; line-height: 1.6; color: #333; }
          .container { max-width: 600px; margin: 0 auto; padding: 20px; }
          .header { background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); color: white; padding: 30px; text-align: center; border-radius: 8px 8px 0 0; }
          .content { background: #f9f9f9; padding: 30px; border-radius: 0 0 8px 8px; }
          .button { display: inline-block; background: #667eea; color: white; padding: 14px 28px; text-decoration: none; border-radius: 8px; font-weight: 600; }
          .footer { text-align: center; margin-top: 20px; color: #666; font-size: 12px; }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <h1>You're Invited!</h1>
          </div>
          <div class="content">
            <p>Hi,</p>
            <p>${inviterName ? `${inviterName} has` : 'You have been'} invited you to join <strong>${orgName}</strong> on OrgAgent.</p>
            <p>Click the button below to create your account:</p>
            <p style="text-align: center; margin: 30px 0;">
              <a href="${registerUrl}" class="button">Accept Invitation</a>
            </p>
            <p>Or copy and paste this link into your browser:</p>
            <p style="word-break: break-all; color: #667eea;">${registerUrl}</p>
            <p>This invitation will expire in 7 days.</p>
          </div>
          <div class="footer">
            <p>&copy; ${new Date().getFullYear()} OrgAgent. All rights reserved.</p>
          </div>
        </div>
      </body>
      </html>
    `;

    return this.send({
      to,
      subject: `You're invited to join ${orgName} on OrgAgent`,
      html
    });
  }
}

// Singleton instance
let emailService = null;

export function getEmailService(config = {}) {
  if (!emailService) {
    emailService = new EmailService(config);
  }
  return emailService;
}

export default EmailService;
