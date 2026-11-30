const express = require('express');
const path = require('path');
const fs = require('fs/promises');
const pool = require('../db');
const { requireAdmin } = require('../middleware/auth');

const router = express.Router();

// Semua rute di bawah ini wajib role Admin
router.use(requireAdmin);

const privateUploadDir = path.join(__dirname, '..', '..', 'uploads', 'payment-proofs');

async function expirePendingOrders() {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [orders] = await conn.query(
      `SELECT id FROM orders WHERE status = 'menunggu_pembayaran'
       AND expires_at IS NOT NULL AND expires_at <= NOW() FOR UPDATE`
    );
    for (const order of orders) {
      const [items] = await conn.query('SELECT product_id, qty FROM order_items WHERE order_id = ?', [order.id]);
      for (const item of items) await conn.query('UPDATE products SET stock = stock + ? WHERE id = ?', [item.qty, item.product_id]);
      await conn.query("UPDATE orders SET status = 'dibatalkan', updated_at = NOW() WHERE id = ?", [order.id]);
      await conn.query("UPDATE payments SET status = 'ditolak', admin_notes = 'Pesanan kedaluwarsa; stok dikembalikan', updated_at = NOW() WHERE order_id = ?", [order.id]);
    }
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

async function sendPaymentProof(req, res, next) {
  try {
    const [rows] = await pool.query('SELECT proof_file FROM payments WHERE order_id = ? AND proof_file IS NOT NULL', [req.params.id]);
    if (!rows[0]) return res.status(404).json({ error: 'Bukti pembayaran tidak ditemukan.' });
    const absolutePath = path.join(privateUploadDir, path.basename(rows[0].proof_file));
    await fs.access(absolutePath);
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Cache-Control', 'private, no-store');
    res.sendFile(absolutePath);
  } catch (err) {
    if (err.code === 'ENOENT') return res.status(404).json({ error: 'Bukti pembayaran tidak ditemukan.' });
    next(err);
  }
}

// GET /api/admin/dashboard - Ringkasan pesanan dan stok
router.get('/dashboard', async (req, res, next) => {
  try {
    await expirePendingOrders();
    const [[orders]] = await pool.query(`
      SELECT COUNT(*) AS totalOrders,
        SUM(status = 'menunggu_pembayaran') AS menungguPembayaran,
        SUM(status = 'menunggu_konfirmasi') AS menungguKonfirmasi,
        SUM(status = 'diproses') AS diproses,
        SUM(status = 'selesai') AS selesai,
        SUM(status = 'dibatalkan') AS dibatalkan
      FROM orders`);
    const [[stock]] = await pool.query(`
      SELECT COUNT(*) AS totalProducts, SUM(stock = 0) AS outOfStock,
        SUM(stock > 0 AND stock <= 3) AS lowStock FROM products`);
    const [[revenue]] = await pool.query(`
      SELECT COALESCE(SUM(p.amount), 0) AS revenue FROM payments p
      JOIN orders o ON o.id = p.order_id
      WHERE p.status = 'disetujui' AND o.status IN ('diproses', 'selesai')`);
    res.json({ orders, stock, revenue: Number(revenue.revenue) });
  } catch (err) { next(err); }
});

// ============================================================
// MANAJEMEN PRODUK (KATALOG) OLEH ADMIN
// ============================================================

const COLS = `id, name, category, icon, watt, spec, description AS \`desc\`,
              price, strike_price AS strikePrice, stock, sort_order AS sortOrder`;

// GET /api/admin/products - Semua produk lengkap dengan filter & pencarian
router.get('/products', async (req, res, next) => {
  try {
    const where = [];
    const params = [];

    if (req.query.category && req.query.category !== 'Semua') {
      where.push('category = ?');
      params.push(String(req.query.category).trim());
    }

    if (req.query.stockStatus === 'out') {
      where.push('stock = 0');
    } else if (req.query.stockStatus === 'low') {
      where.push('stock > 0 AND stock <= 3');
    } else if (req.query.stockStatus === 'in_stock') {
      where.push('stock > 3');
    }

    if (req.query.q) {
      const like = `%${String(req.query.q).trim()}%`;
      where.push('(name LIKE ? OR id LIKE ? OR description LIKE ? OR spec LIKE ?)');
      params.push(like, like, like, like);
    }

    const whereClause = where.length ? 'WHERE ' + where.join(' AND ') : '';
    const [rows] = await pool.query(
      `SELECT ${COLS} FROM products ${whereClause} ORDER BY sort_order ASC, name ASC`,
      params
    );
    res.json({ products: rows });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/admin/products/:id/stock - Pengaturan stok cepat produk
router.patch('/products/:id/stock', async (req, res, next) => {
  try {
    const id = req.params.id;
    const stock = Number(req.body.stock);

    if (!Number.isSafeInteger(stock) || stock < 0) {
      return res.status(400).json({ error: 'Stok harus berupa bilangan bulat tidak negatif (0 atau lebih).' });
    }

    const [result] = await pool.query('UPDATE products SET stock = ? WHERE id = ?', [stock, id]);
    if (result.affectedRows === 0) {
      return res.status(404).json({ error: 'Produk tidak ditemukan.' });
    }

    res.json({ ok: true, id, stock, message: 'Stok produk berhasil diperbarui.' });
  } catch (err) {
    next(err);
  }
});

// POST /api/admin/products - Tambah produk baru
router.post('/products', async (req, res, next) => {
  try {
    const id = String(req.body.id || '').trim().toLowerCase();
    const name = String(req.body.name || '').trim();
    const category = String(req.body.category || '').trim();
    const icon = String(req.body.icon || '').trim();
    const watt = Number(req.body.watt);
    const spec = String(req.body.spec || '').trim();
    const description = String(req.body.description || req.body.desc || '').trim();
    const price = Number(req.body.price);
    const strikePrice = req.body.strikePrice ? Number(req.body.strikePrice) : null;
    const stock = Number(req.body.stock || 0);
    const sortOrder = Number(req.body.sortOrder || 0);

    if (!id || id.length < 2 || id.length > 40 || !/^[a-z0-9_-]+$/.test(id)) {
      return res.status(400).json({ error: 'ID produk harus 2-40 karakter huruf kecil, angka, atau tanda minus (-).' });
    }
    if (!name || name.length > 150) {
      return res.status(400).json({ error: 'Nama produk wajib diisi (maksimal 150 karakter).' });
    }
    if (!category || category.length > 40) {
      return res.status(400).json({ error: 'Kategori wajib diisi.' });
    }
    if (!icon || icon.length > 40) {
      return res.status(400).json({ error: 'Icon wajib diisi (contoh: i-rice, i-fan, i-fridge).' });
    }
    if (!Number.isSafeInteger(watt) || watt < 0) {
      return res.status(400).json({ error: 'Daya Watt harus berupa angka tidak negatif.' });
    }
    if (!spec || spec.length > 80) {
      return res.status(400).json({ error: 'Spesifikasi singkat wajib diisi (maks 80 karakter).' });
    }
    if (!description) {
      return res.status(400).json({ error: 'Deskripsi produk wajib diisi.' });
    }
    if (!Number.isSafeInteger(price) || price < 1) {
      return res.status(400).json({ error: 'Harga produk harus lebih besar dari 0.' });
    }
    if (strikePrice !== null && (!Number.isSafeInteger(strikePrice) || strikePrice < 0)) {
      return res.status(400).json({ error: 'Harga coret tidak valid.' });
    }
    if (!Number.isSafeInteger(stock) || stock < 0 || !Number.isSafeInteger(sortOrder) || sortOrder < 0) {
      return res.status(400).json({ error: 'Stok harus berupa bilangan bulat tidak negatif.' });
    }

    try {
      await pool.query('INSERT IGNORE INTO categories (name) VALUES (?)', [category]);
      await pool.query(
        `INSERT INTO products 
          (id, name, category, icon, watt, spec, description, price, strike_price, stock, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, name, category, icon, watt, spec, description, price, strikePrice, stock, sortOrder]
      );
    } catch (err) {
      if (err.code === 'ER_DUP_ENTRY') {
        return res.status(409).json({ error: `Produk dengan ID "${id}" sudah ada.` });
      }
      throw err;
    }

    const [rows] = await pool.query(`SELECT ${COLS} FROM products WHERE id = ?`, [id]);
    res.status(201).json({ ok: true, product: rows[0], message: 'Produk berhasil ditambahkan.' });
  } catch (err) {
    next(err);
  }
});

// PUT /api/admin/products/:id - Ubah produk
router.put('/products/:id', async (req, res, next) => {
  try {
    const id = req.params.id;
    const name = String(req.body.name || '').trim();
    const category = String(req.body.category || '').trim();
    const icon = String(req.body.icon || '').trim();
    const watt = Number(req.body.watt);
    const spec = String(req.body.spec || '').trim();
    const description = String(req.body.description || req.body.desc || '').trim();
    const price = Number(req.body.price);
    const strikePrice = req.body.strikePrice ? Number(req.body.strikePrice) : null;
    const stock = Number(req.body.stock || 0);
    const sortOrder = Number(req.body.sortOrder || 0);

    if (!name || name.length > 150) {
      return res.status(400).json({ error: 'Nama produk wajib diisi (maksimal 150 karakter).' });
    }
    if (!category || category.length > 40) {
      return res.status(400).json({ error: 'Kategori wajib diisi.' });
    }
    if (!icon || icon.length > 40) {
      return res.status(400).json({ error: 'Icon wajib diisi.' });
    }
    if (!Number.isSafeInteger(watt) || watt < 0) {
      return res.status(400).json({ error: 'Daya Watt harus berupa angka tidak negatif.' });
    }
    if (!spec || spec.length > 80) {
      return res.status(400).json({ error: 'Spesifikasi singkat wajib diisi.' });
    }
    if (!description) {
      return res.status(400).json({ error: 'Deskripsi produk wajib diisi.' });
    }
    if (!Number.isSafeInteger(price) || price < 1) {
      return res.status(400).json({ error: 'Harga produk harus lebih besar dari 0.' });
    }
    if (strikePrice !== null && (!Number.isSafeInteger(strikePrice) || strikePrice < 0)) {
      return res.status(400).json({ error: 'Harga coret tidak valid.' });
    }
    if (!Number.isSafeInteger(stock) || stock < 0 || !Number.isSafeInteger(sortOrder) || sortOrder < 0) {
      return res.status(400).json({ error: 'Stok harus berupa bilangan bulat tidak negatif.' });
    }

    await pool.query('INSERT IGNORE INTO categories (name) VALUES (?)', [category]);
    const [result] = await pool.query(
      `UPDATE products 
       SET name = ?, category = ?, icon = ?, watt = ?, spec = ?, description = ?, 
           price = ?, strike_price = ?, stock = ?, sort_order = ?
       WHERE id = ?`,
      [name, category, icon, watt, spec, description, price, strikePrice, stock, sortOrder, id]
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({ error: 'Produk tidak ditemukan.' });
    }

    const [rows] = await pool.query(`SELECT ${COLS} FROM products WHERE id = ?`, [id]);
    res.json({ ok: true, product: rows[0], message: 'Produk berhasil diperbarui.' });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/admin/products/:id - Hapus produk
router.delete('/products/:id', async (req, res, next) => {
  try {
    const id = req.params.id;

    // Periksa apakah produk ada di pesanan aktif
    const [orderRef] = await pool.query(
      'SELECT COUNT(*) AS total FROM order_items WHERE product_id = ?',
      [id]
    );
    if (orderRef[0].total > 0) {
      return res.status(400).json({
        error: `Produk tidak dapat dihapus karena sudah ada dalam riwayat ${orderRef[0].total} pesanan pelanggan. Sebagai alternatif, set stok menjadi 0.`
      });
    }

    const [result] = await pool.query('DELETE FROM products WHERE id = ?', [id]);
    if (result.affectedRows === 0) {
      return res.status(404).json({ error: 'Produk tidak ditemukan.' });
    }

    res.json({ ok: true, message: 'Produk berhasil dihapus.' });
  } catch (err) {
    next(err);
  }
});

// ============================================================
// MANAJEMEN PESANAN & PEMBAYARAN OLEH ADMIN
// ============================================================

// GET /api/admin/orders - Semua pesanan untuk dikelola Admin (dengan filter & pencarian)
router.get('/orders', async (req, res, next) => {
  try {
    await expirePendingOrders();
    const status = req.query.status;
    const paymentStatus = req.query.paymentStatus;
    const q = req.query.q ? String(req.query.q).trim() : '';

    let sql = `
      SELECT o.*, 
             p.status AS payment_status, p.payment_method, p.proof_file, p.admin_notes, p.verified_at,
             (SELECT COUNT(*) FROM order_items oi WHERE oi.order_id = o.id) AS itemCount
      FROM orders o
      LEFT JOIN payments p ON p.order_id = o.id
    `;
    const where = [];
    const params = [];

    if (status) {
      where.push('o.status = ?');
      params.push(status);
    }
    if (paymentStatus) {
      where.push('p.status = ?');
      params.push(paymentStatus);
    }
    if (q) {
      where.push('(o.id LIKE ? OR o.customer_name LIKE ? OR o.customer_email LIKE ? OR o.shipping_phone LIKE ?)');
      const like = `%${q}%`;
      params.push(like, like, like, like);
    }

    if (where.length > 0) {
      sql += ' WHERE ' + where.join(' AND ');
    }
    sql += ' ORDER BY o.created_at DESC';

    const [orders] = await pool.query(sql, params);
    res.json({ orders });
  } catch (err) {
    next(err);
  }
});

// GET /api/admin/orders/:id - Rincian lengkap pesanan
router.get('/orders/:id', async (req, res, next) => {
  try {
    const [orderRows] = await pool.query('SELECT * FROM orders WHERE id = ?', [req.params.id]);
    const order = orderRows[0];
    if (!order) {
      return res.status(404).json({ error: 'Pesanan tidak ditemukan.' });
    }

    const [items] = await pool.query('SELECT * FROM order_items WHERE order_id = ?', [order.id]);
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

// GET /api/admin/orders/:id/payment-proof - bukti hanya tersedia untuk Admin
router.get('/orders/:id/payment-proof', sendPaymentProof);

// POST /api/admin/orders/:id/verify-payment
// Menyetujui atau menolak bukti pembayaran
router.post('/orders/:id/verify-payment', async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const { action, notes } = req.body;
    if (action !== 'approve' && action !== 'reject') {
      return res.status(400).json({ error: 'Aksi harus berupa "approve" atau "reject".' });
    }

    await conn.beginTransaction();

    const [orderRows] = await conn.query('SELECT * FROM orders WHERE id = ? FOR UPDATE', [req.params.id]);
    const order = orderRows[0];
    if (!order) {
      await conn.rollback();
      return res.status(404).json({ error: 'Pesanan tidak ditemukan.' });
    }

    if (order.status === 'dibatalkan') {
      await conn.rollback();
      return res.status(400).json({ error: 'Tidak dapat memverifikasi pembayaran pesanan yang sudah dibatalkan.' });
    }

    const [paymentRows] = await conn.query('SELECT status, proof_file FROM payments WHERE order_id = ? FOR UPDATE', [order.id]);
    const payment = paymentRows[0];
    if (!payment || payment.status !== 'menunggu_verifikasi' || !payment.proof_file || order.status !== 'menunggu_konfirmasi') {
      await conn.rollback();
      return res.status(400).json({ error: 'Pesanan belum memiliki bukti pembayaran yang menunggu verifikasi.' });
    }

    const adminNotes = String(notes || '').trim().slice(0, 500);

    if (action === 'approve') {
      await conn.query(
        `UPDATE payments 
         SET status = 'disetujui', verified_at = NOW(), admin_notes = ?
         WHERE order_id = ?`,
        [adminNotes || 'Pembayaran telah disetujui', order.id]
      );
      await conn.query("UPDATE orders SET status = 'diproses', expires_at = NULL, updated_at = NOW() WHERE id = ?", [order.id]);
    } else {
      // Reject
      await conn.query(
        `UPDATE payments 
         SET status = 'ditolak', admin_notes = ?
         WHERE order_id = ?`,
        [adminNotes || 'Bukti pembayaran tidak sesuai atau tidak valid', order.id]
      );
      await conn.query("UPDATE orders SET status = 'menunggu_pembayaran', expires_at = DATE_ADD(NOW(), INTERVAL 24 HOUR), updated_at = NOW() WHERE id = ?", [order.id]);
    }

    await conn.commit();
    res.json({
      ok: true,
      message: action === 'approve'
        ? 'Pembayaran berhasil disetujui. Pesanan berpindah ke status "diproses".'
        : 'Pembayaran ditolak. Pesanan kembali ke status "menunggu_pembayaran".'
    });
  } catch (err) {
    await conn.rollback();
    next(err);
  } finally {
    conn.release();
  }
});

// PATCH /api/admin/orders/:id/shipping - status pengiriman dan informasi resi
router.patch('/orders/:id/shipping', async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const courier = String(req.body.courier || '').trim();
    const trackingNumber = String(req.body.trackingNumber || '').trim();
    const shippingStatus = String(req.body.shippingStatus || '').trim();
    const transitions = {
      belum_dikirim: ['dikirim'],
      dikirim: ['dikirim', 'dalam_perjalanan', 'terkirim'],
      dalam_perjalanan: ['dalam_perjalanan', 'terkirim'],
      terkirim: ['terkirim']
    };
    if (!['dikirim', 'dalam_perjalanan', 'terkirim'].includes(shippingStatus)) {
      return res.status(400).json({ error: 'Status pengiriman tidak valid.' });
    }
    if (courier.length < 2 || courier.length > 50 || trackingNumber.length < 3 || trackingNumber.length > 100) {
      return res.status(400).json({ error: 'Nama kurir atau nomor resi tidak valid.' });
    }

    await conn.beginTransaction();
    const [rows] = await conn.query('SELECT * FROM orders WHERE id = ? FOR UPDATE', [req.params.id]);
    const order = rows[0];
    if (!order) {
      await conn.rollback();
      return res.status(404).json({ error: 'Pesanan tidak ditemukan.' });
    }
    if (order.status !== 'diproses' && order.status !== 'selesai') {
      await conn.rollback();
      return res.status(400).json({ error: 'Pengiriman hanya dapat diperbarui untuk pesanan yang telah dibayar dan diproses.' });
    }
    const [paymentRows] = await conn.query('SELECT status FROM payments WHERE order_id = ? FOR UPDATE', [order.id]);
    if (paymentRows[0]?.status !== 'disetujui') {
      await conn.rollback();
      return res.status(400).json({ error: 'Pembayaran harus disetujui sebelum status pengiriman diperbarui.' });
    }
    if (!transitions[order.shipping_status || 'belum_dikirim']?.includes(shippingStatus)) {
      await conn.rollback();
      return res.status(400).json({ error: 'Perubahan status pengiriman tidak sah.' });
    }
    const nextOrderStatus = shippingStatus === 'terkirim' ? 'selesai' : 'diproses';
    await conn.query(
      `UPDATE orders SET shipping_status = ?, shipping_courier = ?, shipping_tracking_number = ?,
       shipped_at = CASE WHEN shipped_at IS NULL AND ? = 'dikirim' THEN NOW() ELSE shipped_at END,
       status = ?, updated_at = NOW() WHERE id = ?`,
      [shippingStatus, courier, trackingNumber, shippingStatus, nextOrderStatus, order.id]
    );
    await conn.commit();
    res.json({ ok: true, message: 'Informasi pengiriman berhasil diperbarui.' });
  } catch (err) {
    await conn.rollback();
    next(err);
  } finally {
    conn.release();
  }
});

// PATCH /api/admin/orders/:id/status
// Memperbarui status alur pesanan (diproses -> selesai, atau dibatalkan)
router.patch('/orders/:id/status', async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const newStatus = String(req.body.status || '').trim();
    const VALID_STATUSES = ['menunggu_pembayaran', 'menunggu_konfirmasi', 'diproses', 'selesai', 'dibatalkan'];

    if (!VALID_STATUSES.includes(newStatus)) {
      return res.status(400).json({ error: 'Status pesanan tidak valid.' });
    }

    await conn.beginTransaction();

    const [orderRows] = await conn.query('SELECT * FROM orders WHERE id = ? FOR UPDATE', [req.params.id]);
    const order = orderRows[0];
    if (!order) {
      await conn.rollback();
      return res.status(404).json({ error: 'Pesanan tidak ditemukan.' });
    }

    if (order.shipping_status && order.shipping_status !== 'belum_dikirim') {
      await conn.rollback();
      return res.status(400).json({ error: 'Pesanan yang sudah dikirim tidak dapat dibatalkan dari panel ini.' });
    }

    // Validasi transisi status
    if (order.status === newStatus) {
      await conn.rollback();
      return res.json({ ok: true, message: 'Status tidak berubah.' });
    }

    if (order.status === 'selesai') {
      await conn.rollback();
      return res.status(400).json({ error: 'Pesanan yang sudah selesai tidak dapat diubah statusnya lagi.' });
    }

    if (order.status === 'dibatalkan') {
      await conn.rollback();
      return res.status(400).json({ error: 'Pesanan yang sudah dibatalkan tidak dapat diaktifkan kembali.' });
    }

    if (newStatus !== 'dibatalkan') {
      await conn.rollback();
      return res.status(400).json({ error: 'Status selesai ditetapkan saat pengiriman dikonfirmasi terkirim.' });
    }

    // Jika dibatalkan oleh Admin, kembalikan stok produk
    if (newStatus === 'dibatalkan') {
      const [items] = await conn.query('SELECT product_id, qty FROM order_items WHERE order_id = ?', [order.id]);
      for (const item of items) {
        await conn.query('UPDATE products SET stock = stock + ? WHERE id = ?', [item.qty, item.product_id]);
      }
      const [payments] = await conn.query('SELECT status FROM payments WHERE order_id = ? FOR UPDATE', [order.id]);
      const paid = payments[0]?.status === 'disetujui';
      await conn.query(
        'UPDATE payments SET status = ?, admin_notes = ?, updated_at = NOW() WHERE order_id = ?',
        [paid ? 'disetujui' : 'ditolak', paid ? 'Pesanan dibatalkan; pengembalian dana harus dilakukan secara manual.' : 'Dibatalkan oleh Admin', order.id]
      );
    }

    await conn.query('UPDATE orders SET status = ?, updated_at = NOW() WHERE id = ?', [newStatus, order.id]);

    await conn.commit();
    res.json({ ok: true, message: `Status pesanan berhasil diubah menjadi "${newStatus}".` });
  } catch (err) {
    await conn.rollback();
    next(err);
  } finally {
    conn.release();
  }
});

// ============================================================
// MANAJEMEN KATEGORI PRODUK (CATEGORIES) OLEH ADMIN
// ============================================================

// GET /api/admin/categories - Semua kategori beserta jumlah produk terkait
router.get('/categories', async (req, res, next) => {
  try {
    const q = req.query.q ? String(req.query.q).trim() : '';
    let sql = `
      SELECT c.id, c.name, c.description, c.created_at, c.updated_at,
             COUNT(p.id) AS product_count
      FROM categories c
      LEFT JOIN products p ON p.category = c.name
    `;
    const params = [];
    if (q) {
      sql += ' WHERE (c.name LIKE ? OR c.description LIKE ?)';
      params.push(`%${q}%`, `%${q}%`);
    }
    sql += ' GROUP BY c.id, c.name, c.description, c.created_at, c.updated_at ORDER BY c.name ASC';

    const [rows] = await pool.query(sql, params);
    res.json({ categories: rows });
  } catch (err) {
    next(err);
  }
});

// POST /api/admin/categories - Tambah kategori baru
router.post('/categories', async (req, res, next) => {
  try {
    const name = String(req.body.name || '').trim();
    const description = String(req.body.description || '').trim();

    if (!name || name.length < 2 || name.length > 60) {
      return res.status(400).json({ error: 'Nama kategori wajib diisi (2 sampai 60 karakter).' });
    }
    if (description.length > 255) {
      return res.status(400).json({ error: 'Deskripsi kategori maksimal 255 karakter.' });
    }

    try {
      const [result] = await pool.query(
        'INSERT INTO categories (name, description) VALUES (?, ?)',
        [name, description || null]
      );
      const [created] = await pool.query(
        'SELECT id, name, description, created_at FROM categories WHERE id = ?',
        [result.insertId]
      );
      res.status(201).json({ ok: true, category: created[0], message: 'Kategori berhasil ditambahkan.' });
    } catch (err) {
      if (err.code === 'ER_DUP_ENTRY') {
        return res.status(409).json({ error: `Kategori dengan nama "${name}" sudah ada.` });
      }
      throw err;
    }
  } catch (err) {
    next(err);
  }
});

// PUT /api/admin/categories/:id - Ubah nama / deskripsi kategori
router.put('/categories/:id', async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const id = Number(req.params.id);
    const newName = String(req.body.name || '').trim();
    const description = String(req.body.description || '').trim();

    if (!id || !Number.isSafeInteger(id)) {
      return res.status(400).json({ error: 'ID kategori tidak valid.' });
    }
    if (!newName || newName.length < 2 || newName.length > 60) {
      return res.status(400).json({ error: 'Nama kategori wajib diisi (2 sampai 60 karakter).' });
    }
    if (description.length > 255) {
      return res.status(400).json({ error: 'Deskripsi kategori maksimal 255 karakter.' });
    }

    await conn.beginTransaction();

    const [existing] = await conn.query('SELECT id, name FROM categories WHERE id = ? FOR UPDATE', [id]);
    if (!existing[0]) {
      await conn.rollback();
      return res.status(404).json({ error: 'Kategori tidak ditemukan.' });
    }

    const oldName = existing[0].name;

    // Jika nama berubah, pastikan nama baru belum dipakai kategori lain
    if (oldName !== newName) {
      const [checkDup] = await conn.query('SELECT id FROM categories WHERE name = ? AND id != ?', [newName, id]);
      if (checkDup.length > 0) {
        await conn.rollback();
        return res.status(409).json({ error: `Kategori dengan nama "${newName}" sudah ada.` });
      }
      // Perbarui referensi category di tabel products
      await conn.query('UPDATE products SET category = ? WHERE category = ?', [newName, oldName]);
    }

    await conn.query(
      'UPDATE categories SET name = ?, description = ?, updated_at = NOW() WHERE id = ?',
      [newName, description || null, id]
    );

    await conn.commit();

    const [updated] = await pool.query(
      'SELECT c.*, COUNT(p.id) AS product_count FROM categories c LEFT JOIN products p ON p.category = c.name WHERE c.id = ? GROUP BY c.id',
      [id]
    );
    res.json({ ok: true, category: updated[0], message: 'Kategori berhasil diperbarui.' });
  } catch (err) {
    await conn.rollback();
    next(err);
  } finally {
    conn.release();
  }
});

// DELETE /api/admin/categories/:id - Hapus kategori dengan proteksi jika masih digunakan produk
router.delete('/categories/:id', async (req, res, next) => {
  const conn = await pool.getConnection();
  try {
    const id = Number(req.params.id);
    const replacementCategory = req.body && req.body.replacementCategory ? String(req.body.replacementCategory).trim() : null;

    if (!id || !Number.isSafeInteger(id)) {
      return res.status(400).json({ error: 'ID kategori tidak valid.' });
    }

    await conn.beginTransaction();

    const [existing] = await conn.query('SELECT id, name FROM categories WHERE id = ? FOR UPDATE', [id]);
    if (!existing[0]) {
      await conn.rollback();
      return res.status(404).json({ error: 'Kategori tidak ditemukan.' });
    }

    const catName = existing[0].name;

    // Cek apakah masih digunakan oleh produk
    const [prodRows] = await conn.query('SELECT id, name FROM products WHERE category = ? FOR UPDATE', [catName]);
    const inUseCount = prodRows.length;

    if (inUseCount > 0) {
      if (!replacementCategory) {
        await conn.rollback();
        return res.status(400).json({
          error: `Kategori "${catName}" masih digunakan oleh ${inUseCount} produk. Pindahkan produk ke kategori lain atau tentukan kategori pengganti sebelum menghapus.`,
          inUse: true,
          productCount: inUseCount
        });
      }

      if (replacementCategory === catName) {
        await conn.rollback();
        return res.status(400).json({ error: 'Kategori pengganti tidak boleh sama dengan kategori yang akan dihapus.' });
      }

      // Pastikan kategori pengganti ada di tabel categories
      const [repExists] = await conn.query('SELECT name FROM categories WHERE name = ?', [replacementCategory]);
      if (!repExists[0]) {
        await conn.rollback();
        return res.status(400).json({ error: `Kategori pengganti "${replacementCategory}" tidak ditemukan.` });
      }

      // Pindahkan produk ke kategori pengganti
      await conn.query('UPDATE products SET category = ? WHERE category = ?', [replacementCategory, catName]);
    }

    await conn.query('DELETE FROM categories WHERE id = ?', [id]);
    await conn.commit();

    res.json({
      ok: true,
      message: inUseCount > 0
        ? `Kategori "${catName}" dihapus dan ${inUseCount} produk berhasil dipindahkan ke kategori "${replacementCategory}".`
        : `Kategori "${catName}" berhasil dihapus.`
    });
  } catch (err) {
    await conn.rollback();
    next(err);
  } finally {
    conn.release();
  }
});

// ============================================================
// ANALISIS & LAPORAN PENJUALAN (ANALYTICS)
// ============================================================

// GET /api/admin/analytics - Ringkasan penjualan bulanan, tahunan, & produk terlaris
router.get('/analytics', async (req, res, next) => {
  try {
    await expirePendingOrders();

    const period = String(req.query.period || 'all');
    const selectedYear = req.query.year ? Number(req.query.year) : new Date().getFullYear();
    const selectedMonth = req.query.month ? Number(req.query.month) : null;

    // Filter SQL untuk ringkasan berdasarkan periode yang dipilih
    let summaryWhere = "p.status = 'disetujui' AND o.status != 'dibatalkan'";
    const summaryParams = [];

    if (period === 'year' || period === 'month') {
      summaryWhere += ' AND YEAR(o.created_at) = ?';
      summaryParams.push(selectedYear);
    }
    if (period === 'month' && selectedMonth >= 1 && selectedMonth <= 12) {
      summaryWhere += ' AND MONTH(o.created_at) = ?';
      summaryParams.push(selectedMonth);
    }

    // 1. Ringkasan Pendapatan & Pesanan (Definisi konsisten: pembayaran disetujui & pesanan tidak dibatalkan)
    const [[revRow]] = await pool.query(
      `SELECT 
         COALESCE(SUM(p.amount), 0) AS revenue,
         COUNT(DISTINCT o.id) AS paidOrders,
         CASE WHEN COUNT(DISTINCT o.id) > 0 
              THEN ROUND(COALESCE(SUM(p.amount), 0) / COUNT(DISTINCT o.id))
              ELSE 0 
         END AS averageOrderValue
       FROM orders o
       JOIN payments p ON p.order_id = o.id
       WHERE ${summaryWhere}`,
      summaryParams
    );

    // Total produk terjual
    const [[unitsRow]] = await pool.query(
      `SELECT COALESCE(SUM(oi.qty), 0) AS totalProductsSold
       FROM order_items oi
       JOIN orders o ON o.id = oi.order_id
       JOIN payments p ON p.order_id = o.id
       WHERE ${summaryWhere}`,
      summaryParams
    );

    // 2. Statistik Bulanan (untuk tahun yang dipilih)
    const [monthlyOrders] = await pool.query(
      `SELECT 
         MONTH(o.created_at) AS month,
         COUNT(o.id) AS orderCount,
         COALESCE(SUM(p.amount), 0) AS revenue
       FROM orders o
       JOIN payments p ON p.order_id = o.id
       WHERE p.status = 'disetujui' AND o.status != 'dibatalkan' AND YEAR(o.created_at) = ?
       GROUP BY MONTH(o.created_at)
       ORDER BY month ASC`,
      [selectedYear]
    );

    const [monthlyUnits] = await pool.query(
      `SELECT 
         MONTH(o.created_at) AS month,
         COALESCE(SUM(oi.qty), 0) AS unitsSold
       FROM order_items oi
       JOIN orders o ON o.id = oi.order_id
       JOIN payments p ON p.order_id = o.id
       WHERE p.status = 'disetujui' AND o.status != 'dibatalkan' AND YEAR(o.created_at) = ?
       GROUP BY MONTH(o.created_at)`,
      [selectedYear]
    );

    const monthNames = [
      'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
      'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
    ];

    const monthlyStats = [];
    for (let m = 1; m <= 12; m++) {
      const ord = monthlyOrders.find(r => r.month === m) || { orderCount: 0, revenue: 0 };
      const un = monthlyUnits.find(r => r.month === m) || { unitsSold: 0 };
      monthlyStats.push({
        month: m,
        monthName: monthNames[m - 1],
        orderCount: Number(ord.orderCount || 0),
        unitsSold: Number(un.unitsSold || 0),
        revenue: Number(ord.revenue || 0)
      });
    }

    // 3. Statistik Tahunan
    const [yearlyOrders] = await pool.query(
      `SELECT 
         YEAR(o.created_at) AS year,
         COUNT(o.id) AS orderCount,
         COALESCE(SUM(p.amount), 0) AS revenue
       FROM orders o
       JOIN payments p ON p.order_id = o.id
       WHERE p.status = 'disetujui' AND o.status != 'dibatalkan'
       GROUP BY YEAR(o.created_at)
       ORDER BY year DESC`
    );

    const [yearlyUnits] = await pool.query(
      `SELECT 
         YEAR(o.created_at) AS year,
         COALESCE(SUM(oi.qty), 0) AS unitsSold
       FROM order_items oi
       JOIN orders o ON o.id = oi.order_id
       JOIN payments p ON p.order_id = o.id
       WHERE p.status = 'disetujui' AND o.status != 'dibatalkan'
       GROUP BY YEAR(o.created_at)`
    );

    const yearlyStats = yearlyOrders.map(y => {
      const u = yearlyUnits.find(r => r.year === y.year) || { unitsSold: 0 };
      return {
        year: y.year,
        orderCount: Number(y.orderCount || 0),
        unitsSold: Number(u.unitsSold || 0),
        revenue: Number(y.revenue || 0)
      };
    });

    // 4. Produk Terlaris (Top-Selling Products)
    let topWhere = "p.status = 'disetujui' AND o.status != 'dibatalkan'";
    const topParams = [];
    if (period === 'year' || period === 'month') {
      topWhere += ' AND YEAR(o.created_at) = ?';
      topParams.push(selectedYear);
    }
    if (period === 'month' && selectedMonth >= 1 && selectedMonth <= 12) {
      topWhere += ' AND MONTH(o.created_at) = ?';
      topParams.push(selectedMonth);
    }

    const [topProducts] = await pool.query(
      `SELECT 
         oi.product_id AS id,
         oi.product_name AS name,
         COALESCE(prod.category, 'Lainnya') AS category,
         COALESCE(prod.icon, 'i-rice') AS icon,
         SUM(oi.qty) AS totalSold,
         SUM(oi.line_total) AS totalRevenue
       FROM order_items oi
       JOIN orders o ON o.id = oi.order_id
       JOIN payments p ON p.order_id = o.id
       LEFT JOIN products prod ON prod.id = oi.product_id
       WHERE ${topWhere}
       GROUP BY oi.product_id, oi.product_name, prod.category, prod.icon
       ORDER BY totalSold DESC, totalRevenue DESC
       LIMIT 10`,
      topParams
    );

    // 5. Daftar tahun yang tersedia
    const [yearsRows] = await pool.query(
      "SELECT DISTINCT YEAR(created_at) AS year FROM orders WHERE created_at IS NOT NULL ORDER BY year DESC"
    );
    const availableYears = yearsRows.map(r => r.year);
    if (!availableYears.includes(new Date().getFullYear())) {
      availableYears.unshift(new Date().getFullYear());
    }

    res.json({
      filter: {
        period,
        year: selectedYear,
        month: selectedMonth
      },
      availableYears,
      summary: {
        revenue: Number(revRow.revenue || 0),
        paidOrders: Number(revRow.paidOrders || 0),
        totalProductsSold: Number(unitsRow.totalProductsSold || 0),
        averageOrderValue: Number(revRow.averageOrderValue || 0)
      },
      monthlyStats,
      yearlyStats,
      topProducts: topProducts.map(tp => ({
        id: tp.id,
        name: tp.name,
        category: tp.category,
        icon: tp.icon,
        totalSold: Number(tp.totalSold || 0),
        totalRevenue: Number(tp.totalRevenue || 0)
      }))
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
