const crypto = require('crypto');
const pool = require('../db');
const { sendVerificationEmail } = require('./email');

function hashOtp(code) {
  return crypto.createHash('sha256').update(String(code).trim()).digest('hex');
}

function generateNumericCode(digits = 6) {
  const min = Math.pow(10, digits - 1);
  const max = Math.pow(10, digits) - 1;
  return String(crypto.randomInt(min, max + 1));
}

function generateChallengeToken() {
  return crypto.randomBytes(32).toString('hex');
}

/**
 * Buat dan kirim kode verifikasi untuk user.
 */
async function createAndSendVerification(user, purpose) {
  const code = generateNumericCode(6);
  const codeHash = hashOtp(code);
  const challengeToken = generateChallengeToken();
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000); // 10 menit

  await pool.query(
    `INSERT INTO email_verifications 
      (user_id, purpose, code_hash, challenge_token, expires_at)
     VALUES (?, ?, ?, ?, ?)`,
    [user.id, purpose, codeHash, challengeToken, expiresAt]
  );

  const emailResult = await sendVerificationEmail({
    to: user.email,
    name: user.name,
    code,
    purpose
  });

  return {
    challengeToken,
    purpose,
    isDevMode: emailResult.devMode,
    devCode: emailResult.devMode ? code : undefined
  };
}

/**
 * Verifikasi kode OTP dengan challenge token.
 */
async function verifyChallenge(challengeToken, rawCode) {
  const code = String(rawCode || '').trim();
  if (!challengeToken || typeof challengeToken !== 'string') {
    throw { status: 400, message: 'Challenge token verifikasi tidak valid.' };
  }
  if (!/^\d{6}$/.test(code)) {
    throw { status: 400, message: 'Kode verifikasi harus berupa 6 digit angka.' };
  }

  const [rows] = await pool.query(
    `SELECT ev.*, u.id AS u_id, u.name AS u_name, u.email AS u_email, u.role AS u_role, u.is_verified AS u_verified
     FROM email_verifications ev
     JOIN users u ON u.id = ev.user_id
     WHERE ev.challenge_token = ?`,
    [challengeToken]
  );

  const record = rows[0];
  if (!record) {
    throw { status: 400, message: 'Sesi verifikasi tidak ditemukan atau sudah kedaluwarsa.' };
  }

  if (record.consumed_at) {
    throw { status: 400, message: 'Kode verifikasi ini sudah pernah digunakan.' };
  }

  if (new Date(record.expires_at) < new Date()) {
    throw { status: 400, message: 'Kode verifikasi telah kedaluwarsa. Silakan minta kode baru.' };
  }

  if (record.attempts >= record.max_attempts) {
    throw { status: 400, message: 'Batas percobaan habis. Silakan kirim ulang kode verifikasi baru.' };
  }

  const inputHash = hashOtp(code);
  if (inputHash !== record.code_hash) {
    await pool.query(
      'UPDATE email_verifications SET attempts = attempts + 1 WHERE id = ?',
      [record.id]
    );
    const sisa = record.max_attempts - (record.attempts + 1);
    throw {
      status: 400,
      message: sisa > 0
        ? `Kode verifikasi salah. Sisa percobaan: ${sisa}.`
        : 'Kode verifikasi salah. Batas percobaan habis, silakan minta kode baru.'
    };
  }

  // Sukses: tandai consumed
  await pool.query(
    'UPDATE email_verifications SET consumed_at = NOW() WHERE id = ?',
    [record.id]
  );

  // Jika tujuan registrasi, perbarui status user menjadi terverifikasi
  if (record.purpose === 'register' && !record.u_verified) {
    await pool.query('UPDATE users SET is_verified = 1 WHERE id = ?', [record.u_id]);
  }

  return {
    id: record.u_id,
    name: record.u_name,
    email: record.u_email,
    role: record.u_role
  };
}

/**
 * Kirim ulang kode verifikasi baru untuk challenge yang belum selesai.
 */
async function resendVerification(challengeToken) {
  if (!challengeToken || typeof challengeToken !== 'string') {
    throw { status: 400, message: 'Challenge token verifikasi tidak valid.' };
  }

  const [rows] = await pool.query(
    `SELECT ev.*, u.id AS u_id, u.name AS u_name, u.email AS u_email
     FROM email_verifications ev
     JOIN users u ON u.id = ev.user_id
     WHERE ev.challenge_token = ?`,
    [challengeToken]
  );

  const record = rows[0];
  if (!record || record.consumed_at) {
    throw { status: 400, message: 'Sesi verifikasi tidak valid untuk pengiriman ulang.' };
  }

  // Batasi pengiriman ulang: minimal jeda 60 detik dari pembuatan sebelumnya
  const lastCreated = new Date(record.created_at).getTime();
  const elapsed = (Date.now() - lastCreated) / 1000;
  if (elapsed < 60) {
    const tunggu = Math.ceil(60 - elapsed);
    throw { status: 429, message: `Harap tunggu ${tunggu} detik sebelum meminta kode baru.` };
  }

  const newCode = generateNumericCode(6);
  const newHash = hashOtp(newCode);
  const newExpiresAt = new Date(Date.now() + 10 * 60 * 1000);

  await pool.query(
    `UPDATE email_verifications 
     SET code_hash = ?, attempts = 0, expires_at = ?, created_at = NOW() 
     WHERE id = ?`,
    [newHash, newExpiresAt, record.id]
  );

  const emailResult = await sendVerificationEmail({
    to: record.u_email,
    name: record.u_name,
    code: newCode,
    purpose: record.purpose
  });

  return {
    ok: true,
    isDevMode: emailResult.devMode,
    devCode: emailResult.devMode ? newCode : undefined,
    message: emailResult.devMode
      ? 'Mode pengembangan lokal: Kode verifikasi baru telah dibuat.'
      : 'Kode verifikasi baru telah dikirim ke email Anda.'
  };
}

module.exports = {
  createAndSendVerification,
  verifyChallenge,
  resendVerification,
  hashOtp
};
