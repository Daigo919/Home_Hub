# Home Hub - Toko Alat Elektronik Rumah Tangga

Aplikasi toko online alat rumah tangga nyaman dan hemat listrik dengan front end modern responsif dan back end Node.js + Express yang terintegrasi dengan database MySQL.

---

## Fitur Utama

1. **Katalog Produk & Kalkulator Listrik**:
   - Pencarian, filter kategori, pengurutan rekomendasi/harga/daya.
   - Perhitungan estimasi biaya listrik bulanan berdasarkan konsumsi daya (Watt), durasi penggunaan, dan tarif listrik per kWh.
   - Keranjang belanja tersimpan per akun di database server dengan validasi batas stok.

2. **Autentikasi & Verifikasi Email (2FA OTP)**:
   - **Registrasi Publik**: Otomatis role Customer dengan status belum terverifikasi (`is_verified = 0`).
   - Kode verifikasi 6 digit acak dikirim ke email saat pendaftaran dan wajib diverifikasi sebelum akun dapat digunakan.
   - **Login dengan 2FA**: Setiap login dengan kredensial benar mewajibkan verifikasi kode OTP baru yang dikirimkan ke email terdaftar.
   - Kode OTP memiliki masa berlaku 10 menit, batas percobaan (maksimal 5 kali), proteksi cooldown pengiriman ulang (60 detik), dan disimpan dalam bentuk hash SHA-256 (bukan plaintext).
   - Kode rahasia atau password tidak pernah dicatat ke console log.

3. **Peran Akun & Hak Akses (Role-Based Access Control)**:
   - Role **Customer**: Mengelola keranjang belanja, melakukan checkout pesanan, melihat riwayat pesanan pribadi, mengunggah bukti pembayaran, dan membatalkan pesanan sebelum diproses.
   - Role **Admin**: Dibuat melalui cara khusus yang aman via CLI (`npm run admin:create`). Hak akses dibatasi di level server dengan middleware `requireAdmin`.
   - Admin tidak memiliki registrasi publik dan tidak ada password bawaan yang ditanam di kode.

4. **Pengelolaan Katalog oleh Admin**:
   - Menambah produk baru, mengubah rincian produk, harga diskon, daya listrik, dan stok.
   - Menghapus produk dengan proteksi integritas jika produk sudah tercatat pada pesanan pelanggan.
   - Halaman Admin terpisah di `/admin` dengan ringkasan pesanan, stok, katalog, pembayaran, dan pengiriman.

5. **Checkout, Pesanan, Pembayaran, dan Konfirmasi**:
   - Checkout menggunakan transaksi database atomik (`START TRANSACTION` & `FOR UPDATE`), memastikan pengurangan stok konsisten dan mencegah *race condition*.
   - Metode pembayaran transfer manual (Bank BCA, Mandiri, BRI, QRIS).
   - Pengunggahan bukti transfer file (JPG, PNG, WebP, PDF) dengan pembatasan ukuran 5 MB.
   - Alur status yang tervalidasi di backend:
     - **Status Pesanan**: `menunggu_pembayaran` ➔ `menunggu_konfirmasi` ➔ `diproses` ➔ `selesai` (atau `dibatalkan`).
     - **Status Pembayaran**: `belum_dibayar` ➔ `menunggu_verifikasi` ➔ `disetujui` (atau `ditolak`).
   - Jika pesanan dibatalkan (oleh Customer atau Admin), stok produk otomatis dikembalikan ke inventaris secara atomik.
   - Bukti pembayaran disimpan privat di `uploads/payment-proofs`, bukan di folder publik. Hanya pemilik pesanan dan Admin yang dapat membukanya.
   - Pesanan tanpa pembayaran kedaluwarsa setelah 24 jam dan stok dikembalikan. Setelah bukti dikirim, pesanan menunggu pemeriksaan Admin tanpa kedaluwarsa otomatis.
   - Status pengiriman disimpan terpisah (`belum_dikirim`, `dikirim`, `dalam_perjalanan`, `terkirim`) beserta kurir dan nomor resi; Admin memperbaruinya secara manual.
   - Pembatalan pesanan yang pembayarannya sudah disetujui memerlukan pengembalian dana manual oleh Admin; sistem mencatat catatan tersebut dan tidak memproses refund otomatis.

---

## Struktur Folder

```
home_hub/
├── public/                 # Front End Web
│   ├── index.html          # Landing Page (/)
│   ├── signin.html         # Halaman Sign In (/signin)
│   ├── signup.html         # Halaman Sign Up / Daftar (/signup)
│   ├── shop.html           # Halaman katalog Customer (/shop)
│   ├── admin.html          # Dashboard Admin (/admin)
│   ├── pmagang.css         # Styling antarmuka & badges
│   ├── pmagang.js          # Logika katalog, kalkulator, auth-button shop
│   ├── auth-ui.js          # (Tidak lagi dipakai di shop.html; dapat dihapus)
│   ├── store-ui.js         # Logika UI checkout dan pesanan Customer
│   ├── admin-ui.js         # Logika pengelolaan katalog, stok, pesanan, dan pembayaran
│   └── Logo.png
├── src/                    # Back End Node.js Express
│   ├── server.js           # Server utama, routing halaman & pemeriksaan sesi
│   ├── db.js               # Koneksi MySQL pool (mysql2/promise)
│   ├── migrate.js          # Skrip migrasi database otomatis
│   ├── middleware/
│   │   └── auth.js         # JWT auth, requireAuth & requireAdmin
│   ├── services/
│   │   ├── email.js        # Layanan pengiriman email SMTP via nodemailer
│   │   └── verification.js # Logika pembuatan, hashing SHA-256 & verifikasi OTP
│   └── routes/
│       ├── auth.js         # Endpoint autentikasi, registrasi & verifikasi
│       ├── products.js     # Endpoint katalog publik
│       ├── cart.js         # Endpoint keranjang belanja
│       ├── orders.js       # Endpoint checkout & pesanan customer
│       └── admin.js        # Endpoint CRUD katalog & pengelolaan pesanan Admin
├── scripts/
│   ├── create-admin.js     # CLI setup akun Admin yang aman
│   └── verify-user.js      # CLI verifikasi akun manual untuk mode dev
├── sql/
│   ├── schema.sql          # Skema dasar database
│   ├── seed_products.sql   # Data awal produk
│   ├── migration_v2.sql    # Migrasi orders, payments, verifikasi, dan role
│   └── migration_v3.sql    # Kolom tracking pengiriman dan masa pembayaran
├── uploads/payment-proofs/ # Bukti privat, dibuat otomatis dan diabaikan Git
├── .env.example            # Template konfigurasi environment
└── package.json
```

---

## Cara Menjalankan Proyek

### 1. Prasyarat
- Node.js (v18 ke atas)
- XAMPP / MySQL Server (berjalan di port 3306)

### 2. Setup Database
1. Pastikan servis **MySQL** di XAMPP Control Panel telah berjalan.
2. Buat database atau impor skema awal melalui phpMyAdmin atau MySQL CLI:
   - Impor `sql/schema.sql`, lalu `sql/seed_products.sql`.
3. Jalankan migrasi orders, pembayaran, verifikasi email, role, tracking, dan masa pembayaran:
   ```bash
   npm run migrate
   ```

### 3. Konfigurasi Lingkungan (`.env`)
Salin `.env.example` menjadi `.env`:
```bash
cp .env.example .env
```
Isi variabel yang diperlukan:
- `JWT_SECRET`: Teks acak minimal 32 karakter (misal dihasilkan dari `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`).
- `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`: Kredensial MySQL lokal Anda.
- **Konfigurasi Email (SMTP)**:
  - Untuk lingkungan produksi atau testing email nyata, gunakan SMTP (misal Gmail App Password atau Mailtrap):
    ```env
    EMAIL_HOST=smtp.gmail.com
    EMAIL_PORT=587
    EMAIL_SECURE=false
    EMAIL_USER=emailanda@gmail.com
    EMAIL_PASS=password_aplikasi_anda
    EMAIL_FROM="Home Hub <no-reply@homehub.local>"
    ```
  - *Catatan Mode Pengembangan*: Bila kredensial SMTP belum diatur, registrasi akan menginformasikan status pengiriman. Pengembang dapat memverifikasi user pengujian secara instan lewat CLI:
    ```bash
    npm run user:verify user@example.com
    ```

### 4. Membuat Akun Admin
Jalankan skrip CLI interaktif:
```bash
npm run admin:create
```
Masukkan nama, email, dan password admin (password di-hash dengan aman menggunakan bcrypt dan role diset `'admin'`).

### 5. Menjalankan Server
```bash
npm install
npm run dev
```
Buka browser di **http://localhost:8080**.
Admin diarahkan ke halaman terpisah di **http://localhost:8080/admin**. Untuk basis data lama, jalankan kembali `npm run migrate` agar kolom dan tabel dari migrasi terbaru (termasuk V4 untuk kategori) ditambahkan.

### Halaman & Alur Role

- **`/`** adalah Landing Page pengenalan Home Hub. Guest melihat halaman ini; sesi aktif diarahkan sesuai role.
- **`/signin`** adalah halaman Sign In tersendiri. Pengguna yang sudah login otomatis diarahkan ke `/shop` (Customer) atau `/admin` (Admin) di sisi server.
- **`/signup`** adalah halaman Sign Up / Daftar tersendiri. Registrasi publik selalu membuat akun Customer; tidak ada pilihan role Admin. Pengguna yang sudah login juga diarahkan sesuai role.
- **`/shop`** adalah halaman katalog Customer. Hanya bisa diakses setelah login; non-login diarahkan ke `/`.
- **`/admin`** adalah panel administrasi khusus Admin. Non-admin diarahkan ke `/shop`; tamu diarahkan ke `/`.
- Semua pemeriksaan sesi dan role dilakukan di **sisi server** (server.js), bukan hanya dengan menyembunyikan elemen di frontend.
- Setelah OTP berhasil: Customer diarahkan ke `/shop`, Admin ke `/admin`.
- Logout Customer maupun Admin menghapus cookie sesi dan kembali ke Landing Page (`/`).

---

## Daftar Endpoint API

### Autentikasi (`/api/auth`)
| Method | Endpoint | Deskripsi |
|---|---|---|
| POST | `/api/auth/register` | Mendaftarkan akun customer baru (`{name, email, password}`) & mengirimkan kode OTP |
| POST | `/api/auth/login` | Memvalidasi password & mengirimkan kode OTP login 2FA |
| POST | `/api/auth/verify` | Memverifikasi kode OTP 6-digit (`{challengeToken, code}`) & membuat sesi cookie JWT |
| POST | `/api/auth/resend` | Mengirim ulang kode OTP baru untuk challenge aktif (jeda minimal 60 detik) |
| POST | `/api/auth/logout` | Menghapus cookie sesi autentikasi |
| GET | `/api/auth/me` | Mengambil data akun yang sedang login |

### Katalog Publik (`/api/products`)
| Method | Endpoint | Deskripsi |
|---|---|---|
| GET | `/api/products` | Menampilkan produk katalog (`?category=...&q=...`) |
| GET | `/api/products/:id` | Menampilkan rincian satu produk |

### Keranjang Belanja (`/api/cart`) - *Login Diperlukan*
| Method | Endpoint | Deskripsi |
|---|---|---|
| GET | `/api/cart` | Mengambil isi keranjang belanja dan subtotal |
| POST | `/api/cart` | Menambah barang ke keranjang (`{productId, qty}`) |
| PATCH | `/api/cart/:productId` | Mengatur jumlah barang (0 = hapus) |
| DELETE | `/api/cart/:productId` | Menghapus satu item dari keranjang |
| DELETE | `/api/cart` | Mengosongkan keranjang belanja |

### Pesanan & Pembayaran Customer (`/api/orders`) - *Login Diperlukan*
| Method | Endpoint | Deskripsi |
|---|---|---|
| POST | `/api/orders/checkout` | Membuat pesanan baru dari isi keranjang dengan reservasi stok transaksional |
| GET | `/api/orders` | Melihat riwayat pesanan milik pengguna yang sedang login |
| GET | `/api/orders/:id` | Melihat rincian pesanan, produk, dan status pembayaran |
| POST | `/api/orders/:id/payment-proof` | Mengunggah bukti transfer (file `proofFile`) |
| GET | `/api/orders/:id/payment-proof` | Membuka bukti milik sendiri; file tidak disajikan secara publik |
| POST | `/api/orders/:id/cancel` | Membatalkan pesanan & mengembalikan stok produk |

### Manajemen Toko Admin (`/api/admin`) - *Khusus Role Admin*
| Method | Endpoint | Deskripsi |
|---|---|---|
| GET | `/api/admin/products` | Melihat seluruh produk katalog |
| GET | `/api/admin/dashboard` | Ringkasan pesanan, pendapatan, produk, dan stok rendah/habis |
| POST | `/api/admin/products` | Menambahkan produk baru ke katalog |
| PUT | `/api/admin/products/:id` | Mengubah informasi produk katalog |
| DELETE | `/api/admin/products/:id` | Menghapus produk dari katalog (dengan validasi relasi) |
| GET | `/api/admin/categories` | Melihat kategori produk dan jumlah produk per kategori |
| POST | `/api/admin/categories` | Membuat kategori baru |
| PUT | `/api/admin/categories/:id` | Mengubah nama/deskripsi kategori dan memperbarui produk terkait |
| DELETE | `/api/admin/categories/:id` | Menghapus kategori; bila masih dipakai, wajib tentukan kategori pengganti |
| GET | `/api/admin/analytics?period=all|year|month&year=YYYY&month=1..12` | Ringkasan pendapatan tervalidasi, pesanan, unit terjual, tren bulanan/tahunan, dan produk terlaris |
| GET | `/api/admin/orders` | Melihat seluruh pesanan pelanggan (`?status=...`) |
| GET | `/api/admin/orders/:id` | Melihat rincian lengkap pesanan & bukti transfer |
| GET | `/api/admin/orders/:id/payment-proof` | Membuka bukti pembayaran khusus Admin |
| POST | `/api/admin/orders/:id/verify-payment` | Menyetujui (`approve`) atau menolak (`reject`) bukti pembayaran |
| PATCH | `/api/admin/orders/:id/status` | Memperbarui status alur pesanan (`diproses`, `selesai`, `dibatalkan`) |
| PATCH | `/api/admin/orders/:id/shipping` | Memperbarui kurir, nomor resi, dan status pengiriman manual |
