'use strict';
const { config, loadSecrets } = require('./config');
const db = require('./db');
const { createApp } = require('./app');

async function start() {
  await loadSecrets();
  // Retry DB connection: on first boot RDS may still be starting / failing over.
  for (let attempt = 1; ; attempt += 1) {
    try { await db.init(); break; } catch (err) {
      console.error(`DB init failed (attempt ${attempt}): ${err.code || err.message}`);
      if (attempt >= 30) throw err;
      await new Promise((r) => setTimeout(r, 5000));
    }
  }
  const server = createApp().listen(config.port, () => console.log(`TaskBoard listening on :${config.port}`));
  const shutdown = () => server.close(() => process.exit(0));
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

start().catch((err) => { console.error('Fatal:', err.message); process.exit(1); });
