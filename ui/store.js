/**
 * store.js — Application state (Single Responsibility)
 *
 * Owns all mutable state. No DOM access, no network calls.
 * Consumers read state via getters and mutate via setters.
 */

let _memories        = [];
let _activeCollection = null;

export function setMemories(list) { _memories = list; }
export function getMemories()     { return _memories; }

export function setActiveCollection(id) { _activeCollection = id; }
export function getActiveCollection()   { return _activeCollection; }

export function getAllTags() {
  const set = new Set();
  _memories.forEach(m => m.tags.forEach(t => set.add(t)));
  return [...set].sort();
}

/**
 * Returns memories filtered and sorted according to the given criteria.
 * Pure function — no side effects.
 */
export function getFiltered({ query = '', tag = '', sort = 'date-desc', collectionId = null } = {}) {
  let result = _memories.filter(m => {
    if (collectionId && m.collectionId !== collectionId) return false;
    if (tag && !m.tags.includes(tag)) return false;
    if (query) {
      const hay = `${m.key} ${m.value} ${m.tags.join(' ')}`.toLowerCase();
      if (!hay.includes(query.toLowerCase())) return false;
    }
    return true;
  });

  result.sort((a, b) => {
    switch (sort) {
      case 'date-asc':        return (a.createdAt || '').localeCompare(b.createdAt || '');
      case 'date-desc':       return (b.createdAt || '').localeCompare(a.createdAt || '');
      case 'confidence-desc': return b.confidence - a.confidence;
      case 'key-asc':         return a.key.localeCompare(b.key);
      default:                return 0;
    }
  });

  return result;
}

/**
 * Normalises raw ChromaDB response into a flat MemoryEntry array.
 */
export function normaliseRecords(col, data) {
  const { ids = [], documents = [], metadatas = [] } = data;
  return ids.map((id, i) => {
    const meta = metadatas[i] || {};
    const rawTags = meta.tags || '';
    return {
      id,
      collectionId:   col.id,
      collectionName: col.name,
      repo:           meta.repo || col.name.replace('agent_memory_', ''),
      key:            meta.key || id,
      value:          documents[i] || '',
      tags:           rawTags ? rawTags.split(',').map(t => t.trim()).filter(Boolean) : [],
      confidence:     typeof meta.confidence === 'number' ? meta.confidence : 1.0,
      createdAt:      meta.createdAt || null,
      updatedAt:      meta.updatedAt || null,
    };
  });
}
