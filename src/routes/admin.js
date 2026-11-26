const express = require('express');
const pool = require('../db');
const { requireAdmin } = require('../middleware/auth');

const router = express.Router();

// Semua rute di bawah ini wajib role Admin
router.use(requireAdmin);

// ============================================================
// MANAJEMEN PRODUK (KATALOG) OLEH ADMIN
// ============================================================

const COLS = `id, name, category, icon, watt, spec, description AS \`desc\`,
              price, strike_price AS strikePrice, stock, sort_order AS sortOrder`;

// GET /api/admin/products - Semua produk lengkap
router.get('/products', async (req, res, next) => {
  try {
    const [rows] = await pool.query(`SELECT ${COLS} FROM products ORDER BY sort_order ASC, name ASC`);
    res.json({ products: rows });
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
    if (isNaN(watt) || watt < 0) {
      return res.status(400).json({ error: 'Daya Watt harus berupa angka tidak negatif.' });
    }
    if (!spec || spec.length > 80) {
      return res.status(400).json({ error: 'Spesifikasi singkat wajib diisi (maks 80 karakter).' });
    }
    if (!description) {
      return res.status(400).json({ error: 'Deskripsi produk wajib diisi.' });
    }
    if (isNaN(price) || price < 1) {
      return res.status(400).json({ error: 'Harga produk harus lebih besar dari 0.' });
    }
    if (strikePrice !== null && (isNaN(strikePrice) || strikePrice < 0)) {
      return res.status(400).json({ error: 'Harga coret tidak valid.' });
    }
    if (isNaN(stock) || stock < 0) {
      return res.status(400).json({ error: 'Stok harus berupa bilangan bulat tidak negatif.' });
    }

    try {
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
    if (isNaN(watt) || watt < 0) {
      return res.status(400).json({ error: 'Daya Watt harus berupa angka tidak negatif.' });
    }
    if (!spec || spec.length > 80) {
      return res.status(400).json({ error: 'Spesifikasi singkat wajib diisi.' });
    }
    if (!description) {
      return res.status(400).json({ error: 'Deskripsi produk wajib diisi.' });
    }
    if (isNaN(price) || price < 1) {
      return res.status(400).json({ error: 'Harga produk harus lebih besar dari 0.' });
    }
    if (strikePrice !== null && (isNaN(strikePrice) || strikePrice < 0)) {
      return res.status(400).json({ error: 'Harga coret tidak valid.' });
    }
    if (isNaN(stock) || stock < 0) {
      return res.status(400).json({ error: 'Stok harus berupa bilangan bulat tidak negatif.' });
    }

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

// GET /api/admin/orders - Semua pesanan untuk dikelola Admin
router.get('/orders', async (req, res, next) => {
  try {
    const status = req.query.status;
    let sql = `
      SELECT o.*, 
             p.status AS payment_status, p.payment_method, p.proof_file, p.admin_notes, p.verified_at,
             (SELECT COUNT(*) FROM order_items oi WHERE oi.order_id = o.id) AS itemCount
      FROM orders o
      LEFT JOIN payments p ON p.order_id = o.id
    `;
    const params = [];
    if (status) {
      sql += ' WHERE o.status = ?';
      params.push(status);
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

    const adminNotes = String(notes || '').trim();

    if (action === 'approve') {
      await conn.query(
        `UPDATE payments 
         SET status = 'disetujui', verified_at = NOW(), admin_notes = ?
         WHERE order_id = ?`,
        [adminNotes || 'Pembayaran telah disetujui', order.id]
      );
      await conn.query("UPDATE orders SET status = 'diproses', updated_at = NOW() WHERE id = ?", [order.id]);
    } else {
      // Reject
      await conn.query(
        `UPDATE payments 
         SET status = 'ditolak', admin_notes = ?
         WHERE order_id = ?`,
        [adminNotes || 'Bukti pembayaran tidak sesuai atau tidak valid', order.id]
      );
      await conn.query("UPDATE orders SET status = 'menunggu_pembayaran', updated_at = NOW() WHERE id = ?", [order.id]);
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

    if (newStatus === 'selesai' && order.status !== 'diproses') {
      await conn.rollback();
      return res.status(400).json({ error: 'Hanya pesanan yang sedang "diproses" yang dapat diselesaikan.' });
    }

    // Jika dibatalkan oleh Admin, kembalikan stok produk
    if (newStatus === 'dibatalkan') {
      const [items] = await conn.query('SELECT product_id, qty FROM order_items WHERE order_id = ?', [order.id]);
      for (const item of items) {
        await conn.query('UPDATE products SET stock = stock + ? WHERE id = ?', [item.qty, item.product_id]);
      }
      await conn.query(
        "UPDATE payments SET status = 'ditolak', admin_notes = 'Dibatalkan oleh Admin', updated_at = NOW() WHERE order_id = ?",
        [order.id]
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

module.exports = router;
