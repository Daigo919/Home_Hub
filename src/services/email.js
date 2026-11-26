const nodemailer = require('nodemailer');

function isEmailConfigured() {
  return Boolean(process.env.EMAIL_HOST && process.env.EMAIL_PORT && process.env.EMAIL_USER);
}

function createTransporter() {
  if (!isEmailConfigured()) return null;

  return nodemailer.createTransport({
    host: process.env.EMAIL_HOST,
    port: Number(process.env.EMAIL_PORT),
    secure: process.env.EMAIL_SECURE === 'true' || Number(process.env.EMAIL_PORT) === 465,
    auth: {
      user: process.env.EMAIL_USER,
      pass: process.env.EMAIL_PASS
    }
  });
}

/**
 * Mengirimkan email kode verifikasi.
 * Catatan keamanan: Jangan pernah mencatat kode verifikasi atau password ke log konsol.
 */
async function sendVerificationEmail({ to, name, code, purpose }) {
  // Jika kredensial email belum dikonfigurasi di .env, aktifkan mode dev aman
  // Sistem secara transparan menyatakan email tidak dikirim lewat SMTP
  if (!isEmailConfigured()) {
    return {
      delivered: false,
      devMode: true,
      message: 'Mode pengembangan lokal aktif (SMTP belum dikonfigurasi di .env).'
    };
  }

  const transporter = createTransporter();
  const from = process.env.EMAIL_FROM || 'Home Hub <no-reply@homehub.local>';
  const actionLabel = purpose === 'register' ? 'Pendaftaran Akun' : 'Masuk ke Akun (2FA)';

  const textBody = `Halo ${name || 'Pelanggan'},\n\n`
    + `Kode verifikasi ${actionLabel} Home Hub Anda adalah: ${code}\n\n`
    + `Kode ini berlaku selama 10 menit. Jangan berikan kode ini kepada siapa pun.\n\n`
    + `Jika Anda tidak meminta kode ini, abaikan email ini.\n\nSalam,\nTim Home Hub`;

  const htmlBody = `
    <div style="font-family: Arial, sans-serif; max-width: 520px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 8px;">
      <h2 style="color: #0f172a; margin-top: 0;">Home<span style="color: #0d9488;">Hub</span></h2>
      <p style="color: #334155; font-size: 15px;">Halo <strong>${name || 'Pelanggan'}</strong>,</p>
      <p style="color: #334155; font-size: 15px;">Gunakan kode verifikasi berikut untuk <strong>${actionLabel}</strong> di Home Hub:</p>
      <div style="margin: 24px 0; text-align: center;">
        <span style="display: inline-block; font-size: 32px; font-weight: 700; letter-spacing: 6px; padding: 12px 24px; background: #f1f5f9; border-radius: 6px; color: #0f172a; font-family: monospace;">${code}</span>
      </div>
      <p style="color: #64748b; font-size: 13px;">Kode ini berlaku selama <strong>10 menit</strong> dan hanya dapat digunakan satu kali. Demi keamanan akun Anda, jangan berikan kode ini kepada siapapun.</p>
      <hr style="border: 0; border-top: 1px solid #e2e8f0; margin: 24px 0;">
      <p style="color: #94a3b8; font-size: 12px; margin-bottom: 0;">Home Hub - Solusi Peralatan Rumah Tangga Nyaman & Hemat Listrik</p>
    </div>
  `;

  try {
    await transporter.sendMail({
      from,
      to,
      subject: `[Home Hub] Kode Verifikasi ${actionLabel}`,
      text: textBody,
      html: htmlBody
    });
    return { delivered: true, devMode: false };
  } catch (err) {
    console.error('Koneksi/otentikasi SMTP bermasalah:', err.message);
    const error = new Error('Gagal mengirim email verifikasi. Pastikan kredensial SMTP di .env benar, atau kosongkan EMAIL_HOST di .env untuk mode lokal.');
    error.code = 'EMAIL_SEND_FAILED';
    throw error;
  }
}

module.exports = {
  isEmailConfigured,
  sendVerificationEmail
};
