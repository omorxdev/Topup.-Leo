/**
 * Leo Top Up - Telegram Admin Control Bot
 * Full admin dashboard via Telegram
 */

require('dotenv').config();
const TelegramBot = require('node-telegram-bot-api');
const db = require('../models/db');
const { setBot, getAdminIds, sendToAdmins } = require('../services/telegramNotify');
const { generateSecretCode, sanitize } = require('../utils/helpers');

const TOKEN = process.env.TELEGRAM_BOT_TOKEN;
if (!TOKEN) {
  console.error('TELEGRAM_BOT_TOKEN is required');
  process.exit(1);
}

const bot = new TelegramBot(TOKEN, { polling: true });
setBot(bot);

const ADMIN_IDS = getAdminIds().map(id => String(id));

function isAdmin(chatId) {
  return ADMIN_IDS.includes(String(chatId));
}

function logAdminAction(telegramId, action, targetType, targetId, details) {
  try {
    db.prepare(`
      INSERT INTO admin_logs (admin_telegram_id, action, target_type, target_id, details)
      VALUES (?, ?, ?, ?, ?)
    `).run(String(telegramId), action, targetType || null, targetId || null, details || null);
  } catch (e) {
    console.error('Log error:', e.message);
  }
}

// ============== MAIN MENU ==============
function getMainMenu() {
  return {
    reply_markup: {
      keyboard: [
        [{ text: '📊 Dashboard' }, { text: '👥 Users' }],
        [{ text: '💎 Pending Top-ups' }, { text: '✅ Approved' }],
        [{ text: '❌ Rejected' }, { text: '🔍 Search User' }],
        [{ text: '🚫 Ban / Unban' }, { text: '📢 Popup' }],
        [{ text: '🔑 Secret Codes' }, { text: '⚙️ Website Control' }],
        [{ text: '📈 Statistics' }]
      ],
      resize_keyboard: true
    }
  };
}

bot.onText(/\/start/, (msg) => {
  const chatId = msg.chat.id;
  if (!isAdmin(chatId)) {
    bot.sendMessage(chatId, '⛔ Unauthorized. This bot is for Leo Top Up Admins only.');
    return;
  }
  bot.sendMessage(chatId, `
🤖 <b>Leo Top Up Admin Bot</b>

স্বাগতম Admin!
নিচের মেনু থেকে অপশন বেছে নিন।

সব Admin action Server-side verified এবং Audit Log এ সংরক্ষিত হয়।
  `.trim(), { parse_mode: 'HTML', ...getMainMenu() });
});

bot.onText(/\/menu/, (msg) => {
  if (!isAdmin(msg.chat.id)) return;
  bot.sendMessage(msg.chat.id, 'Admin Menu:', getMainMenu());
});

// ============== DASHBOARD ==============
bot.onText(/📊 Dashboard|\/dashboard/, (msg) => {
  if (!isAdmin(msg.chat.id)) return;
  try {
    const totalUsers = db.prepare("SELECT COUNT(*) as c FROM users").get().c;
    const activeUsers = db.prepare("SELECT COUNT(*) as c FROM users WHERE status = 'active'").get().c;
    const bannedUsers = db.prepare("SELECT COUNT(*) as c FROM users WHERE status = 'banned'").get().c;
    const pending = db.prepare("SELECT COUNT(*) as c FROM topup_requests WHERE status = 'Pending'").get().c;
    const approved = db.prepare("SELECT COUNT(*) as c FROM topup_requests WHERE status IN ('Approved','Completed')").get().c;
    const rejected = db.prepare("SELECT COUNT(*) as c FROM topup_requests WHERE status = 'Rejected'").get().c;
    const todayOrders = db.prepare("SELECT COUNT(*) as c FROM topup_requests WHERE date(created_at) = date('now')").get().c;
    const todayAmount = db.prepare("SELECT COALESCE(SUM(amount),0) as s FROM topup_requests WHERE date(created_at) = date('now') AND status IN ('Approved','Completed')").get().s;

    const text = `
📊 <b>Leo Top Up Dashboard</b>

👥 Total Users: <b>${totalUsers}</b>
✅ Active: <b>${activeUsers}</b>
🚫 Banned: <b>${bannedUsers}</b>

💎 Pending Top-ups: <b>${pending}</b>
✅ Approved/Completed: <b>${approved}</b>
❌ Rejected: <b>${rejected}</b>

📅 আজকের অর্ডার: <b>${todayOrders}</b>
💰 আজকের Approved Amount: <b>৳${todayAmount}</b>
    `.trim();
    bot.sendMessage(msg.chat.id, text, { parse_mode: 'HTML' });
    logAdminAction(msg.chat.id, 'view_dashboard', null, null, null);
  } catch (e) {
    bot.sendMessage(msg.chat.id, 'Error: ' + e.message);
  }
});

// ============== USERS ==============
bot.onText(/👥 Users/, (msg) => {
  if (!isAdmin(msg.chat.id)) return;
  const total = db.prepare("SELECT COUNT(*) as c FROM users").get().c;
  const active = db.prepare("SELECT COUNT(*) as c FROM users WHERE status = 'active'").get().c;
  const banned = db.prepare("SELECT COUNT(*) as c FROM users WHERE status = 'banned'").get().c;
  const recent = db.prepare("SELECT user_id, name, phone, status, created_at FROM users ORDER BY created_at DESC LIMIT 8").all();

  let text = `👥 <b>Users Overview</b>\nTotal: ${total} | Active: ${active} | Banned: ${banned}\n\n<b>Recent Users:</b>\n`;
  recent.forEach(u => {
    text += `\n• <code>${u.user_id}</code> ${u.name} (${u.phone}) [${u.status}]`;
  });
  bot.sendMessage(msg.chat.id, text, { parse_mode: 'HTML' });
});

// ============== PENDING TOPUPS ==============
bot.onText(/💎 Pending Top-ups/, (msg) => {
  if (!isAdmin(msg.chat.id)) return;
  const rows = db.prepare(`
    SELECT t.*, u.name as user_name, u.phone
    FROM topup_requests t
    LEFT JOIN users u ON u.user_id = t.user_id
    WHERE t.status = 'Pending'
    ORDER BY t.created_at ASC
    LIMIT 15
  `).all();

  if (!rows.length) {
    bot.sendMessage(msg.chat.id, '✅ কোনো Pending টপআপ নেই।');
    return;
  }

  bot.sendMessage(msg.chat.id, `💎 <b>Pending Top-ups (${rows.length})</b>`, { parse_mode: 'HTML' });

  rows.forEach(r => {
    const keyboard = {
      inline_keyboard: [
        [
          { text: '✅ APPROVE', callback_data: `approve_${r.tracking_id}` },
          { text: '❌ REJECT', callback_data: `reject_${r.tracking_id}` }
        ],
        [{ text: '🔍 DETAILS', callback_data: `view_${r.tracking_id}` }]
      ]
    };
    const text = `
🔖 <code>${r.tracking_id}</code>
👤 ${r.user_name || 'N/A'} (<code>${r.user_id}</code>)
🎮 UID: <code>${r.game_uid}</code>
📦 ${r.package_name}
💰 ৳${r.amount} | Trx: <code>${r.transaction_id || 'N/A'}</code>
    `.trim();
    bot.sendMessage(msg.chat.id, text, { parse_mode: 'HTML', reply_markup: keyboard });
  });
});

// ============== APPROVED / REJECTED ==============
bot.onText(/✅ Approved/, (msg) => {
  if (!isAdmin(msg.chat.id)) return;
  const rows = db.prepare(`
    SELECT tracking_id, package_name, amount, game_uid, status, updated_at
    FROM topup_requests WHERE status IN ('Approved','Completed')
    ORDER BY updated_at DESC LIMIT 12
  `).all();
  let text = '✅ <b>Recent Approved/Completed</b>\n\n';
  rows.forEach(r => {
    text += `• <code>${r.tracking_id}</code> ${r.package_name} ৳${r.amount} [${r.status}]\n`;
  });
  bot.sendMessage(msg.chat.id, text || 'None', { parse_mode: 'HTML' });
});

bot.onText(/❌ Rejected/, (msg) => {
  if (!isAdmin(msg.chat.id)) return;
  const rows = db.prepare(`
    SELECT tracking_id, package_name, amount, game_uid, admin_note, updated_at
    FROM topup_requests WHERE status = 'Rejected'
    ORDER BY updated_at DESC LIMIT 12
  `).all();
  let text = '❌ <b>Recent Rejected</b>\n\n';
  rows.forEach(r => {
    text += `• <code>${r.tracking_id}</code> ${r.package_name} ৳${r.amount}\n  Note: ${r.admin_note || '-'}\n`;
  });
  bot.sendMessage(msg.chat.id, text || 'None', { parse_mode: 'HTML' });
});

// ============== SEARCH USER ==============
const searchState = {};

bot.onText(/🔍 Search User/, (msg) => {
  if (!isAdmin(msg.chat.id)) return;
  searchState[msg.chat.id] = 'search';
  bot.sendMessage(msg.chat.id, 'User ID বা Phone নাম্বার লিখুন:');
});

// ============== BAN / UNBAN ==============
const banState = {};

bot.onText(/🚫 Ban \/ Unban/, (msg) => {
  if (!isAdmin(msg.chat.id)) return;
  bot.sendMessage(msg.chat.id, 'Ban/Unban করতে User ID লিখুন:', {
    reply_markup: {
      force_reply: true
    }
  });
  banState[msg.chat.id] = 'await_userid';
});

// ============== SECRET CODES ==============
bot.onText(/🔑 Secret Codes/, (msg) => {
  if (!isAdmin(msg.chat.id)) return;
  const codes = db.prepare(`
    SELECT code, action_type, target_user_id, max_uses, used_count, is_active, expires_at, created_at
    FROM secret_codes ORDER BY created_at DESC LIMIT 10
  `).all();

  let text = '🔑 <b>Secret Codes</b>\n\n';
  if (!codes.length) text += 'কোনো কোড নেই।\n';
  codes.forEach(c => {
    text += `• <code>${c.code}</code> [${c.action_type}] uses:${c.used_count}/${c.max_uses} active:${c.is_active}\n`;
  });

  text += '\nনতুন কোড তৈরি করতে: /gencode REMOVE_USER <user_id>\nঅথবা /gencode BAN_USER <user_id>';
  bot.sendMessage(msg.chat.id, text, { parse_mode: 'HTML' });
});

bot.onText(/\/gencode (.+)/, (msg, match) => {
  if (!isAdmin(msg.chat.id)) return;
  const parts = match[1].trim().split(/\s+/);
  const action = parts[0].toUpperCase();
  const target = parts[1] || null;

  const allowed = ['REMOVE_USER', 'BAN_USER', 'UNBAN_USER', 'APPROVE_TOPUP', 'CUSTOM'];
  if (!allowed.includes(action)) {
    bot.sendMessage(msg.chat.id, 'Allowed actions: ' + allowed.join(', '));
    return;
  }

  const code = generateSecretCode(8);
  const expires = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(); // 24h

  db.prepare(`
    INSERT INTO secret_codes (code, action_type, target_user_id, max_uses, expires_at, created_by, is_active)
    VALUES (?, ?, ?, 1, ?, ?, 1)
  `).run(code, action, target, expires, String(msg.chat.id));

  logAdminAction(msg.chat.id, 'create_secret_code', 'secret_code', code, `action=${action} target=${target}`);

  bot.sendMessage(msg.chat.id, `
✅ Secret Code তৈরি হয়েছে:

<code>${code}</code>

Action: <b>${action}</b>
Target: ${target || 'N/A'}
Max Uses: 1
Expires: 24 hours

ওয়েবসাইটে ব্যবহার করতে পারবেন।
  `.trim(), { parse_mode: 'HTML' });
});

// Special master code handling for 199199 style remove
bot.onText(/\/removecode (.+)/, (msg, match) => {
  if (!isAdmin(msg.chat.id)) return;
  // For generating the special remove code
});

// ============== WEBSITE CONTROL ==============
bot.onText(/⚙️ Website Control/, (msg) => {
  if (!isAdmin(msg.chat.id)) return;
  const settings = db.prepare('SELECT key, value FROM website_settings').all();
  let text = '⚙️ <b>Website Settings</b>\n\n';
  settings.forEach(s => {
    text += `• ${s.key}: <code>${s.value}</code>\n`;
  });
  text += `
Commands:
/maintenance on|off
/topup on|off
/registration on|off
/setnagad <number>
/announce <message>
  `.trim();
  bot.sendMessage(msg.chat.id, text, { parse_mode: 'HTML' });
});

bot.onText(/\/maintenance (on|off)/, (msg, match) => {
  if (!isAdmin(msg.chat.id)) return;
  const val = match[1] === 'on' ? 'true' : 'false';
  db.prepare("UPDATE website_settings SET value = ?, updated_at = CURRENT_TIMESTAMP WHERE key = 'maintenance_mode'").run(val);
  logAdminAction(msg.chat.id, 'set_maintenance', 'setting', 'maintenance_mode', val);
  bot.sendMessage(msg.chat.id, `Maintenance mode: <b>${val}</b>`, { parse_mode: 'HTML' });
});

bot.onText(/\/topup (on|off)/, (msg, match) => {
  if (!isAdmin(msg.chat.id)) return;
  const val = match[1] === 'on' ? 'true' : 'false';
  db.prepare("UPDATE website_settings SET value = ?, updated_at = CURRENT_TIMESTAMP WHERE key = 'topup_enabled'").run(val);
  logAdminAction(msg.chat.id, 'set_topup', 'setting', 'topup_enabled', val);
  bot.sendMessage(msg.chat.id, `Topup enabled: <b>${val}</b>`, { parse_mode: 'HTML' });
});

bot.onText(/\/registration (on|off)/, (msg, match) => {
  if (!isAdmin(msg.chat.id)) return;
  const val = match[1] === 'on' ? 'true' : 'false';
  db.prepare("UPDATE website_settings SET value = ?, updated_at = CURRENT_TIMESTAMP WHERE key = 'registration_enabled'").run(val);
  bot.sendMessage(msg.chat.id, `Registration: <b>${val}</b>`, { parse_mode: 'HTML' });
});

bot.onText(/\/setnagad (.+)/, (msg, match) => {
  if (!isAdmin(msg.chat.id)) return;
  const num = match[1].trim();
  db.prepare("UPDATE website_settings SET value = ?, updated_at = CURRENT_TIMESTAMP WHERE key = 'nagad_number'").run(num);
  logAdminAction(msg.chat.id, 'set_nagad', 'setting', 'nagad_number', num);
  bot.sendMessage(msg.chat.id, `Nagad number updated to: <code>${num}</code>`, { parse_mode: 'HTML' });
});

bot.onText(/\/announce (.+)/, (msg, match) => {
  if (!isAdmin(msg.chat.id)) return;
  const text = match[1].trim();
  db.prepare("UPDATE website_settings SET value = ?, updated_at = CURRENT_TIMESTAMP WHERE key = 'announcement'").run(text);
  bot.sendMessage(msg.chat.id, 'Announcement updated.');
});

// ============== POPUP ==============
bot.onText(/📢 Popup/, (msg) => {
  if (!isAdmin(msg.chat.id)) return;
  const popups = db.prepare('SELECT id, title, is_enabled, target_type FROM popup_messages ORDER BY id DESC LIMIT 5').all();
  let text = '📢 <b>Popup Management</b>\n\n';
  popups.forEach(p => {
    text += `• #${p.id} ${p.title} [${p.is_enabled ? 'ON' : 'OFF'}] (${p.target_type})\n`;
  });
  text += '\nCreate: /newpopup Title | Description | ButtonText';
  bot.sendMessage(msg.chat.id, text, { parse_mode: 'HTML' });
});

bot.onText(/\/newpopup (.+)/, (msg, match) => {
  if (!isAdmin(msg.chat.id)) return;
  const parts = match[1].split('|').map(s => s.trim());
  const title = parts[0] || 'Notice';
  const desc = parts[1] || '';
  const btn = parts[2] || 'OK';

  const r = db.prepare(`
    INSERT INTO popup_messages (title, description, button_text, target_type, is_enabled, created_by)
    VALUES (?, ?, ?, 'all', 1, ?)
  `).run(title, desc, btn, String(msg.chat.id));

  logAdminAction(msg.chat.id, 'create_popup', 'popup', String(r.lastInsertRowid), title);
  bot.sendMessage(msg.chat.id, `✅ Popup #${r.lastInsertRowid} created & enabled.`);
});

bot.onText(/\/popup (on|off) (\d+)/, (msg, match) => {
  if (!isAdmin(msg.chat.id)) return;
  const en = match[1] === 'on' ? 1 : 0;
  const id = parseInt(match[2]);
  db.prepare('UPDATE popup_messages SET is_enabled = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(en, id);
  bot.sendMessage(msg.chat.id, `Popup #${id} ${en ? 'enabled' : 'disabled'}`);
});

// ============== STATISTICS ==============
bot.onText(/📈 Statistics/, (msg) => {
  if (!isAdmin(msg.chat.id)) return;
  const totalAmt = db.prepare("SELECT COALESCE(SUM(amount),0) as s FROM topup_requests WHERE status IN ('Approved','Completed')").get().s;
  const pendingAmt = db.prepare("SELECT COALESCE(SUM(amount),0) as s FROM topup_requests WHERE status = 'Pending'").get().s;
  const byStatus = db.prepare("SELECT status, COUNT(*) as c FROM topup_requests GROUP BY status").all();

  let text = `📈 <b>System Statistics</b>\n\n💰 Total Approved Amount: <b>৳${totalAmt}</b>\n⏳ Pending Amount: <b>৳${pendingAmt}</b>\n\n`;
  byStatus.forEach(s => {
    text += `• ${s.status}: ${s.c}\n`;
  });
  bot.sendMessage(msg.chat.id, text, { parse_mode: 'HTML' });
});

// ============== CALLBACK QUERY (Approve / Reject / View) ==============
bot.on('callback_query', async (query) => {
  const chatId = query.message.chat.id;
  if (!isAdmin(chatId)) {
    bot.answerCallbackQuery(query.id, { text: 'Unauthorized' });
    return;
  }

  const data = query.data || '';
  const [action, trackingId] = data.split('_');

  if (!trackingId) {
    bot.answerCallbackQuery(query.id);
    return;
  }

  const req = db.prepare(`
    SELECT t.*, u.name as user_name, u.phone
    FROM topup_requests t
    LEFT JOIN users u ON u.user_id = t.user_id
    WHERE t.tracking_id = ?
  `).get(trackingId);

  if (!req) {
    bot.answerCallbackQuery(query.id, { text: 'Request not found' });
    return;
  }

  if (action === 'view') {
    const text = `
🔍 <b>Details — ${trackingId}</b>

👤 ${req.user_name} (${req.phone})
🆔 ${req.user_id}
🎮 Game UID: <code>${req.game_uid}</code>
📦 ${req.package_name}
💰 ৳${req.amount}
💳 ${req.payment_method}
🧾 TrxID: <code>${req.transaction_id || 'N/A'}</code>
📊 Status: <b>${req.status}</b>
📝 Note: ${req.admin_note || '-'}
⏰ Created: ${req.created_at}
🔄 Updated: ${req.updated_at}
    `.trim();
    bot.sendMessage(chatId, text, { parse_mode: 'HTML' });
    bot.answerCallbackQuery(query.id);
    return;
  }

  if (action === 'approve') {
    if (req.status !== 'Pending' && req.status !== 'Processing') {
      bot.answerCallbackQuery(query.id, { text: `Already ${req.status}. Cannot approve again.` });
      return;
    }

    db.prepare(`
      UPDATE topup_requests 
      SET status = 'Approved', processed_by = ?, updated_at = CURRENT_TIMESTAMP
      WHERE tracking_id = ? AND status IN ('Pending', 'Processing')
    `).run(String(chatId), trackingId);

    // Check if updated
    const updated = db.prepare('SELECT status FROM topup_requests WHERE tracking_id = ?').get(trackingId);
    if (updated.status === 'Approved') {
      db.prepare(`
        UPDATE profiles SET total_spent = total_spent + ? WHERE user_id = ?
      `).run(req.amount, req.user_id);

      db.prepare(`
        INSERT INTO transactions (tracking_id, user_id, amount, type, status)
        VALUES (?, ?, ?, 'topup_approved', 'Approved')
      `).run(trackingId, req.user_id, req.amount);

      logAdminAction(chatId, 'approve_topup', 'topup_request', trackingId, `amount=${req.amount}`);

      bot.answerCallbackQuery(query.id, { text: 'Approved ✅' });
      bot.editMessageReplyMarkup({ inline_keyboard: [] }, {
        chat_id: chatId,
        message_id: query.message.message_id
      }).catch(() => {});
      bot.sendMessage(chatId, `✅ <b>${trackingId}</b> Approved.\nUser: ${req.user_name}\nUID: ${req.game_uid}\n৳${req.amount}`, { parse_mode: 'HTML' });
    } else {
      bot.answerCallbackQuery(query.id, { text: 'Could not approve (maybe already processed)' });
    }
    return;
  }

  if (action === 'reject') {
    if (req.status !== 'Pending' && req.status !== 'Processing') {
      bot.answerCallbackQuery(query.id, { text: `Already ${req.status}` });
      return;
    }

    db.prepare(`
      UPDATE topup_requests 
      SET status = 'Rejected', processed_by = ?, updated_at = CURRENT_TIMESTAMP, admin_note = 'Rejected by admin'
      WHERE tracking_id = ? AND status IN ('Pending', 'Processing')
    `).run(String(chatId), trackingId);

    logAdminAction(chatId, 'reject_topup', 'topup_request', trackingId, null);

    bot.answerCallbackQuery(query.id, { text: 'Rejected ❌' });
    bot.editMessageReplyMarkup({ inline_keyboard: [] }, {
      chat_id: chatId,
      message_id: query.message.message_id
    }).catch(() => {});
    bot.sendMessage(chatId, `❌ <b>${trackingId}</b> Rejected.`, { parse_mode: 'HTML' });
    return;
  }

  bot.answerCallbackQuery(query.id);
});

// ============== TEXT MESSAGE HANDLER (for search / ban flow) ==============
bot.on('message', (msg) => {
  if (!msg.text || msg.text.startsWith('/')) return;
  const chatId = msg.chat.id;
  if (!isAdmin(chatId)) return;

  // Search flow
  if (searchState[chatId] === 'search') {
    delete searchState[chatId];
    const q = msg.text.trim();
    const users = db.prepare(`
      SELECT user_id, name, phone, status, created_at, last_login
      FROM users
      WHERE user_id = ? OR phone = ? OR name LIKE ?
      LIMIT 5
    `).all(q, q, `%${q}%`);

    if (!users.length) {
      bot.sendMessage(chatId, 'কোনো ইউজার পাওয়া যায়নি।');
      return;
    }

    users.forEach(u => {
      const ban = db.prepare('SELECT reason, banned_at FROM banned_users WHERE user_id = ? AND is_active = 1').get(u.user_id);
      const orders = db.prepare('SELECT COUNT(*) as c FROM topup_requests WHERE user_id = ?').get(u.user_id).c;
      const text = `
👤 <b>${u.name}</b>
🆔 <code>${u.user_id}</code>
📱 ${u.phone}
📊 Status: <b>${u.status}</b>
📦 Orders: ${orders}
${ban ? `🚫 Banned: ${ban.reason} (${ban.banned_at})` : ''}
      `.trim();
      const kb = {
        inline_keyboard: [
          [
            { text: u.status === 'banned' ? '✅ Unban' : '🚫 Ban', callback_data: `toggleban_${u.user_id}` }
          ]
        ]
      };
      bot.sendMessage(chatId, text, { parse_mode: 'HTML', reply_markup: kb });
    });
    return;
  }

  // Ban flow
  if (banState[chatId] === 'await_userid') {
    const userId = msg.text.trim();
    const user = db.prepare('SELECT * FROM users WHERE user_id = ? OR phone = ?').get(userId, userId);
    if (!user) {
      bot.sendMessage(chatId, 'User not found.');
      delete banState[chatId];
      return;
    }
    banState[chatId] = { step: 'await_reason', user };
    bot.sendMessage(chatId, `User: ${user.name} (${user.user_id})\nBan reason লিখুন (বা "unban" লিখুন unban করতে):`);
    return;
  }

  if (banState[chatId] && banState[chatId].step === 'await_reason') {
    const { user } = banState[chatId];
    const reason = msg.text.trim();
    delete banState[chatId];

    if (reason.toLowerCase() === 'unban') {
      db.prepare("UPDATE users SET status = 'active', updated_at = CURRENT_TIMESTAMP WHERE user_id = ?").run(user.user_id);
      db.prepare("UPDATE banned_users SET is_active = 0, unbanned_at = CURRENT_TIMESTAMP WHERE user_id = ? AND is_active = 1").run(user.user_id);
      logAdminAction(chatId, 'unban_user', 'user', user.user_id, null);
      bot.sendMessage(chatId, `✅ User ${user.user_id} Unbanned.`);
    } else {
      db.prepare("UPDATE users SET status = 'banned', updated_at = CURRENT_TIMESTAMP WHERE user_id = ?").run(user.user_id);
      db.prepare(`
        INSERT INTO banned_users (user_id, reason, banned_by, is_active)
        VALUES (?, ?, ?, 1)
      `).run(user.user_id, reason, String(chatId));
      logAdminAction(chatId, 'ban_user', 'user', user.user_id, reason);
      bot.sendMessage(chatId, `🚫 User ${user.user_id} Banned.\nReason: ${reason}`);
    }
    return;
  }
});

// Toggle ban from callback
bot.on('callback_query', async (query) => {
  // already handled above for approve/reject, this is additional
  if (!query.data || !query.data.startsWith('toggleban_')) return;
  const chatId = query.message.chat.id;
  if (!isAdmin(chatId)) return;

  const userId = query.data.replace('toggleban_', '');
  const user = db.prepare('SELECT * FROM users WHERE user_id = ?').get(userId);
  if (!user) {
    bot.answerCallbackQuery(query.id, { text: 'User not found' });
    return;
  }

  if (user.status === 'banned') {
    db.prepare("UPDATE users SET status = 'active' WHERE user_id = ?").run(userId);
    db.prepare("UPDATE banned_users SET is_active = 0, unbanned_at = CURRENT_TIMESTAMP WHERE user_id = ? AND is_active = 1").run(userId);
    logAdminAction(chatId, 'unban_user', 'user', userId, 'via toggle');
    bot.answerCallbackQuery(query.id, { text: 'Unbanned' });
    bot.sendMessage(chatId, `✅ ${userId} Unbanned`);
  } else {
    db.prepare("UPDATE users SET status = 'banned' WHERE user_id = ?").run(userId);
    db.prepare("INSERT INTO banned_users (user_id, reason, banned_by, is_active) VALUES (?, 'Banned via bot', ?, 1)").run(userId, String(chatId));
    logAdminAction(chatId, 'ban_user', 'user', userId, 'via toggle');
    bot.answerCallbackQuery(query.id, { text: 'Banned' });
    bot.sendMessage(chatId, `🚫 ${userId} Banned`);
  }
});

// ============== SECRET CODE USAGE (from website API later) ==============
// Master code 199199 for emergency remove (handled in API)

console.log('🤖 Leo Top Up Admin Bot is running...');
console.log('Admin IDs:', ADMIN_IDS);

module.exports = bot;
