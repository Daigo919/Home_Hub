const express = require('express');
const pool = require('../db');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();
router.use(requireAuth);

async function readCart(userId) {
  const [rows] = await pool.query(
    `SELECT c.product_id AS id, c.qty, p.name, p.category, p.icon, p.spec,
            p.price, p.stock, (c.qty * p.price) AS lineTotal
     FROM cart_items c
     JOIN products p ON p.id = c.product_id
     WHERE c.user_id = ?
     ORDER BY c.updated_at`,
    [userId]
  );
  const items = rows.map(r => ({ ...r, lineTotal: Number(r.lineTotal) }));
  const subtotal = items.reduce((sum, i) => sum + i.lineTotal, 0);
  const count = items.reduce((sum, i) => sum + i.qty, 0);
  return { items, subtotal, count };
}

function parseQty(value, fallback) {
  if (value === undefined) return fallback;
  const n = Number(value);
  return Number.isInteger(n) && n >= 0 && n <= 99 ? n : null;
}

async function getStock(productId) {
  const [rows] = await pool.query('SELECT stock FROM products WHERE id = ?', [productId]);
  return rows[0] ? rows[0].stock : null;
}

// GET /api/cart
router.get('/', async (req, res, next) => {
  try {
    res.json(await readCart(req.userId));
  } catch (err) {
    next(err);
  }
});

// POST /api/cart   { productId, qty = 1 }  -> menambah jumlah
router.post('/', async (req, res, next) => {
  try {
    const productId = String(req.body.productId || '');
    const qty = parseQty(req.body.qty, 1);
    if (!qty) return res.status(400).json({ error: 'Jumlah harus bilangan bulat 1 sampai 99.' });

    const stock = await getStock(productId);
    if (stock === null) return res.status(404).json({ error: 'Produk tidak ditemukan.' });
    if (stock === 0) return res.status(400).json({ error: 'Stok produk habis.' });

    await pool.query(
      `INSERT INTO cart_items (user_id, product_id, qty) VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE qty = LEAST(qty + VALUES(qty), ?)`,
      [req.userId, productId, Math.min(qty, stock), stock]
    );
    res.status(201).json(await readCart(req.userId));
  } catch (err) {
    next(err);
  }
});

// PATCH /api/cart/:productId   { qty }  -> mengatur jumlah (0 = hapus)
router.patch('/:productId', async (req, res, next) => {
  try {
    const qty = parseQty(req.body.qty, null);
    if (qty === null) return res.status(400).json({ error: 'Jumlah harus bilangan bulat 0 sampai 99.' });

    if (qty === 0) {
      await pool.query('DELETE FROM cart_items WHERE user_id = ? AND product_id = ?', [
        req.userId,
        req.params.productId
      ]);
    } else {
      const stock = await getStock(req.params.productId);
      if (stock === null) return res.status(404).json({ error: 'Produk tidak ditemukan.' });
      const [result] = await pool.query(
        'UPDATE cart_items SET qty = ? WHERE user_id = ? AND product_id = ?',
        [Math.min(qty, stock), req.userId, req.params.productId]
      );
      if (result.affectedRows === 0) {
        return res.status(404).json({ error: 'Barang tidak ada di keranjang.' });
      }
    }
    res.json(await readCart(req.userId));
  } catch (err) {
    next(err);
  }
});

// DELETE /api/cart/:productId
router.delete('/:productId', async (req, res, next) => {
  try {
    await pool.query('DELETE FROM cart_items WHERE user_id = ? AND product_id = ?', [
      req.userId,
      req.params.productId
    ]);
    res.json(await readCart(req.userId));
  } catch (err) {
    next(err);
  }
});

// DELETE /api/cart   -> kosongkan keranjang
router.delete('/', async (req, res, next) => {
  try {
    await pool.query('DELETE FROM cart_items WHERE user_id = ?', [req.userId]);
    res.json({ items: [], subtotal: 0, count: 0 });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
