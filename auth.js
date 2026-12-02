const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('../models/db');
const { generateUserId, isValidBangladeshiPhone, sanitize } = require('../utils/helpers');
const { JWT_SECRET } = require('../middleware/auth');
const { notifyAdminsNewUser } = require('../services/telegramNotify');

const router = express.Router();

// Register
router.post('/register', async (req, res) => {
  try {
    const { name, phone, password, email } = req.body;

    if (!name || !phone || !password) {
      return res.status(400).json({ success: false, message: 'নাম, ফোন নাম্বার এবং পাসওয়ার্ড আবশ্যক' });
    }

    const cleanPhone = phone.replace(/\s+/g, '');
    if (!isValidBangladeshiPhone(cleanPhone)) {
      return res.status(400).json({ success: false, message: 'সঠিক বাংলাদেশি মোবাইল নাম্বার দিন (01XXXXXXXXX)' });
    }

    if (password.length < 6) {
      return res.status(400).json({ success: false, message: 'পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে' });
    }

    // Check maintenance / registration enabled
    const regEnabled = db.prepare("SELECT value FROM website_settings WHERE key = 'registration_enabled'").get();
    if (regEnabled && regEnabled.value === 'false') {
      return res.status(403).json({ success: false, message: 'নতুন রেজিস্ট্রেশন বন্ধ আছে' });
    }

    const existing = db.prepare('SELECT user_id FROM users WHERE phone = ?').get(cleanPhone);
    if (existing) {
      return res.status(409).json({ success: false, message: 'এই নাম্বার দিয়ে ইতিমধ্যে অ্যাকাউন্ট আছে। লগইন করুন।' });
    }

    const userId = generateUserId();
    const hash = await bcrypt.hash(password, 12);
    const cleanName = sanitize(name).substring(0, 80);

    const insert = db.prepare(`
      INSERT INTO users (user_id, name, phone, email, password_hash, status)
      VALUES (?, ?, ?, ?, ?, 'active')
    `);
    insert.run(userId, cleanName, cleanPhone, email ? sanitize(email) : null, hash);

    // Profile
    db.prepare('INSERT INTO profiles (user_id) VALUES (?)').run(userId);

    // Activity
    db.prepare('INSERT INTO activity_logs (user_id, action, details) VALUES (?, ?, ?)').run(
      userId, 'register', `Registered with phone ${cleanPhone}`
    );

    const token = jwt.sign({ userId }, JWT_SECRET, { expiresIn: process.env.JWT_EXPIRES_IN || '7d' });

    // Notify admins (non-blocking)
    try {
      notifyAdminsNewUser({ userId, name: cleanName, phone: cleanPhone });
    } catch (e) {
      console.error('Notify error:', e.message);
    }

    res.status(201).json({
      success: true,
      message: 'রেজিস্ট্রেশন সফল!',
      token,
      user: { userId, name: cleanName, phone: cleanPhone, status: 'active' }
    });
  } catch (err) {
    console.error('Register error:', err);
    res.status(500).json({ success: false, message: 'সার্ভার এরর। আবার চেষ্টা করুন।' });
  }
});

// Login
router.post('/login', async (req, res) => {
  try {
    const { phone, password } = req.body;
    if (!phone || !password) {
      return res.status(400).json({ success: false, message: 'ফোন ও পাসওয়ার্ড দিন' });
    }

    const cleanPhone = phone.replace(/\s+/g, '');
    const user = db.prepare('SELECT * FROM users WHERE phone = ?').get(cleanPhone);

    if (!user) {
      return res.status(401).json({ success: false, message: 'ভুল নাম্বার বা পাসওয়ার্ড' });
    }

    if (user.status === 'banned') {
      const ban = db.prepare('SELECT reason FROM banned_users WHERE user_id = ? AND is_active = 1 ORDER BY banned_at DESC LIMIT 1').get(user.user_id);
      return res.status(403).json({
        success: false,
        message: 'আপনার অ্যাকাউন্ট ব্যান করা হয়েছে',
        reason: ban ? ban.reason : null,
        code: 'BANNED'
      });
    }

    const match = await bcrypt.compare(password, user.password_hash);
    if (!match) {
      return res.status(401).json({ success: false, message: 'ভুল নাম্বার বা পাসওয়ার্ড' });
    }

    db.prepare('UPDATE users SET last_login = CURRENT_TIMESTAMP WHERE user_id = ?').run(user.user_id);
    db.prepare('INSERT INTO activity_logs (user_id, action, details) VALUES (?, ?, ?)').run(
      user.user_id, 'login', 'User logged in'
    );

    const token = jwt.sign({ userId: user.user_id }, JWT_SECRET, { expiresIn: process.env.JWT_EXPIRES_IN || '7d' });

    // Notify admins of login (optional, can be noisy)
    // try { notifyAdminsLogin(...); } catch(e){}

    res.json({
      success: true,
      message: 'লগইন সফল!',
      token,
      user: {
        userId: user.user_id,
        name: user.name,
        phone: user.phone,
        status: user.status
      }
    });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ success: false, message: 'সার্ভার এরর' });
  }
});

// Me
router.get('/me', require('../middleware/auth').authenticate, (req, res) => {
  const profile = db.prepare('SELECT * FROM profiles WHERE user_id = ?').get(req.user.user_id);
  res.json({
    success: true,
    user: {
      ...req.user,
      profile: profile || {}
    }
  });
});

module.exports = router;
