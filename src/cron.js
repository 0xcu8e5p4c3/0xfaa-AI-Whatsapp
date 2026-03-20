// src/cron.js
// Scheduled tasks menggunakan node-cron

const cron = require('node-cron');
const config = require('./config');
const logger = require('./logger');
const { cleanOldChats } = require('./supabase');

/**
 * Mulai semua scheduled jobs
 */
function startCronJobs() {
  // ── Hapus chat history > 24 jam setiap jam ──
  cron.schedule(config.cron.cleanupSchedule, async () => {
    logger.info('⏰ Running scheduled cleanup...');
    try {
      const deleted = await cleanOldChats(24);
      logger.info({ deleted }, '🗑️ Old chats cleaned');
    } catch (err) {
      logger.error({ err }, 'Cleanup job failed');
    }
  });

  logger.info({ schedule: config.cron.cleanupSchedule }, '⏰ Cron jobs started');
}

module.exports = { startCronJobs };
