const express = require('express');
const db = require('../models/db');
const { authenticate } = require('../middleware/auth');
const { generateTrackingId, sanitize } = require('../utils/helpers');
const { notifyAdminsNewTopup } = require('../services/telegramNotify');

const router = express.Router();

// Create topup request
router.post('/request', authenticate, (req, res) => {
  try {
    const { game_uid, package_name, amount, transaction_id } = req.body;

    if (!game_uid || !package_name || !amount) {
      return res.status(400).json({ success: false, message: 'Game UID, প্যাকেজ এবং Amount আবশ্যক' });
    }

    // Check if topup enabled
    const topupEnabled = db.prepare("SELECT value FROM website_settings WHERE key = 'topup_enabled'").get();
    if (topupEnabled && topupEnabled.value === 'false') {
      return res.status(403).json({ success: false, message: 'টপআপ সাময়িকভাবে বন্ধ আছে' });
    }

    // Check maintenance
    const maint = db.prepare("SELECT value FROM website_settings WHERE key = 'maintenance_mode'").get();
    if (maint && maint.value === 'true') {
      return res.status(503).json({ success: false, message: 'ওয়েবসাইট মেইনটেনেন্স মোডে আছে' });
    }

    // Check ban (already in middleware, but double)
    if (req.user.status === 'banned') {
      return res.status(403).json({ success: false, message: 'Banned users cannot request topup' });
    }

    const cleanUid = sanitize(String(game_uid)).replace(/\s/g, '');
    if (!/^\d{5,15}$/.test(cleanUid)) {
      return res.status(400).json({ success: false, message: 'সঠিক Game UID দিন (শুধু নাম্বার)' });
    }

    const amt = parseFloat(amount);
    if (isNaN(amt) || amt < 5) {
      return res.status(400).json({ success: false, message: 'সঠিক Amount দিন' });
    }

    const trackingId = generateTrackingId();
    const trx = transaction_id ? sanitize(String(transaction_id)).substring(0, 50) : null;

    const stmt = db.prepare(`
      INSERT INTO topup_requests 
        (tracking_id, user_id, game_uid, package_name, amount, payment_method, transaction_id, status)
      VALUES (?, ?, ?, ?, ?, 'Nagad', ?, 'Pending')
    `);
    stmt.run(trackingId, req.user.user_id, cleanUid, sanitize(package_name).substring(0, 100), amt, trx);

    // Update profile stats
    db.prepare('UPDATE profiles SET total_orders = total_orders + 1 WHERE user_id = ?').run(req.user.user_id);

    // Activity
    db.prepare('INSERT INTO activity_logs (user_id, action, details) VALUES (?, ?, ?)').run(
      req.user.user_id, 'topup_request', `Tracking: ${trackingId}, UID: ${cleanUid}, Amt: ${amt}`
    );

    // Transaction log
    db.prepare(`
      INSERT INTO transactions (tracking_id, user_id, amount, type, status, meta)
      VALUES (?, ?, ?, 'topup_request', 'Pending', ?)
    `).run(trackingId, req.user.user_id, amt, JSON.stringify({ package: package_name, game_uid: cleanUid }));

    // Notify admins
    const requestObj = {
      tracking_id: trackingId,
      user_id: req.user.user_id,
      userName: req.user.name,
      game_uid: cleanUid,
      package_name,
      amount: amt,
      transaction_id: trx,
      created_at: new Date().toISOString()
    };

    try {
      notifyAdminsNewTopup(requestObj);
    } catch (e) {
      console.error('Topup notify error:', e.message);
    }

    res.status(201).json({
      success: true,
      message: 'টপআপ রিকোয়েস্ট সফলভাবে জমা হয়েছে!',
      tracking_id: trackingId,
      status: 'Pending'
    });
  } catch (err) {
    console.error('Topup request error:', err);
    res.status(500).json({ success: false, message: 'সার্ভার এরর' });
  }
});

// User's own history
router.get('/history', authenticate, (req, res) => {
  try {
    const rows = db.prepare(`
      SELECT tracking_id, game_uid, package_name, amount, payment_method, transaction_id, status, admin_note, created_at, updated_at
      FROM topup_requests
      WHERE user_id = ?
      ORDER BY created_at DESC
      LIMIT 50
    `).all(req.user.user_id);

    res.json({ success: true, data: rows });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Error fetching history' });
  }
});

// Single request status
router.get('/status/:trackingId', authenticate, (req, res) => {
  const row = db.prepare(`
    SELECT tracking_id, game_uid, package_name, amount, status, admin_note, created_at, updated_at
    FROM topup_requests
    WHERE tracking_id = ? AND user_id = ?
  `).get(req.params.trackingId, req.user.user_id);

  if (!row) {
    return res.status(404).json({ success: false, message: 'Request not found' });
  }
  res.json({ success: true, data: row });
});

// Public packages (can be extended later from DB)
router.get('/packages', (req, res) => {
  // Keep same as frontend for now
  const diamondPacks = [
    { name: "২৫ ডায়মন্ড", sub: "BD Server UID", orig: 20, now: 10 },
    { name: "৫০ ডায়মন্ড", sub: "BD Server UID", orig: 40, now: 20 },
    { name: "১১৫ ডায়মন্ড", sub: "BD Server UID", orig: 90, now: 45 },
    { name: "২৪০ ডায়মন্ড", sub: "BD Server UID", orig: 180, now: 90 },
    { name: "৫০০ ডায়মন্ড", sub: "BD Server UID", orig: 360, now: 180 },
    { name: "১০১০ ডায়মন্ড", sub: "BD Server UID", orig: 720, now: 360 },
    { name: "২০৫০ ডায়মন্ড", sub: "BD Server UID", orig: 1440, now: 720 },
    { name: "৫০৬০ ডায়মন্ড", sub: "BD Server UID", orig: 3600, now: 1800 }
  ];
  const membershipPacks = [
    { name: "Weekly Membership", sub: "৭ দিন • ৳120", orig: null, now: 120, fixed: true },
    { name: "Monthly Membership", sub: "৩০ দিন • সমান ৳800", orig: null, now: 800, fixed: true }
  ];
  res.json({ success: true, diamond: diamondPacks, membership: membershipPacks });
});

module.exports = router;
