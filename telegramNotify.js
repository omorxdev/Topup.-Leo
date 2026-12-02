/**
 * Lightweight Telegram notification helpers.
 * The full bot lives in bot/bot.js and handles interactive commands.
 * These are used from API routes to push alerts.
 */

let botInstance = null;

function setBot(bot) {
  botInstance = bot;
}

function getAdminIds() {
  const raw = process.env.ADMIN_TELEGRAM_IDS || '';
  return raw.split(',').map(s => s.trim()).filter(Boolean);
}

async function sendToAdmins(text, options = {}) {
  if (!botInstance) {
    console.warn('Telegram bot not initialized yet');
    return;
  }
  const admins = getAdminIds();
  for (const id of admins) {
    try {
      await botInstance.sendMessage(id, text, {
        parse_mode: 'HTML',
        disable_web_page_preview: true,
        ...options
      });
    } catch (e) {
      console.error(`Failed to notify admin ${id}:`, e.message);
    }
  }
}

async function notifyAdminsNewUser({ userId, name, phone }) {
  const msg = `
🆕 <b>নতুন ইউজার রেজিস্টার</b>

👤 নাম: <b>${name}</b>
🆔 User ID: <code>${userId}</code>
📱 ফোন: <code>${phone}</code>
⏰ সময়: ${new Date().toLocaleString('bn-BD', { timeZone: 'Asia/Dhaka' })}
  `.trim();
  await sendToAdmins(msg);
}

async function notifyAdminsNewTopup(request) {
  const keyboard = {
    inline_keyboard: [
      [
        { text: '✅ APPROVE', callback_data: `approve_${request.tracking_id}` },
        { text: '❌ REJECT', callback_data: `reject_${request.tracking_id}` }
      ],
      [
        { text: '🔍 VIEW DETAILS', callback_data: `view_${request.tracking_id}` }
      ]
    ]
  };

  const msg = `
💎 <b>নতুন টপআপ রিকোয়েস্ট</b>

👤 ইউজার: <b>${request.userName || 'N/A'}</b>
🆔 User ID: <code>${request.user_id}</code>
🎮 Game UID: <code>${request.game_uid}</code>
📦 প্যাকেজ: <b>${request.package_name}</b>
💰 Amount: <b>৳${request.amount}</b>
💳 Method: Nagad
🧾 TrxID: <code>${request.transaction_id || 'N/A'}</code>
🔖 Tracking: <code>${request.tracking_id}</code>
⏰ সময়: ${new Date(request.created_at || Date.now()).toLocaleString('bn-BD', { timeZone: 'Asia/Dhaka' })}
  `.trim();

  await sendToAdmins(msg, { reply_markup: keyboard });
}

async function notifyUserStatusChange(telegramChatId, message) {
  // Future: if users link Telegram
}

module.exports = {
  setBot,
  sendToAdmins,
  notifyAdminsNewUser,
  notifyAdminsNewTopup,
  getAdminIds
};
