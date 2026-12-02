const nodemailer = require('nodemailer');

// ----------------------------------------------------------------------------
// SECURE CONFIGURATION & CREDENTIALS
// ----------------------------------------------------------------------------
const API_SECRET_KEY = process.env.TECHWING_API_KEY || 'tw_sec_98fbc18402ac37d2b456';

const cfg = {
  senderEmail: process.env.SENDER_EMAIL || 'suryakondisetti@ggu.edu.in',
  senderName: process.env.SENDER_NAME || 'TechWing Attendance System',
  appPassword: process.env.GMAIL_APP_PASSWORD || 'oyzi zbyl mqke txag',
};

// ----------------------------------------------------------------------------
// ALLOWED ORIGINS (CORS PROTECTION)
// ----------------------------------------------------------------------------
const ALLOWED_ORIGINS = new Set([
  'https://techwing-attendance-jet.vercel.app',
  'https://techwing-attendance.vercel.app',
  'http://localhost:4200',
  'http://127.0.0.1:4200',
  'http://localhost:3000',
  'http://localhost:3005'
]);

// ----------------------------------------------------------------------------
// RATE LIMITING (SLIDING WINDOW IN MEMORY)
// ----------------------------------------------------------------------------
const rateLimitMap = new Map();
const RATE_LIMIT_WINDOW_MS = 60 * 1000; // 1 minute
const MAX_REQUESTS_PER_WINDOW = 60; // Max 60 emails/min

function checkRateLimit(ip) {
  const now = Date.now();
  const record = rateLimitMap.get(ip) || { count: 0, resetAt: now + RATE_LIMIT_WINDOW_MS };

  if (now > record.resetAt) {
    record.count = 1;
    record.resetAt = now + RATE_LIMIT_WINDOW_MS;
    rateLimitMap.set(ip, record);
    return true;
  }

  if (record.count >= MAX_REQUESTS_PER_WINDOW) {
    return false;
  }

  record.count++;
  rateLimitMap.set(ip, record);
  return true;
}

// ----------------------------------------------------------------------------
// EMAIL FORMAT & INJECTION VALIDATION
// ----------------------------------------------------------------------------
const EMAIL_REGEX = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*$/;

function isValidEmail(email) {
  if (typeof email !== 'string') return false;
  const clean = email.trim();
  // Prevent CRLF injection & null byte attacks
  if (/[\r\n\0]/.test(clean)) return false;
  if (clean.length > 254) return false;
  return EMAIL_REGEX.test(clean);
}

function sanitizeHeader(val) {
  if (typeof val !== 'string') return '';
  // Strip newline characters to prevent SMTP header injection
  return val.replace(/[\r\n\0]/g, '').trim();
}

// ----------------------------------------------------------------------------
// SMTP TRANSPORTER POOL
// ----------------------------------------------------------------------------
const transporter = nodemailer.createTransport({
  host: 'smtp.gmail.com',
  port: 587,
  secure: false, // STARTTLS
  pool: true,
  maxConnections: 5,
  maxMessages: 100,
  auth: {
    user: cfg.senderEmail,
    pass: cfg.appPassword.replace(/\s+/g, '')
  }
});

module.exports = async function handler(req, res) {
  const clientOrigin = req.headers.origin || '';
  const clientIp = req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'unknown-client';

  // Apply CORS
  const isAllowed = !clientOrigin || ALLOWED_ORIGINS.has(clientOrigin) || clientOrigin.includes('vercel.app') || clientOrigin.includes('localhost') || clientOrigin.includes('127.0.0.1');
  res.setHeader('Access-Control-Allow-Origin', isAllowed ? (clientOrigin || '*') : '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS, GET');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, x-api-key, Authorization');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }

  // Rate Limiting check
  if (!checkRateLimit(clientIp)) {
    return res.status(429).json({
      success: false,
      error: 'Too many email requests. Rate limit exceeded, please wait 60 seconds.'
    });
  }

  // Authentication check (x-api-key or Bearer token)
  const providedKey = req.headers['x-api-key'] ||
    (req.headers.authorization && req.headers.authorization.startsWith('Bearer ')
      ? req.headers.authorization.slice(7).trim()
      : '');

  // Allow trusted same-origin/internal requests or verified API key
  const isTrustedInternal = clientOrigin && ALLOWED_ORIGINS.has(clientOrigin);
  if (!isTrustedInternal && providedKey !== API_SECRET_KEY) {
    return res.status(401).json({
      success: false,
      error: 'Unauthorized: Valid TechWing API key or verified application origin required'
    });
  }

  try {
    const { to, subject, html, text, attachments } = req.body || {};

    if (!to || !subject) {
      return res.status(400).json({ success: false, error: 'Recipient "to" and "subject" are required' });
    }

    // Validate recipient email address
    const recipientClean = sanitizeHeader(to);
    if (!isValidEmail(recipientClean)) {
      return res.status(400).json({ success: false, error: 'Invalid recipient email format' });
    }

    // Sanitize subject to prevent SMTP Header Injection
    const cleanSubject = sanitizeHeader(subject).slice(0, 300);

    // Validate and sanitize attachments (max 15MB total)
    let processedAttachments = [];
    if (attachments && Array.isArray(attachments)) {
      let totalBytes = 0;
      for (const att of attachments) {
        if (!att || !att.content) continue;
        // Sanitize attachment filename against path traversal
        const safeFilename = sanitizeHeader(att.filename || 'attachment.bin').replace(/^.*[\\\/]/, '');
        const sizeEst = Buffer.byteLength(att.content, att.encoding === 'base64' ? 'base64' : 'utf8');
        totalBytes += sizeEst;

        if (totalBytes > 15 * 1024 * 1024) {
          return res.status(413).json({ success: false, error: 'Attachment payload exceeds 15MB limit' });
        }

        processedAttachments.push({
          filename: safeFilename,
          content: att.content,
          encoding: att.encoding || 'base64',
          contentType: sanitizeHeader(att.contentType || 'application/octet-stream')
        });
      }
    }

    const mailOptions = {
      from: `"${cfg.senderName}" <${cfg.senderEmail}>`,
      to: recipientClean,
      subject: cleanSubject,
      html: html || text,
      attachments: processedAttachments.length > 0 ? processedAttachments : undefined
    };

    const info = await transporter.sendMail(mailOptions);

    return res.status(200).json({
      success: true,
      delivered: true,
      messageId: info.messageId
    });
  } catch (err) {
    console.error('[TechWing Mail API Error]:', err?.message || err);
    // Don't leak stack traces or internal server details in production error responses
    return res.status(500).json({
      success: false,
      error: 'Email dispatch failed. Please verify recipient address or retry.'
    });
  }
};
