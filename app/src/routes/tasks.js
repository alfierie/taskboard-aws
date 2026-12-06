'use strict';
const express = require('express');
const multer = require('multer');
const db = require('../db');
const storage = require('../storage');
const { config } = require('../config');
const { requireApiKey } = require('../auth');
const { validateTask, parseId, STATUSES } = require('../validation');

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: config.maxUploadBytes, files: 1 } });

const COLUMNS = 'id, title, description, status, priority, due_date, attachment_name, (attachment_key IS NOT NULL) AS has_attachment, created_at, updated_at';

function shape(row) {
  if (!row) return row;
  return { ...row, has_attachment: Boolean(row.has_attachment) };
}

async function findTask(id) {
  const [rows] = await db.getPool().query(`SELECT ${COLUMNS}, attachment_key FROM tasks WHERE id = ?`, [id]);
  return rows[0];
}

function withId(handler) {
  return async (req, res, next) => {
    const id = parseId(req.params.id);
    if (!id) return res.status(400).json({ error: 'id must be a positive integer' });
    try { return await handler(req, res, id); } catch (err) { return next(err); }
  };
}

// GET /api/tasks?status=todo&q=report&limit=50&offset=0
router.get('/', async (req, res, next) => {
  try {
    const where = [];
    const params = [];
    if (req.query.status) {
      if (!STATUSES.includes(req.query.status)) return res.status(400).json({ error: `status must be one of ${STATUSES.join(', ')}` });
      where.push('status = ?'); params.push(req.query.status);
    }
    if (req.query.q) {
      where.push('(title LIKE ? OR description LIKE ?)');
      const like = `%${String(req.query.q).slice(0, 100)}%`;
      params.push(like, like);
    }
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 50, 1), 200);
    const offset = Math.max(parseInt(req.query.offset, 10) || 0, 0);
    const sql = `SELECT ${COLUMNS} FROM tasks ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY id DESC LIMIT ? OFFSET ?`;
    const [rows] = await db.getPool().query(sql, [...params, limit, offset]);
    res.json({ count: rows.length, limit, offset, items: rows.map(shape) });
  } catch (err) { next(err); }
});

// GET /api/tasks/stats
router.get('/stats', async (req, res, next) => {
  try {
    const [rows] = await db.getPool().query('SELECT status, COUNT(*) AS total FROM tasks GROUP BY status');
    const stats = { todo: 0, in_progress: 0, done: 0 };
    rows.forEach((r) => { stats[r.status] = Number(r.total); });
    stats.total = stats.todo + stats.in_progress + stats.done;
    res.json(stats);
  } catch (err) { next(err); }
});

// GET /api/tasks/:id
router.get('/:id', withId(async (req, res, id) => {
  const task = await findTask(id);
  if (!task) return res.status(404).json({ error: 'Task not found' });
  delete task.attachment_key;
  return res.json(shape(task));
}));

// POST /api/tasks
router.post('/', requireApiKey, async (req, res, next) => {
  try {
    const { value, errors } = validateTask(req.body);
    if (errors.length) return res.status(400).json({ error: 'Validation failed', details: errors });
    const [result] = await db.getPool().query(
      'INSERT INTO tasks (title, description, status, priority, due_date) VALUES (?, ?, ?, ?, ?)',
      [value.title, value.description ?? null, value.status ?? 'todo', value.priority ?? 'medium', value.due_date ?? null],
    );
    const task = await findTask(result.insertId);
    delete task.attachment_key;
    return res.status(201).location(`/api/tasks/${result.insertId}`).json(shape(task));
  } catch (err) { return next(err); }
});

// PUT /api/tasks/:id  (partial update: send only the fields to change)
router.put('/:id', requireApiKey, withId(async (req, res, id) => {
  const { value, errors } = validateTask(req.body, { partial: true });
  if (errors.length) return res.status(400).json({ error: 'Validation failed', details: errors });
  const fields = Object.keys(value); // keys come from the validator's whitelist only
  const [result] = await db.getPool().query(
    `UPDATE tasks SET ${fields.map((f) => `${f} = ?`).join(', ')} WHERE id = ?`,
    [...fields.map((f) => value[f]), id],
  );
  if (result.affectedRows === 0) return res.status(404).json({ error: 'Task not found' });
  const task = await findTask(id);
  delete task.attachment_key;
  return res.json(shape(task));
}));

// DELETE /api/tasks/:id
router.delete('/:id', requireApiKey, withId(async (req, res, id) => {
  const task = await findTask(id);
  if (!task) return res.status(404).json({ error: 'Task not found' });
  await db.getPool().query('DELETE FROM tasks WHERE id = ?', [id]);
  if (task.attachment_key && storage.enabled()) await storage.remove(task.attachment_key);
  return res.status(204).end();
}));

// POST /api/tasks/:id/attachment  (multipart/form-data, field name "file")
router.post('/:id/attachment', requireApiKey, upload.single('file'), withId(async (req, res, id) => {
  if (!storage.enabled()) return res.status(503).json({ error: 'File storage (S3) is not configured' });
  if (!req.file) return res.status(400).json({ error: 'Send a file in the "file" form field' });
  const task = await findTask(id);
  if (!task) return res.status(404).json({ error: 'Task not found' });
  const { key, name } = await storage.upload(id, req.file);
  await db.getPool().query('UPDATE tasks SET attachment_key = ?, attachment_name = ? WHERE id = ?', [key, name, id]);
  if (task.attachment_key) await storage.remove(task.attachment_key);
  return res.status(201).json({ id, attachment_name: name, size: req.file.size });
}));

// GET /api/tasks/:id/attachment  -> { url } (pre-signed, valid 5 minutes)
router.get('/:id/attachment', withId(async (req, res, id) => {
  if (!storage.enabled()) return res.status(503).json({ error: 'File storage (S3) is not configured' });
  const task = await findTask(id);
  if (!task) return res.status(404).json({ error: 'Task not found' });
  if (!task.attachment_key) return res.status(404).json({ error: 'Task has no attachment' });
  const url = await storage.signedUrl(task.attachment_key, task.attachment_name);
  return res.json({ name: task.attachment_name, url, expires_in: 300 });
}));

module.exports = router;
