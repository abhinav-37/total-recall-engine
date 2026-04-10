/**
 * render.js — DOM rendering (Single Responsibility)
 *
 * All innerHTML / DOM mutations live here.
 * No state mutations, no network calls.
 */

// SVG icon helpers
const ICON_EDIT =
  `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">` +
  `<path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/>` +
  `<path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>` +
  `</svg>`;

const ICON_DELETE =
  `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">` +
  `<polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>` +
  `<path d="M10 11v6"/><path d="M14 11v6"/>` +
  `<path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>` +
  `</svg>`;

// ── Helpers ──────────────────────────────────────────────────────────────────

export function escHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatDate(iso) {
  if (!iso) return '—';
  try {
    const d = new Date(iso);
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
      + ' ' + d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  } catch {
    return iso;
  }
}

function confidenceClass(conf) {
  return conf >= 0.8 ? 'high' : conf >= 0.5 ? 'mid' : 'low';
}

// ── Status badge ──────────────────────────────────────────────────────────────

export function renderStatus(state) {
  const badge = document.getElementById('status-badge');
  badge.className = `badge ${state}`;
  badge.textContent = state === 'online' ? '● online'
    : state === 'error' ? '● error'
    : '● connecting';
}

// ── Stats ─────────────────────────────────────────────────────────────────────

export function renderStats({ collections, total, showing }) {
  document.getElementById('stat-collections').textContent = collections ?? '—';
  document.getElementById('stat-total').textContent       = total      ?? '—';
  document.getElementById('stat-showing').textContent     = showing    ?? '—';
}

// ── Sidebar ───────────────────────────────────────────────────────────────────

export function renderSidebar(collections, countMap, activeId, onSelect) {
  const list = document.getElementById('collections-list');

  const totalCount = Object.values(countMap).reduce((s, n) => s + n, 0);

  const allItem = makeCollectionItem('all repos', totalCount, activeId === null, () => onSelect(null));

  const colItems = collections.map(col => {
    const short = col.name.replace('agent_memory_', '');
    return makeCollectionItem(short, countMap[col.id] ?? 0, activeId === col.id, () => onSelect(col.id), col.name);
  });

  list.innerHTML = '';
  list.appendChild(allItem);
  colItems.forEach(el => list.appendChild(el));
}

function makeCollectionItem(label, count, isActive, onClick, title = '') {
  const el = document.createElement('div');
  el.className = `collection-item${isActive ? ' active' : ''}`;
  el.setAttribute('tabindex', '0');
  el.setAttribute('role', 'button');
  el.setAttribute('aria-pressed', String(isActive));
  if (title) el.setAttribute('title', title);
  el.innerHTML =
    `<span class="collection-name">${escHtml(label)}</span>` +
    `<span class="collection-count">${count}</span>`;
  el.addEventListener('click', onClick);
  el.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick(); } });
  return el;
}

// ── Tag filter ────────────────────────────────────────────────────────────────

export function renderTagFilter(tags, currentTag) {
  const sel = document.getElementById('tag-filter');
  sel.innerHTML = '<option value="">All tags</option>' +
    tags.map(t => `<option value="${escHtml(t)}"${t === currentTag ? ' selected' : ''}>${escHtml(t)}</option>`).join('');
}

// ── Memory grid ───────────────────────────────────────────────────────────────

export function renderMemories(memories, onCardClick, onEdit, onDelete) {
  const grid = document.getElementById('memories-grid');

  if (memories.length === 0) {
    grid.innerHTML =
      '<div class="state-box">' +
      '<svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/></svg>' +
      '<p>No memories found</p>' +
      '</div>';
    return;
  }

  grid.innerHTML = '';
  memories.forEach((m, idx) => {
    const card = makeMemoryCard(m, idx, onCardClick, onEdit, onDelete);
    grid.appendChild(card);
  });
}

function makeMemoryCard(m, idx, onClick, onEdit, onDelete) {
  const conf     = m.confidence;
  const confPct  = Math.round(conf * 100);
  const confCls  = confidenceClass(conf);
  const tagsHtml = m.tags.map(t => `<span class="tag">${escHtml(t)}</span>`).join('');
  const dateStr  = formatDate(m.createdAt);

  const card = document.createElement('div');
  card.className = 'memory-card';
  card.setAttribute('tabindex', '0');
  card.setAttribute('role', 'button');
  card.setAttribute('aria-label', `View memory ${m.key}`);
  card.innerHTML =
    `<div class="memory-header">` +
      `<div class="memory-key">${escHtml(m.key)}</div>` +
      `<div class="card-actions">` +
        `<button class="card-btn card-btn-edit" title="Edit memory" aria-label="Edit ${escHtml(m.key)}">${ICON_EDIT} Edit</button>` +
        `<button class="card-btn card-btn-delete" title="Delete memory" aria-label="Delete ${escHtml(m.key)}">${ICON_DELETE} Delete</button>` +
        `<div class="confidence-bar">` +
          `<div class="confidence-track"><div class="confidence-fill ${confCls}" style="width:${confPct}%"></div></div>` +
          `${confPct}%` +
        `</div>` +
      `</div>` +
    `</div>` +
    `<div class="memory-value">${escHtml(m.value)}</div>` +
    `<div class="memory-footer">` +
      `<div class="tags-wrap"><span class="repo-chip">${escHtml(m.repo)}</span>${tagsHtml}</div>` +
      `<span class="memory-date">${dateStr}</span>` +
    `</div>`;

  // Card body click → detail modal (but not when clicking action buttons)
  card.addEventListener('click', e => {
    if (!e.target.closest('.card-btn')) onClick(idx);
  });
  card.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick(idx); } });

  // Edit / Delete buttons
  card.querySelector('.card-btn-edit').addEventListener('click', e => {
    e.stopPropagation();
    if (onEdit) onEdit(m);
  });
  card.querySelector('.card-btn-delete').addEventListener('click', e => {
    e.stopPropagation();
    if (onDelete) onDelete(m);
  });

  return card;
}

// ── Loading / error states ────────────────────────────────────────────────────

export function renderLoading(message = 'Loading…') {
  document.getElementById('memories-grid').innerHTML =
    `<div class="state-box"><div class="spinner"></div><p>${escHtml(message)}</p></div>`;
}

export function renderError(message) {
  document.getElementById('memories-grid').innerHTML =
    '<div class="state-box">' +
    '<svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M12 8v4m0 4h.01"/></svg>' +
    `<p><strong>Cannot connect to ChromaDB</strong></p>` +
    `<p style="font-size:12px;font-family:'Fira Code',monospace;color:var(--red)">${escHtml(message)}</p>` +
    `<p style="font-size:12px;">Make sure ChromaDB is running on <code style="font-family:'Fira Code',monospace">localhost:8000</code></p>` +
    '</div>';
}

// ── Modal ─────────────────────────────────────────────────────────────────────

export function openModal(m) {
  const conf    = m.confidence;
  const confPct = Math.round(conf * 100);
  const confCls = confidenceClass(conf);
  const tagsHtml = m.tags.length
    ? m.tags.map(t => `<span class="tag">${escHtml(t)}</span>`).join(' ')
    : `<span style="color:var(--muted);font-size:13px">none</span>`;

  document.getElementById('modal-key-title').textContent = m.key;
  document.getElementById('modal-body').innerHTML =
    `<div class="modal-field">` +
      `<div class="modal-field-label">Value</div>` +
      `<div class="modal-field-value">${escHtml(m.value)}</div>` +
    `</div>` +
    `<div class="modal-field">` +
      `<div class="modal-field-label">Tags</div>` +
      `<div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:4px">${tagsHtml}</div>` +
    `</div>` +
    `<div class="modal-field">` +
      `<div class="modal-field-label">Confidence</div>` +
      `<div style="display:flex;align-items:center;gap:10px;margin-top:4px">` +
        `<div class="confidence-track" style="width:120px"><div class="confidence-fill ${confCls}" style="width:${confPct}%"></div></div>` +
        `<span style="font-family:'Fira Code',monospace;font-size:13px;color:var(--text)">${conf}</span>` +
      `</div>` +
    `</div>` +
    `<div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">` +
      `<div class="modal-field"><div class="modal-field-label">Repo</div><div class="modal-field-value mono">${escHtml(m.repo)}</div></div>` +
      `<div class="modal-field"><div class="modal-field-label">Collection</div><div class="modal-field-value mono">${escHtml(m.collectionName)}</div></div>` +
      `<div class="modal-field"><div class="modal-field-label">Created</div><div class="modal-field-value mono">${formatDate(m.createdAt)}</div></div>` +
      `<div class="modal-field"><div class="modal-field-label">Updated</div><div class="modal-field-value mono">${formatDate(m.updatedAt)}</div></div>` +
    `</div>` +
    `<div class="modal-field">` +
      `<div class="modal-field-label">ID</div>` +
      `<div class="modal-field-value mono" style="font-size:11px;word-break:break-all">${escHtml(m.id)}</div>` +
    `</div>`;

  document.getElementById('modal').classList.add('open');
  document.body.style.overflow = 'hidden';
}

export function closeModal() {
  document.getElementById('modal').classList.remove('open');
  document.body.style.overflow = '';
}

// ── Form modal (Create / Edit) ────────────────────────────────────────────────

/**
 * Opens the form modal pre-filled for editing, or blank for creating.
 * @param {object|null} memory  — existing memory to edit, or null to create
 * @param {string[]} repos      — list of known repo names for the dropdown
 * @param {function} onSubmit   — called with { key, value, tags, confidence, repo }
 */
export function openFormModal(memory, repos, onSubmit) {
  const isEdit = !!memory;
  const title  = isEdit ? `Edit — ${memory.key}` : 'Add Memory';

  document.getElementById('form-modal-title').textContent = title;

  const repoOptions = repos.map(r =>
    `<option value="${escHtml(r)}"${memory?.repo === r ? ' selected' : ''}>${escHtml(r)}</option>`
  ).join('');

  document.getElementById('form-modal-body').innerHTML =
    `<div class="form-field">` +
      `<label class="form-label" for="fm-key">Key <span class="form-required">*</span></label>` +
      `<input id="fm-key" class="form-input" type="text" placeholder="e.g. auth_pattern" value="${escHtml(memory?.key ?? '')}" ${isEdit ? 'readonly' : ''} required />` +
      (isEdit ? `<div class="form-hint">Key cannot be changed (it is the unique identifier).</div>` : '') +
    `</div>` +
    `<div class="form-field">` +
      `<label class="form-label" for="fm-value">Value <span class="form-required">*</span></label>` +
      `<textarea id="fm-value" class="form-input form-textarea" placeholder="Describe the memory in detail…" required>${escHtml(memory?.value ?? '')}</textarea>` +
    `</div>` +
    `<div class="form-field">` +
      `<label class="form-label" for="fm-tags">Tags</label>` +
      `<input id="fm-tags" class="form-input" type="text" placeholder="comma-separated, e.g. auth,jwt,middleware" value="${escHtml((memory?.tags ?? []).join(', '))}" />` +
    `</div>` +
    `<div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">` +
      `<div class="form-field">` +
        `<label class="form-label" for="fm-confidence">Confidence (0–1)</label>` +
        `<input id="fm-confidence" class="form-input" type="number" min="0" max="1" step="0.05" value="${memory?.confidence ?? 1}" />` +
      `</div>` +
      `<div class="form-field">` +
        `<label class="form-label" for="fm-repo">Repo</label>` +
        `<select id="fm-repo" class="form-input form-select">${repoOptions}</select>` +
      `</div>` +
    `</div>` +
    `<div class="form-actions">` +
      `<button type="button" class="btn" id="fm-cancel">Cancel</button>` +
      `<button type="button" class="btn btn-primary" id="fm-submit">${isEdit ? 'Save Changes' : 'Add Memory'}</button>` +
    `</div>`;

  document.getElementById('fm-cancel').addEventListener('click', closeFormModal);
  document.getElementById('fm-submit').addEventListener('click', () => {
    const key        = document.getElementById('fm-key').value.trim();
    const value      = document.getElementById('fm-value').value.trim();
    const tagsRaw    = document.getElementById('fm-tags').value;
    const confidence = parseFloat(document.getElementById('fm-confidence').value) || 1.0;
    const repo       = document.getElementById('fm-repo').value;

    if (!key || !value) {
      document.getElementById('fm-key').reportValidity?.();
      document.getElementById('fm-value').reportValidity?.();
      return;
    }

    const tags = tagsRaw.split(',').map(t => t.trim()).filter(Boolean);
    onSubmit({ key, value, tags, confidence, repo });
  });

  document.getElementById('form-modal').classList.add('open');
  document.body.style.overflow = 'hidden';
  setTimeout(() => document.getElementById('fm-key').focus(), 50);
}

export function closeFormModal() {
  document.getElementById('form-modal').classList.remove('open');
  document.body.style.overflow = '';
}

// ── Confirm dialog ────────────────────────────────────────────────────────────

export function openConfirmDialog(message, onConfirm) {
  document.getElementById('confirm-message').textContent = message;

  const confirmBtn = document.getElementById('confirm-ok');
  const cancelBtn  = document.getElementById('confirm-cancel');

  // Clone to remove old listeners
  const newConfirm = confirmBtn.cloneNode(true);
  const newCancel  = cancelBtn.cloneNode(true);
  confirmBtn.replaceWith(newConfirm);
  cancelBtn.replaceWith(newCancel);

  newConfirm.addEventListener('click', () => { closeConfirmDialog(); onConfirm(); });
  newCancel.addEventListener('click', closeConfirmDialog);

  document.getElementById('confirm-dialog').classList.add('open');
  document.body.style.overflow = 'hidden';
}

export function closeConfirmDialog() {
  document.getElementById('confirm-dialog').classList.remove('open');
  document.body.style.overflow = '';
}

// ── Toast notification ────────────────────────────────────────────────────────

export function showToast(message, type = 'success') {
  const toast = document.getElementById('toast');
  toast.textContent = message;
  toast.className = `toast toast-${type} show`;
  clearTimeout(toast._timer);
  toast._timer = setTimeout(() => { toast.className = 'toast'; }, 3000);
}
