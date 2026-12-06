'use strict';
const express = require('express');
const db = require('../db');

const router = express.Router();
const startedAt = new Date().toISOString();
let instanceMeta = null;

// Reads EC2 instance metadata (IMDSv2) so the demo can show which instance/AZ served a request.
async function loadInstanceMeta() {
  if (instanceMeta) return instanceMeta;
  try {
    const base = 'http://169.254.169.254/latest';
    const opts = { signal: AbortSignal.timeout(500) };
    const tokenRes = await fetch(`${base}/api/token`, { ...opts, method: 'PUT', headers: { 'X-aws-ec2-metadata-token-ttl-seconds': '60' } });
    if (!tokenRes.ok) throw new Error('IMDS unavailable');
    const token = await tokenRes.text();
    const get = async (p) => {
      const r = await fetch(`${base}/meta-data/${p}`, { ...opts, headers: { 'X-aws-ec2-metadata-token': token } });
      if (!r.ok) throw new Error('IMDS unavailable');
      return r.text();
    };
    instanceMeta = { instance_id: await get('instance-id'), availability_zone: await get('placement/availability-zone'), private_ip: await get('local-ipv4') };
  } catch {
    instanceMeta = { instance_id: 'local', availability_zone: 'local', private_ip: '127.0.0.1' };
  }
  return instanceMeta;
}

// GET /health  -> used by the ALB target group health check. 503 if the DB is unreachable.
router.get('/health', async (req, res) => {
  try {
    await db.getPool().query('SELECT 1');
    res.json({ status: 'ok', database: 'up' });
  } catch (err) {
    res.status(503).json({ status: 'degraded', database: 'down', error: err.code || 'DB_ERROR' });
  }
});

// GET /api/info  -> which instance served this request (shows load balancing / failover)
router.get('/api/info', async (req, res) => {
  res.json({ app: 'TaskBoard', version: process.env.npm_package_version || '1.0.0', started_at: startedAt, uptime_s: Math.round(process.uptime()), ...(await loadInstanceMeta()) });
});

module.exports = router;
