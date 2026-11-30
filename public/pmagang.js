// ============================================================
// Home Hub - front end (terhubung ke back end lewat /api)
// Produk, akun, dan keranjang sekarang disimpan di database MySQL.
// ============================================================

// State Aplikasi
let PRODUCTS = [];              // dimuat dari GET /api/products
let productsError = '';
let activeCategory = 'Semua';
let searchQuery = '';
let currentSort = 'rek';
let currentUser = null;         // { id, name, email } bila sudah masuk
let cart = { items: [], subtotal: 0, count: 0 }; // dari GET /api/cart
let toastTimeout = null;
let calculatorReady = false;

// Helper Format Rupiah
function formatRupiah(amount) {
  return new Intl.NumberFormat('id-ID').format(amount);
}

// Helper: amankan teks sebelum disisipkan ke HTML
function esc(value) {
  const map = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  return String(value).replace(/[&<>"']/g, ch => map[ch]);
}

// Panggilan ke back end
async function api(path, { method = 'GET', body } = {}) {
  let res;
  try {
    res = await fetch('/api' + path, {
      method,
      credentials: 'same-origin',
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined
    });
  } catch {
    throw new Error('Tidak bisa terhubung ke server. Pastikan server dan MySQL (XAMPP) sudah berjalan.');
  }
  let data = null;
  try { data = await res.json(); } catch { /* respons kosong */ }
  if (!res.ok) {
    const err = new Error((data && data.error) || 'Terjadi kesalahan. Coba lagi.');
    err.status = res.status;
    throw err;
  }
  return data;
}

// Inisialisasi Elemen DOM
const chipsContainer = document.getElementById('chips');
const gridContainer = document.getElementById('grid');
const searchInput = document.getElementById('q');
const sortSelect = document.getElementById('sort');

// Elemen Kalkulator
const cProdSelect = document.getElementById('c-prod');
const cHoursInput = document.getElementById('c-hours');
const cTarifInput = document.getElementById('c-tarif');
const cCostDisplay = document.getElementById('c-cost');
const cMetaDisplay = document.getElementById('c-meta');

// Elemen Keranjang
const openCartBtn = document.getElementById('open-cart');
const closeCartBtn = document.getElementById('close-cart');
const cartCountBadge = document.getElementById('cart-n');
const cartPanel = document.getElementById('cart');
const cartItemsContainer = document.getElementById('items');
const subtotalDisplay = document.getElementById('subtotal');
const orderTextarea = document.getElementById('order-text');
const copyOrderBtn = document.getElementById('copy-order');

// Scrim, Modal, Toast
const scrim = document.getElementById('scrim');
const modal = document.getElementById('modal');
const toast = document.getElementById('toast');

// Render Kategori Chips
function renderChips() {
  const categories = ['Semua', ...new Set(PRODUCTS.map(p => p.category))];

  chipsContainer.innerHTML = categories.map(cat => {
    const count = cat === 'Semua' ? PRODUCTS.length : PRODUCTS.filter(p => p.category === cat).length;
    const isPressed = cat === activeCategory;
    return `
      <button class="chip" type="button" data-cat="${esc(cat)}" aria-pressed="${isPressed}">
        ${esc(cat)} <span class="c">(${count})</span>
      </button>
    `;
  }).join('');

  chipsContainer.querySelectorAll('.chip').forEach(btn => {
    btn.addEventListener('click', () => {
      activeCategory = btn.dataset.cat;
      renderChips();
      renderProducts();
    });
  });
}

// Filter dan Urutkan Produk
function getFilteredProducts() {
  return PRODUCTS.filter(product => {
    const matchCategory = activeCategory === 'Semua' || product.category === activeCategory;
    const q = searchQuery.toLowerCase().trim();
    const matchSearch = !q ||
      product.name.toLowerCase().includes(q) ||
      product.desc.toLowerCase().includes(q) ||
      product.category.toLowerCase().includes(q);
    return matchCategory && matchSearch;
  }).sort((a, b) => {
    if (currentSort === 'murah') return a.price - b.price;
    if (currentSort === 'mahal') return b.price - a.price;
    if (currentSort === 'watt') return a.watt - b.watt;
    return 0; // Rekomendasi (urutan dari database)
  });
}

// Render Grid Produk
function renderProducts() {
  if (productsError) {
    gridContainer.innerHTML = `
      <div style="grid-column: 1 / -1; text-align: center; padding: 3rem 1rem; color: var(--muted);">
        <p style="font-size: 1.1rem; margin-bottom: 0.5rem;">Produk belum bisa dimuat</p>
        <p style="font-size: 0.9rem;">${esc(productsError)}</p>
      </div>
    `;
    return;
  }

  const filtered = getFilteredProducts();

  if (filtered.length === 0) {
    gridContainer.innerHTML = `
      <div style="grid-column: 1 / -1; text-align: center; padding: 3rem 1rem; color: var(--muted);">
        <p style="font-size: 1.1rem; margin-bottom: 0.5rem;">Produk tidak ditemukan</p>
        <p style="font-size: 0.9rem;">Coba kata kunci lain atau pilih kategori yang berbeda.</p>
      </div>
    `;
    return;
  }

  gridContainer.innerHTML = filtered.map(product => {
    const isLowStock = product.stock <= 3;
    const stockText = isLowStock
      ? `Sisa stok tinggal ${product.stock}`
      : `Stok tersedia: ${product.stock}`;

    return `
      <article class="card" data-id="${esc(product.id)}">
        <button class="vis" type="button" aria-label="Lihat detail ${esc(product.name)}">
          <svg aria-hidden="true"><use href="#${esc(product.icon)}"></use></svg>
          <span class="spec">${esc(product.spec)}</span>
        </button>
        <div class="body">
          <div class="cat">${esc(product.category)}</div>
          <h3>${esc(product.name)}</h3>
          <p class="d">${esc(product.desc)}</p>
          <div class="price">
            Rp ${formatRupiah(product.price)}
            ${product.strikePrice ? `<s>Rp ${formatRupiah(product.strikePrice)}</s>` : ''}
          </div>
          <div class="stock ${isLowStock ? 'low' : ''}">${stockText}</div>
          <div class="actions">
            <button class="btn detail-btn" type="button">Detail</button>
            <button class="btn pri add-btn" type="button">Tambah</button>
          </div>
        </div>
      </article>
    `;
  }).join('');

  // Event listener untuk tombol pada kartu
  gridContainer.querySelectorAll('.card').forEach(card => {
    const id = card.dataset.id;
    const product = PRODUCTS.find(p => p.id === id);

    card.querySelector('.vis').addEventListener('click', () => openModal(product));
    card.querySelector('.detail-btn').addEventListener('click', () => openModal(product));
    card.querySelector('.add-btn').addEventListener('click', () => handleAdd(product));
  });
}

// Modal Detail Produk
function openModal(product) {
  const isLowStock = product.stock <= 3;
  modal.innerHTML = `
    <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:1rem;">
      <span class="m-spec">${esc(product.spec)}</span>
      <button class="x" id="close-modal" type="button" aria-label="Tutup detail">✕</button>
    </div>
    <div class="m-hero">
      <svg class="m-icon" aria-hidden="true"><use href="#${esc(product.icon)}"></use></svg>
    </div>
    <div class="cat" style="font-size:0.8rem; text-transform:uppercase; color:var(--muted); margin-bottom:0.25rem;">${esc(product.category)}</div>
    <h2 style="font-size:1.35rem; margin-bottom:0.75rem;">${esc(product.name)}</h2>
    <p style="color:var(--muted); font-size:0.95rem; margin-bottom:1.25rem; line-height:1.6;">${esc(product.desc)}</p>
    <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:1.5rem; padding-top:0.75rem; border-top:1px solid var(--border);">
      <div class="price" style="margin:0; font-weight:700; color:var(--navy);">
        Rp ${formatRupiah(product.price)}
        ${product.strikePrice ? `<s style="font-weight:400; font-size:0.85rem; color:var(--muted);">Rp ${formatRupiah(product.strikePrice)}</s>` : ''}
      </div>
      <div class="stock ${isLowStock ? 'low' : ''}" style="margin:0;">
        ${isLowStock ? `Sisa: ${product.stock}` : `Stok: ${product.stock}`}
      </div>
    </div>
    <button class="btn pri" id="modal-add-btn" type="button" style="width:100%; padding:0.75rem; font-size:1rem;">
      + Tambah ke Keranjang
    </button>
  `;

  modal.querySelector('#close-modal').addEventListener('click', closeModal);
  modal.querySelector('#modal-add-btn').addEventListener('click', () => {
    closeModal();
    handleAdd(product);
  });

  modal.hidden = false;
  scrim.hidden = false;
  document.body.style.overflow = 'hidden';
}

function closeModal() {
  modal.hidden = true;
  if (cartPanel.hidden) {
    scrim.hidden = true;
    document.body.style.overflow = '';
  }
}

// Notifikasi Toast
function showToast(message) {
  if (toastTimeout) clearTimeout(toastTimeout);
  toast.textContent = message;
  toast.hidden = false;
  toastTimeout = setTimeout(() => {
    toast.hidden = true;
  }, 2500);
}

// Akun: status masuk dan penanganan sesi
function requireLogin(message) {
  if (currentUser) return true;
  showToast(message || 'Masuk dulu untuk memakai keranjang');
  window.location.assign('/signin');
  return false;
}

function handleApiError(err) {
  if (err.status === 401) {
    setUser(null);
    showToast('Sesi berakhir, silakan masuk lagi');
    window.location.assign('/signin');
    return;
  }
  showToast(err.message);
}

// Dipanggil setelah masuk, daftar, keluar, atau saat halaman dibuka
async function setUser(user) {
  currentUser = user;
  document.dispatchEvent(new CustomEvent('hh:user', { detail: user }));
  if (user) {
    try {
      cart = await api('/cart');
    } catch (err) {
      cart = { items: [], subtotal: 0, count: 0 };
      showToast(err.message);
    }
  } else {
    cart = { items: [], subtotal: 0, count: 0 };
    closeCart();
  }
  renderCart();
}

// Keranjang Belanja (disimpan di server)
function openCart() {
  if (!requireLogin('Masuk dulu untuk membuka keranjang')) return;
  cartPanel.hidden = false;
  scrim.hidden = false;
  document.body.style.overflow = 'hidden';
}

function closeCart() {
  cartPanel.hidden = true;
  if (modal.hidden) {
    scrim.hidden = true;
    document.body.style.overflow = '';
  }
}

// Hasil: 'ok' | 'max' (sudah mencapai stok) | 'fail'
async function addToCart(productId) {
  if (!requireLogin()) return 'fail';
  const before = (cart.items.find(i => i.id === productId) || {}).qty || 0;
  try {
    cart = await api('/cart', { method: 'POST', body: { productId, qty: 1 } });
  } catch (err) {
    handleApiError(err);
    return 'fail';
  }
  renderCart();
  const after = (cart.items.find(i => i.id === productId) || {}).qty || 0;
  return after > before ? 'ok' : 'max';
}

async function handleAdd(product) {
  const status = await addToCart(product.id);
  if (status === 'ok') showToast(`"${product.name}" masuk ke keranjang`);
  if (status === 'max') showToast(`Jumlah "${product.name}" sudah mencapai stok (${product.stock})`);
}

async function updateCartQty(productId, delta) {
  const item = cart.items.find(i => i.id === productId);
  if (!item) return;
  try {
    cart = await api('/cart/' + encodeURIComponent(productId), {
      method: 'PATCH',
      body: { qty: item.qty + delta }
    });
  } catch (err) {
    handleApiError(err);
    return;
  }
  renderCart();
}

async function removeFromCart(productId) {
  try {
    cart = await api('/cart/' + encodeURIComponent(productId), { method: 'DELETE' });
  } catch (err) {
    handleApiError(err);
    return;
  }
  renderCart();
}

function renderCart() {
  if (cartCountBadge) cartCountBadge.textContent = cart.count;
  document.querySelectorAll('.cart-count-badge').forEach(b => b.textContent = cart.count);

  if (cart.items.length === 0) {
    cartItemsContainer.innerHTML = `
      <div style="text-align: center; color: var(--muted); padding: 3rem 1rem;">
        <p style="margin-bottom: 0.5rem; font-weight: 500;">Keranjang belanja kosong</p>
        <p style="font-size: 0.85rem;">Pilih alat rumah tangga hemat listrik dari katalog kami.</p>
      </div>
    `;
    subtotalDisplay.textContent = 'Rp 0';
    orderTextarea.value = '';
    copyOrderBtn.disabled = true;
    return;
  }

  const orderLines = ['Halo Home Hub, saya ingin memesan:'];
  cartItemsContainer.innerHTML = cart.items.map(item => {
    orderLines.push(`• ${item.name} (${item.qty}x) = Rp ${formatRupiah(item.lineTotal)}`);

    return `
      <div class="cart-item">
        <div class="cart-item-info">
          <div class="cart-item-title">${esc(item.name)}</div>
          <div class="cart-item-price">Rp ${formatRupiah(item.price)}</div>
        </div>
        <div class="cart-item-qty">
          <button class="qty-btn" type="button" data-id="${esc(item.id)}" data-action="minus" aria-label="Kurangi">-</button>
          <span style="font-weight:600; min-width:18px; text-align:center;">${item.qty}</span>
          <button class="qty-btn" type="button" data-id="${esc(item.id)}" data-action="plus" aria-label="Tambah" ${item.qty >= item.stock ? 'disabled' : ''}>+</button>
          <button class="del-btn" type="button" data-id="${esc(item.id)}" aria-label="Hapus">✕</button>
        </div>
      </div>
    `;
  }).join('');

  orderLines.push('---------------------------------');
  orderLines.push(`Total: Rp ${formatRupiah(cart.subtotal)}`);
  orderLines.push('Mohon info stok dan ongkos kirim. Terima kasih!');

  subtotalDisplay.textContent = `Rp ${formatRupiah(cart.subtotal)}`;
  orderTextarea.value = orderLines.join('\n');
  copyOrderBtn.disabled = false;

  // Event listener tombol kuantitas & hapus di keranjang
  cartItemsContainer.querySelectorAll('.qty-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const delta = btn.dataset.action === 'plus' ? 1 : -1;
      updateCartQty(btn.dataset.id, delta);
    });
  });

  cartItemsContainer.querySelectorAll('.del-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      removeFromCart(btn.dataset.id);
    });
  });
}

// Salin Pesanan
copyOrderBtn.addEventListener('click', async () => {
  if (!orderTextarea.value) return;
  try {
    await navigator.clipboard.writeText(orderTextarea.value);
    showToast('Ringkasan pesanan berhasil disalin!');
  } catch (err) {
    orderTextarea.select();
    document.execCommand('copy');
    showToast('Ringkasan pesanan disalin ke clipboard!');
  }
});

// Kalkulator Biaya Listrik
function initCalculator() {
  cProdSelect.innerHTML = PRODUCTS.map(p => `
    <option value="${esc(p.id)}" data-watt="${p.watt}">
      ${esc(p.name)} (${p.watt} W)
    </option>
  `).join('');

  function calculate() {
    const selectedOption = cProdSelect.selectedOptions[0];
    if (!selectedOption) return;
    const watt = parseFloat(selectedOption.dataset.watt) || 0;
    const hours = parseFloat(cHoursInput.value) || 0;
    const tarif = parseFloat(cTarifInput.value) || 0;

    // Perhitungan: (Watt * Jam * 30 hari) / 1000 = kWh per bulan
    const kwhPerBulan = (watt * hours * 30) / 1000;
    const estimasiBiaya = Math.round(kwhPerBulan * tarif);

    cCostDisplay.textContent = `Rp ${formatRupiah(estimasiBiaya)}`;
    cMetaDisplay.textContent = `± ${kwhPerBulan.toFixed(1)} kWh/bln (${watt} W × ${hours} jam × 30 hari)`;
  }

  if (!calculatorReady) {
    cProdSelect.addEventListener('change', calculate);
    cHoursInput.addEventListener('input', calculate);
    cTarifInput.addEventListener('input', calculate);
    calculatorReady = true;
  }

  // Kalkulasi awal
  calculate();
}

// Event Listeners Global
searchInput.addEventListener('input', (e) => {
  searchQuery = e.target.value;
  renderProducts();
});

sortSelect.addEventListener('change', (e) => {
  currentSort = e.target.value;
  renderProducts();
});

if (openCartBtn) openCartBtn.addEventListener('click', openCart);
document.querySelectorAll('.floating-cart-btn').forEach(btn => btn.addEventListener('click', openCart));
closeCartBtn.addEventListener('click', closeCart);
scrim.addEventListener('click', () => {
  closeModal();
  closeCart();
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    closeModal();
    closeCart();
  }
});

// Memuat data dari back end
async function loadProducts() {
  try {
    const data = await api('/products');
    PRODUCTS = data.products;
    productsError = '';
  } catch (err) {
    PRODUCTS = [];
    productsError = err.message;
  }
  renderChips();
  renderProducts();
  if (PRODUCTS.length) initCalculator();
}

async function loadSession() {
  try {
    const data = await api('/auth/me');
    return data.user;
  } catch {
    return null; // belum masuk (atau server belum jalan)
  }
}

// Bootstrapping (menunggu halaman dan auth-ui.js selesai dimuat)
async function init() {
  gridContainer.innerHTML = '<p style="grid-column: 1 / -1; text-align: center; color: var(--muted);">Memuat produk...</p>';
  renderCart();
  await Promise.all([loadProducts(), loadSession().then(setUser)]);
}

// Tangani tombol Masuk/Keluar di header shop.html
// Elemen bisa berupa <a> (Masuk) atau diubah jadi button Keluar setelah login
(function setupAuthButton() {
  const authEl = document.getElementById('open-auth');
  const helloEl = document.getElementById('user-hello');
  if (!authEl) return;

  document.addEventListener('hh:user', e => {
    const user = e.detail;
    if (helloEl) {
      helloEl.hidden = !user;
      helloEl.textContent = user ? `Halo, ${user.name.split(' ')[0]}` : '';
    }
    if (user) {
      // Ubah tautan menjadi tombol Keluar
      authEl.textContent = 'Keluar';
      authEl.removeAttribute('href');
      authEl.style.cursor = 'pointer';
    } else {
      // Kembalikan sebagai tautan Masuk
      authEl.textContent = 'Masuk';
      authEl.setAttribute('href', '/signin');
    }
  });

  authEl.addEventListener('click', async e => {
    if (!currentUser) return; // masih tautan ke /signin, biarkan browser ikuti
    e.preventDefault();
    try {
      await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' });
    } catch {}
    window.location.replace('/');
  });
})();

document.addEventListener('DOMContentLoaded', init);
