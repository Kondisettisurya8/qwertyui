const functions = require('firebase-functions');
const nodemailer = require('nodemailer');
const cors = require('cors')({ origin: true });

const cfg = {
  provider: 'gmail',
  senderEmail: 'suryakondisetti@ggu.edu.in',
  senderName: 'TechWing Attendance System',
  appPassword: 'oyzi zbyl mqke txag',
  smtpHost: 'smtp.gmail.com',
  smtpPort: 465
};

const transporter = nodemailer.createTransport({
  service: 'gmail',
  auth: {
    user: cfg.senderEmail,
    pass: cfg.appPassword.replace(/\s+/g, '')
  }
});

exports.api = functions.https.onRequest((req, res) => {
  cors(req, res, async () => {
    // Normalizing URL path
    const path = req.path || '';

    if (req.method === 'POST' && (path.endsWith('/send-email') || path === '/send-email' || path === '')) {
      try {
        const { to, subject, html, text, studentName } = req.body;
        if (!to || !subject) {
          return res.status(400).json({ success: false, error: 'Missing to or subject' });
        }

        console.log(`[TechWing Cloud Mail Server] Sending to: ${to} | Subject: ${subject}`);

        const info = await transporter.sendMail({
          from: `"${cfg.senderName}" <${cfg.senderEmail}>`,
          to: to.trim(),
          subject: subject,
          html: html || text
        });

        console.log(`[TechWing Cloud Mail Server] Dispatched: ${info.messageId}`);

        return res.status(200).json({
          success: true,
          delivered: true,
          messageId: info.messageId
        });
      } catch (err) {
        console.error('[TechWing Cloud Mail Server Error]:', err);
        return res.status(500).json({ success: false, error: err.message });
      }
    }

    if (req.method === 'GET' && path.endsWith('/health')) {
      return res.status(200).json({ status: 'ok', service: 'TechWing Mail Cloud Function' });
    }

    return res.status(200).json({ status: 'ok', message: 'TechWing API ready' });
  });
});
