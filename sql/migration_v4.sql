-- Migrasi V4: Tabel Kategori Produk (Categories)
USE home_hub;

CREATE TABLE IF NOT EXISTS categories (
  id          INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  name        VARCHAR(60)  NOT NULL UNIQUE,
  description VARCHAR(255) NULL,
  created_at  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_category_name (name)
) ENGINE=InnoDB;

-- Migrasi kategori yang sudah ada dari tabel products
INSERT IGNORE INTO categories (name)
SELECT DISTINCT category FROM products
WHERE category IS NOT NULL AND TRIM(category) != '';

-- Masukkan deskripsi kategori bawaan jika deskripsi masih kosong
UPDATE categories SET description = 'Peralatan memasak dan kebutuhan dapur rumah tangga' WHERE name = 'Dapur' AND (description IS NULL OR description = '');
UPDATE categories SET description = 'Kipas angin, AC, dan penyejuk ruangan hemat listrik' WHERE name = 'Pendingin' AND (description IS NULL OR description = '');
UPDATE categories SET description = 'Mesin cuci, setrika, dan perawatan pakaian' WHERE name = 'Pakaian' AND (description IS NULL OR description = '');
UPDATE categories SET description = 'Penyedot debu dan alat kebersihan rumah tangga' WHERE name = 'Kebersihan' AND (description IS NULL OR description = '');
