// ============================================================
// Home Hub - Admin Dashboard UI (admin.html)
// Self-contained: does not depend on pmagang.js or store-ui.js
// ============================================================
(function () {
  'use strict';

  // --- Helpers ---
  function formatRupiah(n) { return new Intl.NumberFormat('id-ID').format(n); }
  function esc(v) {
    const m = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
    return String(v).replace(/[&<>"']/g, c => m[c]);
  }
  let toastTimeout = null;
  function showToast(msg) {
    const t = document.getElementById('toast');
    if (toastTimeout) clearTimeout(toastTimeout);
    t.textContent = msg; t.hidden = false;
    toastTimeout = setTimeout(() => { t.hidden = true; }, 2500);
  }

  async function api(path, { method = 'GET', body } = {}) {
    let res;
    try {
      res = await fetch('/api' + path, {
        method, credentials: 'same-origin',
        headers: body ? { 'Content-Type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined
      });
    } catch { throw new Error('Tidak bisa terhubung ke server.'); }
    let data = null;
    try { data = await res.json(); } catch {}
    if (!res.ok) {
      const err = new Error((data && data.error) || 'Terjadi kesalahan.');
      err.status = res.status; throw err;
    }
    return data;
  }

  function statusBadge(status) {
    const labels = {
      menunggu_pembayaran: { text: 'Menunggu Pembayaran', cls: 'badge-warning' },
      menunggu_konfirmasi: { text: 'Menunggu Konfirmasi', cls: 'badge-info' },
      diproses: { text: 'Sedang Diproses', cls: 'badge-primary' },
      selesai: { text: 'Selesai', cls: 'badge-success' },
      dibatalkan: { text: 'Dibatalkan', cls: 'badge-danger' },
      belum_dibayar: { text: 'Belum Dibayar', cls: 'badge-warning' },
      menunggu_verifikasi: { text: 'Menunggu Verifikasi', cls: 'badge-info' },
      disetujui: { text: 'Disetujui', cls: 'badge-success' },
      ditolak: { text: 'Ditolak', cls: 'badge-danger' },
      belum_dikirim: { text: 'Belum Dikirim', cls: 'badge-default' },
      dikirim: { text: 'Dikirim', cls: 'badge-info' },
      dalam_perjalanan: { text: 'Dalam Perjalanan', cls: 'badge-primary' },
      terkirim: { text: 'Terkirim', cls: 'badge-success' }
    };
    const s = labels[status] || { text: status || '-', cls: 'badge-default' };
    return `<span class="badge ${s.cls}">${esc(s.text)}</span>`;
  }

  // --- Auth Check ---
  let currentAdmin = null;

  async function checkAuth() {
    try {
      const data = await api('/auth/me');
      if (!data.user || data.user.role !== 'admin') {
        alert('Akses ditolak. Halaman ini khusus untuk Admin.');
        window.location.href = '/';
        return;
      }
      currentAdmin = data.user;
      document.getElementById('admin-info').textContent = `${currentAdmin.name} (Admin)`;
    } catch {
      alert('Silakan login sebagai Admin terlebih dahulu.');
      window.location.href = '/';
    }
  }

  // --- Navigation ---
  const navItems = document.querySelectorAll('.admin-sidebar .nav-item[data-section]');
  const sections = document.querySelectorAll('.admin-section');

  navItems.forEach(btn => {
    btn.addEventListener('click', () => {
      navItems.forEach(n => n.classList.remove('active'));
      btn.classList.add('active');
      sections.forEach(s => s.classList.remove('active'));
      const target = document.getElementById('section-' + btn.dataset.section);
      if (target) target.classList.add('active');

      if (btn.dataset.section === 'dashboard') loadDashboard();
      if (btn.dataset.section === 'orders') loadOrders();
      if (btn.dataset.section === 'products') loadProducts();
      if (btn.dataset.section === 'categories') loadCategories();
      if (btn.dataset.section === 'analytics') loadAnalytics();
    });
  });

  // --- Modals ---
  const overlay = document.getElementById('adm-overlay');
  const orderDetailModal = document.getElementById('adm-order-detail-modal');
  const productFormModal = document.getElementById('adm-product-form-modal');

  function openAdmModal(modal) {
    overlay.classList.add('active');
    modal.classList.add('active');
    document.body.style.overflow = 'hidden';
  }
  function closeAdmModal() {
    overlay.classList.remove('active');
    orderDetailModal.classList.remove('active');
    productFormModal.classList.remove('active');
    document.body.style.overflow = '';
  }

  overlay.addEventListener('click', closeAdmModal);
  document.querySelectorAll('.adm-close-modal').forEach(btn => btn.addEventListener('click', closeAdmModal));
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeAdmModal(); });

  // --- Logout ---
  document.getElementById('admin-logout-btn').addEventListener('click', async () => {
    try { await api('/auth/logout', { method: 'POST' }); } catch {}
    window.location.replace('/');
  });

  // --- Dashboard ---
  async function loadDashboard() {
    const container = document.getElementById('dashboard-cards');
    try {
      const data = await api('/admin/dashboard');
      const o = data.orders;
      const s = data.stock;
      container.innerHTML = `
        <div class="summary-card warn">
          <div class="label">Perlu Verifikasi</div>
          <div class="value">${o.menungguKonfirmasi || 0}</div>
          <div class="sub">Bukti pembayaran masuk</div>
        </div>
        <div class="summary-card">
          <div class="label">Menunggu Bayar</div>
          <div class="value">${o.menungguPembayaran || 0}</div>
          <div class="sub">Belum ada bukti transfer</div>
        </div>
        <div class="summary-card">
          <div class="label">Sedang Diproses</div>
          <div class="value">${o.diproses || 0}</div>
          <div class="sub">Pembayaran disetujui</div>
        </div>
        <div class="summary-card success">
          <div class="label">Total Pendapatan</div>
          <div class="value" style="font-size:1.3rem;">Rp ${formatRupiah(data.revenue)}</div>
          <div class="sub">Pesanan diproses &amp; selesai</div>
        </div>
        <div class="summary-card">
          <div class="label">Total Pesanan</div>
          <div class="value">${o.totalOrders || 0}</div>
          <div class="sub">Selesai: ${o.selesai || 0} · Batal: ${o.dibatalkan || 0}</div>
        </div>
        <div class="summary-card">
          <div class="label">Total Produk</div>
          <div class="value">${s.totalProducts || 0}</div>
          <div class="sub">Aktif di katalog</div>
        </div>
        <div class="summary-card ${s.outOfStock > 0 ? 'danger' : ''}">
          <div class="label">Stok Habis</div>
          <div class="value">${s.outOfStock || 0}</div>
          <div class="sub">Produk perlu restok</div>
        </div>
        <div class="summary-card ${s.lowStock > 0 ? 'warn' : ''}">
          <div class="label">Stok Rendah (≤3)</div>
          <div class="value">${s.lowStock || 0}</div>
          <div class="sub">Segera restok</div>
        </div>
      `;
    } catch (err) {
      container.innerHTML = `<p style="color:var(--danger);">Gagal memuat dashboard: ${esc(err.message)}</p>`;
    }
  }

  // --- Orders ---
  const filterStatus = document.getElementById('adm-filter-status');
  filterStatus.addEventListener('change', loadOrders);
  document.getElementById('adm-order-search').addEventListener('input', filterOrderCards);
  document.getElementById('adm-refresh-orders').addEventListener('click', loadOrders);
  function filterOrderCards() {
    const q = document.getElementById('adm-order-search').value.trim().toLowerCase();
    document.querySelectorAll('#adm-orders-list .order-card-admin').forEach(card => { card.hidden = Boolean(q) && !card.textContent.toLowerCase().includes(q); });
  }

  async function loadOrders() {
    const container = document.getElementById('adm-orders-list');
    container.innerHTML = '<p style="text-align:center; color:var(--muted); padding:2rem;">Memuat daftar pesanan...</p>';
    const status = filterStatus.value;
    const q = status ? `?status=${encodeURIComponent(status)}` : '';
    try {
      const data = await api(`/admin/orders${q}`);
      if (data.orders.length === 0) {
        container.innerHTML = '<p style="text-align:center; color:var(--muted); padding:2rem;">Tidak ada pesanan.</p>';
        return;
      }
      container.innerHTML = data.orders.map(o => `
        <div class="order-card-admin">
          <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:0.5rem; margin-bottom:0.5rem;">
            <div>
              <strong class="mono" style="color:var(--navy); font-size:1rem;">${esc(o.id)}</strong>
              <span style="font-size:0.8rem; color:var(--muted); margin-left:0.5rem;">${new Date(o.created_at).toLocaleString('id-ID')}</span>
            </div>
            <div style="display:flex; gap:0.3rem; flex-wrap:wrap;">
              ${statusBadge(o.status)}
              ${statusBadge(o.payment_status || 'belum_dibayar')}
              ${(o.status === 'diproses' || o.status === 'selesai') ? statusBadge(o.shipping_status || 'belum_dikirim') : ''}
            </div>
          </div>
          <div style="font-size:0.9rem; line-height:1.4; margin-bottom:0.5rem;">
            <strong>${esc(o.customer_name)}</strong> (${esc(o.customer_email)}) · ${esc(o.shipping_phone)}<br>
            <span style="color:var(--muted);">Alamat: ${esc(o.shipping_address)}</span><br>
            <span class="mono" style="font-weight:700;">Total: Rp ${formatRupiah(o.total_amount)}</span> (${esc(o.payment_method || '-')})
          </div>
          ${o.proof_file ? `<div style="margin-bottom:0.5rem;"><a href="/api/admin/orders/${encodeURIComponent(o.id)}/payment-proof" target="_blank" rel="noopener" style="font-size:0.85rem; color:var(--navy); font-weight:600;">🔍 Lihat Bukti Transfer</a></div>` : '<div style="font-size:0.85rem; color:var(--muted); margin-bottom:0.5rem;">(Belum ada bukti transfer)</div>'}
          <div style="display:flex; gap:0.5rem; flex-wrap:wrap; align-items:center; border-top:1px solid var(--border); padding-top:0.6rem; margin-top:0.4rem;">
            <button class="btn-sm btn-info adm-view-order" type="button" data-id="${esc(o.id)}">Detail</button>
            ${o.payment_status === 'menunggu_verifikasi' ? `
              <button class="btn-sm btn-success adm-approve-pay" type="button" data-id="${esc(o.id)}">✓ Setujui Bayar</button>
              <button class="btn-sm btn-danger adm-reject-pay" type="button" data-id="${esc(o.id)}">✕ Tolak Bayar</button>
            ` : ''}
            ${o.status !== 'selesai' && o.status !== 'dibatalkan' ? `<button class="btn-sm btn-secondary adm-cancel-order" type="button" data-id="${esc(o.id)}">Batalkan</button>` : ''}
            ${o.status === 'diproses' || o.status === 'selesai' ? `<button class="btn-sm btn-info adm-shipping-btn" type="button" data-id="${esc(o.id)}">📦 Pengiriman</button>` : ''}
          </div>
        </div>
      `).join('');

      // Attach events
      container.querySelectorAll('.adm-view-order').forEach(b => b.addEventListener('click', () => loadOrderDetail(b.dataset.id)));
      container.querySelectorAll('.adm-approve-pay').forEach(b => b.addEventListener('click', async () => {
        const notes = prompt('Catatan persetujuan (opsional):', 'Pembayaran sesuai rekening.');
        if (notes === null) return;
        try { await api(`/admin/orders/${encodeURIComponent(b.dataset.id)}/verify-payment`, { method: 'POST', body: { action: 'approve', notes } }); showToast('Pembayaran disetujui.'); loadOrders(); } catch (e) { showToast(e.message); }
      }));
      container.querySelectorAll('.adm-reject-pay').forEach(b => b.addEventListener('click', async () => {
        const notes = prompt('Alasan penolakan:', 'Bukti transfer buram atau nominal tidak sesuai.');
        if (!notes) return;
        try { await api(`/admin/orders/${encodeURIComponent(b.dataset.id)}/verify-payment`, { method: 'POST', body: { action: 'reject', notes } }); showToast('Pembayaran ditolak.'); loadOrders(); } catch (e) { showToast(e.message); }
      }));
      container.querySelectorAll('.adm-cancel-order').forEach(b => b.addEventListener('click', async () => {
        if (!confirm(`Batalkan pesanan ${b.dataset.id}? Stok akan dikembalikan.`)) return;
        try { await api(`/admin/orders/${encodeURIComponent(b.dataset.id)}/status`, { method: 'PATCH', body: { status: 'dibatalkan' } }); showToast('Pesanan dibatalkan.'); loadOrders(); } catch (e) { showToast(e.message); }
      }));
      container.querySelectorAll('.adm-shipping-btn').forEach(b => b.addEventListener('click', () => openShippingDialog(b.dataset.id)));
      filterOrderCards();
    } catch (err) {
      container.innerHTML = `<p style="color:var(--danger); text-align:center;">Gagal memuat: ${esc(err.message)}</p>`;
    }
  }

  function openShippingDialog(orderId) {
    const courier = prompt('Nama kurir (JNE, J&T, SiCepat, dll):');
    if (courier === null) return;
    const trackingNumber = prompt('Nomor resi pengiriman:');
    if (trackingNumber === null) return;
    const shippingStatus = prompt('Status pengiriman (dikirim / dalam_perjalanan / terkirim):', 'dikirim');
    if (!shippingStatus) return;

    api(`/admin/orders/${encodeURIComponent(orderId)}/shipping`, {
      method: 'PATCH',
      body: { courier, trackingNumber, shippingStatus }
    }).then(() => { showToast('Pengiriman diperbarui.'); loadOrders(); })
      .catch(e => showToast(e.message));
  }

  async function loadOrderDetail(orderId) {
    const content = document.getElementById('adm-order-detail-content');
    content.innerHTML = '<p style="text-align:center; color:var(--muted); padding:2rem;">Memuat rincian pesanan...</p>';
    openAdmModal(orderDetailModal);
    try {
      const data = await api(`/admin/orders/${encodeURIComponent(orderId)}`);
      const { order, items, payment } = data;
      content.innerHTML = `
        <div style="display:flex; justify-content:space-between; align-items:flex-start; border-bottom:1px solid var(--border); padding-bottom:1rem; margin-bottom:1rem;">
          <div>
            <h3 style="margin:0 0 0.25rem 0;">ID: <span class="mono">${esc(order.id)}</span></h3>
            <p style="margin:0; font-size:0.85rem; color:var(--muted);">${new Date(order.created_at).toLocaleString('id-ID')}</p>
          </div>
          <div style="text-align:right;">
            <div>${statusBadge(order.status)}</div>
            <div style="margin-top:0.35rem;">${statusBadge(payment?.status || 'belum_dibayar')}</div>
            <div style="margin-top:0.35rem;">${statusBadge(order.shipping_status || 'belum_dikirim')}</div>
          </div>
        </div>
        <div style="display:grid; grid-template-columns:1fr 1fr; gap:1rem; margin-bottom:1.25rem; font-size:0.9rem;">
          <div style="background:var(--soft); padding:0.8rem; border-radius:8px;">
            <div style="font-weight:600; margin-bottom:0.25rem;">Pelanggan &amp; Pengiriman</div>
            <div>${esc(order.customer_name)} (${esc(order.customer_email)})</div>
            <div>${esc(order.shipping_phone)}</div>
            <div style="color:var(--muted); margin-top:0.2rem;">${esc(order.shipping_address)}</div>
            ${order.notes ? `<div style="margin-top:0.4rem; font-style:italic; color:var(--muted);">Catatan: "${esc(order.notes)}"</div>` : ''}
          </div>
          <div style="background:var(--soft); padding:0.8rem; border-radius:8px;">
            <div style="font-weight:600; margin-bottom:0.25rem;">Info Pembayaran &amp; Pengiriman</div>
            <div>Metode: <strong>${esc(payment?.payment_method || '-')}</strong></div>
            <div style="color:var(--danger); font-weight:600;">Jumlah: Rp ${formatRupiah(order.total_amount)}</div>
            ${order.shipping_courier ? `<div style="margin-top:0.4rem;">Kurir: <strong>${esc(order.shipping_courier)}</strong></div>` : ''}
            ${order.shipping_tracking_number ? `<div>No. Resi: <strong class="mono">${esc(order.shipping_tracking_number)}</strong></div>` : ''}
            ${order.expires_at && order.status === 'menunggu_pembayaran' ? `<div style="margin-top:0.3rem; font-size:0.85rem; color:var(--danger);">Batas bayar: ${new Date(order.expires_at).toLocaleString('id-ID')}</div>` : ''}
          </div>
        </div>
        <div style="font-weight:600; margin-bottom:0.5rem;">Daftar Produk</div>
        <div style="border:1px solid var(--border); border-radius:8px; overflow:hidden; margin-bottom:1.25rem;">
          <table style="width:100%; border-collapse:collapse; font-size:0.9rem;">
            <thead><tr style="background:var(--soft); text-align:left;"><th style="padding:0.6rem 0.8rem;">Produk</th><th style="padding:0.6rem 0.8rem; text-align:center;">Qty</th><th style="padding:0.6rem 0.8rem; text-align:right;">Harga</th><th style="padding:0.6rem 0.8rem; text-align:right;">Total</th></tr></thead>
            <tbody>
              ${items.map(i => `<tr style="border-top:1px solid var(--border);"><td style="padding:0.6rem 0.8rem; font-weight:500;">${esc(i.product_name)}</td><td style="padding:0.6rem 0.8rem; text-align:center;">${i.qty}</td><td style="padding:0.6rem 0.8rem; text-align:right;" class="mono">Rp ${formatRupiah(i.price)}</td><td style="padding:0.6rem 0.8rem; text-align:right; font-weight:600;" class="mono">Rp ${formatRupiah(i.line_total)}</td></tr>`).join('')}
              <tr style="border-top:2px solid var(--border); background:var(--soft); font-weight:700;"><td colspan="3" style="padding:0.6rem 0.8rem; text-align:right;">Total:</td><td style="padding:0.6rem 0.8rem; text-align:right;" class="mono">Rp ${formatRupiah(order.total_amount)}</td></tr>
            </tbody>
          </table>
        </div>
        ${payment?.proof_file ? `<div style="margin-bottom:1rem;"><strong>Bukti Transfer:</strong> <a href="/api/admin/orders/${encodeURIComponent(order.id)}/payment-proof" target="_blank" rel="noopener" style="color:var(--navy);">📄 Lihat bukti pembayaran</a></div>` : ''}
        ${payment?.admin_notes ? `<div style="background:#fef2f2; border:1px solid #fecaca; border-radius:8px; padding:0.75rem; margin-bottom:1rem; font-size:0.9rem;"><strong>Catatan Admin:</strong> ${esc(payment.admin_notes)}</div>` : ''}
      `;
    } catch (err) {
      content.innerHTML = `<p style="color:var(--danger);">Gagal: ${esc(err.message)}</p>`;
    }
  }

  // --- Products ---
  async function loadProducts() {
    const container = document.getElementById('adm-products-list');
    container.innerHTML = '<p style="text-align:center; color:var(--muted); padding:2rem;">Memuat produk...</p>';
    try {
      const data = await api('/admin/products');
      container.innerHTML = `
        <table class="admin-table">
          <thead><tr>
            <th>ID</th><th>Nama Produk</th><th>Kategori</th><th>Watt</th>
            <th style="text-align:right;">Harga</th><th style="text-align:center;">Stok</th><th style="text-align:center;">Aksi</th>
          </tr></thead>
          <tbody>
            ${data.products.map(p => `
              <tr>
                <td class="mono">${esc(p.id)}</td>
                <td style="font-weight:600;">${esc(p.name)}</td>
                <td>${esc(p.category)}</td>
                <td>${p.watt} W</td>
                <td style="text-align:right;" class="mono">Rp ${formatRupiah(p.price)}</td>
                <td style="text-align:center; font-weight:700; color:${p.stock <= 3 ? 'var(--danger)' : 'inherit'};">${p.stock}</td>
                <td style="text-align:center;">
                  <button class="btn-sm btn-info adm-edit-prod" type="button" data-p='${JSON.stringify(p).replace(/'/g, "&#39;")}'>Edit</button>
                  <button class="btn-sm btn-danger adm-del-prod" type="button" data-id="${esc(p.id)}">Hapus</button>
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      `;
      container.querySelectorAll('.adm-edit-prod').forEach(b => {
        b.addEventListener('click', () => openProductForm('edit', JSON.parse(b.getAttribute('data-p'))));
      });
      container.querySelectorAll('.adm-del-prod').forEach(b => {
        b.addEventListener('click', async () => {
          if (!confirm(`Hapus produk "${b.dataset.id}"?`)) return;
          try { await api(`/admin/products/${encodeURIComponent(b.dataset.id)}`, { method: 'DELETE' }); showToast('Produk dihapus.'); loadProducts(); } catch (e) { showToast(e.message); }
        });
      });
      const categorySelect = document.getElementById('adm-product-category');
      const categories = [...new Set(data.products.map(p => p.category).filter(Boolean))].sort((a,b) => a.localeCompare(b, 'id'));
      const selectedCategory = categorySelect.value;
      categorySelect.innerHTML = '<option value="">Semua kategori</option>' + categories.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('');
      categorySelect.value = selectedCategory;
      filterProductRows();
    } catch (err) {
      container.innerHTML = `<p style="color:var(--danger);">Gagal: ${esc(err.message)}</p>`;
    }
  }

  function filterProductRows() {
    const q = document.getElementById('adm-product-search').value.trim().toLowerCase();
    const category = document.getElementById('adm-product-category').value;
    document.querySelectorAll('#adm-products-list tbody tr').forEach(row => {
      const text = row.textContent.toLowerCase();
      row.hidden = (q && !text.includes(q)) || (category && !row.children[2].textContent.includes(category));
    });
  }
  document.getElementById('adm-product-search').addEventListener('input', filterProductRows);
  document.getElementById('adm-product-category').addEventListener('change', filterProductRows);

  // --- Categories ---
  const categoryList = document.getElementById('adm-categories-list');
  async function loadCategories() {
    categoryList.innerHTML = '<p>Memuat kategori...</p>';
    try {
      const q = document.getElementById('adm-category-search').value.trim();
      const data = await api(`/admin/categories${q ? `?q=${encodeURIComponent(q)}` : ''}`);
      categoryList.innerHTML = data.categories.length ? `<table class="admin-table"><thead><tr><th>Nama</th><th>Deskripsi</th><th>Jumlah Produk</th><th>Aksi</th></tr></thead><tbody>${data.categories.map(c => `<tr><td><strong>${esc(c.name)}</strong></td><td>${esc(c.description || '—')}</td><td>${Number(c.product_count)}</td><td><button class="btn-sm btn-info adm-edit-category" data-id="${c.id}" data-name="${esc(c.name)}" data-description="${esc(c.description || '')}">Edit</button> <button class="btn-sm btn-danger adm-delete-category" data-id="${c.id}" data-name="${esc(c.name)}" data-count="${Number(c.product_count)}">Hapus</button></td></tr>`).join('')}</tbody></table>` : '<p>Belum ada kategori.</p>';
      categoryList.querySelectorAll('.adm-edit-category').forEach(btn => btn.addEventListener('click', async () => {
        const name = prompt('Nama kategori:', btn.dataset.name); if (name === null) return;
        const description = prompt('Deskripsi kategori (opsional):', btn.dataset.description); if (description === null) return;
        try { await api(`/admin/categories/${btn.dataset.id}`, { method: 'PUT', body: { name, description } }); showToast('Kategori diperbarui.'); loadCategories(); loadProducts(); }
        catch (err) { showToast(err.message); }
      }));
      categoryList.querySelectorAll('.adm-delete-category').forEach(btn => btn.addEventListener('click', async () => {
        if (!confirm(`Hapus kategori “${btn.dataset.name}”?`)) return;
        let replacementCategory;
        if (Number(btn.dataset.count) > 0) { replacementCategory = prompt(`Kategori masih dipakai ${btn.dataset.count} produk. Masukkan nama kategori pengganti yang sudah ada:`); if (!replacementCategory) return; }
        try { await api(`/admin/categories/${btn.dataset.id}`, { method: 'DELETE', body: replacementCategory ? { replacementCategory } : {} }); showToast('Kategori dihapus.'); loadCategories(); loadProducts(); }
        catch (err) { showToast(err.message); }
      }));
    } catch (err) { categoryList.innerHTML = `<p style="color:var(--danger)">Gagal memuat kategori: ${esc(err.message)}</p>`; }
  }
  document.getElementById('adm-category-search').addEventListener('input', loadCategories);
  document.getElementById('adm-add-category').addEventListener('click', async () => {
    const name = prompt('Nama kategori baru:'); if (name === null) return;
    const description = prompt('Deskripsi kategori (opsional):', ''); if (description === null) return;
    try { await api('/admin/categories', { method: 'POST', body: { name, description } }); showToast('Kategori ditambahkan.'); loadCategories(); loadProducts(); }
    catch (err) { showToast(err.message); }
  });

  // --- Analytics ---
  const analyticsPeriod = document.getElementById('adm-analytics-period');
  analyticsPeriod.addEventListener('change', () => { document.getElementById('adm-analytics-month-wrap').hidden = analyticsPeriod.value !== 'month'; });
  document.getElementById('adm-refresh-analytics').addEventListener('click', loadAnalytics);
  async function loadAnalytics() {
    const summary = document.getElementById('adm-analytics-summary');
    summary.innerHTML = '<div class="summary-card"><div class="label">Memuat analitik...</div></div>';
    const params = new URLSearchParams({ period: analyticsPeriod.value, year: document.getElementById('adm-analytics-year').value || new Date().getFullYear() });
    if (analyticsPeriod.value === 'month') params.set('month', document.getElementById('adm-analytics-month').value);
    try {
      const d = await api(`/admin/analytics?${params}`);
      const yearSelect = document.getElementById('adm-analytics-year');
      const selectedYear = params.get('year');
      yearSelect.innerHTML = d.availableYears.map(y => `<option value="${y}">${y}</option>`).join('');
      yearSelect.value = selectedYear;
      summary.innerHTML = `<div class="summary-card"><div class="label">Pendapatan</div><div class="value">Rp ${formatRupiah(d.summary.revenue)}</div></div><div class="summary-card"><div class="label">Pesanan Terbayar</div><div class="value">${d.summary.paidOrders}</div></div><div class="summary-card"><div class="label">Produk Terjual</div><div class="value">${d.summary.totalProductsSold}</div></div><div class="summary-card"><div class="label">Rata-rata Pesanan</div><div class="value">Rp ${formatRupiah(d.summary.averageOrderValue)}</div></div>`;
      document.getElementById('adm-monthly-stats').innerHTML = d.monthlyStats.some(x => x.revenue) ? `<table class="admin-table"><thead><tr><th>Bulan</th><th>Pesanan</th><th>Unit</th><th>Pendapatan</th></tr></thead><tbody>${d.monthlyStats.map(x => `<tr><td>${x.monthName}</td><td>${x.orderCount}</td><td>${x.unitsSold}</td><td>Rp ${formatRupiah(x.revenue)}</td></tr>`).join('')}</tbody></table>` : '<p>Belum ada penjualan pada tahun ini.</p>';
      document.getElementById('adm-yearly-stats').innerHTML = d.yearlyStats.length ? `<table class="admin-table"><thead><tr><th>Tahun</th><th>Pesanan</th><th>Unit</th><th>Pendapatan</th></tr></thead><tbody>${d.yearlyStats.map(x => `<tr><td>${x.year}</td><td>${x.orderCount}</td><td>${x.unitsSold}</td><td>Rp ${formatRupiah(x.revenue)}</td></tr>`).join('')}</tbody></table>` : '<p>Belum ada data penjualan.</p>';
      document.getElementById('adm-top-products').innerHTML = d.topProducts.length ? `<table class="admin-table"><thead><tr><th>Produk</th><th>Kategori</th><th>Terjual</th><th>Pendapatan</th></tr></thead><tbody>${d.topProducts.map(x => `<tr><td>${esc(x.name)}</td><td>${esc(x.category)}</td><td>${x.totalSold}</td><td>Rp ${formatRupiah(x.totalRevenue)}</td></tr>`).join('')}</tbody></table>` : '<p>Belum ada produk terjual pada periode ini.</p>';
    } catch (err) { summary.innerHTML = `<p style="color:var(--danger)">Gagal memuat analitik: ${esc(err.message)}</p>`; }
  }

  // --- Product Form ---
  let productFormMode = 'create';
  const productForm = document.getElementById('adm-product-form');
  const productFormTitle = document.getElementById('adm-product-form-title');
  const productFormError = document.getElementById('adm-product-form-error');

  document.getElementById('adm-add-product').addEventListener('click', () => openProductForm('create'));

  function openProductForm(mode, p = null) {
    productFormMode = mode;
    productFormError.hidden = true;
    productForm.reset();
    productFormTitle.textContent = mode === 'create' ? 'Tambah Produk Baru' : `Edit Produk (${p.id})`;
    const idInput = productForm.elements.id;
    if (mode === 'create') {
      idInput.readOnly = false; idInput.value = '';
    } else {
      idInput.readOnly = true; idInput.value = p.id;
      productForm.elements.name.value = p.name;
      productForm.elements.category.value = p.category;
      productForm.elements.icon.value = p.icon;
      productForm.elements.watt.value = p.watt;
      productForm.elements.spec.value = p.spec;
      productForm.elements.description.value = p.desc || p.description || '';
      productForm.elements.price.value = p.price;
      productForm.elements.strikePrice.value = p.strikePrice || '';
      productForm.elements.stock.value = p.stock;
      productForm.elements.sortOrder.value = p.sortOrder || 0;
    }
    openAdmModal(productFormModal);
  }

  productForm.addEventListener('submit', async e => {
    e.preventDefault();
    productFormError.hidden = true;
    const id = productForm.elements.id.value.trim().toLowerCase();
    const body = {
      id,
      name: productForm.elements.name.value.trim(),
      category: productForm.elements.category.value.trim(),
      icon: productForm.elements.icon.value.trim(),
      watt: Number(productForm.elements.watt.value),
      spec: productForm.elements.spec.value.trim(),
      description: productForm.elements.description.value.trim(),
      price: Number(productForm.elements.price.value),
      strikePrice: productForm.elements.strikePrice.value.trim() ? Number(productForm.elements.strikePrice.value) : null,
      stock: Number(productForm.elements.stock.value),
      sortOrder: Number(productForm.elements.sortOrder.value || 0)
    };
    const btn = productForm.querySelector('button[type="submit"]');
    btn.disabled = true; btn.textContent = 'Menyimpan...';
    try {
      if (productFormMode === 'create') {
        await api('/admin/products', { method: 'POST', body });
        showToast('Produk ditambahkan!');
      } else {
        await api(`/admin/products/${encodeURIComponent(id)}`, { method: 'PUT', body });
        showToast('Produk diperbarui!');
      }
      closeAdmModal();
      loadProducts();
    } catch (err) {
      productFormError.textContent = err.message;
      productFormError.hidden = false;
    } finally {
      btn.disabled = false; btn.textContent = 'Simpan Produk';
    }
  });

  // --- Init ---
  async function init() {
    await checkAuth();
    if (!currentAdmin) return;
    loadDashboard();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
