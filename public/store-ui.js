// ============================================================
// Home Hub - Customer Orders, Checkout & Admin Dashboard UI
// ============================================================

(function () {
  // Tombol di header
  const openOrdersBtn = document.getElementById('open-orders');
  const openAdminBtn = document.getElementById('open-admin');

  // Modals & Scrim
  const scrim = document.getElementById('scrim');
  const checkoutModal = document.getElementById('checkout-modal');
  const ordersModal = document.getElementById('orders-modal');
  const orderDetailModal = document.getElementById('order-detail-modal');
  const adminModal = document.getElementById('admin-modal');
  const productFormModal = document.getElementById('product-form-modal');

  // Form checkout
  const checkoutForm = document.getElementById('checkout-form');
  const checkoutSubtotal = document.getElementById('checkout-subtotal');
  const checkoutTotal = document.getElementById('checkout-total');
  const checkoutItemsSummary = document.getElementById('checkout-items-summary');
  const checkoutError = document.getElementById('checkout-error');
  const checkoutSubmitBtn = document.getElementById('checkout-submit');

  // Detail pesanan modal
  const orderDetailContent = document.getElementById('order-detail-content');

  // Orders list
  const ordersListContainer = document.getElementById('orders-list');

  // Admin tabs & containers
  const adminTabs = document.querySelectorAll('.admin-tab');
  const adminTabOrders = document.getElementById('admin-tab-orders');
  const adminTabProducts = document.getElementById('admin-tab-products');
  const adminOrdersList = document.getElementById('admin-orders-list');
  const adminProductsList = document.getElementById('admin-products-list');
  const adminFilterStatus = document.getElementById('admin-filter-status');
  const openAddProductBtn = document.getElementById('open-add-product');
  const productForm = document.getElementById('product-form');
  const productFormTitle = document.getElementById('product-form-title');
  const productFormError = document.getElementById('product-form-error');

  // Status mapping badge helper
  function statusBadge(status, type = 'order') {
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
    const s = labels[status] || { text: status, cls: 'badge-default' };
    return `<span class="badge ${s.cls}">${esc(s.text)}</span>`;
  }

  function closeModal(el) {
    if (el) el.hidden = true;
    const anyModalOpen = [checkoutModal, ordersModal, orderDetailModal, adminModal, productFormModal].some(m => m && !m.hidden);
    if (!anyModalOpen && (!cartPanel || cartPanel.hidden)) {
      scrim.hidden = true;
      document.body.style.overflow = '';
    }
  }

  function openModal(el) {
    el.hidden = false;
    scrim.hidden = false;
    document.body.style.overflow = 'hidden';
  }

  // Tutup modal dengan tombol close / klik scrim
  document.querySelectorAll('.close-modal-btn').forEach(btn => {
    btn.addEventListener('click', e => {
      const modal = e.target.closest('.modal, .panel');
      closeModal(modal);
    });
  });

  // Hubungkan tombol "Pesan Sekarang" di keranjang dengan modal Checkout
  if (copyOrderBtn) {
    copyOrderBtn.addEventListener('click', e => {
      e.stopImmediatePropagation();
      if (!currentUser) {
        window.location.assign('/signin');
        return;
      }
      if (!cart || cart.items.length === 0) {
        return showToast('Keranjang belanja Anda masih kosong.');
      }
      closeCart();
      openCheckoutModal();
    });
  }

  // ============================================================
  // CHECKOUT FLOW
  // ============================================================
  function openCheckoutModal() {
    checkoutError.hidden = true;
    checkoutSubtotal.textContent = `Rp ${formatRupiah(cart.subtotal)}`;
    checkoutTotal.textContent = `Rp ${formatRupiah(cart.subtotal)}`;
    checkoutItemsSummary.innerHTML = cart.items.map(item => `
      <div style="display:flex; justify-content:space-between; margin-bottom:0.4rem; font-size:0.9rem;">
        <span>${esc(item.name)} × ${item.qty}</span>
        <span class="mono" style="font-weight:600;">Rp ${formatRupiah(item.lineTotal)}</span>
      </div>
    `).join('');
    openModal(checkoutModal);
  }

  checkoutForm.addEventListener('submit', async e => {
    e.preventDefault();
    checkoutError.hidden = true;
    const shippingAddress = checkoutForm.elements.shippingAddress.value.trim();
    const shippingPhone = checkoutForm.elements.shippingPhone.value.trim();
    const paymentMethod = checkoutForm.elements.paymentMethod.value;
    const notes = checkoutForm.elements.notes.value.trim();

    if (shippingAddress.length < 5) {
      checkoutError.textContent = 'Alamat pengiriman minimal 5 karakter.';
      checkoutError.hidden = false;
      return;
    }
    if (shippingPhone.length < 8) {
      checkoutError.textContent = 'Nomor telepon minimal 8 digit.';
      checkoutError.hidden = false;
      return;
    }

    checkoutSubmitBtn.disabled = true;
    checkoutSubmitBtn.textContent = 'Membuat Pesanan...';

    try {
      const res = await api('/orders/checkout', {
        method: 'POST',
        body: { shippingAddress, shippingPhone, paymentMethod, notes }
      });
      closeModal(checkoutModal);
      checkoutForm.reset();
      // Muat ulang keranjang
      cart = { items: [], subtotal: 0, count: 0 };
      renderCart();
      showToast('Pesanan berhasil dibuat!');
      // Buka detail pesanan yang baru dibuat
      loadOrderDetail(res.orderId);
    } catch (err) {
      checkoutError.textContent = err.message;
      checkoutError.hidden = false;
    } finally {
      checkoutSubmitBtn.disabled = false;
      checkoutSubmitBtn.textContent = 'Konfirmasi & Buat Pesanan';
    }
  });

  // ============================================================
  // ORDERS LIST & DETAIL (CUSTOMER)
  // ============================================================
  if (openOrdersBtn) {
    openOrdersBtn.addEventListener('click', () => {
      if (!currentUser) return window.location.assign('/signin');
      loadOrdersList();
      openModal(ordersModal);
    });
  }

  document.querySelectorAll('.floating-orders-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      if (!currentUser) return window.location.assign('/signin');
      loadOrdersList();
      openModal(ordersModal);
    });
  });

  async function loadOrdersList() {
    ordersListContainer.innerHTML = '<p style="text-align:center; color:var(--muted); padding:2rem;">Memuat daftar pesanan...</p>';
    try {
      const data = await api('/orders');
      if (data.orders.length === 0) {
        ordersListContainer.innerHTML = `
          <div style="text-align:center; color:var(--muted); padding:2.5rem 1rem;">
            <p style="font-weight:600; margin-bottom:0.5rem;">Belum ada pesanan</p>
            <p style="font-size:0.9rem;">Pesan alat elektronik rumah tangga favorit Anda sekarang!</p>
          </div>
        `;
        return;
      }

      ordersListContainer.innerHTML = data.orders.map(o => `
        <div class="order-card" style="border:1px solid var(--border); border-radius:10px; padding:1.2rem; margin-bottom:1rem; background:var(--surface);">
          <div style="display:flex; justify-content:space-between; align-items:center; border-bottom:1px solid var(--border); padding-bottom:0.6rem; margin-bottom:0.75rem;">
            <div>
              <span class="mono" style="font-weight:700; color:var(--navy);">${esc(o.id)}</span>
              <span style="font-size:0.8rem; color:var(--muted); margin-left:0.5rem;">${new Date(o.created_at).toLocaleDateString('id-ID', { day:'numeric', month:'short', year:'numeric', hour:'2-digit', minute:'2-digit' })}</span>
            </div>
            <div>
              ${statusBadge(o.status, 'order')}
            </div>
          </div>
          <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:0.5rem;">
            <div>
              <div style="font-size:0.85rem; color:var(--muted);">Total Pesanan:</div>
              <div class="mono" style="font-size:1.15rem; font-weight:700; color:var(--navy);">Rp ${formatRupiah(o.total_amount)}</div>
              <div style="font-size:0.85rem; margin-top:0.25rem;">
                Status Bayar: ${statusBadge(o.payment_status || 'belum_dibayar', 'payment')}
              </div>
            </div>
            <div style="display:flex; gap:0.5rem;">
              ${(o.status === 'menunggu_pembayaran' || o.status === 'menunggu_konfirmasi') ? `
                <button class="btn sec cancel-order-btn" type="button" data-id="${esc(o.id)}" style="font-size:0.85rem; padding:0.4rem 0.8rem;">Batalkan</button>
              ` : ''}
              <button class="btn pri view-order-btn" type="button" data-id="${esc(o.id)}" style="font-size:0.85rem; padding:0.4rem 0.9rem;">Rincian & Pembayaran</button>
            </div>
          </div>
        </div>
      `).join('');

      ordersListContainer.querySelectorAll('.view-order-btn').forEach(btn => {
        btn.addEventListener('click', () => loadOrderDetail(btn.dataset.id));
      });

      ordersListContainer.querySelectorAll('.cancel-order-btn').forEach(btn => {
        btn.addEventListener('click', () => cancelOrder(btn.dataset.id));
      });
    } catch (err) {
      ordersListContainer.innerHTML = `<p style="color:var(--danger); text-align:center;">Gagal memuat pesanan: ${esc(err.message)}</p>`;
    }
  }

  async function cancelOrder(orderId) {
    if (!confirm(`Batalkan pesanan ${orderId}? Stok produk yang dipesan akan dikembalikan.`)) return;
    try {
      await api(`/orders/${encodeURIComponent(orderId)}/cancel`, { method: 'POST' });
      showToast('Pesanan berhasil dibatalkan.');
      loadOrdersList();
      if (!orderDetailModal.hidden) loadOrderDetail(orderId);
      loadProducts(); // Perbarui stok di katalog
    } catch (err) {
      showToast(err.message);
    }
  }

  async function loadOrderDetail(orderId) {
    orderDetailContent.innerHTML = '<p style="text-align:center; color:var(--muted); padding:2rem;">Memuat rincian pesanan...</p>';
    openModal(orderDetailModal);

    try {
      const data = await api(`/orders/${encodeURIComponent(orderId)}`);
      const { order, items, payment } = data;

      const bankInfo = {
        transfer_bca: { name: 'Bank BCA', rek: '123-456-7890', an: 'PT Home Hub Indonesia' },
        transfer_mandiri: { name: 'Bank Mandiri', rek: '987-654-3210', an: 'PT Home Hub Indonesia' },
        transfer_bri: { name: 'Bank BRI', rek: '112-233-4455', an: 'PT Home Hub Indonesia' },
        qris: { name: 'QRIS Home Hub', rek: 'Scan kode QR di kasir / transfer e-wallet', an: 'Home Hub Official' }
      }[payment?.payment_method] || { name: 'Transfer Bank Manual', rek: '123-456-7890', an: 'Home Hub' };

      const canUploadProof = (order.status === 'menunggu_pembayaran' || order.status === 'menunggu_konfirmasi') &&
                             payment?.status !== 'disetujui';

      orderDetailContent.innerHTML = `
        <div style="display:flex; justify-content:space-between; align-items:flex-start; border-bottom:1px solid var(--border); padding-bottom:1rem; margin-bottom:1rem;">
          <div>
            <h3 style="margin:0 0 0.25rem 0; font-size:1.2rem;">ID: <span class="mono">${esc(order.id)}</span></h3>
            <p style="margin:0; font-size:0.85rem; color:var(--muted);">${new Date(order.created_at).toLocaleString('id-ID')}</p>
          </div>
          <div style="text-align:right;">
            <div>${statusBadge(order.status, 'order')}</div>
            <div style="margin-top:0.35rem;">${statusBadge(payment?.status || 'belum_dibayar', 'payment')}</div>
          </div>
        </div>

        <div style="display:grid; grid-template-columns:1fr 1fr; gap:1rem; margin-bottom:1.25rem; font-size:0.9rem;">
          <div style="background:var(--soft); padding:0.8rem; border-radius:8px;">
            <div style="font-weight:600; margin-bottom:0.25rem;">Tujuan Pengiriman</div>
            <div>${esc(order.customer_name)} (${esc(order.shipping_phone)})</div>
            <div style="color:var(--muted); margin-top:0.2rem;">${esc(order.shipping_address)}</div>
            ${order.notes ? `<div style="margin-top:0.4rem; font-style:italic; color:var(--muted);">Catatan: "${esc(order.notes)}"</div>` : ''}
          </div>
          <div style="background:var(--soft); padding:0.8rem; border-radius:8px;">
            <div style="font-weight:600; margin-bottom:0.25rem;">Instruksi Pembayaran</div>
            <div>Metode: <strong>${esc(bankInfo.name)}</strong></div>
            <div>No. Rek: <strong class="mono">${esc(bankInfo.rek)}</strong></div>
            <div>Atas Nama: <strong>${esc(bankInfo.an)}</strong></div>
            <div style="margin-top:0.4rem; color:var(--danger); font-weight:600;">Jumlah: Rp ${formatRupiah(order.total_amount)}</div>
          </div>
        </div>

        <div style="background:var(--soft); padding:0.8rem; border-radius:8px; margin-bottom:1.25rem; font-size:0.9rem;">
          <div style="font-weight:600; margin-bottom:0.35rem;">Progres Pengiriman</div>
          <div>Status: ${statusBadge(order.shipping_status || 'belum_dikirim')}</div>
          ${order.shipping_courier ? `<div style="margin-top:0.3rem;">Kurir: <strong>${esc(order.shipping_courier)}</strong></div>` : ''}
          ${order.shipping_tracking_number ? `<div>No. Resi: <strong class="mono">${esc(order.shipping_tracking_number)}</strong></div>` : ''}
          ${order.shipped_at ? `<div style="color:var(--muted); margin-top:0.2rem;">Dikirim ${new Date(order.shipped_at).toLocaleString('id-ID')}</div>` : ''}
          ${order.expires_at && order.status === 'menunggu_pembayaran' ? `<div style="color:var(--danger); margin-top:0.3rem;">Batas pembayaran: ${new Date(order.expires_at).toLocaleString('id-ID')}</div>` : ''}
        </div>

        <div style="font-weight:600; margin-bottom:0.5rem;">Daftar Produk Pesanan</div>
        <div style="border:1px solid var(--border); border-radius:8px; overflow:hidden; margin-bottom:1.25rem;">
          <table style="width:100%; border-collapse:collapse; font-size:0.9rem;">
            <thead>
              <tr style="background:var(--soft); text-align:left;">
                <th style="padding:0.6rem 0.8rem;">Produk</th>
                <th style="padding:0.6rem 0.8rem; text-align:center;">Jumlah</th>
                <th style="padding:0.6rem 0.8rem; text-align:right;">Harga</th>
                <th style="padding:0.6rem 0.8rem; text-align:right;">Total</th>
              </tr>
            </thead>
            <tbody>
              ${items.map(i => `
                <tr style="border-top:1px solid var(--border);">
                  <td style="padding:0.6rem 0.8rem; font-weight:500;">${esc(i.product_name)}</td>
                  <td style="padding:0.6rem 0.8rem; text-align:center;">${i.qty}</td>
                  <td style="padding:0.6rem 0.8rem; text-align:right;" class="mono">Rp ${formatRupiah(i.price)}</td>
                  <td style="padding:0.6rem 0.8rem; text-align:right; font-weight:600;" class="mono">Rp ${formatRupiah(i.line_total)}</td>
                </tr>
              `).join('')}
              <tr style="border-top:2px solid var(--border); background:var(--soft); font-weight:700;">
                <td colspan="3" style="padding:0.6rem 0.8rem; text-align:right;">Total Tagihan:</td>
                <td style="padding:0.6rem 0.8rem; text-align:right; color:var(--navy);" class="mono">Rp ${formatRupiah(order.total_amount)}</td>
              </tr>
            </tbody>
          </table>
        </div>

        ${payment?.admin_notes ? `
          <div style="background:#fef2f2; border:1px solid #fecaca; border-radius:8px; padding:0.75rem; margin-bottom:1.25rem; font-size:0.9rem;">
            <strong>Catatan Admin:</strong> ${esc(payment.admin_notes)}
          </div>
        ` : ''}

        ${payment?.proof_file ? `
          <div style="margin-bottom:1.25rem;">
            <div style="font-weight:600; margin-bottom:0.4rem;">Bukti Transfer yang Telah Diunggah:</div>
            <a href="/api/orders/${encodeURIComponent(order.id)}/payment-proof" target="_blank" rel="noopener" style="display:inline-block; padding:0.4rem 0.8rem; background:var(--soft); border-radius:6px; color:var(--navy); font-size:0.9rem; text-decoration:none;">
              📄 Lihat Bukti Pembayaran
            </a>
          </div>
        ` : ''}

        ${canUploadProof ? `
          <div style="border-top:1px solid var(--border); padding-top:1rem; margin-top:1rem;">
            <h4 style="margin:0 0 0.5rem 0;">${payment?.proof_file ? 'Unggah Ulang Bukti Pembayaran' : 'Konfirmasi & Unggah Bukti Pembayaran'}</h4>
            <p style="font-size:0.85rem; color:var(--muted); margin-bottom:0.75rem;">
              Format: JPG, PNG, atau PDF (maksimal 5 MB).
            </p>
            <form id="upload-proof-form">
              <input type="file" name="proofFile" accept="image/jpeg,image/png,image/webp,application/pdf" required style="margin-bottom:0.6rem; display:block;">
              <textarea name="notes" placeholder="Catatan opsional (nama pemilik rekening, dll)..." rows="2" style="width:100%; border:1px solid var(--border); border-radius:6px; padding:0.5rem; margin-bottom:0.6rem; font-family:inherit;"></textarea>
              <div id="upload-proof-error" class="auth-error" hidden></div>
              <button class="btn pri" id="upload-proof-btn" type="submit" style="padding:0.5rem 1rem;">Kirim Bukti Pembayaran</button>
            </form>
          </div>
        ` : ''}
      `;

      const uploadProofForm = document.getElementById('upload-proof-form');
      if (uploadProofForm) {
        uploadProofForm.addEventListener('submit', async e => {
          e.preventDefault();
          const errBox = document.getElementById('upload-proof-error');
          const submitBtn = document.getElementById('upload-proof-btn');
          errBox.hidden = true;

          const fileInput = uploadProofForm.elements.proofFile;
          if (!fileInput.files || !fileInput.files[0]) {
            errBox.textContent = 'Pilih file bukti pembayaran.';
            errBox.hidden = false;
            return;
          }

          submitBtn.disabled = true;
          submitBtn.textContent = 'Mengunggah...';

          const formData = new FormData();
          formData.append('proofFile', fileInput.files[0]);
          formData.append('notes', uploadProofForm.elements.notes.value.trim());

          try {
            const res = await fetch(`/api/orders/${encodeURIComponent(order.id)}/payment-proof`, {
              method: 'POST',
              credentials: 'same-origin',
              body: formData
            });
            const result = await res.json();
            if (!res.ok) throw new Error(result.error || 'Gagal mengunggah bukti.');

            showToast('Bukti pembayaran berhasil dikirim!');
            loadOrderDetail(order.id);
            loadOrdersList();
          } catch (uploadErr) {
            errBox.textContent = uploadErr.message;
            errBox.hidden = false;
          } finally {
            submitBtn.disabled = false;
            submitBtn.textContent = 'Kirim Bukti Pembayaran';
          }
        });
      }
    } catch (err) {
      orderDetailContent.innerHTML = `<p style="color:var(--danger); text-align:center;">Gagal memuat rincian: ${esc(err.message)}</p>`;
    }
  }

  // ============================================================
  // ADMIN PANEL
  // ============================================================
  if (openAdminBtn) {
    openAdminBtn.addEventListener('click', () => {
      if (!currentUser || currentUser.role !== 'admin') {
        return showToast('Akses ditolak. Khusus Admin.');
      }
      window.location.assign('/admin');
    });
  }

  // Switch Admin Tabs
  adminTabs.forEach(tab => {
    tab.addEventListener('click', () => {
      adminTabs.forEach(t => t.setAttribute('aria-selected', 'false'));
      tab.setAttribute('aria-selected', 'true');
      const target = tab.dataset.tab;
      adminTabOrders.hidden = target !== 'orders';
      adminTabProducts.hidden = target !== 'products';
    });
  });

  if (adminFilterStatus) {
    adminFilterStatus.addEventListener('change', () => loadAdminOrders());
  }

  // Admin: Load Pesanan
  async function loadAdminOrders() {
    adminOrdersList.innerHTML = '<p style="text-align:center; color:var(--muted); padding:2rem;">Memuat daftar pesanan...</p>';
    const status = adminFilterStatus ? adminFilterStatus.value : '';
    try {
      const q = status ? `?status=${encodeURIComponent(status)}` : '';
      const data = await api(`/admin/orders${q}`);
      if (data.orders.length === 0) {
        adminOrdersList.innerHTML = '<p style="text-align:center; color:var(--muted); padding:2rem;">Tidak ada pesanan.</p>';
        return;
      }

      adminOrdersList.innerHTML = data.orders.map(o => `
        <div class="admin-order-item" style="border:1px solid var(--border); border-radius:8px; padding:1rem; margin-bottom:0.75rem; background:var(--surface);">
          <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:0.5rem; margin-bottom:0.5rem;">
            <div>
              <strong class="mono" style="color:var(--navy); font-size:1rem;">${esc(o.id)}</strong>
              <span style="font-size:0.8rem; color:var(--muted); margin-left:0.5rem;">${new Date(o.created_at).toLocaleString('id-ID')}</span>
            </div>
            <div>
              ${statusBadge(o.status, 'order')}
              ${statusBadge(o.payment_status || 'belum_dibayar', 'payment')}
            </div>
          </div>
          <div style="font-size:0.9rem; line-height:1.4; margin-bottom:0.5rem;">
            <strong>${esc(o.customer_name)}</strong> (${esc(o.customer_email)} - ${esc(o.shipping_phone)})<br>
            <span style="color:var(--muted);">Alamat: ${esc(o.shipping_address)}</span><br>
            <span class="mono" style="font-weight:700;">Total: Rp ${formatRupiah(o.total_amount)}</span> (${esc(o.payment_method)})
          </div>
          ${o.proof_file ? `
            <div style="margin-bottom:0.5rem;">
              <a href="/api/admin/orders/${encodeURIComponent(o.id)}/payment-proof" target="_blank" rel="noopener" style="font-size:0.85rem; color:var(--navy); font-weight:600; text-decoration:underline;">
                🔍 Lihat Bukti Transfer
              </a>
            </div>
          ` : '<div style="font-size:0.85rem; color:var(--muted); margin-bottom:0.5rem;">(Belum ada bukti transfer)</div>'}
          
          <div style="display:flex; gap:0.5rem; flex-wrap:wrap; align-items:center; border-top:1px solid var(--border); padding-top:0.6rem; margin-top:0.4rem;">
            <button class="btn-sm btn-info admin-view-order-btn" type="button" data-id="${esc(o.id)}">Detail</button>

            ${o.payment_status === 'menunggu_verifikasi' ? `
              <button class="btn-sm btn-success admin-approve-pay-btn" type="button" data-id="${esc(o.id)}">✓ Setujui Bayar</button>
              <button class="btn-sm btn-danger admin-reject-pay-btn" type="button" data-id="${esc(o.id)}">✕ Tolak Bayar</button>
            ` : ''}

            ${o.status === 'diproses' ? `
              <button class="btn-sm btn-success admin-complete-order-btn" type="button" data-id="${esc(o.id)}">Selesaikan Pesanan</button>
            ` : ''}

            ${(o.status !== 'selesai' && o.status !== 'dibatalkan') ? `
              <button class="btn-sm btn-secondary admin-cancel-order-btn" type="button" data-id="${esc(o.id)}">Batalkan</button>
            ` : ''}
          </div>
        </div>
      `).join('');

      adminOrdersList.querySelectorAll('.admin-view-order-btn').forEach(btn => {
        btn.addEventListener('click', () => loadOrderDetail(btn.dataset.id));
      });

      adminOrdersList.querySelectorAll('.admin-approve-pay-btn').forEach(btn => {
        btn.addEventListener('click', async () => {
          const notes = prompt('Catatan persetujuan (opsional):', 'Pembayaran sesuai rekening.');
          if (notes === null) return;
          try {
            await api(`/admin/orders/${encodeURIComponent(btn.dataset.id)}/verify-payment`, {
              method: 'POST',
              body: { action: 'approve', notes }
            });
            showToast('Pembayaran berhasil disetujui.');
            loadAdminOrders();
          } catch (err) {
            showToast(err.message);
          }
        });
      });

      adminOrdersList.querySelectorAll('.admin-reject-pay-btn').forEach(btn => {
        btn.addEventListener('click', async () => {
          const notes = prompt('Alasan penolakan bukti pembayaran:', 'Bukti transfer buram atau nominal tidak sesuai.');
          if (!notes) return;
          try {
            await api(`/admin/orders/${encodeURIComponent(btn.dataset.id)}/verify-payment`, {
              method: 'POST',
              body: { action: 'reject', notes }
            });
            showToast('Pembayaran ditolak.');
            loadAdminOrders();
          } catch (err) {
            showToast(err.message);
          }
        });
      });

      adminOrdersList.querySelectorAll('.admin-complete-order-btn').forEach(btn => {
        btn.addEventListener('click', async () => {
          if (!confirm(`Selesaikan pesanan ${btn.dataset.id}?`)) return;
          try {
            await api(`/admin/orders/${encodeURIComponent(btn.dataset.id)}/status`, {
              method: 'PATCH',
              body: { status: 'selesai' }
            });
            showToast('Pesanan selesai!');
            loadAdminOrders();
          } catch (err) {
            showToast(err.message);
          }
        });
      });

      adminOrdersList.querySelectorAll('.admin-cancel-order-btn').forEach(btn => {
        btn.addEventListener('click', async () => {
          if (!confirm(`Batalkan pesanan ${btn.dataset.id}? Stok akan dikembalikan.`)) return;
          try {
            await api(`/admin/orders/${encodeURIComponent(btn.dataset.id)}/status`, {
              method: 'PATCH',
              body: { status: 'dibatalkan' }
            });
            showToast('Pesanan dibatalkan & stok dikembalikan.');
            loadAdminOrders();
            loadProducts();
          } catch (err) {
            showToast(err.message);
          }
        });
      });

    } catch (err) {
      adminOrdersList.innerHTML = `<p style="color:var(--danger); text-align:center;">Gagal memuat: ${esc(err.message)}</p>`;
    }
  }

  // Admin: Load Produk Katalog CRUD
  async function loadAdminProducts() {
    adminProductsList.innerHTML = '<p style="text-align:center; color:var(--muted); padding:2rem;">Memuat produk...</p>';
    try {
      const data = await api('/admin/products');
      adminProductsList.innerHTML = `
        <table style="width:100%; border-collapse:collapse; font-size:0.9rem;">
          <thead>
            <tr style="background:var(--soft); text-align:left;">
              <th style="padding:0.6rem 0.8rem;">ID</th>
              <th style="padding:0.6rem 0.8rem;">Nama Produk</th>
              <th style="padding:0.6rem 0.8rem;">Kategori</th>
              <th style="padding:0.6rem 0.8rem;">Watt</th>
              <th style="padding:0.6rem 0.8rem; text-align:right;">Harga</th>
              <th style="padding:0.6rem 0.8rem; text-align:center;">Stok</th>
              <th style="padding:0.6rem 0.8rem; text-align:center;">Aksi</th>
            </tr>
          </thead>
          <tbody>
            ${data.products.map(p => `
              <tr style="border-top:1px solid var(--border);">
                <td style="padding:0.6rem 0.8rem;" class="mono">${esc(p.id)}</td>
                <td style="padding:0.6rem 0.8rem; font-weight:600;">${esc(p.name)}</td>
                <td style="padding:0.6rem 0.8rem;">${esc(p.category)}</td>
                <td style="padding:0.6rem 0.8rem;">${p.watt} W</td>
                <td style="padding:0.6rem 0.8rem; text-align:right;" class="mono">Rp ${formatRupiah(p.price)}</td>
                <td style="padding:0.6rem 0.8rem; text-align:center; font-weight:700; color:${p.stock <= 3 ? 'var(--danger)' : 'inherit'};">${p.stock}</td>
                <td style="padding:0.6rem 0.8rem; text-align:center;">
                  <button class="btn-sm btn-info edit-prod-btn" type="button" data-p='${JSON.stringify(p).replace(/'/g, "&#39;")}'>Edit</button>
                  <button class="btn-sm btn-danger del-prod-btn" type="button" data-id="${esc(p.id)}">Hapus</button>
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      `;

      adminProductsList.querySelectorAll('.edit-prod-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          const p = JSON.parse(btn.getAttribute('data-p'));
          openProductForm('edit', p);
        });
      });

      adminProductsList.querySelectorAll('.del-prod-btn').forEach(btn => {
        btn.addEventListener('click', async () => {
          if (!confirm(`Hapus produk "${btn.dataset.id}"?`)) return;
          try {
            await api(`/admin/products/${encodeURIComponent(btn.dataset.id)}`, { method: 'DELETE' });
            showToast('Produk berhasil dihapus.');
            loadAdminProducts();
            loadProducts();
          } catch (err) {
            showToast(err.message);
          }
        });
      });
    } catch (err) {
      adminProductsList.innerHTML = `<p style="color:var(--danger); text-align:center;">Gagal memuat produk: ${esc(err.message)}</p>`;
    }
  }

  // Admin: Form Produk Modal (Create / Edit)
  let productFormMode = 'create';
  if (openAddProductBtn) {
    openAddProductBtn.addEventListener('click', () => openProductForm('create'));
  }

  function openProductForm(mode, p = null) {
    productFormMode = mode;
    productFormError.hidden = true;
    productForm.reset();
    productFormTitle.textContent = mode === 'create' ? 'Tambah Produk Baru' : `Edit Produk (${p.id})`;

    const idInput = productForm.elements.id;
    if (mode === 'create') {
      idInput.readOnly = false;
      idInput.value = '';
    } else {
      idInput.readOnly = true;
      idInput.value = p.id;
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
    openModal(productFormModal);
  }

  productForm.addEventListener('submit', async e => {
    e.preventDefault();
    productFormError.hidden = true;

    const id = productForm.elements.id.value.trim().toLowerCase();
    const name = productForm.elements.name.value.trim();
    const category = productForm.elements.category.value.trim();
    const icon = productForm.elements.icon.value.trim();
    const watt = Number(productForm.elements.watt.value);
    const spec = productForm.elements.spec.value.trim();
    const description = productForm.elements.description.value.trim();
    const price = Number(productForm.elements.price.value);
    const strikePriceVal = productForm.elements.strikePrice.value.trim();
    const strikePrice = strikePriceVal ? Number(strikePriceVal) : null;
    const stock = Number(productForm.elements.stock.value);
    const sortOrder = Number(productForm.elements.sortOrder.value || 0);

    const body = { id, name, category, icon, watt, spec, description, price, strikePrice, stock, sortOrder };

    const submitBtn = productForm.querySelector('button[type="submit"]');
    submitBtn.disabled = true;
    submitBtn.textContent = 'Menyimpan...';

    try {
      if (productFormMode === 'create') {
        await api('/admin/products', { method: 'POST', body });
        showToast('Produk baru berhasil ditambahkan!');
      } else {
        await api(`/admin/products/${encodeURIComponent(id)}`, { method: 'PUT', body });
        showToast('Produk berhasil diperbarui!');
      }
      closeModal(productFormModal);
      loadAdminProducts();
      loadProducts();
    } catch (err) {
      productFormError.textContent = err.message;
      productFormError.hidden = false;
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Simpan Produk';
    }
  });

  // Listener perubahan status user login
  document.addEventListener('hh:user', e => {
    const user = e.detail;
    if (openOrdersBtn) {
      openOrdersBtn.hidden = !user;
    }
    document.querySelectorAll('.floating-orders-btn').forEach(b => {
      b.hidden = !user;
    });
    if (openAdminBtn) {
      openAdminBtn.hidden = !(user && user.role === 'admin');
    }
  });

})();
