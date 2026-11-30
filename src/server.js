require('dotenv').config();
const path = require('path');
const express = require('express');
const cookieParser = require('cookie-parser');
const pool = require('./db');
const jwt = require('jsonwebtoken');
const { COOKIE_NAME, cookieOptions, requireAdminPage } = require('./middleware/auth');

if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
  console.error('JWT_SECRET belum diisi di file .env (minimal 32 karakter). Lihat README.md.');
  process.exit(1);
}

const app = express();
app.disable('x-powered-by');

app.use(express.json({ limit: '10kb' }));
app.use(cookieParser());

app.get('/api/health', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ ok: true, database: 'terhubung' });
  } catch (err) {
    res.status(500).json({ ok: false, database: 'gagal terhubung', detail: err.code });
  }
});

app.use('/api/auth', require('./routes/auth'));
app.use('/api/products', require('./routes/products'));
app.use('/api/cart', require('./routes/cart'));
app.use('/api/orders', require('./routes/orders'));
app.use('/api/admin', require('./routes/admin'));
app.use('/api', (req, res) => res.status(404).json({ error: 'Endpoint tidak ditemukan.' }));

// Landing page adalah halaman publik. Customer dan Admin masuk ke halaman role masing-masing.
app.get('/', (req, res) => {
  const token = req.cookies[COOKIE_NAME];
  if (token) {
    try {
      const payload = jwt.verify(token, process.env.JWT_SECRET);
      return res.redirect((payload.role || 'customer') === 'admin' ? '/admin' : '/shop');
    } catch {
      res.clearCookie(COOKIE_NAME, cookieOptions());
    }
  }
  res.sendFile(path.join(__dirname, '..', 'public', 'index.html'));
});

app.get(['/signin', '/signup'], (req, res) => {
  const token = req.cookies[COOKIE_NAME];
  if (token) {
    try {
      const payload = jwt.verify(token, process.env.JWT_SECRET);
      return res.redirect((payload.role || 'customer') === 'admin' ? '/admin' : '/shop');
    } catch {
      res.clearCookie(COOKIE_NAME, cookieOptions());
    }
  }
  const file = req.path === '/signup' ? 'signup.html' : 'signin.html';
  res.sendFile(path.join(__dirname, '..', 'public', file));
});

app.get(['/shop', '/shop.html'], (req, res) => {
  const token = req.cookies[COOKIE_NAME];
  if (!token) return res.redirect('/');
  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET);
    if ((payload.role || 'customer') === 'admin') return res.redirect('/admin');
    return res.sendFile(path.join(__dirname, '..', 'public', 'shop.html'));
  } catch {
    res.clearCookie(COOKIE_NAME, cookieOptions());
    return res.redirect('/');
  }
});

// Halaman Admin hanya disajikan untuk sesi Admin yang sah.
app.get(['/admin', '/admin.html'], requireAdminPage, (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'public', 'admin.html'));
});

// Bukti pembayaran lama di public/uploads tidak boleh diakses secara statis.
app.use('/uploads', (req, res) => res.status(404).json({ error: 'Bukti pembayaran tidak ditemukan.' }));

// Halaman web (front end) disajikan dari folder public/
// Hanya isi folder ini yang bisa dibuka dari browser; .env dan kode server tidak ikut.
app.use(express.static(path.join(__dirname, '..', 'public')));

// Penanganan error terakhir: detail hanya ke konsol, bukan ke pengguna
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: 'Terjadi kesalahan pada server.' });
});

const port = Number(process.env.PORT) || 8080;
app.listen(port, () => console.log(`Home Hub berjalan di http://localhost:${port}`));
