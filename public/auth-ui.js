// ============================================================
// Jendela Masuk / Daftar / Verifikasi OTP (2FA)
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
  const tabsContainer = authModal.querySelector('.auth-tabs');
  const form = document.getElementById('auth-form');
  const nameField = document.getElementById('field-name');
  const pwHint = document.getElementById('pw-hint');
  const errorBox = document.getElementById('auth-error');
  const submitBtn = document.getElementById('auth-submit');

  // Elemen verifikasi OTP
  let verifySection = document.getElementById('verify-section');
  if (!verifySection) {
    verifySection = document.createElement('div');
    verifySection.id = 'verify-section';
    verifySection.hidden = true;
    verifySection.innerHTML = `
      <div id="dev-otp-banner" style="background:#eff6ff; border:1px solid #bfdbfe; color:#1e40af; padding:0.75rem; border-radius:8px; font-size:0.85rem; margin-bottom:1rem;" hidden>
        <strong>🛠️ Mode Lokal (Tanpa SMTP):</strong><br>
        Gunakan kode verifikasi sementara ini untuk pengujian:<br>
        <div style="margin-top:0.4rem; text-align:center;">
          <span id="dev-otp-code" class="mono" style="font-size:1.4rem; font-weight:700; color:#1d4ed8; letter-spacing:4px; background:#dbeafe; padding:0.2rem 0.8rem; border-radius:6px; display:inline-block;"></span>
        </div>
      </div>
      <p id="verify-info" style="font-size:0.9rem; color:var(--muted); margin-bottom:1rem; line-height:1.4;"></p>
      <label style="display:block; margin-bottom:0.75rem; font-weight:500;">
        Kode Verifikasi 6 Angka
        <input type="text" id="verify-code" maxlength="6" inputmode="numeric" placeholder="123456" autocomplete="one-time-code" style="width:100%; font-size:1.4rem; letter-spacing:6px; text-align:center; padding:0.6rem; margin-top:0.35rem; font-family:monospace; border:2px solid var(--border); border-radius:8px;">
      </label>
      <p class="auth-error" id="verify-error" role="alert" hidden></p>
      <button class="btn pri" id="verify-submit-btn" type="button" style="width:100%; padding:0.75rem; font-size:1rem; margin-bottom:0.5rem;">Verifikasi & Lanjutkan</button>
      <div style="display:flex; justify-content:space-between; align-items:center; margin-top:0.75rem;">
        <button class="btn-link" id="verify-resend-btn" type="button" style="background:none; border:none; color:var(--navy); font-size:0.85rem; cursor:pointer; text-decoration:underline;">Kirim Ulang Kode</button>
        <button class="btn-link" id="verify-back-btn" type="button" style="background:none; border:none; color:var(--muted); font-size:0.85rem; cursor:pointer;">← Kembali</button>
      </div>
    `;
    authModal.appendChild(verifySection);
  }

  const devOtpBanner = document.getElementById('dev-otp-banner');
  const devOtpCode = document.getElementById('dev-otp-code');
  const verifyInfo = document.getElementById('verify-info');
  const verifyCodeInput = document.getElementById('verify-code');
  const verifyError = document.getElementById('verify-error');
  const verifySubmitBtn = document.getElementById('verify-submit-btn');
  const verifyResendBtn = document.getElementById('verify-resend-btn');
  const verifyBackBtn = document.getElementById('verify-back-btn');

  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  let mode = 'login';
  let activeChallenge = null; // { challengeToken, email, purpose, isDevMode, devCode }

  function setMode(next) {
    mode = next;
    activeChallenge = null;
    const isRegister = mode === 'register';
    tabs.forEach(tab => tab.setAttribute('aria-selected', String(tab.dataset.mode === mode)));
    tabsContainer.hidden = false;
    form.hidden = false;
    verifySection.hidden = true;
    devOtpBanner.hidden = true;

    nameField.hidden = !isRegister;
    pwHint.hidden = !isRegister;
    authTitle.textContent = isRegister ? 'Buat akun Home Hub' : 'Masuk ke Home Hub';
    submitBtn.textContent = isRegister ? 'Daftar' : 'Masuk';
    form.elements.password.autocomplete = isRegister ? 'new-password' : 'current-password';
    hideError();
  }

  function showVerifyMode(challenge) {
    activeChallenge = challenge;
    tabsContainer.hidden = true;
    form.hidden = true;
    verifySection.hidden = false;
    hideError();

    const purposeText = challenge.purpose === 'register' ? 'pendaftaran akun' : 'masuk (2FA)';
    authTitle.textContent = 'Verifikasi Kode Email';

    if (challenge.isDevMode && challenge.devCode) {
      devOtpBanner.hidden = false;
      devOtpCode.textContent = challenge.devCode;
      verifyCodeInput.value = challenge.devCode;
      verifyInfo.innerHTML = `Mode lokal aktif untuk <strong>${esc(challenge.email)}</strong>. Masukkan kode di atas untuk menyelesaikan ${purposeText}.`;
    } else {
      devOtpBanner.hidden = true;
      verifyCodeInput.value = '';
      verifyInfo.innerHTML = `Kode verifikasi 6 digit telah dikirim ke <strong>${esc(challenge.email)}</strong> untuk ${purposeText}. Masukkan kode sebelum kedaluwarsa (10 menit).`;
    }

    setTimeout(() => verifyCodeInput.focus(), 50);
  }

  function showError(message, inVerify = false) {
    const box = inVerify ? verifyError : errorBox;
    box.textContent = message;
    box.hidden = false;
  }

  function hideError() {
    errorBox.hidden = true;
    errorBox.textContent = '';
    verifyError.hidden = true;
    verifyError.textContent = '';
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
    activeChallenge = null;
    hideError();
  }

  window.openAuth = openAuth;

  tabs.forEach(tab => tab.addEventListener('click', () => setMode(tab.dataset.mode)));
  closeBtn.addEventListener('click', closeAuth);
  authScrim.addEventListener('click', closeAuth);
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !authModal.hidden) closeAuth();
  });

  // Submit Form Register / Login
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

      if (data.requiresVerification) {
        showVerifyMode({
          challengeToken: data.challengeToken,
          email: data.email,
          purpose: data.purpose,
          isDevMode: data.isDevMode,
          devCode: data.devCode
        });
      } else if (data.user) {
        closeAuth();
        await setUser(data.user);
        if (data.user.role === 'admin') window.location.replace('/admin');
        showToast(`Halo, ${data.user.name}!`);
      }
    } catch (err) {
      showError(err.message);
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = mode === 'register' ? 'Daftar' : 'Masuk';
    }
  });

  // Submit Kode OTP
  verifySubmitBtn.addEventListener('click', async () => {
    hideError();
    const code = verifyCodeInput.value.trim();
    if (!code || code.length !== 6) {
      return showError('Masukkan 6 digit kode verifikasi.', true);
    }
    if (!activeChallenge || !activeChallenge.challengeToken) {
      return showError('Sesi verifikasi hilang. Silakan masuk ulang.', true);
    }

    verifySubmitBtn.disabled = true;
    verifySubmitBtn.textContent = 'Memverifikasi...';
    try {
      const data = await api('/auth/verify', {
        method: 'POST',
        body: {
          challengeToken: activeChallenge.challengeToken,
          code
        }
      });
      closeAuth();
      await setUser(data.user);
      if (data.user.role === 'admin') window.location.replace('/admin');
      showToast(`Verifikasi berhasil! Selamat datang, ${data.user.name}.`);
    } catch (err) {
      showError(err.message, true);
    } finally {
      verifySubmitBtn.disabled = false;
      verifySubmitBtn.textContent = 'Verifikasi & Lanjutkan';
    }
  });

  // Kirim Ulang Kode OTP
  verifyResendBtn.addEventListener('click', async () => {
    hideError();
    if (!activeChallenge || !activeChallenge.challengeToken) return;

    verifyResendBtn.disabled = true;
    verifyResendBtn.textContent = 'Mengirim...';
    try {
      const data = await api('/auth/resend', {
        method: 'POST',
        body: { challengeToken: activeChallenge.challengeToken }
      });
      if (data.isDevMode && data.devCode) {
        devOtpBanner.hidden = false;
        devOtpCode.textContent = data.devCode;
        verifyCodeInput.value = data.devCode;
      }
      showToast(data.message || 'Kode baru telah disiapkan.');
    } catch (err) {
      showError(err.message, true);
    } finally {
      verifyResendBtn.disabled = false;
      verifyResendBtn.textContent = 'Kirim Ulang Kode';
    }
  });

  // Tombol kembali ke form awal
  verifyBackBtn.addEventListener('click', () => {
    setMode(mode);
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
    if (user) {
      const roleBadge = user.role === 'admin' ? ' (Admin)' : '';
      hello.textContent = `Halo, ${user.name.split(' ')[0]}${roleBadge}`;
    } else {
      hello.textContent = '';
    }
  });
})();
