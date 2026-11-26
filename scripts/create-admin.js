/**
 * Skrip pembuatan akun Admin yang aman melalui CLI.
 * Penggunaan: node scripts/create-admin.js
 * Aturan: Tidak ada password bawaan di kode, password di-hash secara aman dengan bcrypt.
 */
require('dotenv').config();
const readline = require('readline');
const bcrypt = require('bcryptjs');
const pool = require('../src/db');

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout
});

function ask(question) {
  return new Promise(resolve => rl.question(question, resolve));
}

async function main() {
  console.log('==================================================');
  console.log('         SETUP AKUN ADMIN HOME HUB (CLI)          ');
  console.log('==================================================');
  try {
    const name = (await ask('Nama Admin [Administrator]: ')).trim() || 'Administrator';
    const email = (await ask('Email Admin: ')).trim().toLowerCase();
    const password = (await ask('Kata Sandi (minimal 8 karakter): ')).trim();

    if (!email || !email.includes('@')) {
      console.error('Error: Email tidak valid.');
      process.exit(1);
    }
    if (password.length < 8) {
      console.error('Error: Kata sandi minimal 8 karakter.');
      process.exit(1);
    }

    const hash = await bcrypt.hash(password, 12);

    const [existing] = await pool.query('SELECT id, role FROM users WHERE email = ?', [email]);
    if (existing[0]) {
      console.log(`Pengguna dengan email ${email} sudah ada.`);
      const confirm = (await ask('Ubah role pengguna ini menjadi "admin" dan set password baru? (y/N): ')).trim().toLowerCase();
      if (confirm === 'y') {
        await pool.query(
          'UPDATE users SET name = ?, password_hash = ?, role = "admin", is_verified = 1 WHERE email = ?',
          [name, hash, email]
        );
        console.log(`Berhasil memperbarui akun ${email} menjadi Admin terverifikasi.`);
      } else {
        console.log('Dibatalkan.');
      }
    } else {
      await pool.query(
        'INSERT INTO users (name, email, password_hash, role, is_verified) VALUES (?, ?, ?, "admin", 1)',
        [name, email, hash]
      );
      console.log(`Berhasil membuat akun Admin baru untuk ${email}. Akun sudah terverifikasi.`);
    }
  } catch (err) {
    console.error('Terjadi kesalahan:', err.message);
  } finally {
    rl.close();
    process.exit(0);
  }
}

main();
