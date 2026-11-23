// ============================================================
// Jendela Masuk / Daftar
// Memakai api(), showToast(), setUser() dari pmagang.js
// ============================================================
(function () {
  const authBtn = document.getElementById('open-auth');
  const hello = document.getElementById('user-hello');
  const authScrim = document.getElementById('auth-scrim');
  const authModal = document.getElementById('auth-modal');
  const closeBtn = document.getElementById('close-auth');
  const authTitle = document.getElementById('auth-title');
  const tabs = authModal.querySelectorAll('.auth-tab');
  const form = document.getElementById('auth-form');
  const nameField = document.getElementById('field-name');
  const pwHint = document.getElementById('pw-hint');
  const errorBox = document.getElementById('auth-error');
  const submitBtn = document.getElementById('auth-submit');

  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  let mode = 'login';

  function setMode(next) {
    mode = next;
    const isRegister = mode === 'register';
    tabs.forEach(tab => tab.setAttribute('aria-selected', String(tab.dataset.mode === mode)));
    nameField.hidden = !isRegister;
    pwHint.hidden = !isRegister;
    authTitle.textContent = isRegister ? 'Buat akun Home Hub' : 'Masuk ke Home Hub';
    submitBtn.textContent = isRegister ? 'Daftar' : 'Masuk';
    form.elements.password.autocomplete = isRegister ? 'new-password' : 'current-password';
    hideError();
  }

  function showError(message) {
    errorBox.textContent = message;
    errorBox.hidden = false;
  }

  function hideError() {
    errorBox.hidden = true;
    errorBox.textContent = '';
  }

  function openAuth(nextMode) {
    setMode(nextMode === 'register' ? 'register' : 'login');
    authScrim.hidden = false;
    authModal.hidden = false;
    document.body.style.overflow = 'hidden';
    const first = mode === 'register' ? form.elements.name : form.elements.email;
    setTimeout(() => first.focus(), 0);
  }

  function closeAuth() {
    authModal.hidden = true;
    authScrim.hidden = true;
    document.body.style.overflow = '';
    form.reset();
    hideError();
  }

  // dipanggil dari pmagang.js (misalnya saat menekan "Tambah" sebelum masuk)
  window.openAuth = openAuth;

  tabs.forEach(tab => tab.addEventListener('click', () => setMode(tab.dataset.mode)));
  closeBtn.addEventListener('click', closeAuth);
  authScrim.addEventListener('click', closeAuth);
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !authModal.hidden) closeAuth();
  });

  form.addEventListener('submit', async e => {
    e.preventDefault();
    hideError();

    const name = form.elements.name.value.trim();
    const email = form.elements.email.value.trim();
    const password = form.elements.password.value;

    if (mode === 'register' && name.length < 2) return showError('Nama minimal 2 karakter.');
    if (!EMAIL_RE.test(email)) return showError('Format email tidak valid.');
    if (!password) return showError('Kata sandi wajib diisi.');
    if (mode === 'register' && password.length < 8) return showError('Kata sandi minimal 8 karakter.');

    submitBtn.disabled = true;
    submitBtn.textContent = 'Memproses...';
    try {
      const path = mode === 'register' ? '/auth/register' : '/auth/login';
      const body = mode === 'register' ? { name, email, password } : { email, password };
      const data = await api(path, { method: 'POST', body });
      closeAuth();
      await setUser(data.user);
      showToast(mode === 'register' ? `Akun dibuat. Selamat datang, ${data.user.name}!` : `Halo, ${data.user.name}!`);
    } catch (err) {
      showError(err.message);
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = mode === 'register' ? 'Daftar' : 'Masuk';
    }
  });

  // Tombol di header: "Masuk" saat belum login, "Keluar" saat sudah login
  authBtn.addEventListener('click', async () => {
    if (!currentUser) return openAuth('login');
    try {
      await api('/auth/logout', { method: 'POST' });
    } catch (err) {
      return showToast(err.message);
    }
    await setUser(null);
    showToast('Kamu sudah keluar');
  });

  document.addEventListener('hh:user', e => {
    const user = e.detail;
    authBtn.textContent = user ? 'Keluar' : 'Masuk';
    hello.hidden = !user;
    hello.textContent = user ? `Halo, ${user.name.split(' ')[0]}` : '';
  });
})();
