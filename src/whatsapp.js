// src/whatsapp.js
// Fix: normalize JID device number (:30@lid) + decrypt error handler

const {
  default: makeWASocket,
  DisconnectReason,
  fetchLatestBaileysVersion,
  makeCacheableSignalKeyStore,
  useMultiFileAuthState,
} = require('@whiskeysockets/baileys');

const { Boom } = require('@hapi/boom');
const path = require('path');
const fs = require('fs');
const QRCode = require('qrcode');
const config = require('./config');
const logger = require('./logger');
const { getSetting, saveChatMessage, saveSession, loadSession, deleteSession } = require('./supabase');
const { generateReply } = require('./ai');
const { isPaused } = require('./state');

// ─────────────────────────────────────────────
// State
// ─────────────────────────────────────────────
let waSocket = null;
let isConnected = false;
let reconnectCount = 0;
let onQRCallback = null;
let onConnectedCallback = null;
let onDisconnectedCallback = null;

let targetPhoneJid = null; // "6289529834701@s.whatsapp.net"
let targetLidJid   = null; // "87097843171521@lid" (tanpa device number)

const pendingMessages = [];
let resolveRetryTimer = null;

// Dedup: hindari 1 pesan dibalas 2x
const processedMsgIds = new Set();
const MAX_PROCESSED_IDS = 200;

// Track decrypt errors — kalau terlalu banyak, clear session
let decryptErrorCount = 0;
const MAX_DECRYPT_ERRORS = 5;

const SESSION_DIR = path.join(process.cwd(), '.wa_session');

// ─────────────────────────────────────────────
// JID Normalization
// WhatsApp multi-device pakai format: "87097843171521:30@lid"
// Kita strip device number (:30) untuk perbandingan
// ─────────────────────────────────────────────

/**
 * Normalize JID — hapus device number
 * "87097843171521:30@lid" → "87097843171521@lid"
 * "6289529834701:0@s.whatsapp.net" → "6289529834701@s.whatsapp.net"
 * "6289529834701@s.whatsapp.net" → "6289529834701@s.whatsapp.net" (tidak berubah)
 */
function normalizeJid(jid) {
  if (!jid) return jid;
  // Hapus device number sebelum @
  return jid.replace(/:\d+(@)/, '$1');
}

// ─────────────────────────────────────────────
// Auth State + Supabase sync
// ─────────────────────────────────────────────
async function getAuthState() {
  if (!fs.existsSync(SESSION_DIR)) {
    fs.mkdirSync(SESSION_DIR, { recursive: true });
  }

  const savedSession = await loadSession('default');
  if (savedSession && typeof savedSession === 'object') {
    try {
      for (const [filename, content] of Object.entries(savedSession)) {
        fs.writeFileSync(path.join(SESSION_DIR, filename), JSON.stringify(content), 'utf8');
      }
      logger.info('Session restored from Supabase ✅');
    } catch (err) {
      logger.error({ err }, 'Failed to restore session');
    }
  }

  const { state, saveCreds } = await useMultiFileAuthState(SESSION_DIR);

  const saveCredsAndSync = async () => {
    await saveCreds();
    await syncSessionToSupabase();
  };

  return { state, saveCreds: saveCredsAndSync };
}

async function syncSessionToSupabase() {
  try {
    if (!fs.existsSync(SESSION_DIR)) return;
    const files = fs.readdirSync(SESSION_DIR);
    const sessionData = {};
    for (const file of files) {
      const content = fs.readFileSync(path.join(SESSION_DIR, file), 'utf8');
      try { sessionData[file] = JSON.parse(content); }
      catch { sessionData[file] = content; }
    }
    await saveSession('default', sessionData);
  } catch (err) {
    logger.error({ err }, 'syncSessionToSupabase failed');
  }
}

// ─────────────────────────────────────────────
// Decrypt error handler
// Bad MAC / No matching sessions = Signal session rusak
// Fix: reconnect paksa agar WA kirim ulang prekey bundle
// ─────────────────────────────────────────────
function handleDecryptError() {
  decryptErrorCount++;
  logger.warn({ decryptErrorCount, max: MAX_DECRYPT_ERRORS }, 'Decrypt error detected');

  if (decryptErrorCount >= MAX_DECRYPT_ERRORS) {
    decryptErrorCount = 0;
    logger.warn('Too many decrypt errors — forcing reconnect to re-establish Signal session');

    // Reconnect paksa (tanpa hapus session creds)
    // WA akan re-negotiate Signal session otomatis
    if (waSocket) {
      try {
        waSocket.end(new Error('Force reconnect due to decrypt errors'));
      } catch (err) {
        logger.error({ err }, 'Force reconnect failed');
      }
    }
  }
}

// ─────────────────────────────────────────────
// Resolve target JIDs
// ─────────────────────────────────────────────
async function resolveTargetJids() {
  const targetNumber = await getSetting('target_number');
  if (!targetNumber || !waSocket || !isConnected) return;

  try {
    logger.info({ targetNumber }, 'Resolving target JIDs...');

    const results = await waSocket.onWhatsApp(targetNumber);
    if (!results?.length || !results[0].exists) {
      logger.warn({ targetNumber }, 'Nomor tidak ditemukan di WhatsApp');
      return;
    }

    const result = results[0];

    // Normalize phone JID
    targetPhoneJid = normalizeJid(result.jid);
    logger.info({ targetPhoneJid }, '✅ Phone JID resolved');

    // LID JID — normalize juga (hapus device number kalau ada)
    if (result.lid) {
      targetLidJid = normalizeJid(
        result.lid.endsWith('@lid') ? result.lid : result.lid + '@lid'
      );
      logger.info({ targetLidJid }, '✅ LID JID resolved');
    } else {
      logger.warn('LID tidak ada di response — retry dijadwalkan');
    }

    if (targetLidJid && pendingMessages.length > 0) {
      await flushPendingMessages();
    }

    if (!targetLidJid) {
      scheduleResolveRetry();
    }

  } catch (err) {
    logger.error({ err }, 'resolveTargetJids failed');
    scheduleResolveRetry();
  }
}

function scheduleResolveRetry(delayMs = 10000) {
  if (resolveRetryTimer) clearTimeout(resolveRetryTimer);
  if (targetLidJid) return;

  resolveRetryTimer = setTimeout(async () => {
    resolveRetryTimer = null;
    if (!targetLidJid && isConnected) {
      logger.info('Retrying LID resolution...');
      await resolveTargetJids();
    }
  }, delayMs);
}

async function flushPendingMessages() {
  if (pendingMessages.length === 0) return;
  const toProcess = [...pendingMessages];
  pendingMessages.length = 0;
  logger.info({ count: toProcess.length }, '📬 Flushing pending messages...');
  for (const msg of toProcess) {
    await handleIncomingMessage(msg);
  }
}

// ─────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────

/**
 * Cek apakah JID pengirim adalah target kita
 * Normalize dulu sebelum bandingkan
 */
function isTargetJid(jid) {
  if (!jid) return false;
  const normalized = normalizeJid(jid);
  if (targetPhoneJid && normalized === targetPhoneJid) return true;
  if (targetLidJid   && normalized === targetLidJid)   return true;
  return false;
}

function randomDelay(min, max) {
  return new Promise((resolve) =>
    setTimeout(resolve, Math.floor(Math.random() * (max - min + 1)) + min)
  );
}

function extractPhoneForDb(jid) {
  if (!jid) return 'unknown';
  const normalized = normalizeJid(jid);
  if (normalized.endsWith('@s.whatsapp.net')) return normalized.replace('@s.whatsapp.net', '');
  if (normalized.endsWith('@lid') && targetPhoneJid) return targetPhoneJid.replace('@s.whatsapp.net', '');
  return normalized.replace(/@.*/, '');
}

function clearTargetJidCache() {
  targetPhoneJid = null;
  targetLidJid = null;
  pendingMessages.length = 0;
  if (resolveRetryTimer) { clearTimeout(resolveRetryTimer); resolveRetryTimer = null; }
  logger.info('Target JID cache cleared');
}

// ─────────────────────────────────────────────
// Main connect
// ─────────────────────────────────────────────
async function connectWhatsApp() {
  try {
    const { version } = await fetchLatestBaileysVersion();
    const { state, saveCreds } = await getAuthState();

    logger.info({ version: version.join('.') }, 'Connecting to WhatsApp...');

    waSocket = makeWASocket({
      version,
      auth: {
        creds: state.creds,
        keys: makeCacheableSignalKeyStore(state.keys, logger.child({ module: 'baileys-keys' })),
      },
      printQRInTerminal: false,
      logger: logger.child({ module: 'baileys' }),
      browser: ['WhatsApp AI Bot', 'Chrome', '120.0'],
      syncFullHistory: false,
      markOnlineOnConnect: false,
      generateHighQualityLinkPreview: false,

      // Handle decrypt error — Baileys akan panggil ini saat Bad MAC / session error
      // Return true = minta WA kirim ulang pesan (retry receipt)
      getMessage: async (key) => {
        // Kembalikan undefined agar Baileys request ulang dari WA
        return undefined;
      },
    });

    waSocket.ev.on('creds.update', saveCreds);

    // ── Deteksi decrypt error dari Baileys internal log ──
    // Baileys emit event 'messages.update' saat retry
    waSocket.ev.on('messages.update', (updates) => {
      for (const update of updates) {
        // Kalau ada pesan yang status-nya ERROR, hitung decrypt error
        if (update.update?.messageStubType === 2) {
          handleDecryptError();
        }
      }
    });

    waSocket.ev.on('connection.update', async (update) => {
      const { connection, lastDisconnect, qr } = update;

      if (qr) {
        logger.info('QR Code generated');
        try {
          const qrBuffer = await QRCode.toBuffer(qr, { type: 'png', width: 400, margin: 2 });
          if (onQRCallback) await onQRCallback(qrBuffer);
        } catch (err) {
          logger.error({ err }, 'Failed to generate QR image');
        }
      }

      if (connection === 'open') {
        isConnected = true;
        reconnectCount = 0;
        decryptErrorCount = 0;
        logger.info('WhatsApp connected ✅');
        setTimeout(() => resolveTargetJids(), 3000);
        if (onConnectedCallback) await onConnectedCallback();
      }

      if (connection === 'close') {
        isConnected = false;
        targetPhoneJid = null;
        targetLidJid = null;
        pendingMessages.length = 0;
        processedMsgIds.clear();
        if (resolveRetryTimer) { clearTimeout(resolveRetryTimer); resolveRetryTimer = null; }

        const statusCode = new Boom(lastDisconnect?.error)?.output?.statusCode;
        const shouldReconnect = statusCode !== DisconnectReason.loggedOut;

        logger.warn({ statusCode, shouldReconnect, reconnectCount }, 'WhatsApp disconnected');
        if (onDisconnectedCallback) await onDisconnectedCallback(statusCode);

        if (shouldReconnect && reconnectCount < config.whatsapp.maxReconnectAttempts) {
          reconnectCount++;
          const delay = config.whatsapp.reconnectDelay * reconnectCount;
          logger.info({ delay, attempt: reconnectCount }, 'Reconnecting...');
          setTimeout(connectWhatsApp, delay);
        } else if (statusCode === DisconnectReason.loggedOut) {
          logger.warn('Logged out — clearing session');
          clearLocalSession();
        }
      }
    });

    waSocket.ev.on('messages.upsert', async ({ messages: msgs, type }) => {
      if (type !== 'notify') return;
      for (const msg of msgs) {
        await handleIncomingMessage(msg);
      }
    });

  } catch (err) {
    logger.error({ err }, 'connectWhatsApp failed');
    if (reconnectCount < config.whatsapp.maxReconnectAttempts) {
      reconnectCount++;
      setTimeout(connectWhatsApp, config.whatsapp.reconnectDelay * reconnectCount);
    }
  }
}

// ─────────────────────────────────────────────
// Handle pesan masuk
// ─────────────────────────────────────────────
async function handleIncomingMessage(msg) {
  try {
    if (msg.key.fromMe) return;

    const rawJid = msg.key.remoteJid;
    if (!rawJid) return;

    // Normalize JID (hapus device number)
    const jid = normalizeJid(rawJid);

    if (jid.endsWith('@g.us') || jid.endsWith('@newsletter') || jid === 'status@broadcast') return;

    // Dedup
    const msgId = msg.key.id;
    if (msgId) {
      if (processedMsgIds.has(msgId)) {
        logger.debug({ msgId }, 'Duplicate — skipped');
        return;
      }
      processedMsgIds.add(msgId);
      if (processedMsgIds.size > MAX_PROCESSED_IDS) {
        const oldest = [...processedMsgIds].slice(0, 50);
        oldest.forEach((id) => processedMsgIds.delete(id));
      }
    }

    const messageText =
      msg.message?.conversation ||
      msg.message?.extendedTextMessage?.text ||
      msg.message?.imageMessage?.caption ||
      msg.message?.videoMessage?.caption ||
      '';

    if (!messageText.trim()) return;

    logger.info({ jid, rawJid, message: messageText }, '📨 Incoming message');

    const targetNumber = await getSetting('target_number');
    if (!targetNumber) {
      logger.warn('Target belum diset — gunakan /settarget di Telegram');
      return;
    }

    if (!targetPhoneJid) {
      await resolveTargetJids();
    }

    // LID belum resolved → queue
    if (jid.endsWith('@lid') && !targetLidJid) {
      logger.warn({ jid, pending: pendingMessages.length + 1 }, '⏳ LID belum resolved — di-queue');
      // Simpan msg asli (dengan rawJid) agar bisa diproses ulang
      pendingMessages.push(msg);
      if (!resolveRetryTimer) scheduleResolveRetry(5000);
      return;
    }

    if (!isTargetJid(jid)) {
      logger.debug({ incoming: jid, targetPhone: targetPhoneJid, targetLid: targetLidJid }, 'Bukan target');
      return;
    }

    logger.info({ jid }, '🎯 Target match!');

    // Cek apakah bot sedang dijeda
    if (isPaused()) {
      logger.info({ jid }, '⏸️ Bot dijeda — pesan diabaikan');
      return;
    }

    const senderPhone = extractPhoneForDb(jid);
    const persona = await getSetting('ai_persona');
    const aiReply = await generateReply(senderPhone, messageText, persona);

    await randomDelay(config.whatsapp.replyDelayMin, config.whatsapp.replyDelayMax);

    // Kirim ke rawJid asli (dengan device number) agar WA routing benar
    await waSocket.sendMessage(rawJid, { text: aiReply });

    logger.info({ jid, reply: aiReply }, '✅ AI reply sent');

    await saveChatMessage({
      phoneNumber: senderPhone,
      userMessage: messageText,
      aiReply,
    });

  } catch (err) {
    logger.error({ err, jid: msg?.key?.remoteJid }, 'handleIncomingMessage failed');
  }
}

// ─────────────────────────────────────────────
// Publik API
// ─────────────────────────────────────────────
function clearLocalSession() {
  try {
    if (fs.existsSync(SESSION_DIR)) fs.rmSync(SESSION_DIR, { recursive: true, force: true });
  } catch (err) {
    logger.error({ err }, 'clearLocalSession failed');
  }
}

async function disconnectWhatsApp() {
  try {
    if (waSocket) { await waSocket.logout(); waSocket = null; isConnected = false; }
    clearLocalSession();
    await deleteSession('default');
    targetPhoneJid = null;
    targetLidJid = null;
    pendingMessages.length = 0;
    processedMsgIds.clear();
    if (resolveRetryTimer) clearTimeout(resolveRetryTimer);
    logger.info('WhatsApp disconnected and session cleared');
    return true;
  } catch (err) {
    logger.error({ err }, 'disconnectWhatsApp failed');
    return false;
  }
}

function getConnectionStatus() {
  return {
    isConnected,
    reconnectCount,
    socketExists: !!waSocket,
    targetPhoneJid,
    targetLidJid,
    pendingMessages: pendingMessages.length,
    decryptErrorCount,
  };
}

function setCallbacks({ onQR, onConnected, onDisconnected }) {
  onQRCallback = onQR;
  onConnectedCallback = onConnected;
  onDisconnectedCallback = onDisconnected;
}

module.exports = {
  connectWhatsApp,
  disconnectWhatsApp,
  getConnectionStatus,
  setCallbacks,
  clearTargetJidCache,
};
