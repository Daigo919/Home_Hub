const express = require('express');
const bcrypt = require('bcryptjs');
const rateLimit = require('express-rate-limit');
const pool = require('../db');
const { COOKIE_NAME, cookieOptions, signToken, requireAuth } = require('../middleware/auth');
const {
  createAndSendVerification,
  verifyChallenge,
  resendVerification
} = require('../services/verification');

const router = express.Router();

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 50,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Terlalu banyak percobaan. Harap tunggu beberapa menit.' }
});

const verifyLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 50,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Terlalu banyak percobaan verifikasi. Harap tunggu beberapa saat.' }
});

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function publicUser(u) {
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role || 'customer'
  };
}

// POST /api/auth/register
// Registrasi publik selalu role "customer" dan butuh verifikasi email
router.post('/register', authLimiter, async (req, res, next) => {
  try {
    const name = String(req.body.name || '').trim();
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');

    if (name.length < 2 || name.length > 80) {
      return res.status(400).json({ error: 'Nama harus 2 sampai 80 karakter.' });
    }
    if (!EMAIL_RE.test(email) || email.length > 190) {
      return res.status(400).json({ error: 'Format email tidak valid.' });
    }
    if (password.length < 8 || password.length > 72) {
      return res.status(400).json({ error: 'Kata sandi harus 8 sampai 72 karakter.' });
    }

    const hash = await bcrypt.hash(password, 12);
    let result;
    try {
      [result] = await pool.query(
        'INSERT INTO users (name, email, password_hash, role, is_verified) VALUES (?, ?, ?, ?, ?)',
        [name, email, hash, 'customer', 0]
      );
    } catch (err) {
      if (err.code === 'ER_DUP_ENTRY') {
        return res.status(409).json({ error: 'Email sudah terdaftar.' });
      }
      throw err;
    }

    const user = { id: result.insertId, name, email, role: 'customer' };

    try {
      const verification = await createAndSendVerification(user, 'register');
      return res.status(201).json({
        requiresVerification: true,
        purpose: 'register',
        challengeToken: verification.challengeToken,
        email: user.email,
        isDevMode: verification.isDevMode,
        devCode: verification.devCode,
        message: verification.isDevMode
          ? 'Mode pengujian lokal: Layanan email SMTP tidak aktif. Silakan gunakan kode verifikasi sementara.'
          : 'Registrasi berhasil. Kode verifikasi 6 digit telah dikirim ke email Anda.'
      });
    } catch (emailErr) {
      return res.status(500).json({
        error: emailErr.message || 'Gagal mengirim email verifikasi.'
      });
    }
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/login
// Setiap login membutuhkan password benar + kode verifikasi 2FA yang dikirim ke email
router.post('/login', authLimiter, async (req, res, next) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');

    if (!email || !password) {
      return res.status(400).json({ error: 'Email dan kata sandi wajib diisi.' });
    }

    const [rows] = await pool.query(
      'SELECT id, name, email, password_hash, role, is_verified FROM users WHERE email = ?',
      [email]
    );
    const user = rows[0];
    const ok = user && (await bcrypt.compare(password, user.password_hash));
    if (!ok) {
      return res.status(401).json({ error: 'Email atau kata sandi salah.' });
    }

    // Jika akun belum menyelesaikan verifikasi registrasi awal
    if (!user.is_verified) {
      try {
        const verification = await createAndSendVerification(user, 'register');
        return res.json({
          requiresVerification: true,
          purpose: 'register',
          challengeToken: verification.challengeToken,
          email: user.email,
          isDevMode: verification.isDevMode,
          devCode: verification.devCode,
          message: verification.isDevMode
            ? 'Akun belum diverifikasi. Mode lokal aktif, silakan masukkan kode verifikasi.'
            : 'Akun Anda belum terverifikasi. Kami telah mengirimkan kode verifikasi baru ke email Anda.'
        });
      } catch (emailErr) {
        return res.status(500).json({
          error: 'Gagal mengirim email verifikasi: ' + emailErr.message
        });
      }
    }

    // Akun sudah terverifikasi: kirim kode 2FA untuk login
    try {
      const verification = await createAndSendVerification(user, 'login');
      return res.json({
        requiresVerification: true,
        purpose: 'login',
        challengeToken: verification.challengeToken,
        email: user.email,
        isDevMode: verification.isDevMode,
        devCode: verification.devCode,
        message: verification.isDevMode
          ? 'Mode pengujian lokal: Gunakan kode verifikasi 2FA berikut untuk masuk.'
          : 'Kode verifikasi masuk telah dikirim ke email Anda.'
      });
    } catch (emailErr) {
      return res.status(500).json({
        error: 'Gagal mengirim kode verifikasi masuk: ' + emailErr.message
      });
    }
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/verify
// Memverifikasi kode 6 digit dan membuat sesi cookie JWT jika valid
router.post('/verify', verifyLimiter, async (req, res, next) => {
  try {
    const { challengeToken, code } = req.body;
    const user = await verifyChallenge(challengeToken, code);

    // Buat sesi login
    res.cookie(COOKIE_NAME, signToken(user), cookieOptions());
    res.json({
      ok: true,
      user: publicUser(user),
      message: 'Verifikasi berhasil. Anda telah masuk.'
    });
  } catch (err) {
    if (err.status) {
      return res.status(err.status).json({ error: err.message });
    }
    next(err);
  }
});

// POST /api/auth/resend
// Mengirim ulang kode verifikasi untuk challenge yang masih aktif
router.post('/resend', verifyLimiter, async (req, res, next) => {
  try {
    const { challengeToken } = req.body;
    const result = await resendVerification(challengeToken);
    res.json(result);
  } catch (err) {
    if (err.status) {
      return res.status(err.status).json({ error: err.message });
    }
    next(err);
  }
});

// POST /api/auth/logout
router.post('/logout', (req, res) => {
  res.clearCookie(COOKIE_NAME, { ...cookieOptions(), maxAge: undefined });
  res.json({ ok: true, message: 'Berhasil keluar.' });
});

// GET /api/auth/me
router.get('/me', requireAuth, async (req, res, next) => {
  try {
    const [rows] = await pool.query(
      'SELECT id, name, email, role, is_verified FROM users WHERE id = ?',
      [req.userId]
    );
    if (!rows[0]) return res.status(401).json({ error: 'Akun tidak ditemukan.' });
    res.json({ user: publicUser(rows[0]) });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
