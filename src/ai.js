// src/ai.js
// Integrasi OpenRouter API untuk generate balasan AI

const axios = require('axios');
const config = require('./config');
const logger = require('./logger');
const { getRecentChats } = require('./supabase');

const DEFAULT_PERSONA = `Kamu adalah asisten WhatsApp yang ramah, santai, dan helpful. 
Kamu berbicara dengan bahasa Indonesia yang casual dan natural.
Jawab pertanyaan dengan singkat, jelas, dan tidak berlebihan.
Gunakan emoji sesekali agar terasa lebih manusiawi.`;

/**
 * Build messages array untuk OpenRouter API
 * @param {string} persona - system prompt / persona AI
 * @param {Array} history - riwayat chat dari Supabase
 * @param {string} userMessage - pesan terbaru dari user
 */
function buildMessages(persona, history, userMessage) {
  const messages = [
    {
      role: 'system',
      content: persona || DEFAULT_PERSONA,
    },
  ];

  // Tambahkan history sebagai context
  for (const chat of history) {
    messages.push({ role: 'user', content: chat.user_message });
    messages.push({ role: 'assistant', content: chat.ai_reply });
  }

  // Pesan terbaru
  messages.push({ role: 'user', content: userMessage });

  return messages;
}

/**
 * Generate balasan AI menggunakan OpenRouter
 * @param {string} phoneNumber - nomor pengirim (untuk fetch history)
 * @param {string} userMessage - pesan dari user
 * @param {string} persona - persona/system prompt
 * @returns {string} balasan dari AI
 */
async function generateReply(phoneNumber, userMessage, persona) {
  try {
    // Ambil riwayat chat untuk context
    const history = await getRecentChats(phoneNumber, config.ai.maxContextMessages);

    const messages = buildMessages(persona, history, userMessage);

    logger.debug(
      { phoneNumber, historyCount: history.length, model: config.openrouter.model },
      'Calling OpenRouter API'
    );

    const response = await axios.post(
      `${config.openrouter.baseUrl}/chat/completions`,
      {
        model: config.openrouter.model,
        messages,
        max_tokens: config.ai.maxTokens,
        temperature: 0.8,
      },
      {
        headers: {
          Authorization: `Bearer ${config.openrouter.apiKey}`,
          'Content-Type': 'application/json',
          'HTTP-Referer': 'https://github.com/whatsapp-ai-bot',
          'X-Title': 'WhatsApp AI Bot',
        },
        timeout: 30000,
      }
    );

    const reply = response.data?.choices?.[0]?.message?.content?.trim();

    if (!reply) {
      throw new Error('Empty response from OpenRouter');
    }

    logger.info({ phoneNumber, replyLength: reply.length }, 'AI reply generated');
    return reply;
  } catch (err) {
    logger.error(
      { err: err.message, status: err.response?.status, phoneNumber },
      'generateReply failed'
    );

    // Fallback reply agar bot tidak diam
    return 'Maaf, aku lagi ada gangguan teknis. Coba lagi sebentar ya 🙏';
  }
}

module.exports = { generateReply, DEFAULT_PERSONA };
