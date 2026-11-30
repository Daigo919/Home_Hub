require('dotenv').config();
const pool = require('./db');

async function runMigration() {
  const conn = await pool.getConnection();
  try {
    console.log('Memulai migrasi skema database...');
    await conn.query('START TRANSACTION');

    // 1. Cek & tambah kolom role di users
    const [cols] = await conn.query(
      `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS 
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users'`
    );
    const colNames = cols.map(c => c.COLUMN_NAME);

    if (!colNames.includes('role')) {
      console.log('Menambahkan kolom role ke tabel users...');
      await conn.query("ALTER TABLE users ADD COLUMN role ENUM('customer', 'admin') NOT NULL DEFAULT 'customer' AFTER password_hash");
    }

    if (!colNames.includes('is_verified')) {
      console.log('Menambahkan kolom is_verified ke tabel users...');
      await conn.query("ALTER TABLE users ADD COLUMN is_verified TINYINT(1) NOT NULL DEFAULT 0 AFTER role");
      // Jika ada user lama yang sudah ada sebelum fitur verifikasi, tandai verified agar tetap bisa login
      await conn.query("UPDATE users SET is_verified = 1 WHERE is_verified = 0");
    }

    // 2. Tabel email_verifications
    console.log('Membuat tabel email_verifications...');
    await conn.query(`
      CREATE TABLE IF NOT EXISTS email_verifications (
        id              INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        user_id         INT UNSIGNED NOT NULL,
        purpose         ENUM('register', 'login') NOT NULL,
        code_hash       VARCHAR(64)  NOT NULL,
        challenge_token VARCHAR(64)  NOT NULL UNIQUE,
        attempts        TINYINT UNSIGNED NOT NULL DEFAULT 0,
        max_attempts    TINYINT UNSIGNED NOT NULL DEFAULT 5,
        expires_at      DATETIME     NOT NULL,
        consumed_at     DATETIME     NULL,
        created_at      TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_ev_user_purpose (user_id, purpose),
        INDEX idx_ev_challenge (challenge_token),
        CONSTRAINT fk_ev_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      ) ENGINE=InnoDB
    `);

    // 3. Tabel orders
    console.log('Membuat tabel orders...');
    await conn.query(`
      CREATE TABLE IF NOT EXISTS orders (
        id               VARCHAR(36)  NOT NULL PRIMARY KEY,
        user_id          INT UNSIGNED NOT NULL,
        customer_name    VARCHAR(80)  NOT NULL,
        customer_email   VARCHAR(190) NOT NULL,
        shipping_address TEXT         NOT NULL,
        shipping_phone   VARCHAR(30)  NOT NULL,
        subtotal         INT UNSIGNED NOT NULL,
        shipping_fee     INT UNSIGNED NOT NULL DEFAULT 0,
        total_amount     INT UNSIGNED NOT NULL,
        status           ENUM('menunggu_pembayaran', 'menunggu_konfirmasi', 'diproses', 'selesai', 'dibatalkan') NOT NULL DEFAULT 'menunggu_pembayaran',
        notes            TEXT         NULL,
        created_at       TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at       TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_order_user (user_id),
        INDEX idx_order_status (status),
        CONSTRAINT fk_order_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT
      ) ENGINE=InnoDB
    `);

    // 4. Tabel order_items
    console.log('Membuat tabel order_items...');
    await conn.query(`
      CREATE TABLE IF NOT EXISTS order_items (
        id           INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        order_id     VARCHAR(36)  NOT NULL,
        product_id   VARCHAR(40)  NOT NULL,
        product_name VARCHAR(150) NOT NULL,
        price        INT UNSIGNED NOT NULL,
        qty          INT UNSIGNED NOT NULL,
        line_total   INT UNSIGNED NOT NULL,
        INDEX idx_item_order (order_id),
        CONSTRAINT fk_item_order FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
        CONSTRAINT fk_item_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE RESTRICT
      ) ENGINE=InnoDB
    `);

    // 5. Tabel payments
    console.log('Membuat tabel payments...');
    await conn.query(`
      CREATE TABLE IF NOT EXISTS payments (
        id             INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        order_id       VARCHAR(36)  NOT NULL UNIQUE,
        payment_method VARCHAR(50)  NOT NULL,
        amount         INT UNSIGNED NOT NULL,
        status         ENUM('belum_dibayar', 'menunggu_verifikasi', 'disetujui', 'ditolak') NOT NULL DEFAULT 'belum_dibayar',
        proof_file     VARCHAR(255) NULL,
        notes          TEXT         NULL,
        admin_notes    TEXT         NULL,
        verified_at    DATETIME     NULL,
        created_at     TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at     TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_payment_status (status),
        CONSTRAINT fk_payment_order FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
      ) ENGINE=InnoDB
    `);

    // 6. Kolom pelacakan dan batas waktu pembayaran (migrasi V3, aman diulang)
    const orderColumns = [
      ['shipping_status', "ENUM('belum_dikirim', 'dikirim', 'dalam_perjalanan', 'terkirim') NOT NULL DEFAULT 'belum_dikirim' AFTER status"],
      ['shipping_courier', 'VARCHAR(50) NULL AFTER shipping_status'],
      ['shipping_tracking_number', 'VARCHAR(100) NULL AFTER shipping_courier'],
      ['shipped_at', 'DATETIME NULL AFTER shipping_tracking_number'],
      ['expires_at', 'DATETIME NULL AFTER shipped_at']
    ];
    for (const [column, definition] of orderColumns) {
      const [found] = await conn.query(
        `SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'orders' AND COLUMN_NAME = ?`,
        [column]
      );
      if (found.length === 0) {
        await conn.query(`ALTER TABLE orders ADD COLUMN ${column} ${definition}`);
      }
    }
    const [shippingIndex] = await conn.query(
      `SELECT 1 FROM INFORMATION_SCHEMA.STATISTICS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'orders' AND INDEX_NAME = 'idx_order_shipping'`
    );
    if (shippingIndex.length === 0) await conn.query('CREATE INDEX idx_order_shipping ON orders (shipping_status)');

    // 7. Tabel categories (migrasi V4)
    console.log('Membuat tabel categories dan migrasi data kategori...');
    await conn.query(`
      CREATE TABLE IF NOT EXISTS categories (
        id          INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        name        VARCHAR(60)  NOT NULL UNIQUE,
        description VARCHAR(255) NULL,
        created_at  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_category_name (name)
      ) ENGINE=InnoDB
    `);

    // Migrasikan kategori yang ada dari tabel products
    await conn.query(`
      INSERT IGNORE INTO categories (name)
      SELECT DISTINCT category FROM products
      WHERE category IS NOT NULL AND TRIM(category) != ''
    `);

    // Deskripsi bawaan untuk kategori utama
    const defaultDescriptions = [
      ['Dapur', 'Peralatan memasak dan kebutuhan dapur rumah tangga'],
      ['Pendingin', 'Kipas angin, AC, dan penyejuk ruangan hemat listrik'],
      ['Pakaian', 'Mesin cuci, setrika, dan perawatan pakaian'],
      ['Kebersihan', 'Penyedot debu dan alat kebersihan rumah tangga']
    ];
    for (const [name, desc] of defaultDescriptions) {
      await conn.query(
        "UPDATE categories SET description = ? WHERE name = ? AND (description IS NULL OR description = '')",
        [desc, name]
      );
    }

    await conn.query('COMMIT');
    console.log('Migrasi skema database V2/V3/V4 berhasil.');
  } catch (err) {
    await conn.query('ROLLBACK');
    console.error('Migrasi gagal:', err);
    process.exit(1);
  } finally {
    conn.release();
    process.exit(0);
  }
}

runMigration();
