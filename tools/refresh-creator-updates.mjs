#!/usr/bin/env node
// Public creator metadata only. A failed source keeps its last successful snapshot.
import { readFile, mkdir, open, rename, rm, appendFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { assertRepoPath } from "./safe-fs.mjs";
import { FORBIDDEN_TITLE_CHARACTERS } from "./text-guards.mjs";
import { newestSongRelease } from "./calendar-song.mjs";
import vm from "node:vm";

const CHANNEL_ID = "UCNElM45JypxqAR73RoUQ10g";
const PIXIV_USER_ID = "27327959";
const SOURCES = Object.freeze([
  Object.freeze({ id: "youtube", creator: "inabakumori", label: "YouTube", url: "https://www.youtube.com/@inabakumori" }),
  Object.freeze({ id: "pixiv", creator: "nknk", label: "pixiv", url: `https://www.pixiv.net/users/${PIXIV_USER_ID}` }),
  Object.freeze({ id: "campfire", creator: "nknk", label: "CAMPFIRE Creation", url: "https://camp-fire.jp/projects/970332/view/activities" })
]);
const ITEM_LIMIT = 12;
const MAX_BODY_BYTES = 2 * 1024 * 1024;
const ROOT = fileURLToPath(new URL("../", import.meta.url));
const PUBLIC_ERROR = "Official source could not be checked. Previous entries are retained.";

function timestamp(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/u.test(value) || !Number.isFinite(Date.parse(value))) {
    throw new Error("Invalid publication timestamp");
  }
  if (new Date(`${value.slice(0, 10)}T00:00:00Z`).toISOString().slice(0, 10) !== value.slice(0, 10)) throw new Error("Invalid calendar date");
  return new Date(value).toISOString();
}
function titleText(value) {
  if (typeof value !== "string" || !value.trim() || value.length > 2000) throw new Error("Invalid work title");
  // Titles come from XML entities, CDATA or JSON; reject exactly what the build renderer rejects
  // (C0/C1 controls incl. CR, bidi overrides), so a bad title fails only its source here.
  if (FORBIDDEN_TITLE_CHARACTERS.test(value)) throw new Error("Invalid work title");
  return value.trim();
}
const XML_AND_HTML_ENTITIES = Object.assign(Object.create(null), {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'",
  nbsp: "\u00A0", copy: "\u00A9", hellip: "\u2026", mdash: "\u2014", ndash: "\u2013",
  rsquo: "\u2019", lsquo: "\u2018", rdquo: "\u201D", ldquo: "\u201C"
});
export function decodeEntities(text) {
  return text.replace(/&(#(?:x[\da-fA-F]+|\d+)|[A-Za-z][A-Za-z0-9]*);/gu, (match, entity) => {
    if (Object.hasOwn(XML_AND_HTML_ENTITIES, entity)) return XML_AND_HTML_ENTITIES[entity];
    const lower = entity.toLowerCase();
    if (Object.hasOwn(XML_AND_HTML_ENTITIES, lower) && !entity.startsWith("#")) return XML_AND_HTML_ENTITIES[lower];
    const numeric = /^#(?:x[\da-f]+|\d+)$/iu.test(entity);
    const point = numeric ? entity[1].toLowerCase() === "x" ? parseInt(entity.slice(2), 16) : Number(entity.slice(1)) : NaN;
    if (!Number.isInteger(point) || point < 1 || point > 0x10ffff || (point >= 0xd800 && point <= 0xdfff)) {
      throw new Error("Invalid XML entity");
    }
    return String.fromCodePoint(point);
  });
}
export function decodeXml(value) {
  const text = value.trim();
  if (text.includes("<![CDATA[")) {
    let decoded = "";
    const cdata = /<!\[CDATA\[([\s\S]*?)\]\]>/gu;
    let last = 0;
    let match;
    while ((match = cdata.exec(text))) {
      const before = text.slice(last, match.index);
      if (before.includes("<")) throw new Error("Unexpected nested XML field");
      decoded += decodeEntities(before) + match[1];
      last = cdata.lastIndex;
    }
    const after = text.slice(last);
    if (after.includes("<")) throw new Error("Unexpected nested XML field");
    return decoded + decodeEntities(after);
  }
  if (text.includes("<")) throw new Error("Unexpected nested XML field");
  return decodeEntities(text);
}
function xmlField(block, name) {
  const matches = [...block.matchAll(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${name}>`, "gu"))];
  if (matches.length !== 1) throw new Error("Missing or duplicate feed field");
  return decodeXml(matches[0][1]);
}

export function parseYouTubeFeed(xml) {
  if (typeof xml !== "string" || !/<feed\b/u.test(xml) || !/<\/feed>\s*$/u.test(xml) || /<!DOCTYPE|<!ENTITY/iu.test(xml)) throw new Error("Invalid YouTube feed");
  const blocks = [...xml.matchAll(/<entry(?:\s[^>]*)?>([\s\S]*?)<\/entry>/gu)].map(match => match[1]);
  if (!blocks.length || blocks.length !== (xml.match(/<entry(?:\s|>)/gu) || []).length) throw new Error("Empty or incomplete YouTube feed");
  const header = xml.slice(0, xml.indexOf("<entry"));
  // The feed header also uses the channel ID without its UC prefix; entry authors
  // still need to match the full, fixed channel ID below.
  const feedChannel = xmlField(header, "yt:channelId");
  if (feedChannel !== CHANNEL_ID && feedChannel !== CHANNEL_ID.slice(2)) throw new Error("Unexpected YouTube channel");
  return blocks.map(block => {
    if (xmlField(block, "yt:channelId") !== CHANNEL_ID) throw new Error("Unexpected video author");
    const video = xmlField(block, "yt:videoId");
    if (!/^[A-Za-z0-9_-]{11}$/u.test(video)) throw new Error("Invalid YouTube video id");
    return { id: `youtube:${video}`, creator: "inabakumori", source: "youtube", title: titleText(xmlField(block, "title")), publishedAt: timestamp(xmlField(block, "published")), url: `https://www.youtube.com/watch?v=${video}` };
  });
}

export function parsePixivProfile(data) {
  if (!data || data.error !== false || !data.body || typeof data.body !== "object") throw new Error("Invalid pixiv profile");
  const ids = [];
  for (const category of ["illusts", "manga"]) {
    const works = data.body[category];
    if (!works || typeof works !== "object" || (Array.isArray(works) && works.length)) throw new Error("Invalid pixiv work list");
    for (const id of Object.keys(works)) {
      if (!/^[1-9]\d{0,14}$/u.test(id)) throw new Error("Invalid pixiv work id");
      ids.push(id);
    }
  }
  if (!ids.length) throw new Error("Empty pixiv profile");
  return [...new Set(ids)].sort((a, b) => Number(b) - Number(a)).slice(0, ITEM_LIMIT);
}

export function parsePixivWork(data, expectedId) {
  const work = data?.body;
  if (data?.error !== false || !work || String(work.userId) !== PIXIV_USER_ID || String(work.id) !== expectedId) throw new Error("Unexpected pixiv work or author");
  if (work.xRestrict !== undefined && work.xRestrict !== 0) throw new Error("Restricted pixiv work is not a public update");
  return { id: `pixiv:${expectedId}`, creator: "nknk", source: "pixiv", title: titleText(work.title), publishedAt: timestamp(work.createDate), url: `https://www.pixiv.net/artworks/${expectedId}` };
}

// Extract only the JSON assignment; never evaluate a platform script.
export function parseEmbeddedJson(html, variable) {
  if (typeof html !== "string" || !["ytInitialData", "ytInitialPlayerResponse"].includes(variable)) throw new Error("Invalid embedded data");
  const startPattern = new RegExp(`(?:var\\s+)?${variable}\\s*=\\s*`, "gu");
  let assignment;
  while ((assignment = startPattern.exec(html))) {
    if (html[startPattern.lastIndex] !== "{") continue;
    const start = startPattern.lastIndex;
    let depth = 0, quoted = false, escaped = false;
    for (let i = start; i < html.length; i++) {
      const character = html[i];
      if (quoted) {
        if (escaped) escaped = false;
        else if (character === "\\") escaped = true;
        else if (character === '"') quoted = false;
      } else if (character === '"') quoted = true;
      else if (character === "{") depth++;
      else if (character === "}" && --depth === 0) {
        try { return JSON.parse(html.slice(start, i + 1)); }
        catch { break; }
      }
    }
  }
  throw new Error("Missing official video metadata");
}
function visitObjects(value, callback) {
  if (!value || typeof value !== "object") return;
  callback(value);
  for (const child of Object.values(value)) {
    if (Array.isArray(child)) child.forEach(item => visitObjects(item, callback));
    else if (child && typeof child === "object") visitObjects(child, callback);
  }
}
export function parseYouTubeChannelPage(html) {
  const data = parseEmbeddedJson(html, "ytInitialData");
  if (data.metadata?.channelMetadataRenderer?.externalId !== CHANNEL_ID) throw new Error("Unexpected YouTube channel page");
  const ids = [];
  visitObjects(data.contents, value => {
    const video = value.videoRenderer;
    const lockup = value.lockupViewModel;
    if (lockup?.contentType === "LOCKUP_CONTENT_TYPE_VIDEO") {
      if (!/^[A-Za-z0-9_-]{11}$/u.test(lockup.contentId)) throw new Error("Invalid channel video id");
      ids.push(lockup.contentId);
    }
    if (!video) return;
    if (!/^[A-Za-z0-9_-]{11}$/u.test(video.videoId)) throw new Error("Invalid channel video id");
    ids.push(video.videoId);
  });
  if (!ids.length) throw new Error("Empty official channel video list");
  return [...new Set(ids)].slice(0, ITEM_LIMIT);
}
export function parseYouTubeWatchPage(html, expectedId) {
  const data = parseEmbeddedJson(html, "ytInitialPlayerResponse");
  const details = data.videoDetails;
  const microformat = data.microformat?.playerMicroformatRenderer;
  if (details?.channelId !== CHANNEL_ID || details.videoId !== expectedId || !microformat) throw new Error("Unexpected video metadata or author");
  const rawDate = microformat.publishDate || microformat.uploadDate;
  const dayOnly = typeof rawDate === "string" && /^\d{4}-\d{2}-\d{2}$/u.test(rawDate);
  return { id: `youtube:${expectedId}`, creator: "inabakumori", source: "youtube", title: titleText(details.title), publishedAt: timestamp(dayOnly ? `${rawDate}T00:00:00Z` : rawDate), url: `https://www.youtube.com/watch?v=${expectedId}`, ...(dayOnly ? { datePrecision: "day" } : {}) };
}

export function parseCampfireActivities(html) {
  if (typeof html !== "string") throw new Error("Invalid project activity page");
  const entries = [...html.matchAll(/<article\b[^>]*>([\s\S]*?)<\/article>/giu)].map(match => match[1]);
  const items = [];
  for (const entry of entries) {
    const title = /<a\b(?=[^>]*\bhref=["'](?:https:\/\/camp-fire\.jp\/projects\/970332\/view\/)?activities\/([1-9]\d*)(?:#main)?["'])(?=[^>]*\bclass=["'][^"']*\btitle\b[^"']*["'])[^>]*>([\s\S]*?)<\/a>/iu.exec(entry);
    if (!title) continue;
    const date = /<div\b[^>]*class=["'][^"']*\btime\b[^"']*["'][^>]*>\s*(\d{4})\/(\d{2})\/(\d{2})\s+(\d{2}):(\d{2})\s*<\/div>/iu.exec(entry);
    if (!date) throw new Error("Missing project publication date");
    const id = title[1];
    items.push({ id: `campfire:${id}`, creator: "nknk", source: "campfire", title: titleText(decodeXml(title[2])), publishedAt: timestamp(`${date[1]}-${date[2]}-${date[3]}T${date[4]}:${date[5]}:00+09:00`), url: `https://camp-fire.jp/projects/970332/view/activities/${id}` });
  }
  if (!items.length) throw new Error("Empty or unrecognized project activity page");
  return items.sort((a, b) => b.publishedAt.localeCompare(a.publishedAt)).slice(0, 5);
}

function canonicalItem(item) {
  const source = SOURCES.find(candidate => candidate.id === item?.source);
  if (!source || item.creator !== source.creator || typeof item.id !== "string") throw new Error("Invalid update source");
  const id = item.id.slice(source.id.length + 1);
  if (item.id !== `${source.id}:${id}` || !(source.id === "youtube" ? /^[A-Za-z0-9_-]{11}$/u : /^[1-9]\d{0,14}$/u).test(id)) throw new Error("Invalid update id");
  const url = source.id === "youtube" ? `https://www.youtube.com/watch?v=${id}` : source.id === "pixiv" ? `https://www.pixiv.net/artworks/${id}` : `https://camp-fire.jp/projects/970332/view/activities/${id}`;
  if (item.url !== url) throw new Error("Unexpected update URL");
  return { id: item.id, creator: source.creator, source: source.id, title: titleText(item.title), publishedAt: timestamp(item.publishedAt), url, ...(item.datePrecision === "day" ? { datePrecision: "day" } : {}) };
}
export function normalizeUpdates(data) {
  if (data?.version !== 1 || !Array.isArray(data.sources) || !Array.isArray(data.items)) throw new Error("Invalid update snapshot");
  const items = new Map();
  for (const item of data.items) {
    const valid = canonicalItem(item);
    items.set(valid.id, valid);
  }
  const sorted = [...items.values()].sort((a, b) => b.publishedAt.localeCompare(a.publishedAt) || a.id.localeCompare(b.id));
  const counters = new Map();
  // The calendar's latest confirmed song release, kept apart from the 12-item window (audit #12).
  let songRelease;
  if (data.songRelease !== undefined && data.songRelease !== null) {
    songRelease = canonicalItem(data.songRelease);
    if (songRelease.source !== "youtube") throw new Error("Song release must be an Inabakumori YouTube video");
  }
  return {
    version: 1,
    sources: SOURCES.map(source => {
      const previous = data.sources.find(entry => entry.id === source.id);
      const checkedAt = previous?.checkedAt ? timestamp(previous.checkedAt) : null;
      const lastAttemptAt = previous?.lastAttemptAt ? timestamp(previous.lastAttemptAt) : null;
      const status = checkedAt && previous?.status === "ok" ? "ok" : "error";
      return { ...source, checkedAt, lastAttemptAt, status, ...(status === "error" ? { message: PUBLIC_ERROR } : {}) };
    }),
    items: sorted.filter(item => {
      const count = (counters.get(item.source) || 0) + 1;
      counters.set(item.source, count);
      return count <= (item.source === "campfire" ? 5 : ITEM_LIMIT);
    }),
    ...(songRelease ? { songRelease } : {})
  };
}

// Replace the pinned release only with a newer video that js/songs.js confirms as a song.
export function pinSongRelease(data, songs) {
  const candidates = [...data.items, ...(data.songRelease ? [data.songRelease] : [])];
  const match = newestSongRelease(candidates, songs);
  return match ? { ...data, songRelease: match.item } : data;
}

export function readSongs(source) {
  const context = vm.createContext({});
  vm.runInContext(source, context);
  const songs = vm.runInContext("SONGS", context);
  if (!Array.isArray(songs)) throw new Error("js/songs.js must define SONGS");
  return songs;
}

async function responseText(response) {
  const length = response.headers?.get?.("content-length");
  if (length && Number(length) > MAX_BODY_BYTES) throw new Error("Official response exceeds limit");
  if (!response.body?.getReader) {
    const text = await response.text();
    if (Buffer.byteLength(text) > MAX_BODY_BYTES) throw new Error("Official response exceeds limit");
    return text;
  }
  const reader = response.body.getReader();
  const chunks = [];
  let bytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_BODY_BYTES) throw new Error("Official response exceeds limit");
      chunks.push(value);
    }
    return Buffer.concat(chunks).toString("utf8");
  } finally { await reader.cancel().catch(() => {}); }
}
async function request(url, { fetchImpl, sleep }) {
  for (let attempt = 0; attempt < 2; attempt++) {
    let response;
    try {
      response = await fetchImpl(url, { signal: AbortSignal.timeout(15_000), redirect: "error", headers: { "User-Agent": "inabakumori-site-updates/1.0 (+https://osagechan.top/)", Accept: url.includes("/feeds/") ? "application/atom+xml" : url.includes("pixiv.net") ? "application/json" : "text/html", ...(url.includes("pixiv.net") ? { Referer: "https://www.pixiv.net/" } : {}) } });
    } catch {
      if (attempt === 0) { await sleep(750); continue; }
      throw new Error("Official source request failed");
    }
    if (!response.ok) {
      await response.body?.cancel?.().catch(() => {});
      if (attempt === 0 && response.status >= 500) { await sleep(750); continue; }
      throw new Error(`Official source HTTP ${response.status}`);
    }
    return responseText(response);
  }
  throw new Error("Official source request failed");
}

export async function refreshCreatorUpdates(previous, { fetchImpl = fetch, now = new Date().toISOString(), sleep = ms => new Promise(resolve => setTimeout(resolve, ms)), songs } = {}) {
  const attemptedAt = timestamp(now);
  const data = normalizeUpdates(previous || { version: 1, sources: [], items: [] });
  const errors = [];
  const options = { fetchImpl, sleep };
  for (const source of data.sources) {
    source.lastAttemptAt = attemptedAt;
    try {
      let items;
      if (source.id === "youtube") {
        try {
          items = parseYouTubeFeed(await request(`https://www.youtube.com/feeds/videos.xml?channel_id=${CHANNEL_ID}`, options));
        } catch {
          const ids = parseYouTubeChannelPage(await request("https://www.youtube.com/@inabakumori/videos", options));
          items = [];
          for (const id of ids) items.push(parseYouTubeWatchPage(await request(`https://www.youtube.com/watch?v=${id}`, options), id));
        }
      } else if (source.id === "pixiv") {
        const ids = parsePixivProfile(JSON.parse(await request(`https://www.pixiv.net/ajax/user/${PIXIV_USER_ID}/profile/all`, options)));
        items = [];
        for (const id of ids) items.push(parsePixivWork(JSON.parse(await request(`https://www.pixiv.net/ajax/illust/${id}`, options)), id));
      } else {
        items = parseCampfireActivities(await request(source.url, options));
      }
      // Keep the previous recent works too: feed windows may temporarily omit a video.
      data.items = [...data.items, ...items];
      source.checkedAt = attemptedAt;
      source.status = "ok";
      delete source.message;
    } catch (error) {
      source.status = "error";
      source.message = PUBLIC_ERROR;
      errors.push({ source: source.id, message: error instanceof SyntaxError ? "Official source returned invalid JSON" : error.message });
    }
  }
  // Pin before the window trims older videos, so a song pushed out by newer uploads stays known.
  return { data: normalizeUpdates(Array.isArray(songs) ? pinSongRelease(data, songs) : data), errors };
}

export async function writeUpdatesSnapshot(root, data, { renameImpl = rename, expectedSource } = {}) {
  const directory = assertRepoPath(root, "data");
  const destination = assertRepoPath(root, "data/creator-updates.json");
  await mkdir(directory, { recursive: true });
  const temporary = assertRepoPath(root, `data/.creator-updates-${randomUUID()}.tmp`);
  let file;
  try {
    file = await open(temporary, "wx", 0o644);
    await file.writeFile(`${JSON.stringify(normalizeUpdates(data), null, 2)}\n`, "utf8");
    await file.sync();
    await file.close();
    file = null;
    assertRepoPath(root, "data/creator-updates.json");
    if (expectedSource !== undefined) {
      let current = null;
      try { current = await readFile(assertRepoPath(root, "data/creator-updates.json", { mustExist: true })); }
      catch (error) { if (error.code !== "ENOENT") throw error; }
      if (current === null ? expectedSource !== null : expectedSource === null || !current.equals(expectedSource)) {
        throw new Error("Creator updates snapshot changed during refresh; refusing to overwrite local edits");
      }
    }
    await renameImpl(temporary, destination);
  } finally {
    await file?.close().catch(() => {});
    await rm(temporary, { force: true });
  }
}

// A successful check only advances checkedAt; committing that alone every run would create a
// bot commit (and a publish) per schedule. Rewrite the snapshot when items, statuses or messages
// change, or as a heartbeat once the stored successful check is older than HEARTBEAT_MS, so the
// public "last successful check" stays inside STALE_MS without a daily timestamp-only commit.
export const HEARTBEAT_MS = 36 * 60 * 60 * 1000;
export const STALE_MS = 72 * 60 * 60 * 1000;
// A single failed check is routine (platform hiccups); only a source whose last successful
// check is older than this fails the scheduled job, so a red run means a real, lasting outage.
export const FAILURE_GRACE_MS = 48 * 60 * 60 * 1000;
export function persistentSourceFailures(data, errors, { now = new Date().toISOString(), graceMs = FAILURE_GRACE_MS } = {}) {
  const current = Date.parse(timestamp(now));
  return errors.filter(error => {
    const checkedAt = data.sources.find(source => source.id === error.source)?.checkedAt;
    return !checkedAt || current - Date.parse(checkedAt) > graceMs;
  });
}
const withoutTimes = data => JSON.stringify({ ...data, sources: data.sources.map(({ checkedAt: _checked, lastAttemptAt: _attempt, ...rest }) => rest) });
export function snapshotNeedsWrite(previous, next, { now = new Date().toISOString(), heartbeatMs = HEARTBEAT_MS } = {}) {
  if (!previous) return true;
  let before;
  try { before = normalizeUpdates(previous); } catch { return true; }
  const after = normalizeUpdates(next);
  if (withoutTimes(before) !== withoutTimes(after)) return true;
  const current = Date.parse(timestamp(now));
  return after.sources.some(source => {
    const previous = before.sources.find(entry => entry.id === source.id);
    if (source.status !== "ok") {
      const storedAttempt = previous?.lastAttemptAt;
      return !storedAttempt || current - Date.parse(storedAttempt) >= heartbeatMs;
    }
    const stored = previous?.checkedAt;
    return !stored || current - Date.parse(stored) >= heartbeatMs;
  });
}

async function recordFailureKind(kind) {
  if (!process.env.GITHUB_OUTPUT) return;
  await appendFile(process.env.GITHUB_OUTPUT, `failure_kind=${kind}\n`, "utf8").catch(() => {});
}

async function main() {
  const snapshot = assertRepoPath(ROOT, "data/creator-updates.json");
  let previous, source = null;
  try { source = await readFile(snapshot); previous = JSON.parse(source.toString("utf8")); }
  catch (error) { if (error.code !== "ENOENT") throw error; }
  const now = new Date().toISOString();
  const songs = readSongs(await readFile(assertRepoPath(ROOT, "js/songs.js", { mustExist: true }), "utf8"));
  const { data, errors } = await refreshCreatorUpdates(previous, { now, songs });
  if (snapshotNeedsWrite(previous, data, { now })) await writeUpdatesSnapshot(ROOT, data, { expectedSource: source });
  else console.log("No update, status or heartbeat change; snapshot left untouched.");
  for (const source of data.sources) console.log(`${source.label}: ${source.status}, ${data.items.filter(item => item.source === source.id).length} retained updates; last successful check ${source.checkedAt || "never"}.`);
  const persistent = new Set(persistentSourceFailures(data, errors, { now }));
  for (const error of errors) {
    if (persistent.has(error)) console.error(`::error::${error.source}: ${error.message} (no successful check for over 48 hours)`);
    else console.log(`::warning::${error.source}: ${error.message} (last successful check is recent; retrying next run)`);
  }
  if (persistent.size) {
    await recordFailureKind("source_outage");
    process.exitCode = 1;
  } else {
    await recordFailureKind("none");
  }
}
if (import.meta.main) {
  main().catch(async error => {
    console.error(`::error::Creator updates refresh script failed: ${error.message}`);
    await recordFailureKind("script_error");
    process.exitCode = 1;
  });
}
