// The file list and blobs for the branch and each selected release. A tag's
// structure, items and artwork all come from its own tree.

import * as gh from './gh.js';
import * as cache from './cache.js';
import { REF } from '../config.js';
import { LAYOUT, LOCALES, itemPictures } from './layout.js';
import { compareVersions, isReleaseTag, readStructure } from './structure.js';

const decoder = new TextDecoder();
const state = {
  head: null,
  branch: null,
  active: null,
  tags: [],
  tagged: new Map(),
  urls: new Map(),
  inflight: new Map(),
};

export const ref = () => REF;
export const head = () => state.head;
export const releases = () => [REF, ...state.tags];
export const locale = () => state.active.locale;
export const editable = () => state.active?.snapshot === state.branch && Boolean(state.head);
export const itemIds = () => [...state.active.snapshot.items[state.active.locale].keys()];
export const hasFile = (path) => state.branch.files.has(path);
export const itemsDir = () => LOCALES[locale()].items;
export const itemFile = (id) => `${itemsDir()}/${id}.json`;
export const structurePath = (language = locale()) => LOCALES[language].structure;

function snapshotFrom(data) {
  const snapshot = { files: new Map(), loaded: new Map(), items: { en: new Map(), es: new Map() } };
  for (const entry of data.tree) {
    if (entry.type !== 'blob' || !entry.path.startsWith('app_content/')) continue;
    snapshot.files.set(entry.path, entry.sha);
    for (const [language, layout] of Object.entries(LOCALES)) {
      if (!entry.path.startsWith(`${layout.items}/`) || entry.path === layout.structure) continue;
      const item = entry.path.slice(layout.items.length + 1).match(/^([^/]+)\.json$/);
      if (item) snapshot.items[language].set(item[1], entry.path);
    }
  }
  if (data.truncated) console.warn('GitHub returned an incomplete file list.');
  return snapshot;
}

export async function loadTree() {
  // A commit SHA keeps the branch index and the upload parent on the same revision.
  const next = await newerHead(state.head, await gh.branchHead(REF).catch(() => null));
  const [tree, tags] = await Promise.all([gh.tree(next || REF), gh.tagNames().catch(() => state.tags)]);
  state.head = next;
  state.branch = snapshotFrom(tree);
  state.tags = tags.filter(isReleaseTag).sort((a, b) => compareVersions(b, a));
}

/** A stale remote read must leave the page at the head it already holds. */
async function newerHead(known, remote) {
  if (!known || !remote || known === remote) return remote;
  const status = await gh.compare(known, remote).catch(() => 'behind');
  return status === 'behind' || status === 'identical' ? known : remote;
}

async function bytes(sha) {
  const cached = await cache.get(sha);
  if (cached) return cached;
  if (!state.inflight.has(sha)) {
    const job = gh.blob(sha).then(async (data) => {
      await cache.put(sha, data);
      return data;
    }).finally(() => state.inflight.delete(sha));
    state.inflight.set(sha, job);
  }
  return state.inflight.get(sha);
}

async function jsonAt(snapshot, path) {
  if (snapshot.loaded.has(path)) return snapshot.loaded.get(path);
  const sha = snapshot.files.get(path);
  if (!sha) throw new Error(`${path} is not in this revision.`);
  const parsed = JSON.parse(decoder.decode(await bytes(sha)));
  snapshot.loaded.set(path, parsed);
  return parsed;
}

/** The upload and unlink operations always read the branch they write. */
export const json = (path) => jsonAt(state.branch, path);

export async function item(id) {
  const { snapshot, locale: language } = state.active;
  const path = snapshot.items[language].get(id);
  return path ? jsonAt(snapshot, path) : null;
}

export function itemSync(id) {
  const { snapshot, locale: language } = state.active;
  const path = snapshot.items[language].get(id);
  return path ? snapshot.loaded.get(path) : undefined;
}

export async function loadAllItems(rel, onProgress) {
  const { snapshot, locale: language } = rel;
  const missing = [...snapshot.items[language].values()].filter((path) => !snapshot.loaded.has(path));
  await gh.pool(missing.map((path) => () => jsonAt(snapshot, path).catch(() => null)), 8, onProgress);
}

function taggedSnapshot(tag) {
  if (!state.tagged.has(tag)) {
    state.tagged.set(tag, gh.tree(`refs/tags/${tag}`).then(snapshotFrom).catch((error) => {
      state.tagged.delete(tag);
      throw error;
    }));
  }
  return state.tagged.get(tag);
}

/** English is available on releases that predate a complete Spanish structure. */
export async function release(id, requestedLocale) {
  const tag = id !== REF;
  if (tag && !state.tags.includes(id)) throw new Error(`${id} is not a release tag.`);
  const snapshot = tag ? await taggedSnapshot(id) : state.branch;
  const locales = Object.keys(LOCALES).filter((key) => snapshot.files.has(structurePath(key)));
  const language = locales.includes(requestedLocale) ? requestedLocale : 'en';
  const structure = await jsonAt(snapshot, structurePath(language));
  return { id, tag, locale: language, locales, snapshot, ...readStructure(structure) };
}

export function activate(rel) {
  state.active = { snapshot: rel.snapshot, locale: rel.locale };
}

// --------------------------------------------------------------- assets

const assetStems = {
  cover: (name) => `${LAYOUT.images.cover}/${name}`,
  screen: (name, language) => `${LOCALES[language].screens}/${name}`,
  preview: (name) => `${LAYOUT.images.preview}/preview_${name}`,
  card: (name) => `${LAYOUT.images.card}/preview_${name}`,
  topic: (name) => `${LAYOUT.images.topic}/${name}`,
};
export const assetStem = (kind, name, language) => assetStems[kind](name, language);

function assetSha(files, stem) {
  for (const density of ['@2x', '@3x']) {
    const sha = files.get(`${stem}${density}.png`);
    if (sha) return sha;
  }
  return null;
}

export function hasWritableAsset(kind, name, language) {
  return Boolean(assetSha(state.branch.files, assetStem(kind, name, language)));
}

/** Capture the SHA at render time so a lazy image stays on the right revision. */
export function assetLoader(kind, name) {
  if (!name) return null;
  const { snapshot, locale: language } = state.active;
  const sha = assetSha(snapshot.files, assetStem(kind, name, language)) ||
    (kind === 'screen' && language === 'es' ? assetSha(snapshot.files, assetStem(kind, name, 'en')) : null);
  if (!sha) return null;
  return () => {
    if (!state.urls.has(sha)) {
      state.urls.set(sha, bytes(sha).then(
        (data) => URL.createObjectURL(new Blob([data], { type: 'image/png' })),
      ).catch((error) => {
        state.urls.delete(sha);
        throw error;
      }));
    }
    return state.urls.get(sha);
  };
}

/** For the upload and unlink dialogs, list references in the edited locale. */
export function usesOfImageId(kind, imageId, except, { snapshot, locale: language } = state.active) {
  const out = [];
  const names = (object) => object && object !== except && object.imageId === imageId;

  if (kind === 'card') {
    const structure = snapshot.loaded.get(structurePath(language));
    return structure ? allCollections(readStructure(structure)).filter((entry) => names(entry.card)).map(({ id }) => id) : [];
  }

  for (const [id, path] of snapshot.items[language]) {
    const item = snapshot.loaded.get(path);
    if (!item) continue;
    if (kind === 'preview' && names(item) && itemPictures(item).preview === imageId) out.push(id);
    if (kind === 'cover' && itemPictures(item).cover !== null && names(item)) out.push(`${id} cover`);
    if (kind !== 'screen') continue;
    for (const screen of item.screens || []) {
      if (names(screen)) out.push(`${id} / ${screen.id}`);
    }
    for (const step of item.steps || []) {
      if (names(step)) out.push(`${id} step ${step.index}`);
    }
  }
  return out;
}

export const branchUsesOfImageId = (kind, imageId, language, except) =>
  usesOfImageId(kind, imageId, except, { snapshot: state.branch, locale: language });

/** Fold the picture commit into the branch index for the next repaint. */
export function applyCommit(commitSha, entries) {
  state.head = commitSha;
  for (const entry of entries) {
    state.branch.files.set(entry.path, entry.sha);
    if (entry.bytes) cache.put(entry.sha, entry.bytes);
    if (entry.json !== undefined) state.branch.loaded.set(entry.path, entry.json);
  }
}

/** Adopt the remote head only after an explicit upload retry. */
export async function refreshHead() {
  const remote = await gh.branchHead(REF).catch(() => null);
  if (remote) state.head = remote;
  return state.head;
}

// -------------------------------------------------------------- composition

export function collectionKey(collection) {
  if (collection.audience?.dogAge) return `${collection.id}~${collection.audience.dogAge}`;
  if (collection.kind === 'topic') return `topic~${collection.id}`;
  return collection.id;
}

export function allCollections(rel) {
  return [...rel.programs.collections, ...rel.explore.sections.flatMap((section) => section.collections || [])];
}

export function findCollection(rel, key) {
  return allCollections(rel).find((collection) => collectionKey(collection) === key) || null;
}
