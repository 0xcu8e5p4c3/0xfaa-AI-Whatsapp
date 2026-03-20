// src/index.js
// Entry point utama — inisialisasi semua modul

const express = require('express');
require('./config'); // Load dan validasi .env lebih awal
const logger = require('./logger');
const { startTelegramBot } = require('./telegram');
const { startCronJobs } = require('./cron');
const config = require('./config');

// ─────────────────────────────────────────────
// Express server (untuk ping / health check)
// ─────────────────────────────────────────────
const app = express();

app.get('/ping', (req, res) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    uptime: Math.floor(process.uptime()),
  });
});

app.get('/', (req, res) => {
  res.json({
    name: 'WhatsApp AI Bot',
    version: '1.0.0',
    status: 'running',
  });
});

// ─────────────────────────────────────────────
// Global error handlers — hindari crash
// ─────────────────────────────────────────────
process.on('uncaughtException', (err) => {
  logger.error({ err }, '💥 Uncaught Exception');
  // Jangan exit — biarkan bot tetap berjalan
});

process.on('unhandledRejection', (reason) => {
  logger.error({ reason }, '💥 Unhandled Rejection');
});

// ─────────────────────────────────────────────
// Main bootstrap
// ─────────────────────────────────────────────
async function main() {
  logger.info('🚀 Starting WhatsApp AI Bot...');

  // 1. Start Express server
  app.listen(config.app.port, () => {
    logger.info({ port: config.app.port }, `🌐 HTTP server running`);
  });

  // 2. Start Telegram bot
  await startTelegramBot();

  // 3. Start cron jobs
  startCronJobs();

  logger.info('✅ All systems started successfully');
  logger.info(`💡 Send /connect via Telegram (admin ID: ${config.telegram.adminId}) to connect WhatsApp`);
}

main().catch((err) => {
  logger.error({ err }, 'Failed to start application');
  process.exit(1);
});
