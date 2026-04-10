/**
 * app.js — Orchestrator / entry point (Dependency Inversion Principle)
 *
 * Wires together api, store, and render.
 * No direct DOM manipulation — delegates to render.js.
 * No business logic — delegates to store.js.
 * No network calls — delegates to api.js.
 */

import { fetchCollections, fetchCollectionRecords, createMemory, updateMemory, deleteMemory } from './api.js';
import {
  setMemories, getMemories, setActiveCollection, getActiveCollection,
  getAllTags, getFiltered, normaliseRecords,
} from './store.js';
import {
  renderStatus, renderStats, renderSidebar, renderTagFilter,
  renderMemories, renderLoading, renderError, openModal, closeModal,
  openFormModal, closeFormModal, openConfirmDialog, closeConfirmDialog, showToast,
} from './render.js';

// ── State helpers ─────────────────────────────────────────────────────────────

function getFilters() {
  return {
    query:        document.getElementById('search-input').value,
    tag:          document.getElementById('tag-filter').value,
    sort:         document.getElementById('sort-select').value,
    collectionId: getActiveCollection(),
  };
}

// ── Module-level data (needed to re-render sidebar on selection) ──────────────

let _collections = [];
let _countMap    = {};
let _filtered    = [];

function refreshView() {
  const filters  = getFilters();
  _filtered      = getFiltered(filters);

  document.getElementById('stat-showing').textContent = _filtered.length;
  document.getElementById('result-count').textContent =
    `${_filtered.length} result${_filtered.length !== 1 ? 's' : ''}`;

  renderTagFilter(getAllTags(), filters.tag);
  renderMemories(
    _filtered,
    idx  => openModal(_filtered[idx]),
    mem  => handleEdit(mem),
    mem  => handleDelete(mem),
  );
}

// ── CRUD handlers ─────────────────────────────────────────────────────────────

function getKnownRepos() {
  return [...new Set(getMemories().map(m => m.repo))].sort();
}

function handleAdd() {
  openFormModal(null, getKnownRepos(), async ({ key, value, tags, confidence, repo }) => {
    try {
      await createMemory({ repo, key, value, tags, confidence });
      closeFormModal();
      showToast(`Memory "${key}" added`);
      await loadAll();
    } catch (err) {
      showToast(`Error: ${err.message}`, 'error');
    }
  });
}

function handleEdit(mem) {
  openFormModal(mem, getKnownRepos(), async ({ key, value, tags, confidence, repo }) => {
    try {
      await updateMemory(key, { repo, value, tags, confidence });
      closeFormModal();
      showToast(`Memory "${key}" updated`);
      await loadAll();
    } catch (err) {
      showToast(`Error: ${err.message}`, 'error');
    }
  });
}

function handleDelete(mem) {
  openConfirmDialog(
    `Delete memory "${mem.key}" from repo "${mem.repo}"? This cannot be undone.`,
    async () => {
      try {
        await deleteMemory(mem.key, mem.repo);
        showToast(`Memory "${mem.key}" deleted`);
        await loadAll();
      } catch (err) {
        showToast(`Error: ${err.message}`, 'error');
      }
    }
  );
}

// ── Collection selection ──────────────────────────────────────────────────────

function onSelectCollection(id) {
  setActiveCollection(id);
  const label = id
    ? (getMemories().find(m => m.collectionId === id)?.repo ?? id)
    : 'All';
  document.getElementById('active-collection-label').textContent = label;
  // Re-render sidebar so active highlight updates
  renderSidebar(_collections, _countMap, id, onSelectCollection);
  refreshView();
}

// ── Load all data ─────────────────────────────────────────────────────────────

export async function loadAll() {
  renderStatus('connecting');
  renderLoading('Loading…');

  try {
    const collections = await fetchCollections();
    renderStatus('online');

    const results = await Promise.all(
      collections.map(col =>
        fetchCollectionRecords(col.id)
          .then(data => ({ col, data }))
          .catch(() => ({ col, data: { ids: [], documents: [], metadatas: [] } }))
      )
    );

    // Flatten into store
    const all = results.flatMap(({ col, data }) => normaliseRecords(col, data));
    setMemories(all);

    // Persist for sidebar re-renders on selection
    _collections = collections;
    results.forEach(({ col, data }) => { _countMap[col.id] = (data.ids || []).length; });

    renderStats({ collections: collections.length, total: all.length, showing: null });
    renderSidebar(_collections, _countMap, getActiveCollection(), onSelectCollection);

    refreshView();

  } catch (err) {
    renderStatus('error');
    renderError(err.message);
  }
}

// ── Event bindings ────────────────────────────────────────────────────────────

function bindEvents() {
  const searchEl = document.getElementById('search-input');
  searchEl.addEventListener('input',  refreshView);
  searchEl.addEventListener('search', refreshView); // fires when × clear button is clicked
  document.getElementById('tag-filter').addEventListener('change',   refreshView);
  document.getElementById('sort-select').addEventListener('change',  refreshView);
  document.getElementById('refresh-btn').addEventListener('click',   loadAll);
  document.getElementById('add-memory-btn').addEventListener('click', handleAdd);

  // Detail modal close
  document.getElementById('modal-close-btn').addEventListener('click', closeModal);
  document.getElementById('modal').addEventListener('click', e => {
    if (e.target === document.getElementById('modal')) closeModal();
  });

  // Form modal close on overlay click
  document.getElementById('form-modal').addEventListener('click', e => {
    if (e.target === document.getElementById('form-modal')) closeFormModal();
  });

  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      closeModal();
      closeFormModal();
      closeConfirmDialog();
    }
  });
}

// ── Boot ──────────────────────────────────────────────────────────────────────

bindEvents();
loadAll();
