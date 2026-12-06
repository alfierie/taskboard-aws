'use strict';
const path = require('path');
const express = require('express');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const multer = require('multer');
const tasks = require('./routes/tasks');
const system = require('./routes/system');

function createApp() {
  const app = express();
  app.set('trust proxy', 1); // behind the ALB: use X-Forwarded-For for client IPs
  app.disable('x-powered-by');
  app.use(helmet({ contentSecurityPolicy: { directives: { 'upgrade-insecure-requests': null } } }));
  app.use(express.json({ limit: '100kb' }));

  // Simple access log (goes to stdout -> /var/log/taskboard/app.log -> CloudWatch Logs)
  app.use((req, res, next) => {
    const t = Date.now();
    res.on('finish', () => {
      if (req.path === '/health') return;
      console.log(JSON.stringify({ ts: new Date().toISOString(), method: req.method, path: req.originalUrl, status: res.statusCode, ms: Date.now() - t, ip: req.ip }));
    });
    next();
  });

  app.use('/api', rateLimit({ windowMs: 60 * 1000, limit: 120, standardHeaders: 'draft-7', legacyHeaders: false }));

  app.use(system);
  app.use('/api/tasks', tasks);
  app.use(express.static(path.join(__dirname, '..', 'public')));

  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Malformed JSON body' });
    if (err instanceof multer.MulterError) return res.status(err.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({ error: err.message });
    console.error(JSON.stringify({ ts: new Date().toISOString(), level: 'error', msg: err.message, code: err.code }));
    return res.status(500).json({ error: 'Internal server error' }); // never leak stack traces
  });
  return app;
}

module.exports = { createApp };
