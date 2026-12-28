// Project mode (the game project on its own): the art catalog grouped by kind or folder, the unused view and the asset
// card. The polled state has light rows (used_by_count, uses_count); the card asks /api/v1/asset for the lists.
import { api } from './api.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { $, $$, esc, fmtCount, fmtSize, prefs, emptyState, callout, toast } from './ui.js';
import { S, KIND, actions, enginePathAbs, enginePrefix, underPrefix, engineLabel } from './state.js';
import { groupHead } from './library.js';
import { assetHistorySection } from './views.js';
import { thumbHTML } from './thumbs.js';
import { markBadges, markOf, markSection, pickBox, allTags } from './marks.js';

export const KIND_ORDER = ['model', 'prefab', 'material', 'texture', 'scene', 'mesh', 'animator', 'clip', 'shader', 'audio', 'font', 'atlas'];
export const USAGE_CLS = { used: 'ok', unreferenced: 'warn', by_name: 'info', unknown: 'dim' };
const USAGE_ORDER = ['used', 'unreferenced', 'by_name', 'unknown'];

export const catalogAssets = () => S.data?.catalog?.assets || [];
const relOf = underPrefix;
/** Absolute path of a project path: Assets/... under the Assets folder, anything else (ProjectSettings/...) beside it. */
const projectPathAbs = path => (path.startsWith(enginePrefix()) ? enginePathAbs(relOf(path))
  : S.assetsRoot ? S.assetsRoot.replace(/\/Assets$/, '') + '/' + path : path);
const inFolder = (a, folder) => a.folder === folder || a.folder.startsWith(folder + '/');

/** Counts the catalog views and the sidebar show. */
export function pcounts() {
  const all = catalogAssets(), by = u => all.filter(a => a.usage === u).length;
  const open = S.tasks.filter(x => x.status !== 'done');
  return { total: all.length, kinds: S.data?.catalog?.counts?.kinds || {}, used: by('used'), unreferenced: by('unreferenced'),
    byName: by('by_name'), unknown: by('unknown'), changes: S.sinceSeen.length, tasks: open.length,
    high: open.filter(x => x.priority === 'high').length, placeholders: S.data?.placeholders?.length || 0 };
}

export function filteredAssets() {
  const f = S.catFilters, match = queryTest(S.search);
  return catalogAssets().filter(a => (!f.kind || a.kind === f.kind) && (!f.usage || a.usage === f.usage) && (!f.mark || markOf(a.id)[f.mark]) && (!f.tag || (markOf(a.id).tags || []).includes(f.tag))
    && (!f.folder || inFolder(a, f.folder)) && match(a));
}

/* The catalog's search: plain words match the name or path; key:value narrows (kind:texture, usage:unused, tag:hero,
   folder:Props, is:fav | revision | unused | tagged, px:>2048, tris:>10k, size:>2mb); a leading - turns any part
   around; an unknown key is a plain word. */
const USAGE_WORD = { unused: 'unreferenced', unreferenced: 'unreferenced', used: 'used', byname: 'by_name', by_name: 'by_name', name: 'by_name', unknown: 'unknown' };
const SCALE = { k: 1000, kb: 1024, m: 1e6, mb: 1048576, gb: 1073741824 };
function numberTest(v) {
  const m = /^(>=|<=|>|<|=)?(\d+(?:\.\d+)?)(k|kb|m|mb|gb)?$/.exec(v);
  if (!m) return null;
  const n = +m[2] * (SCALE[m[3]] || 1), op = m[1] || '=';
  return x => x != null && (op === '>' ? x > n : op === '<' ? x < n : op === '>=' ? x >= n : op === '<=' ? x <= n : x === n);
}
// Fold a field once per asset while typing, and let a new scan release old rows.
function fieldTest(read) {
  const cache = new WeakMap();
  return value => {
    const needle = fold(value);
    let last, hit;
    return a => {
      const raw = read(a);
      if (raw === last) return hit;
      last = raw;
      let row = cache.get(a);
      if (!row || row.raw !== raw) {
        row = { raw, text: fold(raw) };
        cache.set(a, row);
      }
      hit = row.text.includes(needle);
      return hit;
    };
  };
}
const TESTS = {
  kind: v => a => a.kind === v || a.kind + 's' === v || (KIND[a.kind]?.label || '').toLowerCase().startsWith(v),
  usage: v => a => a.usage === (USAGE_WORD[v] || v),
  tag: v => a => (markOf(a.id).tags || []).includes(v),
  folder: fieldTest(a => a.folder || ''),
  name: fieldTest(a => a.name || ''),
  is: v => ({ __proto__: null, fav: a => !!markOf(a.id).favorite, favorite: a => !!markOf(a.id).favorite, star: a => !!markOf(a.id).favorite,
    revision: a => !!markOf(a.id).revision, unused: a => a.usage === 'unreferenced', tagged: a => !!(markOf(a.id).tags || []).length,
    build: a => a.in_build === true })[v] || null,
  px: v => { const n = numberTest(v); return n && (a => n(a.image ? Math.max(a.image.width || 0, a.image.height || 0) : null)); },
  tris: v => { const n = numberTest(v); return n && (a => n(a.stats?.tris)); },
  size: v => { const n = numberTest(v); return n && (a => n(a.size)); },
};
// Match the shared catalog vocabulary without a request on every keystroke.
const fold = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\u0131/g, 'i').replace(/\\/g, '/');
// A new scan supplies new row objects, so the old normalized paths can be collected.
const searchRows = new WeakMap();
function searchRow(a) {
  let row = searchRows.get(a);
  if (!row || row.path !== a.path || row.name !== a.name) {
    row = { path: a.path, name: a.name, text: fold(a.path.endsWith(a.name) ? a.path : a.path + '\n' + a.name) };
    searchRows.set(a, row);
  }
  return row;
}
function wordTest(term, quoted) {
  const word = fold(term), aliases = S.data?.catalog?.search_kinds || {};
  const kind = !quoted && Object.hasOwn(aliases, word) && aliases[word];
  const words = S.data?.catalog?.search_words || {};
  if (!quoted && Object.hasOwn(words, word)) {
    const options = new Set([word, ...words[word].split(' ')]);
    return (a, row) => (row.words ||= row.text.split(/[^\p{L}\p{N}]+/u)).some(w => options.has(w));
  }
  const literal = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const boundary = kind ? '[\\p{L}\\p{N}]' : '[0-9]';
  const left = kind || /^\d/.test(word) ? '(?<!' + boundary + ')' : '';
  const right = kind || /\d$/.test(word) ? '(?!' + boundary + ')' : '';
  const re = left || right ? new RegExp(left + literal + right, 'u') : null;
  return (a, { text }) => (kind && a.kind === kind) || (re ? re.test(text) : text.includes(word));
}
export function queryTest(q) {
  const parts = (q || '').toLowerCase().match(/-?(?:\w+:)?"[^"]*"|\S+/g) || [];
  let needsPath = false;
  const tests = parts.map(raw => {
    const not = raw.startsWith('-') && raw.length > 1, p = (not ? raw.slice(1) : raw).replace(/"/g, '');
    const m = /^(\w+):(.+)$/.exec(p), test = m && Object.hasOwn(TESTS, m[1]) ? TESTS[m[1]](m[2].trim()) : null;
    if (!test) needsPath = true;
    const one = test || wordTest(p, raw.includes('"'));
    return not ? (a, text) => !one(a, text) : one;
  });
  if (!tests.length) return () => true;
  if (tests.length === 1 && !needsPath) return tests[0];
  return a => {
    const row = needsPath ? searchRow(a) : null;
    for (const test of tests) if (!test(a, row)) return false;
    return true;
  };
}

/** The filtered list as a CSV file (UTF-8 with a BOM, so spreadsheet apps read the accents); a cell that a
 * spreadsheet would run as a formula starts with an apostrophe. */
const CSV_COLUMNS = ['id', 'name', 'kind', 'folder', 'path', 'usage', 'used_by', 'size_bytes', 'width', 'height', 'tris', 'favorite', 'revision', 'note', 'tags'];
export function csvOf(rows) {
  const cell = v => { let s = v == null ? '' : String(v); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const line = a => { const m = markOf(a.id); return [a.id, a.name, a.kind, a.folder, a.path, a.usage, a.used_by_count ?? '', a.size ?? '', a.image?.width ?? '', a.image?.height ?? '',
    a.stats?.tris ?? '', m.favorite ? 'yes' : '', m.revision ? 'yes' : '', m.revision?.note || '', (m.tags || []).join('; ')].map(cell).join(','); };
  return '\ufeff' + [CSV_COLUMNS.join(','), ...rows.map(line)].join('\r\n') + '\r\n';
}
function downloadCsv() {
  const rows = sorted(filteredAssets()), url = URL.createObjectURL(new Blob([csvOf(rows)], { type: 'text/csv;charset=utf-8' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: `${S.project || 'artbench'}-catalog.csv` });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast(t('cat.csvDone', { n: rows.length }), 'ok');
}

export const kindIcon = (kind, cls = '') => `<span class="kicon ${cls}" style="--c:${KIND[kind]?.color || KIND.other.color}">${icon(KIND[kind]?.icon || 'box')}</span>`;
/** Models show their Blender render, textures the image itself; other kinds keep their icon. */
const PREVIEW_KINDS = new Set(['model', 'texture']);
const hasPreview = a => PREVIEW_KINDS.has(a.kind) && a.path?.startsWith(enginePrefix());
const preview = (a, cls) => thumbHTML(enginePathAbs(relOf(a.path)), `${cls} ${a.kind === 'texture' ? 'tex' : ''}`);
export const rowVisual = a => (hasPreview(a) ? preview(a, 'sq') : kindIcon(a.kind));
/** Model statistics: "1,234 tris" for a row, the full line for the card; "measuring…" while Blender reads it. */
const plural = (key, n) => t(n === 1 ? key + '1' : key, { n: fmtCount(n) });
const imageSize = i => `${i.width} × ${i.height}`;
const rowStats = a => (a.kind === 'texture' ? (a.image ? imageSize(a.image) : '')
  : a.kind !== 'model' || a.stats === undefined ? '' : a.stats ? t('stats.tris', { n: fmtCount(a.stats.tris) }) : t('stats.measuring'));
function cardStats(e) {
  if (e.kind === 'texture') return e.image ? `<div class="mstats"><span>${imageSize(e.image)} · ${esc(e.image.format)}</span></div>` : '';
  if (e.kind !== 'model' || e.stats === undefined) return '';
  if (!e.stats) return `<div class="mstats dim">${t('stats.measuring')}</div>`;
  const s = e.stats, parts = [plural('stats.triangles', s.tris), plural('stats.vertices', s.verts), plural('stats.objects', s.objects),
    plural('stats.materials', s.materials), plural('stats.textures', s.textures)];
  if (s.bones) parts.push(plural('stats.bones', s.bones));
  if (s.animations) parts.push(plural('stats.animations', s.animations));
  return `<div class="mstats">${parts.map(p => `<span>${p}</span>`).join('')}</div>`;
}
export const usageChip = a => `<span class="chip ${USAGE_CLS[a.usage] || 'dim'}">${t('usage.' + a.usage)}</span>`;

export function catRow(a) {
  const open = S.tasks.filter(x => x.asset === a.id && x.status !== 'done').length;
  return `<div class="catrow lrow ${S.selected === a.id ? 'on' : ''}" data-id="${esc(a.id)}">${pickBox(a.id)}${rowVisual(a)}
    <button class="ellip catname" title="${esc(a.path)}"><span class="name">${esc(a.name)}</span> <span class="sub">${esc(a.folder)}</span></button>
    <div class="meta">${markBadges(a.id)}${usageChip(a)}${a.in_build === true ? `<span class="chip accent nodot">${t('ins.inBuild')}</span>` : ''}${open ? `<span class="chip accent nodot">${open === 1 ? t('lib.openTask') : t('lib.openTasks', { n: open })}</span>` : ''}</div>
    <div class="r">${a.used_by_count ? t('cat.usedByN', { n: a.used_by_count }) : ''}</div><div class="r">${rowStats(a)}</div><div class="r">${a.size != null ? fmtSize(a.size) : ''}</div></div>`;
}

function stat(v, label, color, sub, target) {
  const on = target && ((target[0] === 'usage' && S.catFilters.usage === target[1]));
  return `<div class="stat ${on ? 'on' : ''} ${target ? '' : 'static'}" style="--c:${color}" data-cstat="${target ? target.join(':') : ''}"><div class="v">${v}</div><div class="l">${label}</div>${sub ? `<div class="sub">${sub}</div>` : ''}</div>`;
}

function warnings() {
  if (S.data.engine_unreachable) return callout('warn', t('lib.engineUnreachable', { root: esc(S.data.engine_root) }));
  if (S.data.catalog?.force_text === false) return callout('warn', t('cat.forceTextOff'));
  return '';
}

/** The folders hidden from the catalog (their references still count), each with a button to show it again. */
function hiddenLine() {
  const hidden = (S.data.hidden_folders || []).filter(f => f.includes('/'));   // the folders the person hid, not the default third-party names
  if (!hidden.length) return '';
  return `<div class="hiddenline">${icon('eyeoff')}<span class="lbl">${t('cat.hiddenFolders')}</span>${hidden.map(f => `<span class="hf"><span class="mono">${esc(f)}</span><button class="btn ghost sm" data-cshow="${esc(f)}" title="${t('cat.showTitle')}">${t('cat.show')}</button></span>`).join('')}</div>`;
}

async function setHidden(folder, hidden) {
  try {
    await api.post('/api/projects/hide_folder', { project: S.project, folder, hidden });
    if (hidden && S.catFilters.folder && (S.catFilters.folder === folder || S.catFilters.folder.startsWith(folder + '/'))) S.catFilters.folder = null;
    document.activeElement?.blur();          // the refresh redraws only while nothing in the view has focus
    await actions.refresh();
    actions.render();
  } catch (e) { toast(e.message); }
}

/** Rows within a group: by name, or largest, most triangles, most recently changed first (unknown values last). */
const SORTS = ['name', 'size', 'tris', 'changed'];
const sortKey = { size: a => a.size ?? -1, tris: a => a.stats?.tris ?? -1, changed: a => a.mtime ?? -1 };
function sorted(rows) {
  const key = sortKey[S.catSort];
  const byName = (x, y) => x.path.toLowerCase().localeCompare(y.path.toLowerCase());
  return rows.slice().sort(key ? (x, y) => key(y) - key(x) || byName(x, y) : byName);
}

let gallery = prefs.get('catLayout', 'list') === 'grid';
let tileSize = Math.max(140, Math.min(280, Number(prefs.get('catSize', 180)) || 180));

const PAGE = 120;
let pageIndex = 0, pageScope = '';
function pager(total) {
  const scope = JSON.stringify([S.view, S.project, S.search, S.catFilters, S.catGroup, S.catSort]);
  if (scope !== pageScope || pageIndex * PAGE >= total) pageIndex = 0;
  pageScope = scope;
  if (total <= PAGE) return '';
  const start = pageIndex * PAGE;
  const step = (delta, key, disabled) => `<button class="btn sm" data-page="${delta}" ${disabled ? 'disabled' : ''}>${t(key)}</button>`;
  return `<div class="catpager row">${step(-1, 'cat.prev', !start)}
    <span class="mono" aria-live="polite">${start + 1}–${Math.min(start + PAGE, total)} / ${total}</span>
    ${step(1, 'cat.next', start + PAGE >= total)}</div>`;
}

export function viewCatalog() {
  const c = pcounts(), kinds = Object.keys(c.kinds).length;
  const stats = warnings() + `<div class="stats">
    ${stat(c.total, t('cat.stat.assets'), 'var(--accent)', t('cat.stat.assetsSub', { n: kinds }), null)}
    ${stat(c.used, t('cat.stat.used'), 'var(--ok)', '', ['usage', 'used'])}
    ${stat(c.unreferenced, t('cat.stat.unreferenced'), 'var(--warn)', t('cat.stat.unreferencedSub'), ['usage', 'unreferenced'])}
    ${stat(c.byName, t('cat.stat.byName'), 'var(--info)', t('cat.stat.byNameSub'), ['usage', 'by_name'])}
    ${c.unknown ? stat(c.unknown, t('cat.stat.unknown'), 'var(--dim)', '', ['usage', 'unknown']) : ''}
    ${stat(c.changes, t('cat.stat.changes'), 'var(--violet)', t('cat.stat.changesSub'), ['view', 'changes'])}
    ${stat(c.tasks, t('cat.stat.tasks'), 'var(--accent2)', c.high ? t('cat.stat.tasksSub', { n: c.high }) : '', ['view', 'tasks'])}
  </div>`;
  return stats + hiddenLine() + toolbar() + `<div id="catResults">${catalogResults(filteredAssets())}</div>`;
}

export function catalogResults(list) {
  const controls = pager(list.length);
  if (!list.length) return emptyState('search', t('cat.empty'), t('cat.emptySub'));
  const layout = gallery ? `class="list catgrid" style="--tile:${tileSize}px"` : 'class="list"';
  const byFolder = S.catGroup === 'folder', groups = Object.create(null);
  for (const a of list) (groups[byFolder ? a.folder : a.kind] ||= []).push(a);
  const rank = k => KIND_ORDER.indexOf(k) + 99 * (KIND_ORDER.indexOf(k) < 0);
  const order = Object.keys(groups).sort(byFolder ? (x, y) => x.localeCompare(y) : (x, y) => rank(x) - rank(y));
  let offset = 0;
  return controls + order.map(k => {
    const from = pageIndex * PAGE - offset;
    offset += groups[k].length;
    if (from >= groups[k].length || from + PAGE <= 0) return '';
    const key = (byFolder ? 'catf|' : 'cat|') + k, rows = groups[k], closed = S.closedGroups[key] ?? false;
    const used = rows.filter(a => a.usage === 'used').length, un = rows.filter(a => a.usage === 'unreferenced').length;
    const title = byFolder ? k : t('kinds.' + k), mark = byFolder ? `<span class="kicon sm" style="--c:var(--dim)">${icon('folder')}</span>` : kindIcon(k, 'sm');
    const hide = byFolder ? `<button class="btn ghost sm hidebtn" data-chide="${esc(k)}" title="${t('cat.hideTitle')}">${icon('eyeoff')}${t('cat.hide')}</button>` : '';
    const extra = `${mark}${hide}<span class="dots">${used ? `<span class="dot ok" title="${t('lib.used', { n: used })}"></span>` : ''}${un ? `<span class="dot warn" title="${t('cat.unreferencedN', { n: un })}"></span>` : ''}</span>`;
    return `<div class="group ${closed ? 'closed' : ''}" data-group="${esc(key)}">${groupHead(esc(title), '', rows.length, extra)}<div ${layout}>${sorted(rows).slice(Math.max(0, from), from + PAGE).map(catRow).join('')}</div></div>`;
  }).join('') + controls;
}

/** Group by kind or folder, and narrow to one folder (with everything under it). */
function toolbar() {
  // Count descendants by walking each distinct path once instead of rescanning all assets for every folder.
  const direct = new Map(), counts = new Map();
  for (const a of catalogAssets()) direct.set(a.folder, (direct.get(a.folder) || 0) + 1);
  for (const [folder, count] of direct) {
    for (let path = folder; ; path = path.slice(0, path.lastIndexOf('/'))) {
      counts.set(path, (counts.get(path) || 0) + count);
      if (!path.includes('/')) break;
    }
  }
  const folders = [...direct.keys()].sort((x, y) => x.localeCompare(y)), f = S.catFilters.folder;
  const mode = (name, label, on) => `<button class="${on ? 'on' : ''}" data-clayout="${name}" aria-pressed="${on}" title="${esc(label)}" aria-label="${esc(label)}">${icon(name)}</button>`;
  return `<div class="cattools"><div class="seg">
      <button class="${S.catGroup !== 'folder' ? 'on' : ''}" data-cgroup="kind">${icon('layers')}${t('cat.byKind')}</button>
      <button class="${S.catGroup === 'folder' ? 'on' : ''}" data-cgroup="folder">${icon('folder')}${t('cat.byFolder')}</button></div>
    <select id="catFolder" title="${t('cat.allFolders')}"><option value="">${t('cat.allFolders')}</option>${folders.map(x => `<option value="${esc(x)}" ${x === f ? 'selected' : ''}>${esc(x)} (${counts.get(x)})</option>`).join('')}</select>
    <select id="catSort" title="${t('cat.sortTitle')}">${SORTS.map(k => `<option value="${k}" ${S.catSort === k ? 'selected' : ''}>${t('cat.sort.' + k)}</option>`).join('')}</select>
    <div class="grow"></div>
    ${gallery ? `<input id="catSize" type="range" min="140" max="280" step="20" value="${tileSize}" title="${t('cat.tileSize')}" aria-label="${t('cat.tileSize')}">` : ''}
    <div class="seg catlayout">${mode('list', t('app.list'), !gallery)}${mode('grid', t('app.gallery'), gallery)}</div>
    <button class="btn sm" id="catCsv" title="${t('cat.csvTitle')}">${icon('list')}${t('cat.csv')}</button></div>`;
}

export function viewUnused() {
  const head = callout('info', t('cat.unusedHead'));
  const match = queryTest(S.search);
  const un = [], byName = [];
  for (const a of catalogAssets()) {
    if (a.usage === 'unreferenced' && match(a)) un.push(a);
    else if (a.usage === 'by_name' && match(a)) byName.push(a);
  }
  const controls = pager(un.length + byName.length), start = pageIndex * PAGE;
  if (!un.length && !byName.length) return warnings() + head + emptyState('check', t('cat.unusedEmpty'));
  const section = (title, rows, cls, offset) => {
    const visible = rows.slice(Math.max(0, start - offset), Math.max(0, start + PAGE - offset));
    return visible.length ? `<div class="group"><div class="ghead"><h3>${title}</h3><span class="cnt">${rows.length}</span><span class="chip ${cls} nodot">${t(cls === 'warn' ? 'usage.unreferenced' : 'usage.by_name')}</span><div class="line"></div></div><div class="list">${visible.map(catRow).join('')}</div></div>` : '';
  };
  return warnings() + head + controls + section(t('cat.unreferencedTitle'), un, 'warn', 0)
    + section(t('cat.byNameTitle'), byName, 'info', un.length) + controls;
}

/** Sidebar list of kinds with counts; a click filters the catalog. */
export function kindNav() {
  const c = pcounts(), f = S.catFilters;
  const kinds = Object.keys(c.kinds).sort((x, y) => KIND_ORDER.indexOf(x) - KIND_ORDER.indexOf(y));
  return `<div class="side-section"><div class="label">${t('cat.kinds')}</div></div><div class="tree kindnav">
    <div class="node ${!f.kind ? 'on' : ''}" data-kind="">${icon('layers')}<span class="lbl">${t('cat.allKinds')}</span><span class="cnt">${c.total}</span></div>
    ${kinds.map(k => `<div class="node ${f.kind === k ? 'on' : ''}" data-kind="${esc(k)}">${kindIcon(k, 'xs')}<span class="lbl">${t('kinds.' + k)}</span><span class="cnt">${c.kinds[k]}</span></div>`).join('')}</div>
    <div class="side-section"><div class="label">${t('side.filters')}</div></div>
    <div class="pills">${USAGE_ORDER.map(u => [u, catalogAssets().filter(a => a.usage === u).length]).filter(([u, n]) => n || f.usage === u)
      .map(([u, n]) => `<span class="pill ${f.usage === u ? 'on' : ''}" data-cusage="${u}">${t('usage.' + u)}<span class="n">${n}</span></span>`).join('')}</div>
    <div class="pills">${['favorite', 'revision'].map(m => [m, catalogAssets().filter(a => markOf(a.id)[m]).length]).filter(([m, n]) => n || f.mark === m)
      .map(([m, n]) => `<span class="pill ${f.mark === m ? 'on' : ''}" data-cmark="${m}">${t('marks.filter.' + m)}<span class="n">${n}</span></span>`).join('')}</div>
    ${allTags().length ? `<div class="side-section"><div class="label">${t('marks.tags')}</div></div><div class="pills">${allTags().map(([x, n]) => `<span class="pill ${f.tag === x ? 'on' : ''}" data-ctag="${esc(x)}">${esc(x)}<span class="n">${n}</span></span>`).join('')}</div>` : ''}`;
}

export function bindKindNav(el) {
  $$('.kindnav .node', el).forEach(n => n.onclick = () => { S.catFilters.kind = n.dataset.kind || null; if (S.view !== 'catalog') actions.setView('catalog'); else actions.render(); });
  $$('[data-cusage]', el).forEach(p => p.onclick = () => { const u = p.dataset.cusage; S.catFilters.usage = S.catFilters.usage === u ? null : u; actions.render(); });
  $$('[data-cmark]', el).forEach(p => p.onclick = () => { const m = p.dataset.cmark; S.catFilters.mark = S.catFilters.mark === m ? null : m; if (S.view !== 'catalog') actions.setView('catalog'); else actions.render(); });
  $$('[data-ctag]', el).forEach(p => p.onclick = () => { const x = p.dataset.ctag; S.catFilters.tag = S.catFilters.tag === x ? null : x; if (S.view !== 'catalog') actions.setView('catalog'); else actions.render(); });
}

export function bindCatalog(el) {
  $$('[data-page]', el).forEach(b => b.onclick = () => {
    pageIndex += Number(b.dataset.page);
    // Searching binds handlers to #catResults, which renderView replaces.
    const view = $('#view');
    actions.renderView();
    view.scrollTop = 0;
    $('.catname', view)?.focus({ preventScroll: true });
  });
  $$('[data-cstat]', el).forEach(n => n.onclick = () => {
    const [k, v] = n.dataset.cstat.split(':'); if (!k) return;
    if (k === 'view') { actions.setView(v); return; }
    S.catFilters.usage = S.catFilters.usage === v ? null : v; actions.render();
  });
  $$('[data-clayout]', el).forEach(b => b.onclick = () => {
    const mode = b.dataset.clayout;
    if (gallery === (mode === 'grid')) return;
    gallery = mode === 'grid';
    prefs.set('catLayout', mode);
    actions.renderView();
    $(`[data-clayout="${mode}"]`, el).focus({ preventScroll: true });
  });
  const size = $('#catSize', el);
  if (size) {
    size.oninput = () => {
      tileSize = size.valueAsNumber;
      $$('.catgrid', el).forEach(grid => grid.style.setProperty('--tile', tileSize + 'px'));
    };
    size.onchange = () => prefs.set('catSize', tileSize);
  }
  const sortSel = $('#catSort', el);
  if (sortSel) sortSel.onchange = () => { S.catSort = sortSel.value; prefs.set('catSort', S.catSort); sortSel.blur(); actions.render(); };
  $$('[data-chide]', el).forEach(b => b.onclick = ev => { ev.stopPropagation(); setHidden(b.dataset.chide, true); });
  $$('[data-cshow]', el).forEach(b => b.onclick = ev => { ev.stopPropagation(); setHidden(b.dataset.cshow, false); });
  $$('[data-cgroup]', el).forEach(b => b.onclick = () => { S.catGroup = b.dataset.cgroup; prefs.set('catGroup', S.catGroup); actions.render(); });
  const folder = $('#catFolder', el); if (folder) folder.onchange = () => { S.catFilters.folder = folder.value || null; actions.render(); };
  const csv = $('#catCsv', el); if (csv) csv.onclick = downloadCsv;
}

// Cache one explicit walk, scoped to this project, selection and scan.
let walk = null;
const walkKey = id => JSON.stringify([S.project, id, S.hashes.data]);
function tracePanel(e) {
  const current = walk?.key === walkKey(e.id) ? walk : null;
  const buttons = ['impact', 'dependencies'].map(dir =>
    `<button data-trace="${dir}" aria-pressed="${dir === current?.dir}" class="${dir === current?.dir ? 'on' : ''}">${t('trace.' + dir)}</button>`).join('');
  const value = current?.result;
  const body = !current ? '' : current.failed ? t('cat.detailFailed') : !value ? t('cat.loading') : traceRows(value);
  return `<section class="sec trace"><span class="label">${t('trace.title')}</span>
    <div class="seg">${buttons}</div><div aria-live="polite" class="trace-list">${body}</div></section>`;
}

function traceRows(value) {
  const assets = new Map(catalogAssets().map(a => [relOf(a.path), a]));
  const build = new Set(value.build_scenes);
  const rows = value.edges.map(edge => {
    const incoming = value.direction === 'impact';
    const path = incoming ? edge.source : edge.target, via = incoming ? edge.target : edge.source;
    const asset = assets.get(path), tag = asset ? 'button' : 'div';
    return `<${tag} class="trace-step" ${asset ? 'data-follow="' + esc(asset.id) + '"' : ''} title="${esc(path)}">
      <span class="trace-hop">${edge.depth}</span><span class="refname ellip"><b>${esc(path.split('/').pop())}</b>
      <small class="mono ellip" title="${esc(via)}">${t(incoming ? 'trace.uses' : 'trace.from')} ${esc(via)}</small></span>
      ${build.has(path) ? '<span class="chip ok nodot">' + t('trace.build') + '</span>' : ''}</${tag}>`;
  }).join('');
  const settings = value.settings.map(x => `<div class="trace-note">${esc(x.path)} · ${esc(x.files.join(', '))}</div>`).join('');
  const warnings = [...new Set(value.warnings.map(w => t('trace.' + w)))];
  return (rows || t('trace.empty')) + settings + warnings.map(w => callout('warn', w)).join('');
}

function refs(rows, total, none, failed = false) {
  if (failed) return `<div class="muted" style="font-size:12px">${t('cat.detailFailed')}</div>`;
  if (rows == null) return `<div class="muted" style="font-size:12px">${t('cat.loading')}</div>`;
  const more = total > rows.length ? `<div class="muted" style="font-size:12px">${t('cat.andMore', { n: total - rows.length })}</div>` : '';
  if (!rows.length) return `<div class="muted" style="font-size:12px">${none}</div>`;
  const known = new Set(catalogAssets().map(a => a.path));
  return rows.map(r => {
    const id = known.has(r.path) ? 'engine:' + relOf(r.path) : null;
    const folder = r.path.split('/').slice(0, -1).join('/');
    return `<div class="refrow pref ${id ? 'link' : ''}" ${id ? `data-sel="${esc(id)}"` : ''} title="${esc(r.path)}">${kindIcon(r.kind, 'sm')}<span class="refname ellip"><b>${esc(r.name)}</b><span class="mono">${esc(folder)}</span></span>
      <button class="btn ghost icon sm" data-reveal="${esc(projectPathAbs(r.path))}" title="${t('ui.reveal')}">${icon('folder')}</button></div>`;
  }).join('') + more;
}

// The full entry of the selected catalog asset (its used_by and uses lists), fetched once per scan of the project.
let detail = { key: null, entry: null };
function detailOf(e) {
  const key = S.project + '|' + e.id + '|' + (S.hashes.data || '');
  if (detail.key === key) return detail.entry;
  detail = { key, entry: null };
  api.get('/api/v1/asset', { project: S.project, id: e.id }).then(r => r.result, () => ({ failed: true }))
    .then(entry => { if (detail.key !== key) return; detail.entry = entry; if (S.selected === e.id) actions.renderInspector(); });
  return null;
}

/** The inspector for a catalog asset: what it is, how sure we are it is used, what uses it, what it uses, tasks. */
export function assetCard(e, { pathRow, taskMini }) {
  const myTasks = S.tasks.filter(x => x.asset === e.id);
  const isCatalog = !!e.kind, full = isCatalog ? detailOf(e) : e;
  const sub = [e.folder, e.size != null ? fmtSize(e.size) : null].filter(Boolean).join(' · ');
  const usedBy = full ? full.used_by || [] : null, uses = full ? full.uses || [] : null;
  const usedByN = isCatalog ? e.used_by_count : (e.used_by || []).length;
  const failed = !!full?.failed;
  return `<div class="ins" data-detail="${failed ? 'failed' : full ? 'ready' : 'loading'}">
    <div class="top"><span class="label">${isCatalog ? (KIND[e.kind]?.label || e.kind) : t('ins.kind.placeholder')}</span><button class="btn ghost icon sm" id="insClose" title="${t('ui.closeEsc')}">${icon('x')}</button></div>
    ${e.kind === 'audio' && full ? (e.size > 0 && e.size <= 16 * 1024 * 1024 ?
      `<audio controls preload="none" aria-label="${esc(e.name)}" src="/api/audio?${esc(new URLSearchParams({project: S.project, id: e.id}))}"></audio>` :
      `<small class="muted">${t('cat.noAudio')}</small>`) : ''}
    ${isCatalog && hasPreview(e) ? preview(e, 'hero') : ''}
    <div class="assethead">${kindIcon(e.kind || 'mesh', 'lg')}<div class="ellip"><h2>${esc(e.name)}</h2><div class="sub">${esc(sub)}</div></div></div>
    ${isCatalog ? cardStats(e) : ''}
    <div class="chips">${e.usage ? `<span class="chip ${USAGE_CLS[e.usage] || 'dim'}">${t('usage.' + e.usage)}</span>` : ''}${e.in_build === true ? `<span class="chip accent nodot">${t('ins.inBuild')}</span>` : e.in_build === false ? `<span class="chip dim nodot">${t('ins.notInBuild')}</span>` : ''}</div>
    ${e.usage ? callout(USAGE_CLS[e.usage] === 'dim' ? 'info' : USAGE_CLS[e.usage], t('usage.explain.' + e.usage)) : ''}
    ${isCatalog ? tracePanel(e) : ''}
    ${markSection(e)}${assetHistorySection(e.id)}
    ${e.path ? pathRow(engineLabel(), e.path) : e.engine_path ? pathRow(engineLabel(), e.engine_path) : ''}
    <div class="sec"><span class="label">${t('ins.usedBy')} <span class="n">${usedByN}</span></span>${refs(usedBy, usedByN, t('ins.usedByNone'), failed)}</div>
    ${isCatalog ? `<div class="sec"><span class="label">${t('ins.uses')} <span class="n">${e.uses_count}</span></span>${refs(uses, e.uses_count, t('ins.usesNone'), failed)}</div>` : ''}
    <div class="sec"><span class="label">${t('ins.tasks')} <span class="n">${myTasks.length}</span></span>${myTasks.map(taskMini).join('')}
      <div class="row"><input type="text" id="insTask" placeholder="${t('tasks.forAsset')}" style="flex:1"><button class="btn icon" id="insTaskAdd" title="${t('ui.add')}">${icon('plus')}</button></div></div>
    <div class="actions">${e.kind === 'model' ? `<button class="btn" data-openblender="${esc(e.id)}">${icon('cube')}${t('ins.openBlender')}</button>` : ''}<button class="btn" data-reveal="${esc(enginePathAbs(relOf(e.path || '')))}">${icon('folder')}${t('ui.reveal')}</button></div>
  </div>`;
}

export async function openInBlender(id) {
  try {
    await api.post('/api/v1/open_in_blender', { project: S.project, id });
    toast(t('ins.openingBlender'), 'ok');
  } catch (e) { toast(e.message); }
}

export function bindAssetCard(el) {
  const player = $('audio', el);
  if (player) player.onerror = () => player.replaceWith(document.createTextNode(t('cat.noAudio')));
  $$('[data-follow]', el).forEach(b => b.onclick = () => actions.select(b.dataset.follow, true));
  $$('[data-trace]', el).forEach(b => b.onclick = async () => {
    const id = S.selected, key = walkKey(id), dir = b.dataset.trace;
    if (walk?.key === key && walk.dir === dir) { walk = null; actions.renderInspector(); return; }
    const request = walk = { key, dir };
    actions.renderInspector();
    try {
      const reply = await api.get('/api/v1/graph_neighbors', { project: S.project, path: id, direction: dir, hops: 4 });
      request.result = reply.result;
    } catch { request.failed = true; }
    if (request === walk && key === walkKey(S.selected)) actions.renderInspector();
  });
  $$('[data-openblender]', el).forEach(b => b.onclick = () => openInBlender(b.dataset.openblender));
  $$('[data-sel]', el).forEach(r => r.onclick = ev => { if (ev.target.closest('button')) return; actions.select(r.dataset.sel, true); });
}
