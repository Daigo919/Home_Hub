const express = require('express');
const pool = require('../db');

const router = express.Router();

const COLS = `id, name, category, icon, watt, spec, description AS \`desc\`,
              price, strike_price AS strikePrice, stock`;

// GET /api/products?category=Dapur&q=rice
router.get('/', async (req, res, next) => {
  try {
    const where = [];
    const params = [];
    if (req.query.category && req.query.category !== 'Semua') {
      where.push('category = ?');
      params.push(String(req.query.category));
    }
    if (req.query.q) {
      const like = `%${String(req.query.q).trim()}%`;
      where.push('(name LIKE ? OR description LIKE ? OR category LIKE ?)');
      params.push(like, like, like);
    }
    const sql = `SELECT ${COLS} FROM products
                 ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
                 ORDER BY sort_order`;
    const [rows] = await pool.query(sql, params);
    res.json({ products: rows });
  } catch (err) {
    next(err);
  }
});

// GET /api/products/:id
router.get('/:id', async (req, res, next) => {
  try {
    const [rows] = await pool.query(`SELECT ${COLS} FROM products WHERE id = ?`, [req.params.id]);
    if (!rows[0]) return res.status(404).json({ error: 'Produk tidak ditemukan.' });
    res.json({ product: rows[0] });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
