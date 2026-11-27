const path = require('path');
const fs = require('fs/promises');
const crypto = require('crypto');
const express = require('express');
const multer = require('multer');
const pool = require('../db');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();
router.use(requireAuth);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 }, // 5 MB
  fileFilter: (req, file, cb) => {
    const allowed = ['.jpg', '.jpeg', '.png', '.webp', '.pdf'];
    const ext = path.extname(file.originalname).toLowerCase();
    if (allowed.includes(ext) && ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'].includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Format file tidak didukung. Unggah gambar (JPG, PNG, WebP) atau PDF.'));
    }
  }
});

const privateUploadDir = path.join(__dirname, '..', '..', 'uploads', 'payment-proofs');

function detectProofType(buffer) {
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return '.png';
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return '.jpg';
  if (buffer.length >= 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') return '.webp';
  if (buffer.length >= 5 && buffer.toString('ascii', 0, 5) === '%PDF-') return '.pdf';
  return null;
}

async function expirePendingOrders() {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [orders] = await conn.query(
      `SELECT id FROM orders
       WHERE status = 'menunggu_pembayaran' AND expires_at IS NOT NULL AND expires_at <= NOW()
       FOR UPDATE`
    );
    for (const order of orders) {
      const [items] = await conn.query('SELECT product_id, qty FROM order_items WHERE order_id = ?', [order.id]);
      for (const item of items) {
        await conn.query('UPDATE products SET stock = stock + ? WHERE id = ?', [item.qty, item.product_id]);
      }
      await conn.query("UPDATE orders SET status = 'dibatalkan', updated_at = NOW() WHERE id = ?", [order.id]);
      await conn.query(
        "UPDATE payments SET status = 'ditolak', admin_notes = 'Pesanan kedaluwarsa; stok dikembalikan', updated_at = NOW() WHERE order_id = ?",
        [order.id]
      );
    }
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

async function sendPaymentProof(req, res, next, adminOnly = false) {
  try {
    const [rows] = await pool.query(
      `SELECT p.proof_file, o.user_id FROM payments p JOIN orders o ON o.id = p.order_id
       WHERE p.order_id = ? AND p.proof_file IS NOT NULL`,
      [req.params.id]
    );
    const proof = rows[0];
    if (!proof) return res.status(404).json({ error: 'Bukti pembayaran tidak ditemukan.' });
    if (!adminOnly && req.userRole !== 'admin' && Number(proof.user_id) !== Number(req.userId)) {
      return res.status(404).json({ error: 'Bukti pembayaran tidak ditemukan.' });
    }
    const filename = path.basename(proof.proof_file);
    const absolutePath = path.join(privateUploadDir, filename);
    await fs.access(absolutePath);
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Cache-Control', 'private, no-store');
    res.sendFile(absolutePath);
  } catch (err) {
    if (err.code === 'ENOENT') return res.status(404).json({ error: 'Bukti pembayaran tidak ditemukan.' });
    next(err);
  }
}

function generateOrderId() {
  const ts = Date.now().toString(36).toUpperCase();
  const rand = Math.floor(1000 + Math.random() * 9000);
  return `ORD-${ts}-${rand}`;
}

// POST /api/orders/checkout
// Membuat pesanan dari isi keranjang, mereservasi/mengurangi stok di dalam database transaction
router.post('/checkout', async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const shippingAddress = String(req.body.shippingAddress || '').trim();
    const shippingPhone = String(req.body.shippingPhone || '').trim();
    const paymentMethod = String(req.body.paymentMethod || '').trim();
    const notes = String(req.body.notes || '').trim();
    await expirePendingOrders();

    if (shippingAddress.length < 5) {
      return res.status(400).json({ error: 'Alamat pengiriman harus diisi lengkap (minimal 5 karakter).' });
    }
    if (shippingPhone.length < 8 || shippingPhone.length > 25) {
      return res.status(400).json({ error: 'Nomor telepon pengiriman tidak valid (minimal 8 digit).' });
    }
    if (!['transfer_bca', 'transfer_mandiri', 'transfer_bri', 'qris'].includes(paymentMethod)) {
      return res.status(400).json({ error: 'Pilih metode pembayaran yang tersedia.' });
    }

    await conn.beginTransaction();

    // 1. Ambil data user
    const [userRows] = await conn.query('SELECT name, email FROM users WHERE id = ?', [req.userId]);
    const user = userRows[0];
    if (!user) {
      await conn.rollback();
      return res.status(401).json({ error: 'Akun tidak ditemukan.' });
    }

    // 2. Ambil data item di keranjang dengan FOR UPDATE untuk mencegah race condition stok
    const [cartItems] = await conn.query(
      `SELECT c.product_id, c.qty, p.name, p.price, p.stock
       FROM cart_items c
       JOIN products p ON p.id = c.product_id
       WHERE c.user_id = ?
       FOR UPDATE`,
      [req.userId]
    );

    if (cartItems.length === 0) {
      await conn.rollback();
      return res.status(400).json({ error: 'Keranjang belanja Anda masih kosong.' });
    }

    // 3. Validasi stok untuk semua item
    for (const item of cartItems) {
      if (item.qty > item.stock) {
        await conn.rollback();
        return res.status(400).json({
          error: `Stok produk "${item.name}" tidak mencukupi (tersedia: ${item.stock}, di keranjang: ${item.qty}).`
        });
      }
    }

    // 4. Hitung subtotal dan total
    const subtotal = cartItems.reduce((sum, item) => sum + (item.qty * item.price), 0);
    const shippingFee = 0; // Bebas ongkir
    const totalAmount = subtotal + shippingFee;
    const orderId = generateOrderId();

    // 5. Masukkan ke tabel orders
    await conn.query(
      `INSERT INTO orders 
        (id, user_id, customer_name, customer_email, shipping_address, shipping_phone, subtotal, shipping_fee, total_amount, status, notes, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'menunggu_pembayaran', ?, DATE_ADD(NOW(), INTERVAL 24 HOUR))`,
      [
        orderId,
        req.userId,
        user.name,
        user.email,
        shippingAddress,
        shippingPhone,
        subtotal,
        shippingFee,
        totalAmount,
        notes || null
      ]
    );

    // 6. Masukkan item ke order_items & kurangi stok produk
    for (const item of cartItems) {
      const lineTotal = item.qty * item.price;
      await conn.query(
        `INSERT INTO order_items (order_id, product_id, product_name, price, qty, line_total)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [orderId, item.product_id, item.name, item.price, item.qty, lineTotal]
      );

      await conn.query(
        'UPDATE products SET stock = stock - ? WHERE id = ?',
        [item.qty, item.product_id]
      );
    }

    // 7. Masukkan rekaman ke tabel payments
    await conn.query(
      `INSERT INTO payments (order_id, payment_method, amount, status)
       VALUES (?, ?, ?, 'belum_dibayar')`,
      [orderId, paymentMethod, totalAmount]
    );

    // 8. Kosongkan keranjang belanja pengguna
    await conn.query('DELETE FROM cart_items WHERE user_id = ?', [req.userId]);

    await conn.commit();

    res.status(201).json({
      ok: true,
      orderId,
      totalAmount,
      status: 'menunggu_pembayaran',
      message: 'Pesanan berhasil dibuat. Silakan lakukan pembayaran dan unggah bukti transfer.'
    });
  } catch (err) {
    await conn.rollback();
    next(err);
  } finally {
    conn.release();
  }
});

// GET /api/orders
// Daftar pesanan milik pengguna yang sedang masuk
router.get('/', async (req, res, next) => {
  try {
    await expirePendingOrders();
    const [rows] = await pool.query(
      `SELECT o.*, p.status AS payment_status, p.payment_method, p.proof_file, p.admin_notes
       FROM orders o
       LEFT JOIN payments p ON p.order_id = o.id
       WHERE o.user_id = ?
       ORDER BY o.created_at DESC`,
      [req.userId]
    );
    res.json({ orders: rows });
  } catch (err) {
    next(err);
  }
});

// GET /api/orders/:id
// Rincian satu pesanan
router.get('/:id', async (req, res, next) => {
  try {
    await expirePendingOrders();
    const [orderRows] = await pool.query('SELECT * FROM orders WHERE id = ?', [req.params.id]);
    const order = orderRows[0];
    if (!order) {
      return res.status(404).json({ error: 'Pesanan tidak ditemukan.' });
    }

    // Pembatasan: Customer hanya boleh melihat pesanannya sendiri (kecuali role admin)
    if (req.userRole !== 'admin' && order.user_id !== req.userId) {
      return res.status(403).json({ error: 'Akses ditolak.' });
    }

    const [items] = await pool.query(
      `SELECT oi.*, p.icon, p.category 
       FROM order_items oi
       LEFT JOIN products p ON p.id = oi.product_id
       WHERE oi.order_id = ?`,
      [order.id]
    );

    const [payments] = await pool.query('SELECT * FROM payments WHERE order_id = ?', [order.id]);

    res.json({
      order,
      items,
      payment: payments[0] || null
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/orders/:id/payment-proof: berkas privat, hanya pemilik atau Admin
router.get('/:id/payment-proof', (req, res, next) => sendPaymentProof(req, res, next));

// POST /api/orders/:id/payment-proof: unggah bukti privat, tidak disimpan di public/
router.post('/:id/payment-proof', (req, res, next) => {
  upload.single('proofFile')(req, res, async err => {
    if (err) return res.status(400).json({ error: err.message });
    if (!req.file) return res.status(400).json({ error: 'Pilih file bukti pembayaran terlebih dahulu.' });

    const extension = detectProofType(req.file.buffer);
    const allowedExtension = path.extname(req.file.originalname).toLowerCase();
    if (!extension || (allowedExtension === '.jpeg' ? '.jpg' : allowedExtension) !== extension) {
      return res.status(400).json({ error: 'Isi file tidak sesuai format JPG, PNG, WebP, atau PDF.' });
    }

    const conn = await pool.getConnection();
    let writtenPath = null;
    let oldProof = null;
    try {
      await expirePendingOrders();
      await conn.beginTransaction();
      const [orderRows] = await conn.query('SELECT * FROM orders WHERE id = ? FOR UPDATE', [req.params.id]);
      const order = orderRows[0];
      if (!order) {
        await conn.rollback();
        return res.status(404).json({ error: 'Pesanan tidak ditemukan.' });
      }
      if (Number(order.user_id) !== Number(req.userId)) {
        await conn.rollback();
        return res.status(404).json({ error: 'Pesanan tidak ditemukan.' });
      }
      if (!['menunggu_pembayaran'].includes(order.status) || (order.expires_at && new Date(order.expires_at) <= new Date())) {
        await conn.rollback();
        return res.status(400).json({ error: 'Pesanan tidak lagi menerima bukti pembayaran.' });
      }
      const [paymentRows] = await conn.query('SELECT * FROM payments WHERE order_id = ? FOR UPDATE', [order.id]);
      const payment = paymentRows[0];
      if (!payment || !['belum_dibayar', 'ditolak'].includes(payment.status)) {
        await conn.rollback();
        return res.status(400).json({ error: 'Pembayaran sedang diperiksa atau sudah disetujui.' });
      }

      const notes = String(req.body.notes || '').trim().slice(0, 500);
      const proofFileName = `${crypto.randomUUID()}${extension}`;
      await fs.mkdir(privateUploadDir, { recursive: true });
      writtenPath = path.join(privateUploadDir, proofFileName);
      await fs.writeFile(writtenPath, req.file.buffer, { flag: 'wx', mode: 0o600 });
      oldProof = payment.proof_file;

      await conn.query(
        `UPDATE payments SET proof_file = ?, status = 'menunggu_verifikasi', notes = ?, admin_notes = NULL,
          verified_at = NULL, updated_at = NOW() WHERE order_id = ?`,
        [proofFileName, notes || null, order.id]
      );
      await conn.query(
        `UPDATE orders SET status = 'menunggu_konfirmasi', expires_at = NULL, updated_at = NOW() WHERE id = ?`,
        [order.id]
      );
      await conn.commit();
      writtenPath = null;

      if (oldProof && oldProof !== proofFileName) {
        fs.unlink(path.join(privateUploadDir, path.basename(oldProof))).catch(() => {});
      }
      res.json({
        ok: true,
        message: 'Bukti pembayaran berhasil dikirim. Menunggu verifikasi Admin.',
        proofFile: `/api/orders/${encodeURIComponent(order.id)}/payment-proof`
      });
    } catch (e) {
      await conn.rollback();
      if (writtenPath) await fs.unlink(writtenPath).catch(() => {});
      next(e);
    } finally {
      conn.release();
    }
  });
});

// POST /api/orders/:id/cancel
// Customer atau Admin membatalkan pesanan (dan stok dikembalikan ke database)
router.post('/:id/cancel', async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    const [orderRows] = await conn.query('SELECT * FROM orders WHERE id = ? FOR UPDATE', [req.params.id]);
    const order = orderRows[0];
    if (!order) {
      await conn.rollback();
      return res.status(404).json({ error: 'Pesanan tidak ditemukan.' });
    }

    if (req.userRole !== 'admin' && Number(order.user_id) !== Number(req.userId)) {
      await conn.rollback();
      return res.status(404).json({ error: 'Pesanan tidak ditemukan.' });
    }

    // Hanya pesanan yang belum diproses/selesai/dibatalkan yang boleh dibatalkan
    if (order.status === 'selesai' || order.status === 'dibatalkan') {
      await conn.rollback();
      return res.status(400).json({ error: `Pesanan yang sudah ${order.status} tidak dapat dibatalkan.` });
    }
    if (req.userRole !== 'admin' && !['menunggu_pembayaran', 'menunggu_konfirmasi'].includes(order.status)) {
      await conn.rollback();
      return res.status(400).json({ error: 'Customer hanya dapat membatalkan pesanan sebelum diproses.' });
    }

    // Kembalikan stok untuk semua item pesanan
    const [items] = await conn.query('SELECT product_id, qty FROM order_items WHERE order_id = ?', [order.id]);
    for (const item of items) {
      await conn.query('UPDATE products SET stock = stock + ? WHERE id = ?', [item.qty, item.product_id]);
    }

    // Perbarui status pesanan menjadi dibatalkan
    await conn.query("UPDATE orders SET status = 'dibatalkan', updated_at = NOW() WHERE id = ?", [order.id]);

    // Pembayaran yang sudah disetujui tidak diubah menjadi ditolak; Admin harus refund manual.
    const [payments] = await conn.query('SELECT status FROM payments WHERE order_id = ? FOR UPDATE', [order.id]);
    const paid = payments[0]?.status === 'disetujui';
    await conn.query(
      'UPDATE payments SET status = ?, admin_notes = ?, updated_at = NOW() WHERE order_id = ?',
      [paid ? 'disetujui' : 'ditolak', paid ? 'Pesanan dibatalkan; pengembalian dana harus dilakukan secara manual.' : 'Pesanan dibatalkan', order.id]
    );

    await conn.commit();
    res.json({
      ok: true,
      message: paid
        ? 'Pesanan dibatalkan dan stok dikembalikan. Pengembalian dana perlu diproses manual oleh Admin.'
        : 'Pesanan berhasil dibatalkan dan stok produk telah dikembalikan.'
    });
  } catch (err) {
    await conn.rollback();
    next(err);
  } finally {
    conn.release();
  }
});

module.exports = router;
