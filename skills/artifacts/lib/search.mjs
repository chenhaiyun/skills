// Keyword search over the merged per-machine indexes. Pure: no I/O, shared by the CLI and the Web Function.

// Fields a query term may hit, grouped by rank tier: 0 = title or name, 1 = description or tags, 2 = the rest.
const TIERS = [
  ['title', 'name'],
  ['description', 'tags'],
  ['note', 'prompt', 'excerpt', 'path', 'project'],
];

export const FACETS = ['machine', 'project', 'type'];

/** All entries of the given index documents ({machine, updated, items: {absPath: Entry}}), as one list. */
export function mergeIndexes(indexDocs) {
  const entries = [];
  for (const doc of indexDocs) {
    for (const entry of Object.values(doc.items ?? {})) entries.push({ ...entry, machine: entry.machine ?? doc.machine });
  }
  return entries;
}

/** The lower-cased terms of a query: split on whitespace, empty terms dropped. */
export function tokenize(q) {
  return String(q ?? '').toLowerCase().split(/\s+/).filter(Boolean);
}

function fieldText(entry, field) {
  const v = entry[field];
  if (v == null) return '';
  return (Array.isArray(v) ? v.join(' ') : String(v)).toLowerCase();
}

/**
 * The rank tier of an entry for these terms (0 best), or -1 when some term hits no field.
 * An entry's tier is the best tier any term hits.
 */
export function rank(entry, terms) {
  if (!terms.length) return 0;
  const texts = TIERS.map((fields) => fields.map((f) => fieldText(entry, f)));
  let best = TIERS.length;
  for (const term of terms) {
    const tier = texts.findIndex((group) => group.some((t) => t.includes(term)));
    if (tier < 0) return -1;
    best = Math.min(best, tier);
  }
  return best;
}

export const EXCERPT_CHARS = 400;

const time = (s) => (s ? Date.parse(s) || 0 : 0);

/**
 * Search entries. Every term of `q` must hit some field (case-insensitive substring).
 * Sorted by rank tier, then newer mtime first. Items carry only the first EXCERPT_CHARS of `excerpt`.
 * Each facet counts the q-matched entries that pass the other two filters (null values are not counted).
 */
export function search(entries, { q = '', machine = '', project = '', type = '', offset = 0, limit = 50 } = {}) {
  const terms = tokenize(q);
  const filters = { machine, project, type };
  const hits = [];
  for (const entry of entries) {
    const tier = rank(entry, terms);
    if (tier >= 0) hits.push({ entry, tier });
  }

  const passes = (entry, skip) => FACETS.every((f) => f === skip || !filters[f] || entry[f] === filters[f]);
  const facets = {};
  for (const f of FACETS) {
    const counts = {};
    for (const { entry } of hits) {
      if (entry[f] != null && entry[f] !== '' && passes(entry, f)) counts[entry[f]] = (counts[entry[f]] ?? 0) + 1;
    }
    facets[f] = counts;
  }

  const matched = hits.filter(({ entry }) => passes(entry, null));
  matched.sort((a, b) => a.tier - b.tier || time(b.entry.mtime) - time(a.entry.mtime));
  const start = Math.max(0, offset | 0);
  // The excerpt only feeds the page-like cover of a card, so the start of it is enough.
  const items = matched.slice(start, start + Math.max(0, limit | 0)).map(({ entry }) =>
    entry.excerpt ? { ...entry, excerpt: Array.from(entry.excerpt).slice(0, EXCERPT_CHARS).join('') } : entry);
  return { total: matched.length, items, facets };
}
