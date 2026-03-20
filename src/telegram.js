// src/telegram.js
// Telegram Bot Control Panel — dengan fitur pause/resume

const { Telegraf } = require('telegraf');
const config = require('./config');
const logger = require('./logger');
const { getSetting, setSetting } = require('./supabase');
const { connectWhatsApp, disconnectWhatsApp, getConnectionStatus, setCallbacks, clearTargetJidCache } = require('./whatsapp');
const { DEFAULT_PERSONA } = require('./ai');
const { isPaused, setPaused } = require('./state');

const bot = new Telegraf(config.telegram.token);

// ─────────────────────────────────────────────
// State
// ─────────────────────────────────────────────
const waitingFor = new Map(); // userId → 'persona' | 'target'


// ─────────────────────────────────────────────
// Middleware: hanya admin
// ─────────────────────────────────────────────
const adminOnly = (ctx, next) => {
  const userId = ctx.from?.id;
  if (userId !== config.telegram.adminId) {
    ctx.reply('⛔ Akses ditolak. Kamu bukan admin.');
    logger.warn({ userId }, 'Unauthorized Telegram access');
    return;
  }
  return next();
};

bot.use(adminOnly);

// ─────────────────────────────────────────────
// /start — Menu utama
// ─────────────────────────────────────────────
bot.start(async (ctx) => {
  const status = getConnectionStatus();
  const statusEmoji = status.isConnected ? '🟢' : '🔴';
  const pauseEmoji = isPaused() ? '⏸️' : '▶️';

  await ctx.replyWithHTML(
    `<b>🤖 WhatsApp AI Bot Control Panel</b>\n\n` +
    `Status WhatsApp: ${statusEmoji} ${status.isConnected ? 'Connected' : 'Disconnected'}\n` +
    `Status Bot: ${pauseEmoji} ${isPaused() ? 'Dijeda' : 'Aktif'}\n\n` +
    `<b>📋 Daftar Command:</b>\n\n` +
    `<b>🔌 Koneksi WhatsApp:</b>\n` +
    `/connect — Hubungkan WhatsApp\n` +
    `/disconnect — Logout WhatsApp\n` +
    `/status — Cek status\n` +
    `/restart — Restart koneksi\n\n` +
    `<b>⏯️ Bot AI:</b>\n` +
    `/pause — Jeda bot (WA tetap connect)\n` +
    `/resume — Aktifkan bot kembali\n\n` +
    `<b>🎯 Target & Persona:</b>\n` +
    `/settarget — Set nomor target\n` +
    `/gettarget — Lihat nomor target\n` +
    `/setpersona — Set persona AI\n` +
    `/getpersona — Lihat persona saat ini\n\n` +
    `<b>ℹ️ Info:</b>\n` +
    `/help — Bantuan lengkap`
  );
});

// ─────────────────────────────────────────────
// /help
// ─────────────────────────────────────────────
bot.command('help', async (ctx) => {
  await ctx.replyWithHTML(
    `<b>📖 Panduan Penggunaan WhatsApp AI Bot</b>\n\n` +
    `<b>1. Setup pertama kali:</b>\n` +
    `   • /settarget → masukkan nomor (format: 628xxx)\n` +
    `   • /setpersona → tulis karakter AI kamu\n` +
    `   • /connect → scan QR\n\n` +
    `<b>2. Jeda / aktifkan bot:</b>\n` +
    `   • /pause → bot diam, WA tetap online\n` +
    `   • /resume → bot balas pesan lagi\n` +
    `   (tidak perlu disconnect / scan QR ulang)\n\n` +
    `<b>3. Nomor target:</b>\n` +
    `   Format: <code>628xxxxxxxxxx</code> (tanpa +)\n\n` +
    `<b>4. Session otomatis tersimpan:</b>\n` +
    `   Restart server → tidak perlu scan QR ulang.\n\n` +
    `<b>5. Memory chat:</b>\n` +
    `   Bot ingat 10 percakapan terakhir.\n` +
    `   Auto-hapus setelah 24 jam.`
  );
});

// ─────────────────────────────────────────────
// /pause — Jeda bot AI
// ─────────────────────────────────────────────
bot.command('pause', async (ctx) => {
  if (isPaused()) {
    return ctx.reply('⏸️ Bot sudah dalam kondisi dijeda.\nGunakan /resume untuk mengaktifkan kembali.');
  }
  setPaused(true);
  logger.info('Bot AI paused');
  await ctx.reply(
    '⏸️ <b>Bot AI dijeda.</b>\n\n' +
    'WhatsApp masih terhubung, tapi bot tidak akan membalas pesan.\n' +
    'Gunakan /resume untuk mengaktifkan kembali.',
    { parse_mode: 'HTML' }
  );
});

// ─────────────────────────────────────────────
// /resume — Aktifkan bot AI
// ─────────────────────────────────────────────
bot.command('resume', async (ctx) => {
  if (!isPaused()) {
    return ctx.reply('▶️ Bot sudah aktif, tidak perlu resume.');
  }
  setPaused(false);
  logger.info('Bot AI resumed');
  await ctx.reply('▶️ <b>Bot AI aktif kembali!</b>\nBot akan membalas pesan seperti biasa.', {
    parse_mode: 'HTML',
  });
});

// ─────────────────────────────────────────────
// /connect
// ─────────────────────────────────────────────
bot.command('connect', async (ctx) => {
  const status = getConnectionStatus();
  if (status.isConnected) {
    return ctx.reply('✅ WhatsApp sudah terhubung! Gunakan /status untuk detail.');
  }

  await ctx.reply('⏳ Menghubungkan ke WhatsApp...\nQR code akan muncul sebentar lagi.');

  setCallbacks({
    onQR: async (qrBuffer) => {
      try {
        await ctx.replyWithPhoto(
          { source: qrBuffer },
          {
            caption:
              '📱 *Scan QR ini dengan WhatsApp kamu!*\n\n' +
              '1. Buka WhatsApp di HP\n' +
              '2. Ketuk ⋮ → Perangkat tertaut\n' +
              '3. Tautkan perangkat\n' +
              '4. Scan QR di atas\n\n' +
              '_QR berlaku beberapa menit_',
            parse_mode: 'Markdown',
          }
        );
      } catch (err) {
        logger.error({ err }, 'Failed to send QR to Telegram');
        await ctx.reply('⚠️ Gagal kirim QR. Cek console.');
      }
    },
    onConnected: async () => {
      await ctx.reply('🎉 WhatsApp berhasil terhubung! Bot siap membalas pesan.');
    },
    onDisconnected: async (statusCode) => {
      await ctx.reply(
        `⚠️ WhatsApp terputus (kode: ${statusCode}).\n` +
        (statusCode === 401
          ? 'Session kadaluarsa. Gunakan /connect untuk scan QR baru.'
          : 'Mencoba reconnect otomatis...')
      );
    },
  });

  await connectWhatsApp();
});

// ─────────────────────────────────────────────
// /disconnect
// ─────────────────────────────────────────────
bot.command('disconnect', async (ctx) => {
  await ctx.reply('⏳ Memutuskan koneksi WhatsApp...');
  const success = await disconnectWhatsApp();
  if (success) {
    await ctx.reply('✅ WhatsApp berhasil di-logout.\nGunakan /connect untuk scan QR baru.');
  } else {
    await ctx.reply('⚠️ Gagal disconnect. Mungkin sudah tidak terhubung.');
  }
});

// ─────────────────────────────────────────────
// /status
// ─────────────────────────────────────────────
bot.command('status', async (ctx) => {
  const status = getConnectionStatus();
  const targetNumber = await getSetting('target_number');
  const persona = await getSetting('ai_persona');
  const statusEmoji = status.isConnected ? '🟢' : '🔴';
  const pauseEmoji = isPaused() ? '⏸️' : '▶️';

  await ctx.replyWithHTML(
    `<b>📊 Status Sistem</b>\n\n` +
    `<b>WhatsApp:</b> ${statusEmoji} ${status.isConnected ? 'Connected' : 'Disconnected'}\n` +
    `<b>Bot AI:</b> ${pauseEmoji} ${isPaused() ? 'Dijeda' : 'Aktif'}\n` +
    `<b>Reconnect attempts:</b> ${status.reconnectCount}\n\n` +
    `<b>🎯 Target number:</b>\n<code>${targetNumber || '(belum diset)'}</code>\n\n` +
    `<b>🎭 Persona AI:</b>\n${persona ? '✅ Sudah diset' : '⚠️ Menggunakan default'}\n\n` +
    `<b>🤖 Model AI:</b> <code>${config.openrouter.model}</code>`
  );
});

// ─────────────────────────────────────────────
// /restart
// ─────────────────────────────────────────────
bot.command('restart', async (ctx) => {
  await ctx.reply('🔄 Merestart koneksi WhatsApp...');
  await disconnectWhatsApp();
  await new Promise((r) => setTimeout(r, 2000));
  await connectWhatsApp();
  await ctx.reply('✅ Restart selesai. Menunggu koneksi...');
});

// ─────────────────────────────────────────────
// /settarget
// ─────────────────────────────────────────────
bot.command('settarget', async (ctx) => {
  const args = ctx.message.text.split(' ').slice(1).join(' ').trim();
  if (args) {
    await handleSetTarget(ctx, args);
    return;
  }
  waitingFor.set(ctx.from.id, 'target');
  await ctx.reply(
    '📱 *Masukkan nomor target WhatsApp:*\n\n' +
    'Format: `628xxxxxxxxxx` (tanpa + atau spasi)\n' +
    'Contoh: `6281234567890`\n\n' +
    'Ketik nomor sekarang:',
    { parse_mode: 'Markdown' }
  );
});

async function handleSetTarget(ctx, input) {
  const number = input.replace(/[^0-9]/g, '').trim();
  if (!number || number.length < 10) {
    return ctx.reply('❌ Nomor tidak valid. Format: 628xxxxxxxxxx');
  }
  const success = await setSetting('target_number', number);
  if (success) {
    clearTargetJidCache();
    await ctx.reply(`✅ Nomor target berhasil diset:\n\`${number}\``, { parse_mode: 'Markdown' });
    logger.info({ number }, 'Target number updated');
  } else {
    await ctx.reply('❌ Gagal menyimpan nomor. Cek koneksi database.');
  }
}

// ─────────────────────────────────────────────
// /gettarget
// ─────────────────────────────────────────────
bot.command('gettarget', async (ctx) => {
  const targetNumber = await getSetting('target_number');
  if (!targetNumber) {
    return ctx.reply('⚠️ Nomor target belum diset.\nGunakan /settarget untuk mengatur nomor.');
  }
  await ctx.reply(`🎯 *Nomor target saat ini:*\n\`${targetNumber}\``, { parse_mode: 'Markdown' });
});

// ─────────────────────────────────────────────
// /setpersona
// ─────────────────────────────────────────────
bot.command('setpersona', async (ctx) => {
  const args = ctx.message.text.split(' ').slice(1).join(' ').trim();
  if (args && args.length > 20) {
    await handleSetPersona(ctx, args);
    return;
  }
  waitingFor.set(ctx.from.id, 'persona');
  await ctx.reply(
    '🎭 *Set Persona AI*\n\n' +
    'Tulis deskripsi karakter/persona untuk bot AI kamu.\n\n' +
    '*Contoh:*\n' +
    '_"Kamu adalah asisten pribadi bernama Luna. Kamu ramah, ceria, dan suka bercanda."_\n\n' +
    'Sekarang ketik persona kamu:',
    { parse_mode: 'Markdown' }
  );
});

async function handleSetPersona(ctx, personaText) {
  if (personaText.length < 20) {
    return ctx.reply('❌ Persona terlalu pendek. Minimal 20 karakter.');
  }
  const success = await setSetting('ai_persona', personaText);
  if (success) {
    const preview = personaText.length > 200 ? personaText.substring(0, 200) + '...' : personaText;
    await ctx.replyWithHTML(`✅ <b>Persona AI berhasil disimpan!</b>\n\n<i>Preview:</i>\n${preview}`);
    logger.info({ length: personaText.length }, 'AI persona updated');
  } else {
    await ctx.reply('❌ Gagal menyimpan persona. Cek koneksi database.');
  }
}

// ─────────────────────────────────────────────
// /getpersona
// ─────────────────────────────────────────────
bot.command('getpersona', async (ctx) => {
  const persona = await getSetting('ai_persona');
  if (!persona) {
    return ctx.replyWithHTML(
      `⚠️ <b>Persona belum diset.</b>\n\nBot menggunakan persona default:\n\n` +
      `<i>${DEFAULT_PERSONA}</i>\n\n` +
      `Gunakan /setpersona untuk mengatur persona kustom.`
    );
  }
  if (persona.length > 3000) {
    await ctx.reply('🎭 Persona AI saat ini (dibagi karena panjang):');
    const chunks = persona.match(/.{1,3000}/gs) || [];
    for (const chunk of chunks) await ctx.reply(chunk);
  } else {
    await ctx.replyWithHTML(`🎭 <b>Persona AI saat ini:</b>\n\n${persona}`);
  }
});

// ─────────────────────────────────────────────
// Handler teks biasa (untuk input waiting)
// ─────────────────────────────────────────────
bot.on('text', async (ctx) => {
  const userId = ctx.from.id;
  const waiting = waitingFor.get(userId);
  if (!waiting) return;

  const text = ctx.message.text;
  waitingFor.delete(userId);

  if (waiting === 'target') await handleSetTarget(ctx, text);
  else if (waiting === 'persona') await handleSetPersona(ctx, text);
});

// ─────────────────────────────────────────────
// Error handler
// ─────────────────────────────────────────────
bot.catch((err, ctx) => {
  logger.error({ err, update: ctx.update }, 'Telegram bot error');
  ctx.reply('⚠️ Terjadi error internal. Coba lagi atau cek log.').catch(() => {});
});

// ─────────────────────────────────────────────
// Start
// ─────────────────────────────────────────────
async function startTelegramBot() {
  await bot.launch();
  logger.info({ adminId: config.telegram.adminId }, '🤖 Telegram bot started');
  process.once('SIGINT', () => bot.stop('SIGINT'));
  process.once('SIGTERM', () => bot.stop('SIGTERM'));
}


module.exports = { startTelegramBot, bot };
