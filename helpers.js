const { v4: uuidv4 } = require('uuid');
const crypto = require('crypto');

function generateUserId() {
  return 'U' + Date.now().toString(36).toUpperCase() + Math.random().toString(36).substring(2, 6).toUpperCase();
}

function generateTrackingId() {
  return 'LEO-' + Date.now().toString(36).toUpperCase() + Math.floor(Math.random() * 9000 + 1000);
}

function generateSecretCode(length = 8) {
  return crypto.randomBytes(Math.ceil(length / 2)).toString('hex').slice(0, length).toUpperCase();
}

function isValidBangladeshiPhone(phone) {
  return /^01[3-9]\d{8}$/.test(phone);
}

function sanitize(str) {
  if (typeof str !== 'string') return str;
  return str.trim().replace(/[<>]/g, '');
}

function formatDate(d) {
  if (!d) return '';
  return new Date(d).toLocaleString('bn-BD', { timeZone: 'Asia/Dhaka' });
}

module.exports = {
  generateUserId,
  generateTrackingId,
  generateSecretCode,
  isValidBangladeshiPhone,
  sanitize,
  formatDate,
  uuidv4
};
