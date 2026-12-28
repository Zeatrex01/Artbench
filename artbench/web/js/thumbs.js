// Lazy previews. One job per project + path feeds the gallery, inspector and graph.
import { api } from './api.js';
import { icon } from './icons.js';
import { esc } from './ui.js';
import { S } from './state.js';

const cache = new Map(), jobs = new Map();
const MAX_BYTES = 32 * 1024 * 1024, MAX_ITEMS = 256;
let bytes = 0, generation = 0;
export const RETRY = { first: 3000, max: 15000, giveUpMs: 10 * 60 * 1000 };
const delay = n => Math.min(RETRY.max, RETRY.first * Math.pow(1.3, n - 1));

export const thumbHTML = (path, cls = '') => `<div class="thumb ${cls} ${path ? '' : 'none'}" data-thumb="${esc(path || '')}">${icon('box')}</div>`;

function forget(key) {
  bytes -= cache.get(key).size;
  cache.delete(key);
}

function remember(key, blob) {
  if (blob.size > MAX_BYTES) return;
  cache.set(key, blob);
  bytes += blob.size;
  while (bytes > MAX_BYTES || cache.size > MAX_ITEMS) forget(cache.keys().next().value);
}

function deliver(key, blob, { el, resolve }) {
  if (el && !el.isConnected) return;
  if (el) el.classList.remove('pending', 'failed');
  const fail = () => el ? el.classList.add('failed') : resolve(null);
  if (!blob) return fail();
  // Cache the encoded blob, never an unbounded list of decoded canvas images or object URLs.
  const img = new Image(), url = URL.createObjectURL(blob), epoch = generation;
  const finish = ok => {
    URL.revokeObjectURL(url);
    img.onerror = img.onload = null;
    if (epoch !== generation) { if (!el) resolve(null); return; }
    if (!ok) {
      if (cache.get(key) === blob) forget(key);
      return fail();
    }
    if (!el) resolve(img);
    else if (el.isConnected && !el.querySelector('img')) el.prepend(img);
  };
  img.alt = '';
  img.onload = () => finish(true);
  img.onerror = () => finish(false);
  img.src = url;
}

async function load(key, job) {
  const { targets, controller } = job;
  for (const target of targets) if (target.el && !target.el.isConnected) targets.delete(target);
  if (!targets.size) { jobs.delete(key); return; }
  let blob = null;
  try {
    const response = await fetch(key, { signal: controller.signal });
    if (jobs.get(key) !== job) return;
    if (response.status === 202 && Date.now() - job.start < RETRY.giveUpMs) {
      for (const { el } of targets) if (el) el.classList.add('pending');
      job.timer = setTimeout(() => load(key, job), delay(++job.tries));
      return;
    }
    if (response.status === 200) blob = await response.blob();
  } catch { /* show the kind icon on a failed request */ }
  if (jobs.get(key) !== job) return;
  jobs.delete(key);
  if (blob) remember(key, blob);
  for (const target of targets) deliver(key, blob, target);
}

function request(path, target) {
  const key = api.thumbURL(S.project, path);
  const blob = cache.get(key);
  if (blob) {
    cache.delete(key); cache.set(key, blob); // most recently used
    return deliver(key, blob, target);
  }
  const active = jobs.get(key);
  if (active) {
    active.targets.add(target);
    if (active.tries && target.el) target.el.classList.add('pending');
    return;
  }
  const job = { targets: new Set([target]), controller: new AbortController(), tries: 0, start: Date.now() };
  jobs.set(key, job);
  load(key, job);
}

const observer = new IntersectionObserver(entries => {
  for (const { target: el, isIntersecting } of entries) if (isIntersecting) {
    observer.unobserve(el);
    if (el.isConnected) request(el.dataset.thumb, { el });
  }
}, { rootMargin: '160px' });

export function observeThumbs(root = document) {
  root.querySelectorAll('.thumb[data-thumb]').forEach(el => {
    if (el.dataset.thumb && !el.querySelector('img')) observer.observe(el);
  });
}

/** Cancel old work on switch. Completed previews can still be reused on return. */
export function clearThumbs() {
  generation++;
  observer.disconnect();
  for (const job of jobs.values()) {
    clearTimeout(job.timer);
    job.controller.abort();
    for (const { resolve } of job.targets) if (resolve) resolve(null);
  }
  jobs.clear();
}

export function thumbImage(path) {
  return new Promise(resolve => request(path, { resolve }));
}
