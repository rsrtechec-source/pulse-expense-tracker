const nodemailer = require('nodemailer');

function getEmailConfig() {
  const host = String(process.env.SMTP_HOST || '').trim();
  const port = Number(process.env.SMTP_PORT || 587);
  const secure = String(process.env.SMTP_SECURE || '').toLowerCase() === 'true' || port === 465;
  const user = String(process.env.SMTP_USER || '').trim();
  const pass = String(process.env.SMTP_PASS || '').trim();
  const from = String(process.env.SMTP_FROM || user || '').trim();
  return { host, port, secure, user, pass, from };
}

function isEmailConfigured() {
  const cfg = getEmailConfig();
  return Boolean(cfg.host && cfg.user && cfg.pass && cfg.from);
}

async function sendPasswordResetEmail({ to, name, token, resetUrl, expiresMinutes = 15 }) {
  const cfg = getEmailConfig();
  if (!cfg.host || !cfg.user || !cfg.pass || !cfg.from) {
    throw new Error('Password reset email delivery is not configured.');
  }

  const transporter = nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    auth: {
      user: cfg.user,
      pass: cfg.pass,
    },
  });

  const displayName = name || 'Team Member';
  const subject = 'Expense Tracker — Password Reset Request';
  const text = [
    `Hello ${displayName},`,
    '',
    'We received a request to reset your Expense Tracker password.',
    '',
    `Single-use reset code/token (expires in ${expiresMinutes} minutes):`,
    token,
    '',
    `Or open this link in your browser/app:`,
    resetUrl,
    '',
    'If you did not request a password reset, you can safely ignore this email.',
  ].join('\n');

  const html = `
    <div style="font-family: Arial, sans-serif; color: #211F3D; line-height: 1.6; max-width: 520px;">
      <h2 style="color: #5145C8; margin-bottom: 8px;">Expense Tracker — Password Reset</h2>
      <p>Hello ${displayName},</p>
      <p>Use the single-use verification token below (or click the reset link) within <strong>${expiresMinutes} minutes</strong>:</p>
      <div style="background: #F4F3FF; border: 1px solid #D8D4FA; border-radius: 10px; padding: 14px; font-family: monospace; font-size: 16px; font-weight: bold; word-break: break-all;">
        ${token}
      </div>
      <p style="margin-top: 16px;">
        <a href="${resetUrl}" style="display: inline-block; background: #5145C8; color: #FFFFFF; padding: 11px 18px; border-radius: 8px; text-decoration: none; font-weight: bold;">Reset Password</a>
      </p>
      <p style="color: #6E748B; font-size: 12px; margin-top: 18px;">
        If you did not request this reset, ignore this message. Your existing password remains unchanged.
      </p>
    </div>
  `;

  await transporter.sendMail({
    from: cfg.from,
    to,
    subject,
    text,
    html,
  });
}

module.exports = {
  isEmailConfigured,
  getEmailConfig,
  sendPasswordResetEmail,
};
