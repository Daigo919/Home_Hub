const jwt = require('jsonwebtoken');

const COOKIE_NAME = 'hh_token';
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000; // 7 hari

function cookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: MAX_AGE_MS
  };
}

function signToken(user) {
  return jwt.sign({ sub: user.id }, process.env.JWT_SECRET, { expiresIn: '7d' });
}

function requireAuth(req, res, next) {
  const token = req.cookies[COOKIE_NAME];
  if (!token) return res.status(401).json({ error: 'Silakan masuk terlebih dahulu.' });
  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET);
    req.userId = payload.sub;
    next();
  } catch {
    res.clearCookie(COOKIE_NAME);
    res.status(401).json({ error: 'Sesi berakhir, silakan masuk lagi.' });
  }
}

module.exports = { COOKIE_NAME, cookieOptions, signToken, requireAuth };
