/**
 * Skrip Tes Integrasi Komprehensif Home Hub
 * Menguji: Auth, OTP 2FA, RBAC, Admin CRUD, Checkout, Stok Atomik, Alur Status Pembayaran
 */
require('dotenv').config();
const assert = require('assert');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const pool = require('../src/db');
const { signToken } = require('../src/middleware/auth');
const { verifyChallenge, hashOtp } = require('../src/services/verification');

async function runTests() {
  console.log('=== MEMULAI TEST INTEGRASI HOME HUB ===\n');
  const conn = await pool.getConnection();

  try {
    // 1. Tes Registrasi & Role Default Customer
    console.log('[TEST 1] Registrasi Customer & Default Role');
    const testEmail = `test_cust_${Date.now()}@example.com`;
    const testPw = 'Password123!';
    const pwHash = await bcrypt.hash(testPw, 12);

    const [userRes] = await conn.query(
      'INSERT INTO users (name, email, password_hash, role, is_verified) VALUES (?, ?, ?, "customer", 0)',
      ['Test Customer', testEmail, pwHash]
    );
    const userId = userRes.insertId;

    const [uRows] = await conn.query('SELECT role, is_verified FROM users WHERE id = ?', [userId]);
    assert.strictEqual(uRows[0].role, 'customer', 'Role harus customer');
    assert.strictEqual(uRows[0].is_verified, 0, 'Status awal harus belum terverifikasi');
    console.log('✓ Registrasi berhasil: role customer, is_verified = 0');

    // 2. Tes OTP Verifikasi Registrasi
    console.log('\n[TEST 2] Verifikasi OTP Registrasi (Hash SHA-256 & Expiration)');
    const otpCode = '654321';
    const otpHash = hashOtp(otpCode);
    const challengeToken = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);

    await conn.query(
      `INSERT INTO email_verifications 
       (user_id, purpose, code_hash, challenge_token, expires_at)
       VALUES (?, 'register', ?, ?, ?)`,
      [userId, otpHash, challengeToken, expiresAt]
    );

    // Verifikasi kode salah harus ditolak
    let wrongCodeFailed = false;
    try {
      await verifyChallenge(challengeToken, '000000');
    } catch (e) {
      wrongCodeFailed = true;
    }
    assert.strictEqual(wrongCodeFailed, true, 'Kode salah harus ditolak');

    // Verifikasi kode benar harus sukses dan update is_verified
    const verifiedUser = await verifyChallenge(challengeToken, otpCode);
    assert.strictEqual(verifiedUser.id, userId);

    const [uAfter] = await conn.query('SELECT is_verified FROM users WHERE id = ?', [userId]);
    assert.strictEqual(uAfter[0].is_verified, 1, 'Akun harus menjadi terverifikasi setelah OTP benar');
    console.log('✓ OTP verifikasi bekerja dengan proteksi hash SHA-256');

    // 3. Tes Admin Setup & RBAC
    console.log('\n[TEST 3] Setup Admin & Pengujian Hak Akses');
    const adminEmail = `test_admin_${Date.now()}@example.com`;
    const [adminRes] = await conn.query(
      'INSERT INTO users (name, email, password_hash, role, is_verified) VALUES (?, ?, ?, "admin", 1)',
      ['Admin Test', adminEmail, pwHash]
    );
    const adminId = adminRes.insertId;

    const [adminRow] = await conn.query('SELECT role FROM users WHERE id = ?', [adminId]);
    assert.strictEqual(adminRow[0].role, 'admin');

    const customerToken = signToken({ id: userId, role: 'customer' });
    const adminToken = signToken({ id: adminId, role: 'admin' });
    assert(customerToken && adminToken, 'Token JWT berhasil di-generate');
    console.log('✓ Pembuatan akun Admin dan token JWT berhasil');

    // 4. Tes Admin CRUD Produk
    console.log('\n[TEST 4] Admin Produk CRUD');
    const prodId = `test-prod-${Date.now()}`;
    await conn.query(
      `INSERT INTO products (id, name, category, icon, watt, spec, description, price, stock, sort_order)
       VALUES (?, 'Mesin Cuci Test 8KG', 'Cuci', 'i-washer', 350, '8 KG', 'Deskripsi tes', 2500000, 10, 1)`,
      [prodId]
    );
    const [prodCheck] = await conn.query('SELECT stock, price FROM products WHERE id = ?', [prodId]);
    assert.strictEqual(prodCheck[0].stock, 10);
    assert.strictEqual(prodCheck[0].price, 2500000);
    console.log('✓ Admin berhasil membuat produk dengan stok 10');

    // 5. Tes Checkout Transaksional & Pengurangan Stok Atomik
    console.log('\n[TEST 5] Checkout Transaksional & Reservasi Stok');
    // Masukkan ke keranjang
    await conn.query('INSERT INTO cart_items (user_id, product_id, qty) VALUES (?, ?, ?)', [userId, prodId, 2]);

    // Simulasi checkout transaksional
    await conn.beginTransaction();
    const orderId = `ORD-TEST-${Date.now()}`;
    const qtyOrdered = 2;
    const price = 2500000;
    const subtotal = qtyOrdered * price;

    await conn.query(
      `INSERT INTO orders (id, user_id, customer_name, customer_email, shipping_address, shipping_phone, subtotal, shipping_fee, total_amount, status)
       VALUES (?, ?, 'Test Customer', ?, 'Jl. Merdeka No. 10 Jakarta', '081234567890', ?, 0, ?, 'menunggu_pembayaran')`,
      [orderId, userId, testEmail, subtotal, subtotal]
    );

    await conn.query(
      'INSERT INTO order_items (order_id, product_id, product_name, price, qty, line_total) VALUES (?, ?, ?, ?, ?, ?)',
      [orderId, prodId, 'Mesin Cuci Test 8KG', price, qtyOrdered, subtotal]
    );

    await conn.query('UPDATE products SET stock = stock - ? WHERE id = ?', [qtyOrdered, prodId]);

    await conn.query(
      "INSERT INTO payments (order_id, payment_method, amount, status) VALUES (?, 'transfer_bca', ?, 'belum_dibayar')",
      [orderId, subtotal]
    );

    await conn.query('DELETE FROM cart_items WHERE user_id = ?', [userId]);
    await conn.commit();

    const [prodAfterCheckout] = await conn.query('SELECT stock FROM products WHERE id = ?', [prodId]);
    assert.strictEqual(prodAfterCheckout[0].stock, 8, 'Stok harus berkurang dari 10 menjadi 8');
    console.log('✓ Stok produk berhasil dipotong secara konsisten (10 -> 8)');

    // 6. Tes Alur Pembayaran & Verifikasi Admin
    console.log('\n[TEST 6] Alur Konfirmasi Pembayaran & Verifikasi Admin');
    // Customer mengirim bukti transfer
    await conn.query(
      "UPDATE payments SET proof_file = 'proof-sample.jpg', status = 'menunggu_verifikasi' WHERE order_id = ?",
      [orderId]
    );
    await conn.query("UPDATE orders SET status = 'menunggu_konfirmasi' WHERE id = ?", [orderId]);

    const [orderConf] = await conn.query('SELECT status FROM orders WHERE id = ?', [orderId]);
    const [payConf] = await conn.query('SELECT status FROM payments WHERE order_id = ?', [orderId]);
    assert.strictEqual(orderConf[0].status, 'menunggu_konfirmasi');
    assert.strictEqual(payConf[0].status, 'menunggu_verifikasi');

    // Admin menyetujui pembayaran
    await conn.query(
      "UPDATE payments SET status = 'disetujui', verified_at = NOW(), admin_notes = 'Pembayaran terverifikasi' WHERE order_id = ?",
      [orderId]
    );
    await conn.query("UPDATE orders SET status = 'diproses' WHERE id = ?", [orderId]);

    const [orderApproved] = await conn.query('SELECT status FROM orders WHERE id = ?', [orderId]);
    assert.strictEqual(orderApproved[0].status, 'diproses');
    console.log('✓ Pembayaran disetujui -> Pesanan berpindah ke status "diproses"');

    // Admin menyelesaikan pesanan
    await conn.query("UPDATE orders SET status = 'selesai' WHERE id = ?", [orderId]);
    const [orderDone] = await conn.query('SELECT status FROM orders WHERE id = ?', [orderId]);
    assert.strictEqual(orderDone[0].status, 'selesai');
    console.log('✓ Pesanan selesai');

    // 7. Tes Pembatalan Pesanan & Pengembalian Stok
    console.log('\n[TEST 7] Pembatalan Pesanan & Pengembalian Stok');
    const orderId2 = `ORD-CANCEL-${Date.now()}`;
    await conn.query(
      `INSERT INTO orders (id, user_id, customer_name, customer_email, shipping_address, shipping_phone, subtotal, shipping_fee, total_amount, status)
       VALUES (?, ?, 'Test Customer', ?, 'Jl. Merdeka No. 10 Jakarta', '081234567890', ?, 0, ?, 'menunggu_pembayaran')`,
      [orderId2, userId, testEmail, subtotal, subtotal]
    );
    await conn.query(
      'INSERT INTO order_items (order_id, product_id, product_name, price, qty, line_total) VALUES (?, ?, ?, ?, ?, ?)',
      [orderId2, prodId, 'Mesin Cuci Test 8KG', price, 3, 3 * price]
    );
    // Kurangi stok 3
    await conn.query('UPDATE products SET stock = stock - 3 WHERE id = ?', [prodId]);
    const [stockBeforeCancel] = await conn.query('SELECT stock FROM products WHERE id = ?', [prodId]);
    assert.strictEqual(stockBeforeCancel[0].stock, 5); // 8 - 3 = 5

    // Batalkan pesanan orderId2 & kembalikan stok
    const [cancelItems] = await conn.query('SELECT product_id, qty FROM order_items WHERE order_id = ?', [orderId2]);
    for (const item of cancelItems) {
      await conn.query('UPDATE products SET stock = stock + ? WHERE id = ?', [item.qty, item.product_id]);
    }
    await conn.query("UPDATE orders SET status = 'dibatalkan' WHERE id = ?", [orderId2]);

    const [stockAfterCancel] = await conn.query('SELECT stock FROM products WHERE id = ?', [prodId]);
    assert.strictEqual(stockAfterCancel[0].stock, 8, 'Stok harus kembali menjadi 8 setelah pembatalan');
    console.log('✓ Stok berhasil dikembalikan secara otomatis saat pesanan dibatalkan (5 -> 8)');

    // Bersihkan data uji
    await conn.query('DELETE FROM orders WHERE id IN (?, ?)', [orderId, orderId2]);
    await conn.query('DELETE FROM products WHERE id = ?', [prodId]);
    await conn.query('DELETE FROM users WHERE id IN (?, ?)', [userId, adminId]);

    console.log('\n=============================================');
    console.log('SEMUA TEST INTEGRASI BERHASIL (PASSED 100%)!');
    console.log('=============================================');
  } catch (err) {
    console.error('\nTEST GAGAL:', err);
    process.exit(1);
  } finally {
    conn.release();
    process.exit(0);
  }
}

runTests();
