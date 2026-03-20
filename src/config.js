// src/config.js
// Central configuration - loads all env variables
require('dotenv').config();

const config = {
  telegram: {
    token: process.env.TELEGRAM_BOT_TOKEN,
    adminId: parseInt(process.env.TELEGRAM_ADMIN_ID, 10),
  },

  openrouter: {
    apiKey: process.env.OPENROUTER_API_KEY,
    model: process.env.OPENROUTER_MODEL || 'deepseek/deepseek-chat',
    baseUrl: 'https://openrouter.ai/api/v1',
  },

  supabase: {
    url: process.env.SUPABASE_URL,
    key: process.env.SUPABASE_KEY,
  },

  app: {
    port: parseInt(process.env.PORT, 10) || 3000,
    env: process.env.NODE_ENV || 'development',
  },

  whatsapp: {
    reconnectDelay: 5000,       // ms sebelum reconnect
    maxReconnectAttempts: 10,
    replyDelayMin: 1000,        // min delay sebelum balas (ms)
    replyDelayMax: 3000,        // max delay sebelum balas (ms)
  },

  ai: {
    maxContextMessages: 10,     // jumlah history chat untuk context
    maxTokens: 500,
  },

  cron: {
    cleanupSchedule: '0 * * * *', // setiap jam, hapus chat > 24 jam
  },
};

// Validasi env variables wajib
const requiredEnvVars = [
  'TELEGRAM_BOT_TOKEN',
  'TELEGRAM_ADMIN_ID',
  'OPENROUTER_API_KEY',
  'SUPABASE_URL',
  'SUPABASE_KEY',
];

for (const varName of requiredEnvVars) {
  if (!process.env[varName]) {
    console.error(`❌ Missing required environment variable: ${varName}`);
    process.exit(1);
  }
}

module.exports = config;
