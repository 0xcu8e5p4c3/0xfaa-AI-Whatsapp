// src/supabase.js
// Database layer — semua operasi Supabase ada di sini

const { createClient } = require('@supabase/supabase-js');
const config = require('./config');
const logger = require('./logger');

const supabase = createClient(config.supabase.url, config.supabase.key);

// ─────────────────────────────────────────────
// SETTINGS
// ─────────────────────────────────────────────

/**
 * Ambil satu setting berdasarkan key
 */
async function getSetting(key) {
  try {
    const { data, error } = await supabase
      .from('settings')
      .select('value')
      .eq('key', key)
      .single();

    if (error && error.code !== 'PGRST116') throw error; // PGRST116 = not found
    return data?.value ?? null;
  } catch (err) {
    logger.error({ err, key }, 'getSetting failed');
    return null;
  }
}

/**
 * Simpan / update setting
 */
async function setSetting(key, value) {
  try {
    const { error } = await supabase
      .from('settings')
      .upsert({ key, value, updated_at: new Date().toISOString() }, { onConflict: 'key' });

    if (error) throw error;
    return true;
  } catch (err) {
    logger.error({ err, key }, 'setSetting failed');
    return false;
  }
}

// ─────────────────────────────────────────────
// WHATSAPP SESSION
// ─────────────────────────────────────────────

/**
 * Simpan session Baileys ke Supabase
 * @param {string} sessionId - identifier sesi (misal: 'default')
 * @param {object} sessionData - data session dari Baileys
 */
async function saveSession(sessionId, sessionData) {
  try {
    const { error } = await supabase
      .from('wa_sessions')
      .upsert(
        {
          session_id: sessionId,
          session_data: sessionData,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'session_id' }
      );

    if (error) throw error;
    return true;
  } catch (err) {
    logger.error({ err, sessionId }, 'saveSession failed');
    return false;
  }
}

/**
 * Load session Baileys dari Supabase
 */
async function loadSession(sessionId) {
  try {
    const { data, error } = await supabase
      .from('wa_sessions')
      .select('session_data')
      .eq('session_id', sessionId)
      .single();

    if (error && error.code !== 'PGRST116') throw error;
    return data?.session_data ?? null;
  } catch (err) {
    logger.error({ err, sessionId }, 'loadSession failed');
    return null;
  }
}

/**
 * Hapus session dari database
 */
async function deleteSession(sessionId) {
  try {
    const { error } = await supabase
      .from('wa_sessions')
      .delete()
      .eq('session_id', sessionId);

    if (error) throw error;
    return true;
  } catch (err) {
    logger.error({ err, sessionId }, 'deleteSession failed');
    return false;
  }
}

// ─────────────────────────────────────────────
// CHAT HISTORY
// ─────────────────────────────────────────────

/**
 * Simpan satu pasang pesan (user + AI) ke history
 */
async function saveChatMessage({ phoneNumber, userMessage, aiReply }) {
  try {
    const { error } = await supabase.from('chat_history').insert({
      phone_number: phoneNumber,
      user_message: userMessage,
      ai_reply: aiReply,
      created_at: new Date().toISOString(),
    });

    if (error) throw error;
    return true;
  } catch (err) {
    logger.error({ err, phoneNumber }, 'saveChatMessage failed');
    return false;
  }
}

/**
 * Ambil N pesan terakhir dari nomor tertentu (untuk context AI)
 */
async function getRecentChats(phoneNumber, limit = 10) {
  try {
    const { data, error } = await supabase
      .from('chat_history')
      .select('user_message, ai_reply, created_at')
      .eq('phone_number', phoneNumber)
      .order('created_at', { ascending: false })
      .limit(limit);

    if (error) throw error;
    // Kembalikan urutan kronologis (oldest first)
    return (data || []).reverse();
  } catch (err) {
    logger.error({ err, phoneNumber }, 'getRecentChats failed');
    return [];
  }
}

/**
 * Hapus chat history yang lebih dari maxAgeHours jam (default 24)
 */
async function cleanOldChats(maxAgeHours = 24) {
  try {
    const cutoff = new Date(Date.now() - maxAgeHours * 60 * 60 * 1000).toISOString();

    const { error, count } = await supabase
      .from('chat_history')
      .delete()
      .lt('created_at', cutoff)
      .select('id', { count: 'exact', head: true });

    if (error) throw error;
    logger.info({ count, cutoff }, 'cleanOldChats done');
    return count || 0;
  } catch (err) {
    logger.error({ err }, 'cleanOldChats failed');
    return 0;
  }
}

module.exports = {
  supabase,
  getSetting,
  setSetting,
  saveSession,
  loadSession,
  deleteSession,
  saveChatMessage,
  getRecentChats,
  cleanOldChats,
};
