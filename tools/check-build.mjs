import { readFile, readdir, stat, lstat } from "node:fs/promises";
import path from "node:path";
import vm from "node:vm";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { loopbackCspSources } from "./net-guards.mjs";
import { readXPostsArchive, findUnreferencedXPostShards } from "./x-posts-data.mjs";
import { readXTranslations } from "./x-translations.mjs";
import { newestSongRelease } from "./calendar-song.mjs";
import { songPageName, validateSongRedirects } from "./song-archive.mjs";
import { createHash } from "node:crypto";

// Local references in built HTML: src/href values plus every URL inside srcset candidate lists.
function htmlReferences(html) {
  const refs = [...html.matchAll(/(?:src|href)="([^"]+)"/gu)].map(match => match[1]);
  for (const match of html.matchAll(/\bsrcset="([^"]*)"/gu)) {
    for (const candidate of match[1].split(",")) {
      const url = candidate.trim().split(/\s+/u)[0];
      if (url) refs.push(url);
    }
  }
  return refs;
}
const root = fileURLToPath(new URL("../dist/", import.meta.url));
assert.ok((await lstat(path.resolve(root))).isDirectory(), "Refusing symlink or non-regular build root");
assert.ok((await lstat(path.join(root, "index.html"))).isFile(), "Refusing symlink or non-regular build entry");
const html = await readFile(path.join(root, "index.html"), "utf8");
// A referenced asset must resolve to a file inside dist/, never a sibling or parent path.
function distFile(reference) {
  let decoded;
  try { decoded = decodeURIComponent(reference); } catch { assert.fail(`Undecodable asset reference: ${reference}`); }
  const resolved = path.resolve(root, decoded.replace(/^\/+/u, ""));
  const relative = path.relative(root, resolved);
  assert.ok(relative && !relative.startsWith("..") && !path.isAbsolute(relative), `Asset reference escapes dist: ${reference}`);
  return resolved;
}
let bytes = 0, archiveBytes = 0, englishComicBytes = 0;
const englishComicFiles = [];
// The growing archive and the English comic editions have their own budgets so
// the 12 MiB guard on the rest of the public build stays tight.
const SONG_PAGE = /^song-[A-Za-z0-9_-]{11}\.html$/u;
const ARCHIVE_PAGE = /^updates(?:-(?:inabakumori|nknk))?(?:-page-[0-9]+)?\.html$/u;
async function checkFolder(folder) {
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    const name = path.relative(root, path.join(folder, entry.name));
    assert.ok(entry.isDirectory() || entry.isFile(), `Refusing symlink or non-regular build path: ${name}`);
    if (entry.name.startsWith(".") && !(folder === root && entry.isFile() && entry.name === ".nojekyll")) {
      throw new Error(`refusing to publish hidden path: ${name}`);
    }
    assert.ok(!/(^|\/)(backend|tools|docs|data|node_modules|trusted-read[^/]*|\.git|\.env)/i.test(name), `Private file in build: ${name}`);
    assert.ok(!/\.(db|mjs|map|md)$/i.test(name), `Non-public file in build: ${name}`);
    if (entry.isDirectory()) await checkFolder(path.join(folder, entry.name));
    else {
      const size = (await stat(path.join(folder, entry.name))).size;
      // Song pages grow with the archive too, so they share its budget.
      if (folder === root && (ARCHIVE_PAGE.test(entry.name) || SONG_PAGE.test(entry.name))) archiveBytes += size;
      else if (name.startsWith("images/nknk-comics-en/")) {
        const comic = /^images\/nknk-comics-en\/([0-9]{2,4})\.webp$/u.exec(name);
        assert.ok(comic, `Unexpected English comic asset: ${name}`);
        englishComicFiles.push(comic[1]);
        englishComicBytes += size;
      } else bytes += size;
      if (name.endsWith(".js")) new vm.Script(await readFile(path.join(root, name), "utf8"), { filename: name });
    }
  }
}
await checkFolder(root);
for (const value of htmlReferences(html)) {
  if (/^(https?:|mailto:|#)/.test(value)) continue;
  const file = value.split(/[?#]/u)[0];
  assert.ok((await stat(distFile(file))).isFile(), `Missing asset: ${file}`);
}
const csp = html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]*)"/)?.[1];
assert.ok(csp, "Production CSP meta missing");
assert.match(csp, /connect-src 'self' https:\/\/inabakumori-backend\.vercel\.app/, "Production CSP must allow the Vercel API");
// Always enforced, whatever the environment: a published CSP never reaches a loopback service.
assert.deepEqual(loopbackCspSources(csp), [], "Production CSP must not allow local development APIs (dist came from build:local/preview? run npm run build)");
assert.doesNotMatch(csp, /localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0/iu, "Production CSP must not name a loopback host");
// Positive allowlist instead of a blocklist of spellings: the build cannot resolve DNS, so a
// public name that resolves to loopback (localtest.me, *.nip.io, ...) would otherwise ship.
const CONNECT_SRC_ALLOWED = new Set(["'self'", "https://inabakumori-backend.vercel.app"]);
for (const source of (/connect-src([^;]*)/u.exec(csp)?.[1] ?? "").trim().split(/\s+/u).filter(Boolean)) {
  assert.ok(CONNECT_SRC_ALLOWED.has(source), `Unexpected connect-src source: ${source}`);
}
assert.match(html, /src="js\/auth-loader\.js\?v=[a-f0-9]{12}"/u, "Homepage must fingerprint its small auth loader");
assert.doesNotMatch(html, /<script[^>]*src="js\/auth\.js/u, "The heavy auth bundle must load only when needed");
const authLoader = await readFile(path.join(root, "js/auth-loader.js"), "utf8");
const authBundle = await readFile(path.join(root, "js/auth.js"));
assert.equal(authLoader.match(/["']\.\/auth\.js\?v=([a-f0-9]{12})["']/u)?.[1],
  createHash("sha256").update(authBundle).digest("hex").slice(0, 12), "Lazy auth import must fingerprint the actual published bundle");
assert.match(html, /<link rel="canonical" href="https:\/\/osagechan\.top\/"\/>/, "canonical must point at the custom domain");
assert.ok(!html.includes("9178osage.github.io"), "old GitHub Pages URL must not remain in index.html");
assert.equal((await readFile(path.join(root, "CNAME"), "utf8")).trim(), "osagechan.top", "dist/CNAME must name the custom domain");
const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]);
assert.equal(ids.length, new Set(ids).size, "Duplicate HTML IDs");
for (const match of html.matchAll(/href="#([^"]+)"/g)) assert.ok(ids.includes(match[1]), `Missing anchor ${match[1]}`);
const songsSource = await readFile(path.join(root, "js/songs.js"), "utf8");
const songContext = vm.createContext({});
vm.runInContext(songsSource, songContext);
assert.doesNotMatch(html, /[?&](?:si|feature|pp)=/u, "Published links must not carry share-tracking parameters");
assert.doesNotMatch(songsSource, /[?&]si=/u, "Song data must not carry share-tracking parameters");
assert.equal([...html.matchAll(/data-song-title=/g)].length, vm.runInContext("SONGS.length", songContext), "Songs must be pre-rendered");
// Phones show first the songs that js/songs.js flags with mobileFeatured: the pre-rendered list must
// carry exactly those marks, in song order, so it agrees with what script.js renders afterwards.
const renderedFeatured = [...html.matchAll(/<a\b[^>]*\bdata-song-title=[^>]*>/gu)].map(([tag]) => /\sdata-mobile-featured="true"[\s>]/u.test(tag));
assert.deepEqual(renderedFeatured, Array.from(vm.runInContext("SONGS", songContext), song => song.mobileFeatured === true), "Pre-rendered data-mobile-featured marks must match mobileFeatured in js/songs.js");
// The phone intro's song count is generated from the same flags (build-site fails without its
// placeholder); every language must state that count.
const featuredCount = renderedFeatured.filter(Boolean).length;
const introTags = html.match(/<p class="mobile-song-intro"[^>]*>[^<]*<\/p>/gu) ?? [];
assert.ok(introTags.length <= 1, "The home page must have at most one mobile song intro");
if (introTags.length) assert.deepEqual([...introTags[0].matchAll(/从这 (\d+) 首|この(\d+)曲/gu)].map(match => Number(match[1] ?? match[2])), [featuredCount, featuredCount, featuredCount], "The mobile song intro must state the mobileFeatured count");
const metadata = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
assert.equal(JSON.parse(metadata[1])["@type"], "WebSite");
const manifest = JSON.parse(await readFile(path.join(root, "site.webmanifest"), "utf8"));
for (const icon of manifest.icons) await stat(distFile(icon.src.split("?")[0]));

const nknkSource = await readFile(path.join(root, "js/nknk-gallery.js"), "utf8");
const nknkContext = vm.createContext({});
vm.runInContext(nknkSource, nknkContext);
const nknk = vm.runInContext("NKNK_GALLERY", nknkContext);
assert.ok(Array.isArray(nknk) && nknk.length > 0, "NKNK gallery must be present");
assert.equal(nknk.length, new Set(nknk.map(item => item.id)).size, "NKNK gallery ids must be unique");
for (const item of nknk) {
  assert.equal(item.id, Number(item.id));
  await stat(distFile(item.thumb));
  await stat(distFile(item.full));
}
assert.ok(html.includes('id="nknk-gallery"'), "NKNK gallery mount missing");
assert.ok(html.includes('id="nknk-lightbox"'), "NKNK lightbox missing");
assert.ok(!html.includes('id="nknk-gallery-more"'), "NKNK load-more should be removed");
assert.match(html, /<div class="artwork-heading">\s*<h2 id="artwork-title"[^>]*>[^<]*<\/h2>\s*<a class="artwork-comics-link" href="nknk-comics\.html">/u,
  "The comics reader link must sit next to the NKNK heading");
const comicsHtml = await readFile(distFile("nknk-comics.html"), "utf8");
assert.doesNotMatch(comicsHtml, /<!-- NKNK-COMICS:/u, "The comics reader must be pre-rendered");
assert.match(comicsHtml, /href="index\.html#artwork"/u, "The comics reader must link back to NKNK");
const comicNumbers = [...comicsHtml.matchAll(/<section class="comic-strip" id="comic-([0-9]+)"/gu)].map(match => match[1]);
const comicIndex = [...comicsHtml.matchAll(/href="#comic-([0-9]+)"/gu)].map(match => match[1]);
const comicImages = [...comicsHtml.matchAll(/<img src="images\/optimized\/nknk-comics\/([0-9]+)\.webp"/gu)].map(match => match[1]);
const comicPictureImages = [...comicsHtml.matchAll(/<img data-comic-src="images\/optimized\/nknk-comics\/([0-9]+)\.webp"/gu)].map(match => match[1]);
const englishComics = [...comicsHtml.matchAll(/<source data-comic-english media="not all" srcset="images\/nknk-comics-en\/([0-9]+)\.webp" width="[1-9][0-9]*" height="[1-9][0-9]*"/gu)].map(match => match[1]);
assert.ok(comicNumbers.length > 0 && new Set(comicNumbers).size === comicNumbers.length, "The comics reader needs distinct comic IDs");
assert.deepEqual(comicIndex, comicNumbers, "The comics index must link to each strip in order");
assert.deepEqual(comicImages, comicNumbers, "Each strip must have its pre-rendered image");
assert.deepEqual(comicPictureImages, comicNumbers, "Each comic strip picture must defer Japanese img src until language is resolved");
for (const [pictureMarkup] of comicsHtml.matchAll(/<picture\b[^>]*>[\s\S]*?<\/picture>/gu)) {
  assert.doesNotMatch(pictureMarkup, /(?:^|[\s<])src=/u, "Comic <picture> must not ship a static img src that preloads Japanese before English is selected");
}
assert.deepEqual(englishComics, comicNumbers, "Each strip must have an English image for the English reader");
assert.deepEqual(englishComicFiles.sort(), [...comicNumbers].sort(), "Published English comic images must match the reader");
for (const value of htmlReferences(comicsHtml)) {
  if (/^(https?:|#)/u.test(value)) continue;
  assert.ok((await stat(distFile(value.split(/[?#]/u)[0]))).isFile(), `Missing comics reference: ${value}`);
}
const updatesHtml = await readFile(path.join(root, "updates.html"), "utf8");
assert.ok(html.includes('id="updates"'), "Homepage must include the updates section");
assert.ok(html.indexOf('id="intro"') < html.indexOf('id="updates"'), "Homepage intro must precede updates");
assert.match(html, /href="#updates"/u, "Homepage navigation must open its own updates section");
assert.doesNotMatch(html, /<!-- (?:HOME-UPDATES|X-POSTS):/u, "Homepage updates must be pre-rendered");
assert.doesNotMatch(html, /home-works-log|class="(?:update-item|source-status)"|js\/home-updates\.js|name="creator-updates-version"/u, "Homepage must not include the retired works log");
assert.ok(!(await readdir(path.join(root, "js"))).includes("home-updates.js"), "Retired homepage works script must not be published");
{
  const xHome = html.slice(html.indexOf("data-x-posts-home"), html.indexOf("</section>", html.indexOf('class="x-posts-feed"')));
  const order = ["data-x-home-count", "data-x-archive-link", 'class="x-posts-feed"'].map(marker => xHome.indexOf(marker));
  assert.ok(order[0] >= 0 && order.every((index, i) => index > (order[i - 1] ?? -1)), "Homepage archive link must sit inside the X section, between the post count and the feed");
}
const creatorUpdates = JSON.parse(await readFile(path.resolve(root, "../data/creator-updates.json"), "utf8"));
const worksCount = creatorUpdates.items.length;
assert.equal([...updatesHtml.matchAll(/class="update-item"/gu)].length, worksCount, "The archive must contain the full works snapshot");
const visibleArticles = className => [...html.matchAll(/<article\b([^>]*)>/gu)].filter(([, attributes]) => attributes.includes(`class="${className}"`) && !/(?:^|\s)hidden(?:\s|=|$)/u.test(attributes));
const xArchive = await readXPostsArchive(path.resolve(root, ".."));
const unreferencedShards = await findUnreferencedXPostShards(path.resolve(root, ".."));
assert.deepEqual(unreferencedShards, [], `Unreferenced X post shard(s) in data/x-posts: ${unreferencedShards.join(", ")}`);
const xVersion = createHash("sha256").update(JSON.stringify(xArchive)).digest("hex");
const posts = [...xArchive.items].sort((a, b) => b.publishedAt.localeCompare(a.publishedAt) || (BigInt(a.id) > BigInt(b.id) ? -1 : BigInt(a.id) < BigInt(b.id) ? 1 : 0));
const postIds = content => [...content.matchAll(/data-x-post-id="([0-9]+)"/gu)].map(match => match[1]);
const homePostIds = postIds(html);
assert.equal(homePostIds.length, new Set(homePostIds).size, "Homepage X posts must not repeat");
const homeCandidates = new Set(["inabakumori", "nknk"].flatMap(creator => posts.filter(post => post.creator === creator).slice(0, 1).map(post => post.id)));
const expectedHomeIds = posts.filter(post => homeCandidates.has(post.id)).map(post => post.id);
assert.deepEqual(homePostIds, expectedHomeIds, "Homepage must contain only the latest saved post from each creator in chronological order");
assert.deepEqual(visibleArticles("x-post").map(([, attributes]) => /data-x-post-id="([0-9]+)"/u.exec(attributes)?.[1]), expectedHomeIds, "Both creators' latest collected posts must be visible without JavaScript");
assert.match(html, new RegExp(`<meta name="x-posts-version" content="${xVersion}"/>`, "u"), "Homepage X snapshot fingerprint must match the source");
const expectedPages = new Set();
for (const creator of ["all", "inabakumori", "nknk"]) {
  const selected = posts.filter(post => creator === "all" || post.creator === creator);
  const seen = [];
  const pageCount = Math.max(1, Math.ceil(selected.length / 30));
  for (let page = 1; page <= pageCount; page++) {
    const name = `updates${creator === "all" ? "" : `-${creator}`}${page === 1 ? "" : `-page-${page}`}.html`;
    expectedPages.add(name);
    const pageHtml = await readFile(path.join(root, name), "utf8");
    assert.ok(pageHtml.includes(`<link rel="canonical" href="https://osagechan.top/${name}"/>`), `Archive canonical must identify its page: ${name}`);
    assert.ok(pageHtml.includes(`<meta property="og:url" content="https://osagechan.top/${name}"/>`), `Archive og:url must identify its page: ${name}`);
    assert.ok(pageHtml.includes(`<meta name="x-posts-version" content="${xVersion}"/>`), `Stale X snapshot fingerprint: ${name}`);
    assert.doesNotMatch(pageHtml, /<!-- (?:UPDATES|X-POSTS):/u, `Unrendered archive placeholder: ${name}`);
    // Page 1 carries the source checks, collection notes and coverage; page 2+ links back instead.
    assert.equal([...pageHtml.matchAll(/class="source-status"/gu)].length, page === 1 ? 3 : 0, `Each works source needs a visible check status on page 1 only: ${name}`);
    for (const marker of ['class="collection-info"', 'class="verification-section"', 'class="x-posts-coverage"', 'class="x-posts-coverage-note"']) {
      if (page > 1) assert.ok(!pageHtml.includes(marker), `${marker} must appear only on archive page 1: ${name}`);
    }
    const title = pageHtml.match(/<title>([^<]*)<\/title>/u)?.[1] ?? "";
    const ogTitle = pageHtml.match(/<meta property="og:title" content="([^"]*)"\/>/u)?.[1];
    const metaDescription = pageHtml.match(/<meta name="description" content="([^"]*)"\/>/u)?.[1] ?? "";
    const slice = [creator === "inabakumori" ? "稲葉曇的 X 帖子" : creator === "nknk" ? "NKNK 的 X 帖子" : "", page > 1 ? `第 ${page} 页` : ""].filter(Boolean).join(" · ");
    assert.equal(title, [slice, "最新动态 · 稲葉曇与 NKNK"].filter(Boolean).join(" · "), `Archive title must name its slice: ${name}`);
    assert.equal(ogTitle, title, `Archive og:title must match the title: ${name}`);
    assert.ok(slice ? metaDescription.startsWith(`${slice}：`) : !metaDescription.includes("："), `Archive description must name its slice: ${name}`);
    const ogDescription = pageHtml.match(/<meta property="og:description" content="([^"]+)" data-en="[^"]+" data-ja="[^"]+"\/>/u)?.[1];
    assert.ok(ogDescription && (slice ? ogDescription.startsWith(`${slice}：`) : !ogDescription.includes(" · ")), `Archive og:description must be localized and name its slice: ${name}`);
    assert.ok(pageHtml.includes(slice ? `data-archive-creator="${creator}" data-archive-page="${page}"` : '<html lang="zh-CN">'), `Archive slice attributes: ${name}`);
    // Page 1 carries the works snapshot; later pages link back to it instead of repeating it.
    assert.equal([...pageHtml.matchAll(/class="update-item"/gu)].length, page === 1 ? worksCount : 0, `Works snapshot must appear only on archive page 1: ${name}`);
    if (page > 1) assert.ok(pageHtml.includes('data-works-list-link><a href="updates.html#feed-title"'), `Later archive pages must link to the works list: ${name}`);
    const updatesCsp = pageHtml.match(/<meta http-equiv="Content-Security-Policy" content="([^"]*)"/)?.[1];
    assert.ok(updatesCsp && /script-src 'self';/u.test(updatesCsp) && /connect-src 'self';/u.test(updatesCsp), `Archive must use local scripts and a local snapshot: ${name}`);
    assert.doesNotMatch(updatesCsp, /unsafe-inline|unsafe-eval|localhost|127\.0\.0\.1/iu);
    const pageIds = [...pageHtml.matchAll(/\bid="([^"]+)"/gu)].map(match => match[1]);
    assert.equal(pageIds.length, new Set(pageIds).size, `Duplicate archive HTML IDs: ${name}`);
    for (const value of htmlReferences(pageHtml)) {
      if (value.startsWith("#")) assert.ok(pageIds.includes(value.slice(1)), `Missing archive anchor: ${name} ${value}`);
      else if (!/^(https?:|mailto:)/u.test(value)) {
        const reference = value.split(/[?#]/u)[0];
        assert.ok((await stat(distFile(reference))).isFile(), `Missing archive asset: ${name} ${value}`);
      }
    }
    const actualIds = postIds(pageHtml);
    const expectedIds = selected.slice((page - 1) * 30, page * 30).map(post => post.id);
    assert.deepEqual(actualIds, expectedIds, `Archive page omits, duplicates or misorders X posts: ${name}`);
    seen.push(...actualIds);
  }
  assert.equal(new Set(seen).size, seen.length, `X archive pagination repeats a post: ${creator}`);
  assert.deepEqual(seen, selected.map(post => post.id), `X archive pagination must include every collected post: ${creator}`);
}
// Every in-archive "#x-post-<id>" link must land on a native, unique id on the linked page.
const archiveHtml = new Map();
for (const name of expectedPages) archiveHtml.set(name, await readFile(path.join(root, name), "utf8"));
let fragmentLinks = 0;
for (const [name, content] of archiveHtml) {
  const ids = [...content.matchAll(/\sid="([^"]+)"/gu)].map(match => match[1]);
  assert.equal(new Set(ids).size, ids.length, `Duplicate element id on ${name}`);
}
for (const [name, content] of archiveHtml) {
  for (const match of content.matchAll(/href="(updates[^"#]*\.html)#(x-post-[0-9]+)"/gu)) {
    const target = archiveHtml.get(match[1]);
    assert.ok(target && target.includes(` id="${match[2]}"`), `Fragment ${match[1]}#${match[2]} on ${name} has no native target`);
    fragmentLinks++;
  }
}
assert.ok(fragmentLinks >= posts.filter(post => ["inabakumori", "nknk"].includes(post.creator)).length, "Creator archives must link every post to its full text");
// The page lookup must agree with the published pagination.
const pageLookup = JSON.parse(await readFile(path.join(root, "x-posts-pages.json"), "utf8"));
assert.equal(pageLookup.version, 1);
assert.equal(pageLookup.pageSize, 30);
assert.equal(pageLookup.xPostsVersion, xVersion, "Page lookup must come from the same X snapshot");
for (const creator of ["all", "inabakumori", "nknk"]) {
  const selected = creator === "all" ? posts : posts.filter(post => post.creator === creator);
  const expected = [];
  for (let start = 0; start < selected.length; start += 30) expected.push(selected[Math.min(selected.length, start + 30) - 1].id);
  assert.deepEqual(pageLookup.views[creator], expected, `Page lookup disagrees with pagination: ${creator}`);
}
const actualPages = (await readdir(root)).filter(name => /^updates(?:-(?:inabakumori|nknk))?(?:-page-[0-9]+)?\.html$/u.test(name));
assert.deepEqual(new Set(actualPages), expectedPages, "Archive must not contain obsolete or unvalidated pages");
const sitemap = await readFile(path.join(root, "sitemap.xml"), "utf8");
const sitemapLocations = [...sitemap.matchAll(/<loc>https:\/\/osagechan\.top\/([^<]*)<\/loc>/gu)].map(match => match[1]);
assert.equal(sitemapLocations.length, new Set(sitemapLocations).size, "Sitemap must not repeat a page");
assert.ok(sitemapLocations.includes(""), "Sitemap must list the homepage");
assert.ok(sitemapLocations.includes("nknk-comics.html"), "Sitemap must list the NKNK comics reader");
for (const name of expectedPages) assert.ok(sitemapLocations.includes(name), `Sitemap must list archive page: ${name}`);
const allSongs = vm.runInContext("SONGS", songContext);
const generatedSongPages = allSongs.map(songPageName);
assert.equal(new Set(generatedSongPages).size, allSongs.length, "Duplicate video ID in js/songs.js would overwrite a song page");
const generatedPages = new Set(["songs.html", ...generatedSongPages]);
const staticPages = new Set(["", "index.html", "nknk-comics.html"]);
for (const name of sitemapLocations) assert.ok(staticPages.has(name) || expectedPages.has(name) || generatedPages.has(name), `Sitemap lists an unknown page: ${name}`);
// Translations: every pre-rendered post with a gist carries exactly one zh/en line (ja shows none).
const xTranslations = await readXTranslations(path.resolve(root, ".."), xArchive);
// Every pre-rendered page that shows posts (homepage and each archive page) is checked.
for (const [name, content] of [["index.html", html], ...await Promise.all([...actualPages].sort().map(async page => [page, page === "updates.html" ? updatesHtml : await readFile(path.join(root, page), "utf8")]))]) {
  for (const match of content.matchAll(/<article class="x-post"[^>]*data-x-post-id="([0-9]+)"[^>]*>([\s\S]*?)<\/article>/gu)) {
    const lines = [...match[2].matchAll(/<p class="x-post-translation" data-en="([^"]*)" data-ja="">([^<]*)<\/p>/gu)];
    assert.ok(!/x-post-translation" data-zh=/u.test(match[2]), `Translation must not repeat the Chinese gist in data-zh: ${match[1]} in ${name}`);
    assert.equal(lines.length, xTranslations.has(match[1]) ? 1 : 0, `Translation line mismatch for ${match[1]} in ${name}`);
  }
}
// Calendar: a prominent homepage action, kept out of search and the sitemap.
const calendarHtml = await readFile(path.join(root, "calendar.html"), "utf8");
assert.match(calendarHtml, /<meta name="robots" content="noindex, nofollow"\/>/u, "Calendar must stay out of search results");
assert.ok(!sitemapLocations.some(name => /^calendar/u.test(name)), "Calendar must not be listed in the sitemap");
assert.equal([...html.matchAll(/href="calendar\.html"/gu)].length, 1, "Homepage must link to the calendar exactly once");
assert.match(html, /<div class="hero-content">[\s\S]*?<\/nav>\s*<a class="station-calendar" href="calendar\.html">/u, "Calendar entry must follow the homepage navigation");
assert.doesNotMatch(html.match(/<nav[\s\S]*?<\/nav>/gu)?.join("") ?? "", /calendar\.html/u, "Calendar must not appear in the navigation");
const calendarCsp = calendarHtml.match(/<meta http-equiv="Content-Security-Policy" content="([^"]*)"/)?.[1];
assert.ok(calendarCsp && /script-src 'self';/u.test(calendarCsp) && !/unsafe-inline|unsafe-eval/u.test(calendarCsp), "Calendar CSP must stay script-src 'self'");
assert.doesNotMatch(calendarHtml, /<script(?![^>]*\bsrc=)[^>]*>/iu, "Calendar must not use inline scripts");
assert.doesNotMatch(calendarHtml, /<!-- CALENDAR:/u, "Calendar sheet must be pre-rendered");
const newestRelease = newestSongRelease([...creatorUpdates.items, ...(creatorUpdates.songRelease ? [creatorUpdates.songRelease] : [])], vm.runInContext("SONGS", songContext))?.item.publishedAt;
assert.ok(calendarHtml.includes(`data-release="${newestRelease}"`), "Calendar must count from the newest Inabakumori song in js/songs.js");
for (const value of htmlReferences(calendarHtml)) {
  if (/^(https?:|mailto:|#)/u.test(value)) continue;
  assert.ok((await stat(distFile(value.split(/[?#]/u)[0]))).isFile(), `Missing calendar asset: ${value}`);
}
// Song archive: one page per song, same CSP as the archive, no inline scripts,
// every local reference present; the removed post search must not come back.
const archiveCsp = updatesHtml.match(/<meta http-equiv="Content-Security-Policy" content="([^"]*)"/)?.[1];
// Retired song addresses (changed video links) stay published as redirect pages.
const songRedirects = validateSongRedirects(JSON.parse(await readFile(path.resolve(root, "../data/song-redirects.json"), "utf8")), allSongs);
const redirectPages = new Set(Object.keys(songRedirects).map(id => `song-${id}.html`));
const actualSongFiles = await readdir(root);
const actualSongPages = actualSongFiles.filter(name => SONG_PAGE.test(name));
assert.deepEqual(new Set(actualSongFiles.filter(name => SONG_PAGE.test(name) || name === "songs.html")), new Set([...generatedPages, ...redirectPages]), "Song archive pages must match js/songs.js and data/song-redirects.json");
assert.equal(actualSongPages.length, allSongs.length + redirectPages.size, "Built song page count must equal songs plus retired redirects");
for (const name of [...generatedPages, ...redirectPages]) {
  // The sitemap lists each song once, at the address that stays; a redirect page is never listed.
  assert.equal(sitemapLocations.includes(name), generatedPages.has(name), generatedPages.has(name) ? `Sitemap must list ${name}` : `Sitemap must not list the redirect page ${name}`);
  const pageHtml = await readFile(path.join(root, name), "utf8");
  assert.equal(pageHtml.match(/<meta http-equiv="Content-Security-Policy" content="([^"]*)"/)?.[1], archiveCsp, `${name} must reuse the archive CSP`);
  assert.doesNotMatch(pageHtml, /<script(?![^>]*\bsrc=)[^>]*>/iu, `${name} must not use inline scripts`);
  assert.doesNotMatch(pageHtml, /\son[a-z0-9]+=/iu, `${name} must not use inline handlers`);
  for (const value of htmlReferences(pageHtml)) {
    if (/^(https?:|mailto:|#)/u.test(value)) continue;
    assert.ok((await stat(distFile(value.split(/[?#]/u)[0]))).isFile(), `Missing reference in ${name}: ${value}`);
  }
}
// A retired address jumps at once to the page that replaced it and names that page as canonical;
// the visible link covers browsers that ignore the refresh.
for (const [from, to] of Object.entries(songRedirects)) {
  const name = `song-${from}.html`, target = `song-${to}.html`;
  const pageHtml = await readFile(path.join(root, name), "utf8");
  assert.equal([...pageHtml.matchAll(/http-equiv="refresh"/gu)].length, 1, `${name} must have exactly one redirect`);
  assert.ok(pageHtml.includes(`<meta http-equiv="refresh" content="0; url=${target}"/>`), `${name} must redirect to ${target}`);
  assert.ok(pageHtml.includes(`<link rel="canonical" href="https://osagechan.top/${target}"/>`), `${name} must name ${target} as canonical`);
  assert.ok(pageHtml.includes(`<a href="${target}"`), `${name} must link to ${target}`);
}
assert.ok(!(await readdir(root)).some(name => name === "search.html" || name === "search-index"), "Post search page and index must not be published");
const PUBLIC_BUDGET = 12 * 1024 * 1024;
const ARCHIVE_BUDGET = 20 * 1024 * 1024;
const ENGLISH_COMICS_BUDGET = 8 * 1024 * 1024;
assert.ok(bytes < PUBLIC_BUDGET, `Public build (excluding archive pages and English comics) exceeds 12 MiB: ${bytes}`);
assert.ok(archiveBytes < ARCHIVE_BUDGET, `Archive pages exceed 20 MiB: ${archiveBytes}`);
assert.ok(englishComicBytes < ENGLISH_COMICS_BUDGET, `English comic images exceed 8 MiB: ${englishComicBytes}`);
function warnBudget(used, limit, annotationPrefix, label, mib) {
  const remainingKiB = ((limit - used) / 1024).toFixed(1);
  const message = `${label} use ${(used / limit * 100).toFixed(1)}% of the ${mib} MiB budget (${(used / 1024 / 1024).toFixed(2)} MiB, ${remainingKiB} KiB remaining); plan a reduction or a budget review.`;
  console.warn(process.env.GITHUB_ACTIONS ? `${annotationPrefix}${message}` : `Warning: ${message}`);
}
// Early warning at 80% so each asset group is revisited before a refresh or release fails the build.
if (bytes >= PUBLIC_BUDGET * 0.8) warnBudget(bytes, PUBLIC_BUDGET, "::warning title=Public asset budget::", "Public assets", 12);
if (archiveBytes >= ARCHIVE_BUDGET * 0.8) warnBudget(archiveBytes, ARCHIVE_BUDGET, "::warning title=Archive page budget::", "Archive pages", 20);
if (englishComicBytes >= ENGLISH_COMICS_BUDGET * 0.8) warnBudget(englishComicBytes, ENGLISH_COMICS_BUDGET, "::warning title=English comics budget::", "English comic images", 8);

// Every published HTML page gets the same case-insensitive inline-script / event-handler
// and duplicate-id checks, including nknk-comics.html and 404.html (audit P2-15).
const INLINE_SCRIPT = /<script(?![^>]*\bsrc=)(?![^>]*\btype=["']application\/ld\+json["'])[^>]*>/iu;
const INLINE_HANDLER = /\son[a-z0-9]+=/iu;
const publishedHtml = new Set((await readdir(root)).filter(name => name.endsWith(".html")));
for (const name of ["nknk-comics.html", "404.html"].filter(name => publishedHtml.has(name))) {
  const pageHtml = name === "index.html" ? html : name === "nknk-comics.html" ? comicsHtml : await readFile(path.join(root, name), "utf8");
  const pageCsp = pageHtml.match(/<meta http-equiv="Content-Security-Policy" content="([^"]*)"/iu)?.[1];
  // Fixture builds may include stub pages (for example a plaintext 404) without a CSP; skip those.
  if (!pageCsp) continue;
  assert.doesNotMatch(pageHtml, INLINE_SCRIPT, `${name} must not use inline scripts`);
  assert.doesNotMatch(pageHtml, INLINE_HANDLER, `${name} must not use inline handlers`);
  const pageIds = [...pageHtml.matchAll(/\bid="([^"]+)"/giu)].map(match => match[1]);
  assert.equal(pageIds.length, new Set(pageIds).size, `${name} must not have duplicate IDs`);
  assert.doesNotMatch(pageCsp, /unsafe-eval/iu, `${name} CSP must not allow unsafe-eval`);
  if (name === "404.html") {
    assert.match(pageCsp, /default-src 'none'/u);
    assert.match(pageCsp, /style-src 'sha256-[A-Za-z0-9+/=]+'/u);
    const style = pageHtml.match(/<style>([\s\S]*?)<\/style>/u)?.[1];
    assert.ok(style, "404 page has an inline style");
    const hash = createHash("sha256").update(style).digest("base64");
    assert.ok(pageCsp.includes(`'sha256-${hash}'`), "404 CSP style hash must match its inline style");
  } else {
    assert.match(pageCsp, /script-src 'self'/u, `${name} CSP must stay script-src 'self'`);
    assert.doesNotMatch(pageCsp, /unsafe-inline/iu, `${name} CSP must not allow unsafe-inline`);
  }
}

console.log(`Public build verified: references, anchors, JS syntax, metadata, pre-rendering, privacy allowlist; ${(bytes / 1024 / 1024).toFixed(2)} MiB + ${(archiveBytes / 1024 / 1024).toFixed(2)} MiB archive pages + ${(englishComicBytes / 1024 / 1024).toFixed(2)} MiB English comics.`);
