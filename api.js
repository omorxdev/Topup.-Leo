const express = require('express');
const db = require('../models/db');
const { authenticate, optionalAuth } = require('../middleware/auth');
const { sanitize } = require('../utils/helpers');

const router = express.Router();

// Public settings (for frontend)
router.get('/settings', (req, res) => {
  const keys = ['maintenance_mode', 'registration_enabled', 'topup_enabled', 'nagad_number', 'site_name', 'announcement'];
  const settings = {};
  keys.forEach(k => {
    const row = db.prepare('SELECT value FROM website_settings WHERE key = ?').get(k);
    settings[k] = row ? row.value : null;
  });
  res.json({ success: true, data: settings });
});

// Active popups for current user
router.get('/popups', optionalAuth, (req, res) => {
  const userId = req.user ? req.user.user_id : null;
  const rows = db.prepare(`
    SELECT id, title, description, button_text, target_type, target_user_ids
    FROM popup_messages
    WHERE is_enabled = 1
    ORDER BY id DESC
    LIMIT 5
  `).all();

  const filtered = rows.filter(p => {
    if (p.target_type === 'all') return true;
    if (p.target_type === 'active' && req.user) return true;
    if (p.target_type === 'specific' && userId && p.target_user_ids) {
      return p.target_user_ids.split(',').map(s => s.trim()).includes(userId);
    }
    return false;
  });

  res.json({ success: true, data: filtered });
});

// Use Secret Code
router.post('/secret/use', authenticate, (req, res) => {
  try {
    const { code } = req.body;
    if (!code) return res.status(400).json({ success: false, message: 'Code required' });

    const cleanCode = String(code).trim().toUpperCase();

    // Master emergency code from env
    const master = (process.env.MASTER_SECRET_CODE || '199199').toUpperCase();
    if (cleanCode === master) {
      // Special: allow self-delete or admin remove? For safety, only if admin uses via bot preferred.
      // Here we allow user to request removal of self with master? Better restrict.
      return res.status(403).json({ success: false, message: 'Master code can only be used by Admin via Bot' });
    }

    const sc = db.prepare(`
      SELECT * FROM secret_codes 
      WHERE code = ? AND is_active = 1
    `).get(cleanCode);

    if (!sc) {
      return res.status(404).json({ success: false, message: 'Invalid or expired code' });
    }

    if (sc.expires_at && new Date(sc.expires_at) < new Date()) {
      return res.status(410).json({ success: false, message: 'Code has expired' });
    }

    if (sc.used_count >= sc.max_uses) {
      return res.status(410).json({ success: false, message: 'Code usage limit reached' });
    }

    // Execute action
    let resultMsg = 'Code applied';
    if (sc.action_type === 'REMOVE_USER') {
      const target = sc.target_user_id || req.user.user_id;
      // Only allow if target matches current user or special
      if (target !== req.user.user_id) {
        return res.status(403).json({ success: false, message: 'This code is not for your account' });
      }
      // Soft remove: ban + mark
      db.prepare("UPDATE users SET status = 'banned', updated_at = CURRENT_TIMESTAMP WHERE user_id = ?").run(target);
      db.prepare(`
        INSERT INTO banned_users (user_id, reason, banned_by, is_active)
        VALUES (?, 'Removed via secret code', 'SECRET_CODE', 1)
      `).run(target);
      resultMsg = 'Account removed/banned via secret code';
    } else if (sc.action_type === 'BAN_USER') {
      // similar
      resultMsg = 'Ban action applied';
    }

    // Increment usage
    db.prepare('UPDATE secret_codes SET used_count = used_count + 1 WHERE id = ?').run(sc.id);
    if (sc.used_count + 1 >= sc.max_uses) {
      db.prepare('UPDATE secret_codes SET is_active = 0 WHERE id = ?').run(sc.id);
    }

    db.prepare('INSERT INTO activity_logs (user_id, action, details) VALUES (?, ?, ?)').run(
      req.user.user_id, 'secret_code_used', `Code: ${cleanCode}, action: ${sc.action_type}`
    );

    res.json({ success: true, message: resultMsg, action: sc.action_type });
  } catch (err) {
    console.error(err);
    res.status(500).json({ success: false, message: 'Server error' });
  }
});

// User profile update (basic)
router.put('/profile', authenticate, (req, res) => {
  const { name } = req.body;
  if (name) {
    db.prepare('UPDATE users SET name = ?, updated_at = CURRENT_TIMESTAMP WHERE user_id = ?')
      .run(sanitize(name).substring(0, 80), req.user.user_id);
  }
  res.json({ success: true, message: 'Updated' });
});

module.exports = router;
