const $ = (s) => document.querySelector(s);
const keyInput = $('#apiKey');
keyInput.value = localStorage.getItem('taskboard.apiKey') || '';

function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); setTimeout(() => t.classList.remove('show'), 2500); }
function esc(s) { return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

async function api(path, opts = {}) {
  const headers = { ...(opts.headers || {}) };
  if (opts.method && opts.method !== 'GET') headers['x-api-key'] = keyInput.value;
  if (opts.json) { headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(opts.json); }
  const res = await fetch(path, { ...opts, headers });
  const body = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) throw new Error((body && (body.details ? body.details.join('; ') : body.error)) || res.statusText);
  return body;
}

async function load() {
  const params = new URLSearchParams();
  if ($('#filter').value) params.set('status', $('#filter').value);
  if ($('#search').value) params.set('q', $('#search').value);
  const [list, stats, info] = await Promise.all([api(`/api/tasks?${params}`), api('/api/tasks/stats'), api('/api/info')]);
  $('#served').textContent = `Served by ${info.instance_id} (${info.availability_zone})`;
  $('#stats').textContent = `${stats.total} total · ${stats.todo} to do · ${stats.in_progress} in progress · ${stats.done} done`;
  $('#list').innerHTML = list.items.map((t) => `
    <li class="${t.status}" data-id="${t.id}">
      <div class="row space">
        <div><span class="title">#${t.id} ${esc(t.title)}</span><span class="badge ${t.priority}">${t.priority}</span>${t.due_date ? `<span class="badge">due ${esc(t.due_date)}</span>` : ''}</div>
        <div class="row">
          <select data-act="status">${['todo', 'in_progress', 'done'].map((s) => `<option ${s === t.status ? 'selected' : ''} value="${s}">${s.replace('_', ' ')}</option>`).join('')}</select>
          <button class="danger" data-act="delete">Delete</button>
        </div>
      </div>
      ${t.description ? `<div class="muted small">${esc(t.description)}</div>` : ''}
      <div class="row small" style="margin-top:6px">
        ${t.has_attachment ? `<a href="#" data-act="download">📎 ${esc(t.attachment_name)}</a>` : ''}
        <label class="muted">Attach file <input type="file" data-act="upload"></label>
      </div>
    </li>`).join('') || '<li class="muted">No tasks yet.</li>';
}

$('#saveKey').onclick = () => { localStorage.setItem('taskboard.apiKey', keyInput.value); toast('API key saved in this browser'); };
$('#filter').onchange = load;
let timer; $('#search').oninput = () => { clearTimeout(timer); timer = setTimeout(load, 300); };

$('#newTask').onsubmit = async (e) => {
  e.preventDefault();
  const f = new FormData(e.target);
  try {
    await api('/api/tasks', { method: 'POST', json: { title: f.get('title'), description: f.get('description') || null, priority: f.get('priority'), due_date: f.get('due_date') || null } });
    e.target.reset(); toast('Task created'); load();
  } catch (err) { toast(err.message); }
};

$('#list').addEventListener('change', async (e) => {
  const li = e.target.closest('li'); if (!li) return;
  const id = li.dataset.id;
  try {
    if (e.target.dataset.act === 'status') { await api(`/api/tasks/${id}`, { method: 'PUT', json: { status: e.target.value } }); toast('Status updated'); }
    if (e.target.dataset.act === 'upload' && e.target.files[0]) {
      const fd = new FormData(); fd.append('file', e.target.files[0]);
      await api(`/api/tasks/${id}/attachment`, { method: 'POST', body: fd }); toast('File uploaded to S3');
    }
    load();
  } catch (err) { toast(err.message); load(); }
});

$('#list').addEventListener('click', async (e) => {
  const li = e.target.closest('li'); if (!li) return;
  const id = li.dataset.id;
  try {
    if (e.target.dataset.act === 'delete') { await api(`/api/tasks/${id}`, { method: 'DELETE' }); toast('Task deleted'); load(); }
    if (e.target.dataset.act === 'download') { e.preventDefault(); const r = await api(`/api/tasks/${id}/attachment`); window.location = r.url; }
  } catch (err) { toast(err.message); }
});

load().catch((err) => toast(err.message));
