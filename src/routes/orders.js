const path = require('path');
const express = require('express');
const multer = require('multer');
const pool = require('../db');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();
router.use(requireAuth);

// Konfigurasi Multer untuk bukti transfer
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, path.join(__dirname, '..', '..', 'public', 'uploads'));
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const safeName = `proof-${Date.now()}-${Math.floor(Math.random() * 1e6)}${ext}`;
    cb(null, safeName);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 }, // 5 MB
  fileFilter: (req, file, cb) => {
    const allowed = ['.jpg', '.jpeg', '.png', '.webp', '.pdf'];
    const ext = path.extname(file.originalname).toLowerCase();
    if (allowed.includes(ext)) {
      cb(null, true);
    } else {
      cb(new Error('Format file tidak didukung. Unggah gambar (JPG, PNG, WebP) atau PDF.'));
    }
  }
});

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

    if (shippingAddress.length < 5) {
      return res.status(400).json({ error: 'Alamat pengiriman harus diisi lengkap (minimal 5 karakter).' });
    }
    if (shippingPhone.length < 8 || shippingPhone.length > 25) {
      return res.status(400).json({ error: 'Nomor telepon pengiriman tidak valid (minimal 8 digit).' });
    }
    if (!paymentMethod) {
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
        (id, user_id, customer_name, customer_email, shipping_address, shipping_phone, subtotal, shipping_fee, total_amount, status, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'menunggu_pembayaran', ?)`,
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

// POST /api/orders/:id/payment-proof
// Unggah bukti transfer / konfirmasi pembayaran
router.post('/:id/payment-proof', (req, res, next) => {
  upload.single('proofFile')(req, res, async err => {
    if (err) {
      return res.status(400).json({ error: err.message });
    }

    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();

      const [orderRows] = await conn.query('SELECT * FROM orders WHERE id = ? FOR UPDATE', [req.params.id]);
      const order = orderRows[0];
      if (!order) {
        await conn.rollback();
        return res.status(404).json({ error: 'Pesanan tidak ditemukan.' });
      }

      if (req.userRole !== 'admin' && order.user_id !== req.userId) {
        await conn.rollback();
        return res.status(403).json({ error: 'Akses ditolak.' });
      }

      if (order.status === 'dibatalkan' || order.status === 'selesai') {
        await conn.rollback();
        return res.status(400).json({ error: `Tidak dapat mengunggah bukti pembayaran untuk pesanan yang sudah ${order.status}.` });
      }

      if (!req.file) {
        await conn.rollback();
        return res.status(400).json({ error: 'Pilih file bukti pembayaran terlebih dahulu.' });
      }

      const proofFileName = req.file.filename;
      const notes = String(req.body.notes || '').trim();

      // Perbarui tabel payments
      await conn.query(
        `UPDATE payments 
         SET proof_file = ?, status = 'menunggu_verifikasi', notes = ?, updated_at = NOW()
         WHERE order_id = ?`,
        [proofFileName, notes || null, order.id]
      );

      // Perbarui tabel orders menjadi menunggu konfirmasi
      await conn.query(
        "UPDATE orders SET status = 'menunggu_konfirmasi', updated_at = NOW() WHERE id = ?",
        [order.id]
      );

      await conn.commit();
      res.json({
        ok: true,
        message: 'Bukti pembayaran berhasil dikirim. Menunggu verifikasi admin.',
        proofFile: `/uploads/${proofFileName}`
      });
    } catch (e) {
      await conn.rollback();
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

    if (req.userRole !== 'admin' && order.user_id !== req.userId) {
      await conn.rollback();
      return res.status(403).json({ error: 'Akses ditolak.' });
    }

    // Hanya pesanan yang belum diproses/selesai/dibatalkan yang boleh dibatalkan
    if (order.status === 'selesai' || order.status === 'dibatalkan') {
      await conn.rollback();
      return res.status(400).json({ error: `Pesanan yang sudah ${order.status} tidak dapat dibatalkan.` });
    }

    // Kembalikan stok untuk semua item pesanan
    const [items] = await conn.query('SELECT product_id, qty FROM order_items WHERE order_id = ?', [order.id]);
    for (const item of items) {
      await conn.query('UPDATE products SET stock = stock + ? WHERE id = ?', [item.qty, item.product_id]);
    }

    // Perbarui status pesanan menjadi dibatalkan
    await conn.query("UPDATE orders SET status = 'dibatalkan', updated_at = NOW() WHERE id = ?", [order.id]);

    // Perbarui status pembayaran menjadi ditolak
    await conn.query(
      "UPDATE payments SET status = 'ditolak', admin_notes = 'Pesanan dibatalkan', updated_at = NOW() WHERE order_id = ?",
      [order.id]
    );

    await conn.commit();
    res.json({ ok: true, message: 'Pesanan berhasil dibatalkan dan stok produk telah dikembalikan.' });
  } catch (err) {
    await conn.rollback();
    next(err);
  } finally {
    conn.release();
  }
});

module.exports = router;
