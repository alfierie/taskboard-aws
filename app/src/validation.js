'use strict';
const STATUSES = ['todo', 'in_progress', 'done'];
const PRIORITIES = ['low', 'medium', 'high'];

// Returns { value, errors }. When partial=true (updates), missing fields are allowed.
function validateTask(body, { partial = false } = {}) {
  const errors = [];
  const value = {};
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { value, errors: ['Body must be a JSON object'] };
  }

  if (body.title !== undefined || !partial) {
    if (typeof body.title !== 'string' || !body.title.trim()) errors.push('title is required and must be a non-empty string');
    else if (body.title.length > 200) errors.push('title must be at most 200 characters');
    else value.title = body.title.trim();
  }
  if (body.description !== undefined) {
    if (body.description !== null && typeof body.description !== 'string') errors.push('description must be a string');
    else if (body.description && body.description.length > 5000) errors.push('description must be at most 5000 characters');
    else value.description = body.description;
  }
  if (body.status !== undefined) {
    if (!STATUSES.includes(body.status)) errors.push(`status must be one of ${STATUSES.join(', ')}`);
    else value.status = body.status;
  }
  if (body.priority !== undefined) {
    if (!PRIORITIES.includes(body.priority)) errors.push(`priority must be one of ${PRIORITIES.join(', ')}`);
    else value.priority = body.priority;
  }
  if (body.due_date !== undefined) {
    if (body.due_date === null || body.due_date === '') value.due_date = null;
    else if (!/^\d{4}-\d{2}-\d{2}$/.test(body.due_date) || Number.isNaN(Date.parse(body.due_date))) errors.push('due_date must be YYYY-MM-DD');
    else value.due_date = body.due_date;
  }
  if (partial && Object.keys(value).length === 0 && errors.length === 0) errors.push('No updatable fields given');
  return { value, errors };
}

function parseId(raw) {
  const id = Number(raw);
  return Number.isInteger(id) && id > 0 ? id : null;
}

module.exports = { validateTask, parseId, STATUSES, PRIORITIES };
