const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { DatabaseSync } = require("node:sqlite");
const source = fs.readFileSync("script.js", "utf8");
function setup(options = {}) {
  const elements = {};
  const messages = [];
  const events = [];
  const context = { console: { log() {
  }, error() {
  } }, localStorage: { getItem: () => null, setItem() {
  } }, document: { documentElement: {}, addEventListener() {
  }, getElementById: (id) => elements[id], querySelector: (selector) => elements[selector], querySelectorAll: (selector) => selector.startsWith(".floating-message") ? messages : [] }, window: { APP_CONFIG: { apiDomain: "http://localhost:3001" }, addEventListener() {
  }, dispatchEvent: (e) => events.push(e.type) }, setInterval() {
  }, setTimeout, clearTimeout, Event: class {
    constructor(type) {
      this.type = type;
    }
  }, alert: (text) => events.push(text) };
  Object.assign(context.window, options.window);
  if (options.Image) context.Image = options.Image;
  vm.createContext(context);
  vm.runInContext(fs.readFileSync("js/i18n.js", "utf8"), context);
  vm.runInContext(source, context);
  return { context, elements, messages, events, run: (code) => vm.runInContext(code, context) };
}
test("Other toggles off and keeps matching after language changes", () => {
  const { elements, run } = setup();
  const input = elements["tag-filter-input"] = { value: "", focus() {
  } };
  run('currentLanguage="en"; updateTagFilter=()=>{}; toggleTagInInput("其他",getTagInputLabel("其他"))');
  assert.equal(input.value, "Other");
  assert.equal(run('parseTagQuery("Other").plain[0]'), "其他");
  run('currentLanguage="zh"');
  assert.equal(run('songMatchesSearch({dataset:{songTitle:""},textContent:"",_songTags:["其他"]},parseTagQuery("Other"))'), true);
  run('toggleTagInInput("其他",getTagInputLabel("其他"))');
  assert.equal(input.value, "");
});
test("submission prevents duplicates, preserves new typing, and unlocks after errors", async () => {
  const { elements, context, run, events } = setup();
  elements["message-name"] = { value: "tester" };
  elements["message-input"] = { value: "first message" };
  const button = elements[".message-box button"] = {};
  let requests = 0, resolve;
  context.fetch = () => {
    requests++;
    return new Promise((r) => resolve = r);
  };
  run("createFloatingMessage=()=>{}");
  const first = run("addMessage()");
  await run("addMessage()");
  assert.equal(requests, 1);
  assert.equal(button.disabled, true);
  elements["message-input"].value = "new draft";
  resolve({ ok: true, json: async () => ({ comment: { id: 1 } }) });
  await first;
  assert.equal(elements["message-input"].value, "new draft");
  assert.equal(button.disabled, false);
  elements["message-name"].value = "tester";
  context.fetch = async () => ({ ok: false, json: async () => ({ error: "RATE LIMITED" }) });
  await run("addMessage()");
  assert.equal(events.at(-1), "留言发布失败。");
  assert.equal(button.disabled, false);
  assert.equal(elements["message-input"].value, "new draft");
});
test("SQL excludes expired guests while retaining members and active guests", () => {
  const backend = fs.readFileSync("backend/server.mjs", "utf8");
  const sql = backend.match(/const selectRecentCommentsStatement = db.prepare\(`([\s\S]*?)`\)/)[1];
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(`CREATE TABLE comments (id INTEGER, nickname TEXT, content TEXT, user_id TEXT, is_guest INTEGER, created_at INTEGER, expires_at INTEGER);
            INSERT INTO comments VALUES (1,'a','expired',NULL,1,1,100), (2,'b','active',NULL,1,2,101), (3,'c','member','u3',0,3,NULL);`);
    assert.deepEqual(db.prepare(sql).all(100, 100).map((row) => row.id), [3, 2]);
  } finally {
    db.close();
  }
});
test("expired messages are removed and track records released", () => {
  const { run, elements, context, messages } = setup();
  const wall = elements["floating-wall"] = { clientWidth: 900, clientHeight: 650, appendChild(element) {
    element.isConnected = true;
    messages.push(element);
  } };
  context.document.createElement = () => ({ dataset: {}, style: {}, offsetWidth: 150, offsetHeight: 40, isConnected: false, animate(_, options) {
    return { currentTime: 0, effect: { getTiming: () => options }, cancel() {
    } };
  }, remove() {
    this.isConnected = false;
    messages.splice(messages.indexOf(this), 1);
  } });
  run('createFloatingMessage({nickname:"a",content:"expired",expiresAt:new Date(0).toISOString()})');
  assert.equal(messages.length, 0);
  run('createFloatingMessage({nickname:"a",content:"live",expiresAt:new Date(Date.now()+60000).toISOString()})');
  assert.equal(run("messageTracks.length"), 1);
  elements["message-load-status"] = {};
  run('messageLoadState = "ready"');
  messages[0].dataset.expiresAt = "0";
  run("removeExpiredMessages()");
  assert.equal(messages.length, 0);
  assert.equal(run("messageTracks.length"), 0);
  assert.equal(run("messageLoadState"), "empty");
  assert.match(elements["message-load-status"].textContent, /还没有留言/);
});
test("language refresh updates document and existing messages", () => {
  const { run, context, messages, events } = setup();
  let refreshed = false;
  messages.push({ refreshLanguage() {
    refreshed = true;
  } });
  run('currentLanguage="en"; applyLanguage()');
  assert.equal(context.document.documentElement.lang, "en");
  assert.equal(refreshed, true);
  assert.ok(events.includes("languagechange"));
});
test("all listed hero images exist and switching waits for loading", async () => {
  const { run, context, elements } = setup();
  context.Image = class { set src(value) { queueMicrotask(() => this.onload?.()); } };
  const slide = elements["hero-slide"] = {};
  for (const path of run("heroImages")) assert.ok(fs.existsSync(path), path);
  await run("changeHeroSlide()");
  assert.equal(slide.src, "images/optimized/hero/002.webp");
});
test("rapid background clicks advance every requested slide without late loads taking over", async () => {
  const images = new Map();
  const { run, elements } = setup({ Image: class { set src(path) { images.set(path, this); } } });
  const slide = elements["hero-slide"] = { src: "images/optimized/hero/001.webp" };
  const requests = [run("changeHeroSlide()"), run("changeHeroSlide()"), run("changeHeroSlide()")];
  assert.equal(slide.src, "images/optimized/hero/001.webp", "keep the current image while loading");
  const latest = images.get("images/optimized/hero/004.webp");
  assert.ok(latest, "three clicks should request the fourth image");
  latest.onload();
  await requests[2];
  images.get("images/optimized/hero/003.webp").onload();
  images.get("images/optimized/hero/002.webp").onload();
  await Promise.all(requests);
  assert.equal(slide.src, "images/optimized/hero/004.webp");
  images.get("images/optimized/hero/005.webp").onload();
});
test("a failed switch releases the requested index so the next click retries it", async () => {
  const images = [];
  const { run, elements } = setup({ Image: class { set src(path) { this.path = path; images.push(this); } } });
  elements["hero-slide"] = { src: "images/optimized/hero/001.webp" };
  const failed = run("changeHeroSlide()");
  images[0].onerror();
  await new Promise(resolve => setImmediate(resolve));
  images[1].onerror();
  await failed;
  const retry = run("changeHeroSlide()");
  assert.equal(images[2].path, "images/optimized/hero/002.webp");
  images[2].onload();
  await retry;
  images[3].onload();
});
test("rapid clicks wrapping to the visible background cancel the pending switch", async () => {
  const images = [];
  const { run, elements } = setup({ Image: class { set src(path) { images.push(this); } } });
  const slide = elements["hero-slide"] = { src: "first.webp" };
  run('heroImages = ["first.webp", "second.webp"]');
  const pending = run("changeHeroSlide()");
  await run("changeHeroSlide()");
  images[0].onload();
  await pending;
  assert.equal(slide.src, "first.webp");
  assert.equal(images.length, 1, "the visible image needs no additional download");
});
test("desktop initialization preloads only the next background and honors save-data", async () => {
  for (const saveData of [false, true]) {
    const paths = [];
    const { run, context, elements } = setup({ Image: class { set src(path) { paths.push(path); queueMicrotask(() => this.onload?.()); } } });
    context.navigator = { connection: { saveData } };
    elements["hero-slide"] = {};
    await run("discoverHeroImages()");
    assert.deepEqual(paths, saveData ? [] : ["images/optimized/hero/002.webp"]);
  }
});
test("hero scenery remains an unadvertised click target", () => {
  const html = fs.readFileSync("index.html", "utf8");
  const hero = html.match(/<div class="hero-bg"[^>]*>/)?.[0] || "";
  assert.match(hero, /id="hero-bg"/);
  assert.doesNotMatch(hero, /role="button"|tabindex="0"|aria-label=/);
});
test("easter egg particles respect motion preferences and are cleared when closed", () => {
  for (const [width, expected, streamerCount] of [[1200, 48, 20], [390, 25, 12]]) {
    const motion = { matches: false, addEventListener() {} };
    const { context, elements, run } = setup({ window: {
      innerWidth: width,
      matchMedia: query => query.includes("reduced-motion") ? motion : { matches: false, addEventListener() {} }
    } });
    const layer = elements["confetti-layer"] = {
      children: [],
      replaceChildren() { this.children = []; },
      appendChild(child) { this.children.push(child); }
    };
    context.document.createElement = () => ({
      className: "", dataset: {}, style: { setProperty() {} }, children: [],
      append(...children) { this.children.push(...children); }
    });
    context.document.hidden = false;
    context.document.body = { children: [], classList: { add() {}, remove() {} } };
    elements["easter-egg-overlay"] = { classList: { add() {}, remove() {} }, setAttribute() {} };
    elements["easter-egg-image"] = { dataset: {} };
    elements["easter-egg-close"] = { focus() {} };
    run("showEasterEgg()");
    assert.equal(layer.children.length, expected + streamerCount);
    const streamers = layer.children.filter(child => child.className.split(/\s+/).includes("forecast-streamer"));
    assert.equal(streamers.length, streamerCount);
    assert.equal(streamers.filter(child => child.className.split(/\s+/).includes("forecast-streamer-dark")).length, streamerCount / 2);
    assert.ok(layer.children.some(child => child.className.includes("forecast-card")), "existing song cards remain");
    const symbols = layer.children.filter(child => child.className.split(/\s+/).includes("forecast-symbol"));
    assert.deepEqual(new Set(symbols.map(child => child.textContent)), new Set(["☁", "☆", "☂"]), "all retained symbols appear, without the smiley");
    run("closeEasterEgg()");
    assert.equal(layer.children.length, 0);

    run("showEasterEgg()");
    context.document.hidden = true;
    run("createConfetti()");
    assert.equal(layer.children.length, 0, "hidden documents have no moving particles");
    context.document.hidden = false;
    motion.matches = true;
    run("createConfetti()");
    assert.equal(layer.children.length, 0, "reduced motion has no moving particles");
    motion.matches = false;
    run("createConfetti()");
    assert.equal(layer.children.length, expected + streamerCount, "particles return when motion is enabled");
    run("closeEasterEgg()");
    assert.equal(layer.children.length, 0);
  }
});
test("configuration supports local development and the Vercel API from both public frontend hosts", () => {
  for (const [hostname, protocol, expected] of [
    ["localhost", "http:", "http://localhost:3001"],
    ["127.0.0.1", "http:", "http://127.0.0.1:3001"],
    ["9178osage.github.io", "https:", "https://inabakumori-backend.vercel.app"],
    ["osagechan.top", "https:", "https://inabakumori-backend.vercel.app"]
  ]) {
    const context = { window: { location: { hostname, protocol, origin: `${protocol}//${hostname}` } } };
    vm.runInNewContext(fs.readFileSync("js/config.js", "utf8"), context);
    assert.equal(context.window.APP_CONFIG.apiDomain, expected);
  }
});
test("empty message wall stays empty without samples", async () => {
  const { elements, context, run } = setup();
  elements["floating-wall"] = {};
  const rendered = [];
  context.capture = (message) => rendered.push(message);
  run("createFloatingMessage=capture");
  context.fetch = async () => ({ ok: true, json: async () => ({ comments: [] }) });
  await run("loadMessages()");
  assert.equal(rendered.length, 0);
});
test("unified search matches titles and tags with required keywords", () => {
  const { elements, context, run } = setup();
  const songs = [{ dataset: { songTitle: "ラグトレイン" }, _songTags: ["歌爱雪"], textContent: "18　ラグトレイン" }, { dataset: { songTitle: "ハルノ寂寞" }, _songTags: ["弦卷真纪"], textContent: "19　ハルノ寂寞" }];
  const tags = elements["tag-filter-input"] = { value: "ラグ" };
  elements[".song-library"] = { classList: { toggle() {
  } } };
  const empty = elements["tag-empty-state"] = {};
  const count = elements["tag-result-count"] = {};
  context.document.querySelectorAll = (selector) => selector === ".song-scroll a" ? songs : [];
  run("updateTagFilter()");
  assert.deepEqual(songs.map((song) => song.hidden), [false, true]);
  assert.equal(count.textContent, "显示 1 / 2 首");
  tags.value = "ラグ, +maki";
  run("updateTagFilter()");
  assert.ok(songs.every((song) => song.hidden));
  assert.equal(empty.hidden, false);
  tags.value = "maki";
  run("updateTagFilter()");
  assert.deepEqual(songs.map((song) => song.hidden), [true, false]);
  tags.value = "";
  run("updateTagFilter()");
  assert.ok(songs.every((song) => !song.hidden));
  assert.equal(songs[0].textContent, "18　ラグトレイン");
  assert.equal(run('songMatchesTitle("ラグトレイン", "  ﾗｸﾞ  ")'), true);
  assert.equal(run('songMatchesTitle("Song (album ver.)", "ALBUM")'), true);
});

function phoneLibrary() {
  const app = setup({ window: { matchMedia: () => ({ matches: false, addEventListener(type, handler) { this[type] = handler; } }) } });
  const { context, elements, run } = app;
  context.URL = URL;
  vm.runInContext(fs.readFileSync("js/songs.js", "utf8"), context);
  const songs = Array.from(run("SONGS"), song => ({ href: song.youtube, dataset: { songTitle: song.title, ...(song.mobileFeatured === true ? { mobileFeatured: "true" } : {}) }, _songTags: [], hidden: false }));
  const classes = new Map();
  elements.songs = { classList: { toggle: (name, state) => classes.set(name, state) } };
  elements[".song-library"] = { classList: { toggle() {} } };
  const input = elements["tag-filter-input"] = { value: "", focus() { this.focused = true; }, addEventListener() {} };
  const expand = elements["mobile-songs-expand"] = { hidden: true, attributes: {}, setAttribute(name, value) { this.attributes[name] = value; }, addEventListener(type, handler) { this[type] = handler; } };
  elements["tag-result-count"] = {};
  const sort = elements["song-sort"] = { value: "original" };
  const favorite = elements["favorites-filter"] = { pressed: false, getAttribute() { return String(this.pressed); } };
  context.document.querySelectorAll = selector => selector === ".song-scroll a" ? songs : [];
  const media = run("mobileSongsQuery");
  media.matches = true;
  run("renderSongs = () => true; initTagFilter()");
  return { ...app, songs, input, expand, sort, favorite, media, classes, visible: () => songs.filter(song => !song.hidden) };
}

test("phone song preview has six real songs and resizing restores the complete desktop library", () => {
  const app = phoneLibrary();
  assert.equal(app.visible().length, 6);
  assert.equal(app.expand.hidden, false);
  assert.equal(app.classes.get("song-library-expanded"), false);
  app.media.matches = false;
  app.media.change();
  assert.equal(app.visible().length, app.songs.length);
  assert.equal(app.expand.hidden, true);
  app.media.matches = true;
  app.media.change();
  assert.equal(app.visible().length, 6);
  app.expand.click();
  assert.equal(app.visible().length, app.songs.length);
  assert.equal(app.input.focused, true);
  app.run('currentLanguage = "ja"; updateTagLanguage()');
  assert.equal(app.visible().length, app.songs.length, "language changes keep the user's expanded library");
});

test("a phone search can find an unfeatured song and clearing it leaves the controls open", () => {
  const app = phoneLibrary();
  const unfeatured = app.songs.find(song => song.hidden);
  app.input.value = unfeatured.dataset.songTitle;
  app.run("updateTagFilter()");
  assert.ok(app.visible().includes(unfeatured));
  assert.equal(app.classes.get("song-library-expanded"), true);
  app.input.value = "";
  app.run("updateTagFilter()");
  assert.equal(app.visible().length, app.songs.length);
  assert.equal(app.classes.get("song-library-expanded"), true, "clearing a shared search must not hide the focused search box");
});

test("phone favorites and incoming sort reveal all eligible songs, including unfeatured ones", () => {
  const app = phoneLibrary();
  const unfeatured = app.songs.find(song => song.hidden);
  app.favorite.pressed = true;
  app.context.window.includeFavoriteSong = song => !app.favorite.pressed || song === unfeatured;
  app.run("updateTagFilter()");
  assert.deepEqual(app.visible(), [unfeatured]);
  assert.equal(app.classes.get("song-library-expanded"), true);
  app.favorite.pressed = false;
  app.run("updateTagFilter()");
  assert.equal(app.visible().length, app.songs.length);
  const sorted = phoneLibrary();
  sorted.sort.value = "popular";
  sorted.run("updateTagFilter()");
  assert.equal(sorted.visible().length, sorted.songs.length);
  assert.equal(sorted.classes.get("song-library-expanded"), true);
});
test("late load preserves old and newly posted messages", async () => {
  const { elements, context, run } = setup();
  elements["floating-wall"] = {};
  elements["message-name"] = { value: "tester" };
  elements["message-input"] = { value: "new message" };
  const rendered = new Map();
  context.capture = (message) => rendered.set(message.id, message);
  context.document.querySelectorAll = (selector) => selector === ".floating-message" ? [...rendered.keys()].map((id) => ({ disposeMessage() {
    rendered.delete(id);
  } })) : [];
  run("createFloatingMessage=capture");
  let finishLoad;
  context.fetch = (_, options) => options.method === "POST" ? Promise.resolve({ ok: true, json: async () => ({ comment: { id: 2, content: "new message" } }) }) : new Promise((resolve) => finishLoad = resolve);
  const loading = run("loadMessages()");
  await run("addMessage()");
  finishLoad({ ok: true, json: async () => ({ comments: [{ id: 1, content: "old message" }] }) });
  await loading;
  assert.deepEqual([...rendered.keys()], [1, 2]);
});
function cachedMessageWall() {
  const app = setup();
  let now = 1_000;
  app.context.Date = class extends Date { static now() { return now; } };
  app.elements["floating-wall"] = {};
  app.elements["message-name"] = { value: "tester" };
  app.elements["message-input"] = { value: "new message" };
  const rendered = new Map();
  app.context.capture = message => { rendered.set(message.id, message); };
  app.context.document.querySelectorAll = selector => selector === ".floating-message" ? [...rendered.keys()].map(id => ({
    dataset: { commentId: String(id) },
    disposeMessage() { rendered.delete(id); }
  })) : [];
  app.run("createFloatingMessage=capture");
  const posted = { id: 2, content: "new message" };
  const reply = comments => ({ ok: true, json: async () => ({ comments }) });
  return { ...app, rendered, posted, reply, setNow(value) { now = value; },
    async post() {
      app.context.fetch = async () => ({ ok: true, json: async () => ({ comment: posted }) });
      await app.run("addMessage()");
    },
    async load(comments) {
      app.context.fetch = async () => reply(comments);
      await app.run("loadMessages()");
    }
  };
}
test("recent successful posts survive later stale public lists, including after acknowledgment", async () => {
  const app = cachedMessageWall();
  await app.post();
  app.setNow(2_000);
  await app.load([{ id: 1 }]);
  assert.deepEqual([...app.rendered.keys()], [1, 2]);
  await app.load([app.posted, { id: 1 }]);
  assert.equal(app.run("pendingWallMessages.size"), 1, "one server acknowledgment cannot clear another instance's stale-cache protection");
  app.setNow(30_999);
  await app.load([{ id: 1 }]);
  assert.deepEqual([...app.rendered.keys()], [1, 2]);
  app.setNow(31_000);
  await app.load([{ id: 1 }]);
  assert.deepEqual([...app.rendered.keys()], [1], "a fresh read after the cache window may reflect deletion elsewhere");
  assert.equal(app.run("pendingWallMessages.size"), 0);
});
test("a read begun during the cache window preserves a post even when its response arrives later", async () => {
  const app = cachedMessageWall();
  await app.post();
  app.setNow(30_999);
  let finish;
  app.context.fetch = () => new Promise(resolve => { finish = resolve; });
  const loading = app.run("loadMessages()");
  app.setNow(40_000);
  finish(app.reply([{ id: 1 }]));
  await loading;
  assert.deepEqual([...app.rendered.keys()], [1, 2]);
  assert.equal(app.run("pendingWallMessages.size"), 0, "expired protection is released after resolving the old read");
});
test("concurrent post protection survives a slow pre-post read beyond the cache window", async () => {
  const app = cachedMessageWall();
  let finish;
  app.context.fetch = () => new Promise(resolve => { finish = resolve; });
  const loading = app.run("loadMessages()");
  await app.post();
  app.setNow(40_000);
  finish(app.reply([{ id: 1 }]));
  await loading;
  assert.deepEqual([...app.rendered.keys()], [1, 2]);
  assert.equal(app.run("pendingWallMessages.size"), 0);
});
test("deleting a recent post removes cache protection and stale responses cannot restore it", async () => {
  const app = cachedMessageWall();
  await app.post();
  app.context.window.removeWallMessage(app.posted.id);
  assert.equal(app.run("pendingWallMessages.size"), 0);
  await app.load([app.posted, { id: 1 }]);
  assert.deepEqual([...app.rendered.keys()], [1]);
});
test("failed load shows retry and successful retry clears it", async () => {
  const { elements, context, run } = setup();
  elements["floating-wall"] = {};
  const status = elements["message-load-status"] = {};
  const retry = elements["message-retry"] = {};
  context.fetch = async () => {
    throw Error("offline");
  };
  await run("loadMessages()");
  assert.equal(retry.hidden, false);
  assert.match(status.textContent, /加载失败/);
  run('currentLanguage="en"; updateMessageLoadStatus()');
  assert.match(status.textContent, /Could not load/);
  context.fetch = async () => ({ ok: true, json: async () => ({ comments: [] }) });
  await run("loadMessages()");
  assert.equal(retry.hidden, true);
  assert.match(status.textContent, /No messages yet/);
});
test("invalid post response preserves the draft and unlocks submission", async () => {
  const { elements, context, run, events } = setup();
  elements["message-name"] = { value: "tester" };
  elements["message-input"] = { value: "keep this draft" };
  const button = elements[".message-box button"] = {};
  context.fetch = async () => ({ ok: true, json: async () => ({}) });
  await run("addMessage()");
  assert.equal(elements["message-input"].value, "keep this draft");
  assert.equal(elements["message-name"].value, "tester");
  assert.equal(button.disabled, false);
  assert.ok(events.length);
});
test("older failed loads cannot overwrite a newer successful load", async () => {
  const { elements, context, run } = setup();
  elements["floating-wall"] = {};
  const status = elements["message-load-status"] = {};
  const retry = elements["message-retry"] = {};
  let rejectOld;
  context.fetch = () => new Promise((_, reject) => { rejectOld = reject; });
  const oldLoad = run("loadMessages()");
  context.fetch = async () => ({ ok: true, json: async () => ({ comments: [] }) });
  await run("loadMessages()");
  rejectOld(Error("old network failure"));
  await oldLoad;
  assert.match(status.textContent, /还没有留言/);
  assert.equal(retry.hidden, true);
});
test("auth blocks duplicate requests and mode changes until the request finishes", async () => {
  const elements = {
    "auth-email": { value: "test@example.com", focus() {} },
    "auth-password": { value: "test-password" },
    "auth-submit": {},
    "auth-error": {}
  };
  let requests = 0;
  let finish;
  const context = {
    URL, URLSearchParams, SuperTokens: { init() {} }, EmailPassword: { init() {} }, Session: { init() {} },
    window: {
      APP_CONFIG: { apiDomain: "http://localhost:3001" },
      location: new URL("http://localhost:5500/"),
      history: { state: null, replaceState() {} },
      addEventListener() {}
    },
    document: { getElementById: id => elements[id], querySelector() {}, addEventListener() {} },
    localStorage: { getItem: () => "zh" }, console,
    signIn: () => { requests++; return new Promise(resolve => { finish = resolve; }); }
  };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync("js/i18n.js", "utf8"), context);
  vm.runInContext(fs.readFileSync("tools/auth-src.js", "utf8").replace(/^import .*;\n/gm, ""), context);
  const run = code => vm.runInContext(code, context);
  const first = run("submitAuth()");
  await run("submitAuth()");
  run("switchAuthMode()");
  await run("openAuthModal()");
  assert.equal(requests, 1);
  assert.equal(run("authMode"), "signin");
  assert.equal(elements["auth-submit"].disabled, true);
  finish({ status: "WRONG_CREDENTIALS_ERROR" });
  await first;
  assert.equal(elements["auth-submit"].disabled, false);
  assert.match(elements["auth-error"].innerText, /邮箱或密码错误/);
  run("switchAuthMode()");
  assert.equal(run("authMode"), "signup");
  assert.equal(elements["auth-password"].autocomplete, "new-password");
});
test("a delayed wall refresh cannot bring back a deleted message", async () => {
  const { elements, context, run } = setup();
  elements["floating-wall"] = {};
  const rendered = [];
  context.capture = message => rendered.push(message.id);
  run("createFloatingMessage=capture");
  let finish;
  context.fetch = () => new Promise(resolve => { finish = resolve; });
  const pending = run("loadMessages()");
  context.window.removeWallMessage(1);
  finish({ ok: true, json: async () => ({ comments: [{ id: 1 }, { id: 2 }] }) });
  await pending;
  assert.deepEqual(rendered, [2]);
});

test("mobile backgrounds load numbered portrait files and never use desktop images", async () => {
  const paths = [];
  const query = { matches: true, addEventListener() {} };
  const { elements, run } = setup({
    window: { matchMedia: () => query, MOBILE_BACKGROUNDS: { folder: "images/hero-mobile/", extensions: ["png", "jpg"], maxImages: 3 } },
    Image: class {
      set src(path) {
        paths.push(path);
        this.naturalWidth = 1080;
        this.naturalHeight = 1920;
        queueMicrotask(() => /00[12]\.jpg$/.test(path) ? this.onload?.() : this.onerror?.());
      }
    }
  });
  const slide = elements["hero-slide"] = { removeAttribute(name) { delete this[name]; } };
  await run("discoverHeroImages()");
  assert.equal(slide.src, "images/hero-mobile/001.jpg");
  assert.equal(slide.hidden, false);
  await run("changeHeroSlide()");
  assert.equal(slide.src, "images/hero-mobile/002.jpg");
  await run("changeHeroSlide()");
  assert.equal(slide.src, "images/hero-mobile/001.jpg");
  assert.ok(paths.every(path => path.startsWith("images/hero-mobile/")));
  query.matches = false;
  await run("discoverHeroImages()");
  assert.equal(slide.src, "images/optimized/hero/001.webp");
});

test("an empty mobile folder leaves the image hidden without falling back to desktop", async () => {
  const { elements, run } = setup({
    window: { matchMedia: () => ({ matches: true, addEventListener() {} }), MOBILE_BACKGROUNDS: { folder: "images/hero-mobile/", extensions: ["png"], maxImages: 99 } },
    Image: class { set src(path) { queueMicrotask(() => this.onerror()); } }
  });
  const slide = elements["hero-slide"] = { removeAttribute(name) { delete this[name]; } };
  await run("discoverHeroImages()");
  assert.equal(slide.hidden, true);
  assert.equal(slide.src, undefined);
  await run("changeHeroSlide()");
  assert.equal(slide.src, undefined);
});

test("language switching cycles through Chinese, English, and Japanese and saves the selection", () => {
  const { run, context } = setup();
  const saved = [];
  context.localStorage.setItem = (key, value) => saved.push([key, value]);
  run('updateTagLanguage = () => {}; toggleLanguage()');
  assert.equal(context.document.documentElement.lang, "en");
  run('toggleLanguage()');
  assert.equal(context.document.documentElement.lang, "ja");
  run('toggleLanguage()');
  assert.equal(context.document.documentElement.lang, "zh-CN");
  assert.deepEqual(saved, [["language", "en"], ["language", "ja"], ["language", "zh"]]);
});

test('mobile image manifest skips failed images without losing later backgrounds', async () => {
  const { elements, run } = setup({
    window: { matchMedia: () => ({ matches: true, addEventListener() {} }), MOBILE_BACKGROUNDS: { folder: 'images/hero-mobile/', files: ['001.jpg', '002.jpg', '003.jpg'] } },
    Image: class {
      set src(path) {
        this.naturalWidth = 1080;
        this.naturalHeight = 1920;
        queueMicrotask(() => path.endsWith('001.jpg') ? this.onerror?.() : this.onload?.());
      }
    }
  });
  const slide = elements['hero-slide'] = { removeAttribute(name) { delete this[name]; } };
  await run('discoverHeroImages()');
  assert.equal(slide.src, 'images/hero-mobile/002.jpg');
  await run('changeHeroSlide()');
  assert.equal(slide.src, 'images/hero-mobile/003.jpg');
});

test('failed background loading retains current image and retries only once', async () => {
  let attempts = 0;
  const { elements, run } = setup({ Image: class { set src(path) { attempts++; queueMicrotask(() => this.onerror?.()); } } });
  const slide = elements['hero-slide'] = { src: 'images/hero/001.png' };
  await run('changeHeroSlide()');
  assert.equal(slide.src, 'images/hero/001.png');
  assert.equal(run('currentSlide'), 0);
  assert.equal(attempts, 2);
});

test('a pending background switch cannot overwrite a responsive layout change', async () => {
  const pending = [];
  const query = { matches: false, addEventListener() {} };
  const { elements, run } = setup({ window: { matchMedia: () => query }, Image: class { set src(path) { pending.push(this); } } });
  const slide = elements['hero-slide'] = { src: 'images/hero/001.png', removeAttribute(name) { delete this[name]; } };
  const switching = run('changeHeroSlide()');
  query.matches = true;
  await run('discoverHeroImages()');
  pending[0].onload();
  await switching;
  assert.equal(slide.hidden, true);
  assert.equal(slide.src, undefined);
});

test("English validation failures do not expose untranslated server messages", () => {
  const { run, context } = setup();
  context.result = { error: "昵称不能超过 30 个字符" };
  run('currentLanguage="en"');
  assert.equal(run('commentErrorMessage(result, { status: 400 })'), 'Please check your input and message length.');
});

test("unicodeLength aligns frontend limits with backend Array.from code points", () => {
  const { run, elements } = setup();
  assert.equal(run('unicodeLength("hi")'), 2);
  assert.equal(run('unicodeLength("👍")'), 1);
  assert.equal(run('unicodeLength("👨‍👩‍👧‍👦")'), Array.from("👨‍👩‍👧‍👦").length);
  assert.equal(run('MAX_NICKNAME_LENGTH'), 30);
  assert.equal(run('MAX_COMMENT_LENGTH'), 500);
  elements["message-name"] = { value: "👍".repeat(31) };
  elements["message-input"] = { value: "🎵".repeat(501) };
  run("enforceCommentFieldLimits(document.getElementById('message-name'), document.getElementById('message-input'))");
  assert.equal(elements["message-name"].value, "👍".repeat(30));
  assert.equal(elements["message-input"].value, "🎵".repeat(500));
  assert.equal(Array.from(elements["message-name"].value).length, 30);
  assert.equal(Array.from(elements["message-input"].value).length, 500);
});

test("mobile manifest opens the first optimized image and preloads only the next", async () => {
  let requests = 0;
  const { run, elements } = setup({
    window: { matchMedia: () => ({ matches: true, addEventListener() {} }), MOBILE_BACKGROUNDS: { lazy: true, folder: "images/optimized/hero-mobile/", files: ["001.webp", "002.webp"] } },
    Image: class { constructor() { requests++; } set src(path) { queueMicrotask(() => this.onload?.()); } }
  });
  elements["hero-slide"] = { removeAttribute() {} };
  await run("discoverHeroImages()");
  assert.equal(requests, 1);
  assert.equal(elements["hero-slide"].src, "images/optimized/hero-mobile/001.webp");
  assert.equal(run("heroImages.length"), 2);
});

test("mobile hero keeps its preloaded cache version through initialization, cycling and viewport changes", async () => {
  const html = fs.readFileSync("index.html", "utf8");
  const initialSource = html.match(/id="hero-mobile-source"[^>]*srcset="([^"]+)"/)[1];
  const preload = html.match(/rel="preload" as="image" href="([^"]+)"[^>]*media="\(max-width: 700px\)/)[1];
  assert.equal(initialSource, preload);
  const query = { matches: true, addEventListener() {} };
  const { run, elements, context } = setup({
    window: { location: { hostname: "osagechan.top" }, matchMedia: () => query },
    Image: class { set src(value) { queueMicrotask(() => this.onload?.()); } }
  });
  vm.runInContext(fs.readFileSync("js/config.js", "utf8"), context);
  const slide = elements["hero-slide"] = { removeAttribute() {} };
  const pictureSource = elements["hero-mobile-source"] = { srcset: initialSource };
  await run("discoverHeroImages()");
  assert.equal(slide.src, preload, "initialization must reuse the preloaded URL");
  assert.equal(pictureSource.srcset, preload);
  const count = run("heroImages.length");
  for (let i = 0; i < count; i++) await run("changeHeroSlide()");
  assert.equal(slide.src, preload, "cycling back must not reuse the old unversioned image");
  query.matches = false;
  await run("discoverHeroImages()");
  query.matches = true;
  await run("discoverHeroImages()");
  assert.equal(slide.src, preload, "returning to mobile must preserve the image version");
  assert.equal(pictureSource.srcset, preload);
});

test("static wall messages do not allocate animations or overlapping tracks", () => {
  const { run, context, elements, messages } = setup();
  elements["floating-wall"] = { appendChild(element) { element.isConnected = true; messages.push(element); } };
  context.document.createElement = () => ({ dataset: {}, style: {}, animate() { throw new Error("Static mode must not animate"); } });
  run('wallStatic=true; createFloatingMessage({id:1,nickname:"站员",content:"安静阅读"})');
  assert.equal(messages.length, 1);
  assert.equal(messages[0].textContent, "站员： 安静阅读");
  assert.equal(run("messageTracks.length"), 0);
});

test("inline message validation keeps focus on the empty field without a blocking alert", async () => {
  const { run, elements, events } = setup();
  let focused = false;
  elements["message-name"] = { value: "", focus() { focused = true; } };
  elements["message-input"] = { value: "draft" };
  elements["message-submit-status"] = { dataset: {} };
  await run("addMessage()");
  assert.equal(elements["message-submit-status"].textContent, "请输入昵称。");
  assert.equal(focused, true);
  assert.equal(events.length, 0);
});

test("member rate-limit and comment-cap codes are localized in zh, en and ja", () => {
  const { run, context } = setup();
  const cases = {
    MEMBER_RATE_LIMITED: { status: 429, zh: "登录用户每小时最多留言 20 条，请稍后再试", en: "Signed-in members can post up to 20 messages per hour. Please try again later.", ja: "ログインユーザーは1時間に20件まで投稿できます。しばらくしてからお試しください。" },
    MEMBER_COMMENT_CAP: { status: 409, zh: "每个账号最多保留 100 条留言，请先删除旧留言", en: "Each account can keep up to 100 messages. Please delete some older ones first.", ja: "1アカウントにつき保存できるメッセージは100件までです。古いメッセージを削除してからお試しください。" }
  };
  for (const [code, expected] of Object.entries(cases)) {
    context.result = { error: "server text", code };
    context.response = { status: expected.status };
    for (const language of ["zh", "en", "ja"]) {
      run(`currentLanguage=${JSON.stringify(language)}`);
      assert.equal(run("commentErrorMessage(result, response)"), expected[language], `${code} ${language}`);
    }
  }
});

test("the identity 503 response matches its Chinese UI text and keeps English and Japanese translations", async () => {
  const { createClientIdentity } = await import("../../backend/client-identity.mjs");
  const identity = createClientIdentity({ clientIp: () => "0.0.0.0", isBackupPath: () => false,
    verifySession: () => (_req, _res, next) => next() });
  const body = await new Promise((resolve, reject) => identity({ method: "POST", url: "/api/comments" }, {
    setHeader() {}, status(code) { assert.equal(code, 503); return this; }, json: resolve
  }, reject));
  assert.equal(body.error, "暂时无法识别访客来源，请稍后重试。");
  assert.equal(body.code, "CLIENT_IDENTITY_UNAVAILABLE");
  const { run, context } = setup();
  context.result = body;
  context.response = { status: 503 };
  for (const [language, expected] of Object.entries({ zh: body.error,
    en: "Your request source could not be identified. Please try again later.",
    ja: "アクセス元を確認できません。しばらくしてから再試行してください。" })) {
    run(`currentLanguage=${JSON.stringify(language)}`);
    assert.equal(run("commentErrorMessage(result, response)"), expected);
  }
});

test("unknown comment errors fall back to localized generic text", () => {
  const { run, context } = setup();
  context.result = { error: "某个未知的服务器错误", code: "SOMETHING_NEW" };
  context.response = { status: 409 };
  run('currentLanguage="en"');
  assert.equal(run("commentErrorMessage(result, response)"), "Failed to post your message. Please try again.");
  run('currentLanguage="ja"');
  assert.equal(run("commentErrorMessage(result, response)"), "メッセージを投稿できませんでした。");
  run('currentLanguage="zh"');
  assert.equal(run("commentErrorMessage(result, response)"), "留言发布失败。");
});

test("a 429 without a known code gets a rate-limit message in every language", () => {
  const { run, context } = setup();
  context.result = null;
  context.response = { status: 429 };
  run('currentLanguage="en"');
  assert.equal(run("commentErrorMessage(result, response)"), "Too many requests. Please try again later.");
  run('currentLanguage="ja"');
  assert.equal(run("commentErrorMessage(result, response)"), "投稿が多すぎます。しばらくしてから再試行してください。");
  run('currentLanguage="zh"');
  assert.equal(run("commentErrorMessage(result, response)"), "请求过于频繁，请稍后再试。");
});

test("unknown 400 and 413 comment responses keep input guidance localized without server text", () => {
  const { run, context } = setup();
  for (const status of [400, 413]) {
    context.response = { status };
    for (const result of [null, {}, { code: "NEW_ERROR", error: "internal English server detail" }]) {
      context.result = result;
      for (const [language, expected] of Object.entries({ zh: "请检查输入内容和留言长度。", en: "Please check your input and message length.", ja: "入力内容または文字数を確認して、もう一度お試しください。" })) {
        run(`currentLanguage=${JSON.stringify(language)}`);
        assert.equal(run("commentErrorMessage(result, response)"), expected, `${status} ${language}`);
      }
    }
  }
});

test("a gateway 429 with an empty body shows the localized rate-limit text after submitting", async () => {
  const { elements, context, run, events } = setup();
  elements["message-name"] = { value: "tester" };
  elements["message-input"] = { value: "hello" };
  elements[".message-box button"] = {};
  run("createFloatingMessage=()=>{}");
  const gateway429 = () => ({ ok: false, status: 429, headers: { get: () => null }, json: async () => { throw new SyntaxError("Unexpected end of JSON input"); }, text: async () => "" });
  context.fetch = async () => gateway429();
  run('currentLanguage="en"');
  await run("addMessage()");
  assert.equal(events.at(-1), "Too many requests. Please try again later.");
  run('currentLanguage="ja"');
  await run("addMessage()");
  assert.equal(events.at(-1), "投稿が多すぎます。しばらくしてから再試行してください。");
  run('currentLanguage="zh"');
  await run("addMessage()");
  assert.equal(events.at(-1), "请求过于频繁，请稍后再试。");
});

test("submission never surfaces a raw Error message", async () => {
  const { elements, context, run, events } = setup();
  elements["message-name"] = { value: "tester" };
  elements["message-input"] = { value: "hello" };
  elements[".message-box button"] = {};
  run("createFloatingMessage=()=>{}");
  context.fetch = async () => ({ ok: true, json: async () => { throw new RangeError("internal parser detail"); } });
  run('currentLanguage="en"');
  await run("addMessage()");
  assert.equal(events.at(-1), "Failed to post your message.");
  run('currentLanguage="ja"');
  context.fetch = async () => ({ ok: false, status: 409, json: async () => ({ error: "每个账号最多保留 100 条留言，请先删除旧留言", code: "MEMBER_COMMENT_CAP" }) });
  await run("addMessage()");
  assert.equal(events.at(-1), "1アカウントにつき保存できるメッセージは100件までです。古いメッセージを削除してからお試しください。");
  const source = fs.readFileSync("script.js", "utf8");
  assert.doesNotMatch(source, /console\.log\(/, "no leftover console.log in script.js");
  assert.doesNotMatch(source, /:\s*error\.message\)/, "raw error.message must not reach the UI");
});

test("maintenance mode 503 COMMENTS_READ_ONLY shows localized retry guidance across zh, en and ja (audit P3-13)", () => {
  const { run, context } = setup();
  context.result = { error: "留言维护中，请稍后再试", code: "COMMENTS_READ_ONLY" };

  context.response = { status: 503, headers: { get: name => (name === "Retry-After" ? "300" : null) } };
  for (const [language, expected] of Object.entries({
    zh: "留言墙维护中，暂时无法发布留言，请约 5 分钟后再试。",
    en: "The message wall is under maintenance and temporarily read-only. Please try again in about 5 minutes.",
    ja: "メッセージウォールはメンテナンス中のため一時的に投稿できません。約 5 分後にもう一度お試しください。"
  })) {
    run(`currentLanguage=${JSON.stringify(language)}`);
    assert.equal(run("commentErrorMessage(result, response)"), expected);
  }

  context.response = { status: 503, headers: { get: name => (name === "Retry-After" ? "45" : null) } };
  for (const [language, expected] of Object.entries({
    zh: "留言墙维护中，暂时无法发布留言，请约 45 秒后再试。",
    en: "The message wall is under maintenance and temporarily read-only. Please try again in about 45 seconds.",
    ja: "メッセージウォールはメンテナンス中のため一時的に投稿できません。約 45 秒後にもう一度お試しください。"
  })) {
    run(`currentLanguage=${JSON.stringify(language)}`);
    assert.equal(run("commentErrorMessage(result, response)"), expected);
  }

  context.response = { status: 503, headers: { get: () => null } };
  for (const [language, expected] of Object.entries({
    zh: "留言墙维护中，暂时无法发布留言，请稍后再试。",
    en: "The message wall is under maintenance and temporarily read-only. Please try again later.",
    ja: "メッセージウォールはメンテナンス中のため一時的に投稿できません。しばらくしてからもう一度お試しください。"
  })) {
    run(`currentLanguage=${JSON.stringify(language)}`);
    assert.equal(run("commentErrorMessage(result, response)"), expected);
  }
});

test("addMessage during maintenance preserves draft inputs, unlocks button, and never auto-retries (audit P3-13)", async () => {
  const { elements, context, run } = setup();
  elements["message-name"] = { value: "rain" };
  elements["message-input"] = { value: "keep my draft" };
  const button = elements[".message-box button"] = { disabled: false };
  const status = elements["message-submit-status"] = { dataset: {} };
  let fetchCalls = 0;
  context.fetch = async () => {
    fetchCalls++;
    return {
      ok: false,
      status: 503,
      headers: { get: name => (name === "Retry-After" ? "300" : null) },
      json: async () => ({ error: "留言维护中，请稍后再试", code: "COMMENTS_READ_ONLY" })
    };
  };
  run('currentLanguage="zh"');
  await run("addMessage()");
  assert.equal(fetchCalls, 1);
  assert.equal(status.textContent, "留言墙维护中，暂时无法发布留言，请约 5 分钟后再试。");
  assert.equal(elements["message-name"].value, "rain");
  assert.equal(elements["message-input"].value, "keep my draft");
  assert.equal(button.disabled, false);
});
