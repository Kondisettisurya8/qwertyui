const dns = require('dns');
dns.setDefaultResultOrder('ipv4first');

const http = require('http');
const fs = require('fs');
const path = require('path');
const nodemailer = require('nodemailer');

const PORT = 3005;
const LOG_FILE = path.join(__dirname, 'mail-inbox.json');
const CONFIG_FILE = path.join(__dirname, 'email-config.json');

// Read configuration
function getConfig() {
  try {
    if (fs.existsSync(CONFIG_FILE)) {
      return JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
    }
  } catch (e) {}
  return {
    provider: 'gmail', // 'gmail' | 'brevo' | 'resend' | 'custom_smtp' | 'test'
    senderEmail: '',
    senderName: 'TechWing Attendance System',
    appPassword: '', // 16-character Google App Password
    brevoApiKey: '',
    resendApiKey: '',
    smtpHost: 'smtp.gmail.com',
    smtpPort: 465
  };
}

function saveConfig(cfg) {
  try {
    fs.writeFileSync(CONFIG_FILE, JSON.stringify(cfg, null, 2));
  } catch (e) {}
}

// Record email to local inbox log
function recordEmail(emailData) {
  let logs = [];
  try {
    if (fs.existsSync(LOG_FILE)) {
      logs = JSON.parse(fs.readFileSync(LOG_FILE, 'utf8'));
    }
  } catch (e) {
    logs = [];
  }
  const entry = {
    id: 'mail_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5),
    timestamp: new Date().toISOString(),
    ...emailData
  };
  logs.unshift(entry);
  fs.writeFileSync(LOG_FILE, JSON.stringify(logs.slice(0, 100), null, 2));
  return entry;
}

// Cached transporter
let cachedTransporter = null;
let lastUser = '';
let lastPass = '';

// Send via Nodemailer (Gmail / Custom SMTP)
async function sendViaNodemailer(cfg, to, subject, htmlBody, attachments) {
  if (!cfg.senderEmail || !cfg.appPassword) {
    return {
      sent: false,
      reason: 'No sender credentials provided in email-config.json.'
    };
  }

  const cleanUser = cfg.senderEmail.trim();
  const cleanPass = cfg.appPassword.replace(/\s+/g, '');

  if (!cachedTransporter || lastUser !== cleanUser || lastPass !== cleanPass) {
    const isGmail = cfg.provider === 'gmail' || (cfg.smtpHost && cfg.smtpHost.includes('gmail'));
    const transportOpts = {
        host: 'smtp.gmail.com',
        port: 587,
        secure: false,
        auth: {
          user: cleanUser,
          pass: cleanPass
        }
      };


    cachedTransporter = nodemailer.createTransport(transportOpts);
    lastUser = cleanUser;
    lastPass = cleanPass;
  }

  const mailOptions = {
    from: `"${cfg.senderName || 'TechWing Attendance System'}" <${cleanUser}>`,
    to: to.trim(),
    subject: subject,
    html: htmlBody
  };

  if (attachments && Array.isArray(attachments) && attachments.length > 0) {
    mailOptions.attachments = attachments.map(att => ({
      filename: att.filename,
      content: att.content,
      encoding: att.encoding || 'base64',
      contentType: att.contentType
    }));
  }

  const info = await cachedTransporter.sendMail(mailOptions);
  return { sent: true, messageId: info.messageId, response: info.response };
}

// Send via Brevo Free API (300 free emails/day)
async function sendViaBrevo(apiKey, senderEmail, senderName, to, subject, htmlBody) {
  const response = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: {
      'accept': 'application/json',
      'api-key': apiKey.trim(),
      'content-type': 'application/json'
    },
    body: JSON.stringify({
      sender: { name: senderName || 'TechWing Attendance', email: senderEmail || 'no-reply@techwing.ac.in' },
      to: [{ email: to.trim() }],
      subject: subject,
      htmlContent: htmlBody
    })
  });

  const data = await response.json();
  if (!response.ok) {
    throw new Error(JSON.stringify(data));
  }
  return { sent: true, data };
}

// Send via Resend Free API (100 free emails/day)
async function sendViaResend(apiKey, senderEmail, to, subject, htmlBody) {
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${apiKey.trim()}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      from: senderEmail || 'onboarding@resend.dev',
      to: [to.trim()],
      subject: subject,
      html: htmlBody
    })
  });

  const data = await response.json();
  if (!response.ok) {
    throw new Error(JSON.stringify(data));
  }
  return { sent: true, data };
}

// HTTP Server
const server = http.createServer(async (req, res) => {
  // CORS Headers
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') {
    res.writeHead(200);
    res.end();
    return;
  }

  const url = req.url;

  // GET /api/health
  if (req.method === 'GET' && url === '/api/health') {
    const cfg = getConfig();
    const hasCredentials = !!(
      (cfg.senderEmail && cfg.appPassword) ||
      cfg.brevoApiKey ||
      cfg.resendApiKey
    );
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      status: 'ok',
      service: 'TechWing Free Unlimited Mail Server',
      configured: hasCredentials,
      provider: cfg.provider
    }));
    return;
  }

  // GET /api/inbox (retrieve sent emails)
  if (req.method === 'GET' && url === '/api/inbox') {
    let logs = [];
    try {
      if (fs.existsSync(LOG_FILE)) {
        logs = JSON.parse(fs.readFileSync(LOG_FILE, 'utf8'));
      }
    } catch (e) {}
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ emails: logs }));
    return;
  }

  // GET /api/config
  if (req.method === 'GET' && url === '/api/config') {
    const cfg = getConfig();
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      provider: cfg.provider,
      senderEmail: cfg.senderEmail,
      senderName: cfg.senderName,
      hasAppPassword: !!cfg.appPassword,
      hasBrevoApiKey: !!cfg.brevoApiKey,
      hasResendApiKey: !!cfg.resendApiKey
    }));
    return;
  }

  // POST /api/config
  if (req.method === 'POST' && url === '/api/config') {
    let body = '';
    req.on('data', chunk => body += chunk);
    req.on('end', () => {
      try {
        const data = JSON.parse(body);
        const current = getConfig();
        const updated = {
          ...current,
          ...data,
          appPassword: data.appPassword !== undefined ? data.appPassword : current.appPassword,
          brevoApiKey: data.brevoApiKey !== undefined ? data.brevoApiKey : current.brevoApiKey
        };
        saveConfig(updated);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, message: 'Email configuration saved successfully' }));
      } catch (e) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: e.message }));
      }
    });
    return;
  }

  // POST /api/send-email
  if (req.method === 'POST' && (url === '/api/send-email' || url === '/send-email')) {
    let body = '';
    req.on('data', chunk => body += chunk);
    req.on('end', async () => {
      try {
        const payload = JSON.parse(body);
        const { to, subject, html, text, studentName, type } = payload;

        if (!to || !subject) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ success: false, error: 'Missing to or subject' }));
          return;
        }

        console.log(`\n======================================================`);
        console.log(`[TECHWING FREE MAIL SERVER] ✉️ DIRECT EMAIL REQUEST`);
        console.log(`To: ${to} (${studentName || 'Recipient'})`);
        console.log(`Subject: ${subject}`);
        console.log(`Time: ${new Date().toLocaleTimeString()} | Type: ${type || 'general'}`);

        const cfg = getConfig();
        let dispatchResult = { sent: false, note: 'Logged to system outbox' };
        let realDeliveryAttempted = false;

        // Try Brevo if API key is provided
        if (cfg.brevoApiKey) {
          try {
            realDeliveryAttempted = true;
            dispatchResult = await sendViaBrevo(cfg.brevoApiKey, cfg.senderEmail, cfg.senderName, to, subject, html || text);
            console.log(`[Brevo API] REAL EMAIL DISPATCHED TO: ${to}`);
          } catch (brevoErr) {
            console.warn(`[Brevo API Warning]:`, brevoErr.message);
          }
        }

        // Try Resend if API key is provided
        if (!dispatchResult.sent && cfg.resendApiKey) {
          try {
            realDeliveryAttempted = true;
            dispatchResult = await sendViaResend(cfg.resendApiKey, cfg.senderEmail, to, subject, html || text);
            console.log(`[Resend API] REAL EMAIL DISPATCHED TO: ${to}`);
          } catch (resendErr) {
            console.warn(`[Resend API Warning]:`, resendErr.message);
          }
        }

        // Try Gmail SMTP with App Password
        if (!dispatchResult.sent && cfg.senderEmail && cfg.appPassword) {
          try {
            realDeliveryAttempted = true;
            dispatchResult = await sendViaNodemailer(cfg, to, subject, html || text, payload.attachments);
            console.log(`[Gmail SMTP] REAL EMAIL DISPATCHED TO: ${to}! Message ID:`, dispatchResult.messageId);
          } catch (smtpErr) {
            console.warn(`[Gmail SMTP Error]:`, smtpErr);
            dispatchResult = { sent: false, error: smtpErr?.message || String(smtpErr) };
          }
        }

        // Record in mail-inbox.json
        const record = recordEmail({
          to,
          studentName: studentName || '',
          subject,
          html: html || text || '',
          type: type || 'general',
          status: dispatchResult.sent ? 'delivered' : 'pending_configuration',
          realDeliveryAttempted,
          details: dispatchResult
        });

        console.log(`Status: ${dispatchResult.sent ? 'DELIVERED TO INBOX' : 'PENDING SENDER SETUP (Saved in outbox)'}`);
        console.log(`======================================================\n`);

        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          success: true,
          deliveredToInbox: dispatchResult.sent,
          details: dispatchResult,
          id: record.id,
          to,
          subject
        }));
      } catch (e) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: e.message }));
      }
    });
    return;
  }

  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ error: 'Endpoint not found' }));
});

server.listen(PORT, () => {
  console.log(`\n🚀 TechWing Free Unlimited Email Server running at http://localhost:${PORT}`);
  console.log(`- Endpoint: POST http://localhost:${PORT}/api/send-email`);
  console.log(`- Outbox / Inbox Log: GET http://localhost:${PORT}/api/inbox`);
  console.log(`- NodeMailer + Brevo + Resend ready.`);
});
