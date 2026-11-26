/**
 * Skrip CLI untuk memverifikasi akun customer secara manual di mode development
 * bila layanan SMTP belum dikonfigurasi.
 * Penggunaan: node scripts/verify-user.js <email>
 */
require('dotenv').config();
const pool = require('../src/db');

async function main() {
  const email = (process.argv[2] || '').trim().toLowerCase();
  if (!email) {
    console.log('Penggunaan: node scripts/verify-user.js <email>');
    process.exit(1);
  }

  try {
    const [rows] = await pool.query('SELECT id, name, email, is_verified, role FROM users WHERE email = ?', [email]);
    if (!rows[0]) {
      console.error(`User dengan email ${email} tidak ditemukan.`);
      process.exit(1);
    }

    const user = rows[0];
    await pool.query('UPDATE users SET is_verified = 1 WHERE id = ?', [user.id]);
    console.log(`Akun ${user.email} (${user.name}) berhasil diverifikasi! Role: ${user.role}`);
  } catch (err) {
    console.error('Error:', err.message);
  } finally {
    process.exit(0);
  }
}

main();
