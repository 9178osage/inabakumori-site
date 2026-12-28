const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const repo = path.resolve(__dirname, "../..");
const source = fs.readFileSync(path.join(repo, "js/updates.js"), "utf8");
function helpers() {
  const window = {};
  vm.runInContext(source, vm.createContext({ window, document: { readyState: "loading", addEventListener() {} } }));
  return window.xArchiveReading;
}
const mark = (at, id) => ({ at, id });

test("first visit records the newest post without badging anything", () => {
  const { nextSeenState } = helpers();
  const newest = mark("2026-10-24T10:00:00.000Z", "200");
  const { baseline, record } = nextSeenState(null, newest, 1_000);
  assert.equal(baseline, null);
  assert.deepEqual(JSON.parse(JSON.stringify(record)), { through: newest, baseline: null, since: 1_000 });
});

test("a later visit badges posts newer than what was seen, and a quick reload keeps the badges", () => {
  const { nextSeenState, compareMarks } = helpers();
  const old = mark("2026-10-20T10:00:00.000Z", "100");
  const newest = mark("2026-10-24T10:00:00.000Z", "200");
  const visit = nextSeenState({ through: old, baseline: null, since: 0 }, newest, 2 * 60 * 60 * 1000);
  assert.deepEqual(visit.baseline, old);
  assert.ok(compareMarks(newest, visit.baseline) > 0);
  const reload = nextSeenState(JSON.parse(JSON.stringify(visit.record)), newest, 2 * 60 * 60 * 1000 + 60_000);
  assert.deepEqual(reload.baseline, old, "within 30 minutes the same posts stay new");
  const later = nextSeenState(JSON.parse(JSON.stringify(reload.record)), newest, 5 * 60 * 60 * 1000);
  assert.deepEqual(later.baseline, newest, "after the window everything seen is no longer new");
});

test("corrupt or hostile stored values are ignored", () => {
  const { nextSeenState, validMark, readRecord, compareMarks } = helpers();
  for (const value of [{ through: { at: "<script>", id: "1" } }, { through: { at: "2026-01-01T00:00:00Z", id: "1e9" } }, { through: "x" }, []]) {
    assert.equal(nextSeenState(value, null, 0).baseline, null);
  }
  assert.equal(validMark(mark("2026-01-01T00:00:00.000Z", "9".repeat(31))), false);
  assert.ok(compareMarks(mark("2026-01-01T00:00:00Z", "99"), mark("2026-01-01T00:00:00Z", "100")) < 0, "same second compares IDs numerically");
  assert.equal(readRecord({ getItem() { throw new Error("SecurityError"); } }, "k"), null, "blocked storage reads as nothing");
  assert.equal(readRecord({ getItem: () => "{not json" }, "k"), null);
  assert.equal(readRecord({ getItem: () => "[1]" }, "k"), null);
});

test("page labels are trilingual and reading data stays in local storage", () => {
  const { pageLabel } = helpers();
  assert.deepEqual(JSON.parse(JSON.stringify(pageLabel("updates-nknk-page-3.html"))), { zh: "NKNK · 第 3 页", en: "NKNK · page 3", ja: "NKNK · 3ページ目" });
  assert.equal(pageLabel("updates.html").en, "page 1");
  assert.match(source, /继续上次阅读/u);
  assert.match(source, /Continue where you left off/u);
  assert.match(source, /前回の続きから/u);
  assert.doesNotMatch(source, /document\.cookie|sendBeacon/u, "reading position never leaves the browser");
  const block = source.slice(source.indexOf("function initReadingPosition"), source.indexOf("window.xArchiveReading"));
  assert.doesNotMatch(block, /fetch\(|XMLHttpRequest/u);
  assert.match(block, /feed\.getBoundingClientRect\(\)\.top > 80/u, "the list must reach the viewport before a position is saved");
  assert.match(block, /suppressed = true/u, "Dismiss and Continue stop later pagehide writes");
});

test("a saved or linked post is found on its current page after new posts shift the pages (audit #08)", () => {
  const { pageForPost } = helpers();
  const lookup = { version: 1, pageSize: 2, ordered: true, views: { all: ["900", "700", "500"], nknk: ["800", "400"] } };
  assert.equal(pageForPost(lookup, "all", "950"), "updates.html");
  assert.equal(pageForPost(lookup, "all", "900"), "updates.html");
  assert.equal(pageForPost(lookup, "all", "899"), "updates-page-2.html");
  assert.equal(pageForPost(lookup, "all", "500"), "updates-page-3.html");
  assert.equal(pageForPost(lookup, "nknk", "401"), "updates-nknk-page-2.html");
  assert.equal(pageForPost(lookup, "all", "499"), null, "older than every page: no guess");
  assert.equal(pageForPost({ ...lookup, ordered: false }, "all", "950"), null, "an archive not in ID order is never guessed");
  assert.equal(pageForPost(lookup, "all", "1e9"), null);
  assert.equal(pageForPost(null, "all", "950"), null);
  assert.equal(pageForPost({ ...lookup, views: { all: ["<x>"] } }, "all", "950"), null);
  // Arrival only counts when the saved post is really on this page, and a miss follows the post.
  assert.match(source, /const savedHere = savedValid && articles\.some\(article => article\.dataset\.xPostId === saved\.id\);/u);
  assert.match(source, /locatePost\(viewOf\(page\), id\)\.then\(result => \{[\s\S]*if \(seq !== locateSeq \|\| window\.location\?\.hash !== `#x-post-\$\{id\}`\) return;/u);
});

test("the published page lookup matches the real archive ordering (audit #08)", async () => {
  const { readXPostsArchive } = await import("../x-posts-data.mjs");
  const { createXPostsRenderer } = await import("../render-x-posts.mjs");
  const renderer = createXPostsRenderer(await readXPostsArchive(repo));
  const lookup = renderer.pageIndex(30);
  assert.equal(lookup.ordered, true, "X IDs must follow the archive order for ID-based lookup");
  const { pageForPost } = helpers();
  const posts = renderer.posts();
  for (const index of [0, 29, 30, 31, posts.length - 1]) {
    assert.equal(pageForPost(lookup, "all", posts[index].id), index < 30 ? "updates.html" : `updates-page-${Math.floor(index / 30) + 1}.html`);
  }
});

function locateHarness({ hash = "", localIds = [], fetchImpl }) {
  const listeners = new Map();
  const replaced = [];
  const beforeNodes = [];
  const createNode = tag => ({
    tag,
    dataset: {},
    attributes: {},
    className: "",
    textContent: "",
    removed: false,
    setAttribute(key, value) { this.attributes[key] = value; },
    remove() {
      this.removed = true;
      const index = beforeNodes.indexOf(this);
      if (index >= 0) beforeNodes.splice(index, 1);
    },
    append() {}
  });
  const articles = localIds.map(id => ({
    dataset: { xPostId: id },
    scrolled: 0,
    focused: 0,
    scrollIntoView() { this.scrolled++; },
    setAttribute() {},
    focus() { this.focused++; },
    getBoundingClientRect() { return { bottom: 200 }; },
    querySelector() { return null; }
  }));
  const feed = {
    querySelectorAll: () => articles,
    before: node => { beforeNodes.push(node); },
    getBoundingClientRect: () => ({ top: 200 })
  };
  const window = {
    location: { pathname: "/updates.html", hash, replace: url => { replaced.push(url); } },
    fetch: fetchImpl,
    addEventListener(type, fn) { listeners.set(type, fn); },
    setTimeout() { return 1; }
  };
  const document = {
    readyState: "loading",
    addEventListener() {},
    createElement: createNode,
    querySelector(selector) {
      if (selector === ".x-posts-archive .x-posts-feed") return feed;
      if (selector === 'meta[name="x-posts-version"]') return { getAttribute: () => "vtest" };
      return null;
    }
  };
  vm.runInContext(source, vm.createContext({ window, document }));
  window.xArchiveReading.initReadingPosition({ getItem: () => null, setItem() {} }, () => "zh");
  return {
    window,
    articles,
    replaced,
    beforeNodes,
    triggerHash(nextHash) {
      window.location.hash = nextHash;
      listeners.get("hashchange")?.();
    }
  };
}

const flush = () => new Promise(resolve => setTimeout(resolve, 0));

test("slow post lookup does not redirect after the user moves to another post (audit P2-03)", async () => {
  let resolveFetch;
  const harness = locateHarness({
    hash: "#x-post-500",
    localIds: ["900"],
    fetchImpl: () => new Promise(resolve => { resolveFetch = resolve; })
  });
  await Promise.resolve();
  // While the slow lookup is in flight, the visitor selects an in-page post.
  harness.triggerHash("#x-post-900");
  assert.equal(harness.articles[0].scrolled, 1);
  resolveFetch({ ok: true, async json() { return { ordered: true, views: { all: ["900", "700", "500"] } }; } });
  await flush();
  await flush();
  assert.deepEqual(harness.replaced, []);

  // When the visitor stays on the moved post hash, redirection proceeds.
  harness.triggerHash("#x-post-500");
  await flush();
  assert.deepEqual(harness.replaced, ["updates-page-3.html#x-post-500"]);
});

test("failed page index fetch can recover on a later locate attempt (audit P2-04)", async () => {
  let calls = 0;
  let shouldFail = true;
  const harness = locateHarness({
    hash: "#x-post-500",
    localIds: ["900"],
    fetchImpl: async () => {
      calls++;
      if (shouldFail) throw new Error("offline");
      return { ok: true, async json() { return { ordered: true, views: { all: ["900", "700", "500"] } }; } };
    }
  });
  await flush();
  await flush();
  assert.equal(calls, 1);
  assert.deepEqual(harness.replaced, []);
  assert.equal(harness.beforeNodes.length, 1);
  assert.match(harness.beforeNodes[0].className, /x-locate-notice/u);

  shouldFail = false;
  harness.triggerHash("#x-post-500");
  await flush();
  await flush();
  assert.equal(calls, 2);
  assert.equal(harness.beforeNodes.length, 0);
  assert.deepEqual(harness.replaced, ["updates-page-3.html#x-post-500"]);

  harness.triggerHash("#x-post-700");
  await flush();
  assert.equal(calls, 2, "a valid lookup stays cached");
  assert.deepEqual(harness.replaced, ["updates-page-3.html#x-post-500", "updates-page-2.html#x-post-700"]);
});
