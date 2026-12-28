import { build, transform } from "esbuild";
import { readFile, writeFile, mkdir, readdir, copyFile, rm, stat } from "node:fs/promises";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import path from "node:path";
import vm from "node:vm";
import { assertRepoPath } from "./safe-fs.mjs";
import { stripLoopbackCspSources } from "./net-guards.mjs";
import { renderCreatorUpdates } from "./render-creator-updates.mjs";
import { readXPostsArchive } from "./x-posts-data.mjs";
import { readXTranslations } from "./x-translations.mjs";
import { createXPostsRenderer, xPostsPageUrl, xPostsPageTitle, renderXPostsOgDescription } from "./render-x-posts.mjs";
import { newestSongRelease } from "./calendar-song.mjs";
import { renderArchivePages } from "./render-archive-pages.mjs";
import { mobileFeaturedCount, renderMobileSongIntro } from "./mobile-song-intro.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const out = path.join(root, "dist");
// Every source read and output write must be a real path inside the repo (no symlinks).
const source = file => assertRepoPath(root, file, { mustExist: true });
const output = file => assertRepoPath(root, file);
// The source CSP allows a local API for development; the published CSP must not.
// `npm run build:local` / `npm run preview` pass --keep-local-api-csp (KEEP_LOCAL_API_CSP=1
// also works) so a local dist can talk to a backend on localhost:3001. CI refuses it.
const keepLocalApiCsp = process.argv.includes("--keep-local-api-csp") || process.env.KEEP_LOCAL_API_CSP === "1";
if (keepLocalApiCsp && (process.env.CI || process.env.GITHUB_ACTIONS)) {
  console.error("Refusing a local-API CSP build in CI: published builds must use npm run build.");
  process.exit(1);
}
await build({ entryPoints: [source("tools/auth-src.js")], bundle: true, platform: "browser", format: "iife", minify: true, legalComments: "inline", outfile: output("js/auth.js") });
// dist is generated exclusively by this script. Only explicitly public assets are copied.
await rm(output("dist"), { recursive: true, force: true });
await mkdir(out, { recursive: true });
const scripts = ["script.js", ...["preferences", "config", "network", "i18n", "auth", "auth-loader", "songs", "nknk-gallery", "nknk-gallery-ui", "experience", "comments", "updates", "x-posts-home", "home-mobile", "calendar", "archive-pages"].map(name => `js/${name}.js`)];
const css = ["style.css", "updates.css", "calendar.css", "archive.css", "nknk-comics.css", "fonts/fonts.css"];
const hashes = new Map();
for (const file of [...scripts, ...css]) {
  let text = await readFile(source(file), "utf8");
  if (file === "js/auth-loader.js") text = text.replace(/\.\/auth\.js\?v=[A-Za-z0-9]+/u, `./auth.js?v=${hashes.get("js/auth.js")}`);
  const { code } = await transform(text, { loader: file.endsWith(".css") ? "css" : "js", minifyWhitespace: true, minifySyntax: true, minifyIdentifiers: false, legalComments: "inline", target: ["es2022"] });
  await mkdir(output(path.dirname(`dist/${file}`)), { recursive: true });
  await writeFile(output(`dist/${file}`), code);
  hashes.set(file, createHash("sha256").update(code).digest("hex").slice(0, 12));
}
const fingerprintAssets = markup => markup.replace(/(src|href)="([^"?]+)(?:\?[^"\s]*)?"/g, (match, attribute, file) => hashes.has(file) ? `${attribute}="${file}?v=${hashes.get(file)}"` : match);
async function copyPublicFolder(folder, allowed) {
  await mkdir(output(`dist/${folder}`), { recursive: true });
  // withFileTypes does not follow symlinks: linked files and folders are never copied.
  for (const entry of await readdir(source(folder), { withFileTypes: true })) {
    // Hidden files and folders (Finder/editor leftovers or private assets) stay local.
    if (entry.name.startsWith(".")) continue;
    const file = `${folder}/${entry.name}`;
    if (entry.isDirectory()) await copyPublicFolder(file, allowed);
    else if (entry.isFile() && allowed.test(entry.name)) await copyFile(source(file), output(`dist/${file}`));
  }
}
await copyPublicFolder("images/optimized", /\.webp$/i);
await copyPublicFolder("images/icons", /\.(png|ico)$/i);
await copyPublicFolder("images/memes", /\.png$/i);
for (const entry of await readdir(source("images"), { withFileTypes: true })) {
  if (entry.isFile() && !entry.name.startsWith(".") && /\.(png|jpe?g|webp)$/i.test(entry.name)) await copyFile(source(`images/${entry.name}`), output(`dist/images/${entry.name}`));
}
for (const file of ["favicon.ico", "site.webmanifest", "robots.txt", "404.html", "CNAME"]) await copyFile(source(file), output(`dist/${file}`));
await writeFile(output("dist/.nojekyll"), "");

// dist starts clean, but Finder/editor leftovers can appear while it is being built.
// Only the regular .nojekyll file at the dist root is intentionally public.
async function removeStrayHiddenPaths(folder) {
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    const file = path.join(folder, entry.name);
    if (entry.name.startsWith(".") && !(folder === out && entry.isFile() && entry.name === ".nojekyll")) {
      await rm(file, { recursive: true, force: true });
    } else if (entry.isDirectory()) await removeStrayHiddenPaths(file);
  }
}
await removeStrayHiddenPaths(out);

const context = vm.createContext({});
vm.runInContext(await readFile(source("js/songs.js"), "utf8"), context);
const songs = vm.runInContext("SONGS", context);
const escape = value => String(value).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const updatesSource = await readFile(source("data/creator-updates.json"), "utf8");
const updatesVersion = createHash("sha256").update(updatesSource).digest("hex");
const updates = renderCreatorUpdates(JSON.parse(updatesSource));
const xPosts = await readXPostsArchive(root);
const xPostsVersion = createHash("sha256").update(JSON.stringify(xPosts)).digest("hex");
const xTranslations = await readXTranslations(root, xPosts);
const xPostsRenderer = createXPostsRenderer(xPosts, xTranslations);
function fillOnce(template, marker, content) {
  const placeholder = `<!-- ${marker} -->`;
  if (template.split(placeholder).length !== 2) throw new Error(`Expected one ${marker} placeholder`);
  return template.replace(placeholder, () => content);
}
const comics = JSON.parse(await readFile(source("data/nknk-comics.json"), "utf8"));
if (!Array.isArray(comics) || !comics.length) throw new Error("The NKNK comics collection is empty");
const englishComicsFolder = "images/nknk-comics-en";
await mkdir(output(`dist/${englishComicsFolder}`), { recursive: true });
const comicIds = new Set();
const comicIndex = [];
const comicStrips = [];
for (const { id, width, height, english = { width, height }, englishNote } of comics) {
  if (typeof id !== "string" || !/^[0-9]{2,4}$/u.test(id) || comicIds.has(id) ||
      (englishNote !== undefined && (typeof englishNote !== "string" || !englishNote.trim())) ||
      ![width, height, english?.width, english?.height].every(size => Number.isSafeInteger(size) && size > 0)) {
    throw new Error("Invalid or duplicate entry in data/nknk-comics.json");
  }
  comicIds.add(id);
  const image = `images/optimized/nknk-comics/${id}.webp`;
  if (!(await stat(assertRepoPath(out, image, { mustExist: true }))).isFile()) throw new Error(`Missing comic image: ${image}`);
  const translated = `${englishComicsFolder}/${id}.webp`;
  await copyFile(source(translated), output(`dist/${translated}`));
  comicIndex.push(`<li><a href="#comic-${id}">${id}</a></li>`);
  comicStrips.push(`<section class="comic-strip" id="comic-${id}" tabindex="-1" aria-labelledby="comic-${id}-title">
<div class="comic-strip-header">
<h2 id="comic-${id}-title" data-zh="第 ${Number(id)} 张" data-en="Image ${Number(id)}" data-ja="${Number(id)} 枚目">第 ${Number(id)} 张</h2>
<div class="comic-strip-actions">
<a href="${image}" data-comic-full data-zh="打开大图" data-en="Open full image" data-ja="原寸で開く">打开大图</a>
<a class="comic-index-back" href="#comics-index" data-zh="返回目录" data-en="Back to contents" data-ja="目次に戻る">返回目录</a>
</div>
</div>
<picture>
<source data-comic-english media="not all" srcset="${translated}" width="${english.width}" height="${english.height}"/>
<img data-comic-src="${image}" lang="ja" alt="ぬくぬくにぎりめしの漫画 (${id})" data-alt-en="NKNK comic ${id}, English translation" width="${width}" height="${height}" decoding="async"${comicStrips.length ? ' loading="lazy"' : ""}/>
</picture><noscript><img src="${image}" lang="ja" alt="ぬくぬくにぎりめしの漫画 (${id})" width="${width}" height="${height}" decoding="async"${comicStrips.length ? ' loading="lazy"' : ""}/></noscript>${englishNote ? `\n<p class="comic-translation-note" lang="en">${escape(englishNote)}</p>` : ""}
</section>`);
}
let comicsHtml = await readFile(source("nknk-comics.html"), "utf8");
for (const [marker, content] of [["COUNT", String(comics.length)], ["INDEX", comicIndex.join("\n")], ["STRIPS", comicStrips.join("\n")]]) {
  comicsHtml = fillOnce(comicsHtml, `NKNK-COMICS:${marker}`, content);
}
await writeFile(output("dist/nknk-comics.html"), fingerprintAssets(comicsHtml));
const newestXPost = [...xPosts.items].sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt) || (BigInt(a.id) < BigInt(b.id) ? 1 : -1))[0];
// Archive pages compare against this to badge posts added since the reader's last visit.
const newestXPostMeta = newestXPost ? `<meta name="x-posts-newest" content="${new Date(newestXPost.publishedAt).toISOString()} ${newestXPost.id}"/>\n` : "";
const fingerprintXPosts = template => template.replace("</head>", () => `<meta name="x-posts-version" content="${xPostsVersion}"/>\n${newestXPostMeta}</head>`);
function fillUpdates(template, prefix, items = updates.items) {
  for (const [marker, content] of [["STATUS", updates.status], ["ITEMS", items]]) {
    const placeholder = `<!-- ${prefix}:${marker} -->`;
    if (template.split(placeholder).length !== 2) throw new Error(`Expected one ${prefix} ${marker} placeholder`);
    template = template.replace(placeholder, () => content);
  }
  return template.replace("</head>", () => `<meta name="creator-updates-version" content="${updatesVersion}"/>\n</head>`);
}
let html = await readFile(source("index.html"), "utf8");
html = fingerprintXPosts(fillOnce(html, "X-POSTS:HOME", xPostsRenderer.renderHome()));
// Share-tracking parameters (?si=...) identify who shared a link; published links never carry them.
const cleanSongUrl = value => {
  const url = new URL(value);
  for (const key of ["si", "feature", "pp"]) url.searchParams.delete(key);
  return url.href;
};
// Real links are present before JS starts and remain available without JavaScript. The songs phones
// show first are the ones js/songs.js flags with mobileFeatured, the same data script.js reads.
const archive = songs.map((song, index) => `<a href="${escape(cleanSongUrl(song.youtube))}" target="_blank" rel="noopener noreferrer" data-album="${escape(song.album)}" data-song-title="${escape(song.title)}"${song.mobileFeatured === true ? ' data-mobile-featured="true"' : ""}>${String(index + 1).padStart(2, "0")}　${escape(song.title)}</a>`).join("\n");
// The intro's song count comes from the same mobileFeatured flags, never a hand-written number.
html = fillOnce(html, "MOBILE-SONG-INTRO", renderMobileSongIntro(mobileFeaturedCount(songs)));
// A function replacement inserts the archive literally; a string one would expand "$&", "$'" or
// "$`" in a song title into the matched or surrounding HTML.
html = html.replace('<div class="song-scroll song-list" id="song-list"></div>', () => `<div class="song-scroll song-list" id="song-list">${archive}</div>`);
if (!keepLocalApiCsp) {
  // Parse every source expression: any loopback spelling ([::1], LOCALHOST, 127.1, *.localhost, ...) is removed.
  html = html.replace(/(<meta http-equiv="Content-Security-Policy" content=")([^"]*)(")/, (match, start, policy, end) =>
    start + stripLoopbackCspSources(policy) + end);
}
html = fingerprintAssets(html);
await writeFile(output("dist/index.html"), html);
const updatesSourceHtml = await readFile(source("updates.html"), "utf8");
const updatesTemplate = fillUpdates(updatesSourceHtml, "UPDATES");
// Archive page 2+ would repeat the full works list on every page; link to it once instead so the
// paginated X history stays within the archive size budget.
const worksListLink = '<p class="updates-note" data-works-list-link><a href="updates.html#feed-title" data-zh="作品与消息列表请见第 1 页" data-en="See page 1 for the works list" data-ja="作品とお知らせの一覧は1ページ目へ">作品与消息列表请见第 1 页</a></p>';
// Page 2+ also drops the collection notes and source-check panel; both stay on page 1.
const dropOnce = (html, pattern, label) => {
  const matches = html.match(new RegExp(pattern.source, "gu")) || [];
  if (matches.length !== 1) throw new Error(`Expected one ${label} section in updates.html`);
  return html.replace(pattern, "");
};
const updatesTemplateLater = dropOnce(dropOnce(fillUpdates(updatesSourceHtml, "UPDATES", worksListLink),
  /<section class="collection-info"[\s\S]*?<\/section>\n?/u, "collection-info"),
  /<section class="verification-section"[\s\S]*?<\/div><\/section>\n?/u, "verification-section");
const metaEscape = value => String(value).replace(/[&<>"']/gu, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);
let archivePages = 0;
const archivePageNames = [];
// Small page lookup (last post ID per page and view) so saved positions and old links can find a
// post after new posts shift the pages; fetched by js/updates.js only when a target is missing.
await writeFile(output("dist/x-posts-pages.json"), JSON.stringify({ ...xPostsRenderer.pageIndex(30), xPostsVersion }));
for (const creator of ["all", "inabakumori", "nknk"]) {
  const firstPage = xPostsRenderer.renderArchive({ creator, page: 1, pageSize: 30 });
  if (!Number.isSafeInteger(firstPage.pageCount) || firstPage.pageCount < 1 || firstPage.pageCount > 10000) throw new Error("Invalid X archive page count");
  for (let page = 1; page <= firstPage.pageCount; page++) {
    const rendered = page === 1 ? firstPage : xPostsRenderer.renderArchive({ creator, page, pageSize: 30 });
    const name = xPostsPageUrl(creator, page);
    let updatesHtml = page === 1 ? updatesTemplate : updatesTemplateLater;
    for (const marker of ["ITEMS", "STATUS", "PAGINATION"]) updatesHtml = fillOnce(updatesHtml, `X-POSTS:${marker}`, rendered[marker.toLowerCase()]);
    updatesHtml = fingerprintXPosts(updatesHtml).replace('<link rel="canonical" href="https://osagechan.top/updates.html"/>', () => `<link rel="canonical" href="https://osagechan.top/${name}"/>`)
      .replace('<meta property="og:url" content="https://osagechan.top/updates.html"/>', () => `<meta property="og:url" content="https://osagechan.top/${name}"/>`);
    if (creator !== "all" || page > 1) {
      const { title, description, descriptionPrefix } = xPostsPageTitle(creator, page);
      const swap = (from, to) => {
        if (!updatesHtml.includes(from)) throw new Error(`Missing updates.html metadata: ${from}`);
        updatesHtml = updatesHtml.replace(from, () => to);
      };
      swap("<title>最新动态 · 稲葉曇与 NKNK</title>", `<title>${metaEscape(title.zh)}</title>`);
      swap('<meta property="og:title" content="最新动态 · 稲葉曇与 NKNK"/>', `<meta property="og:title" content="${metaEscape(title.zh)}"/>`);
      swap('<meta name="description" content="稲葉曇与ぬくぬくにぎりめし（NKNK）的作品动态，附官方来源与核对时间。"/>', `<meta name="description" content="${metaEscape(description.zh)}"/>`);
      updatesHtml = renderXPostsOgDescription(updatesHtml, descriptionPrefix);
      // updates.js re-titles the page per language; it reads the slice from these whitelisted attributes.
      swap('<html lang="zh-CN">', `<html lang="zh-CN" data-archive-creator="${creator}" data-archive-page="${page}">`);
    }
    updatesHtml = fingerprintAssets(updatesHtml);
    await writeFile(output(`dist/${name}`), updatesHtml);
    archivePageNames.push(name);
    archivePages++;
  }
}
// Hidden calendar page (noindex, not in the sitemap): days since Inabakumori's newest YouTube
// song, pre-rendered from the scheduled creator-updates snapshot and recounted daily in js/calendar.js.
// The snapshot keeps the latest confirmed release apart from its 12-video window (audit #12).
const updatesSnapshot = JSON.parse(updatesSource);
const newestMatch = newestSongRelease([...updatesSnapshot.items, ...(updatesSnapshot.songRelease ? [updatesSnapshot.songRelease] : [])], songs);
if (!newestMatch) throw new Error("Calendar needs an Inabakumori YouTube release of a song from js/songs.js");
const newestSong = newestMatch.item;
const japanDay = time => Math.floor((time + 9 * 3_600_000) / 86_400_000);
const songTitle = newestMatch.song;
const releaseDay = new Date(Date.parse(newestSong.publishedAt) + 9 * 3_600_000).toISOString().slice(0, 10);
const calendarSheet = `<section class="calendar-stack" aria-labelledby="calendar-sentence"><article class="calendar-sheet" data-release="${escape(newestSong.publishedAt)}">
<div class="calendar-binding" aria-hidden="true"><span></span><span></span><span></span></div>
<p class="calendar-date"><span id="calendar-today">${new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10)}</span><span id="calendar-weekday"></span></p>
<h2 class="calendar-sentence" id="calendar-sentence"><span data-zh="稲葉曇已经" data-en="Inabakumori has gone" data-ja="稲葉曇の新曲から">稲葉曇已经</span> <span class="calendar-days" id="calendar-days">${Math.max(0, japanDay(Date.now()) - japanDay(Date.parse(newestSong.publishedAt)))}</span> <span class="calendar-unit" id="calendar-unit" data-zh="天没有发新歌了" data-en="days without a new song" data-ja="日が経ちました">天没有发新歌了</span></h2>
<p class="calendar-song"><span data-zh="最新歌曲：" data-en="Latest song: " data-ja="最新曲：">最新歌曲：</span><a href="${escape(newestSong.url)}" lang="ja">${escape(songTitle)}</a><br/><span data-zh="发布于 " data-en="Released " data-ja="公開日 ">发布于 </span><time id="calendar-release" datetime="${escape(newestSong.publishedAt)}">${releaseDay}</time></p>
</article></section>`;
let calendarHtml = fillOnce(await readFile(source("calendar.html"), "utf8"), "CALENDAR:SHEET", calendarSheet);
calendarHtml = fingerprintAssets(calendarHtml);
await writeFile(output("dist/calendar.html"), calendarHtml);
// Song archive pages are regenerated from the same
// sources on every build, so daily X imports and translation batches flow in automatically.
const contactAddress = /class="contact-email"\s+href="mailto:([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})\?/u.exec(html)?.[1];
if (!contactAddress) throw new Error("Missing public feedback contact in homepage");
const archiveExtras = renderArchivePages({ songs, xPosts, xTranslations, xPostsRenderer, songDetailsSource: JSON.parse(await readFile(source("data/song-archive.json"), "utf8")), songRedirectsSource: JSON.parse(await readFile(source("data/song-redirects.json"), "utf8")), updatesHtml: updatesSourceHtml, contactAddress });
const extraPageNames = [];
for (const [name, content] of [...archiveExtras.files, ...archiveExtras.redirects]) {
  await mkdir(output(path.dirname(`dist/${name}`)), { recursive: true });
  const body = name.endsWith(".html") ? fingerprintAssets(content) : content;
  await writeFile(output(`dist/${name}`), body);
  // Redirect pages for retired song addresses are published but never listed in the sitemap.
  if (name.endsWith(".html") && !archiveExtras.redirects.has(name)) extraPageNames.push(name);
}
// The source sitemap lists the hand-maintained pages; every generated archive page is appended
// with the date its newest post was collected, so search engines can find the paginated history.
const sitemapSource = await readFile(source("sitemap.xml"), "utf8");
if (sitemapSource.split("</urlset>").length !== 2) throw new Error("Expected one </urlset> in sitemap.xml");
const archiveLastmod = (xPosts.items.map(item => item.collectedAt).sort().at(-1) ?? "").slice(0, 10);
const homeLastmod = [
  archiveLastmod,
  newestXPost ? newestXPost.publishedAt.slice(0, 10) : "",
  newestSong?.publishedAt ? new Date(Date.parse(newestSong.publishedAt) + 9 * 3_600_000).toISOString().slice(0, 10) : ""
].filter(value => /^\d{4}-\d{2}-\d{2}$/u.test(value)).sort().at(-1) ?? "";
const stampLastmod = (xml, loc, date) => {
  if (!date) return xml;
  const pattern = new RegExp(`(<loc>${loc.replace(/[\\/.[\]()*+?^$|]/gu, "\\$&")}</loc>\\s*<lastmod>)\\d{4}-\\d{2}-\\d{2}(</lastmod>)`);
  if (!pattern.test(xml)) throw new Error(`sitemap.xml is missing a dated lastmod for ${loc}`);
  return xml.replace(pattern, `$1${date}$2`);
};
const sitemapStamped = stampLastmod(
  stampLastmod(sitemapSource, "https://osagechan.top/", homeLastmod),
  "https://osagechan.top/updates.html",
  archiveLastmod || homeLastmod
);
const sitemapEntries = [...archivePageNames, ...extraPageNames].filter(name => !sitemapSource.includes(`<loc>https://osagechan.top/${name}</loc>`)).map(name =>
  `  <url>\n    <loc>https://osagechan.top/${name}</loc>\n${archiveLastmod ? `    <lastmod>${archiveLastmod}</lastmod>\n` : ""}    <changefreq>weekly</changefreq>\n    <priority>${/-page-/u.test(name) ? "0.3" : /^song-/u.test(name) ? "0.4" : "0.6"}</priority>\n  </url>\n`).join("");
await writeFile(output("dist/sitemap.xml"), sitemapStamped.replace("</urlset>", () => `${sitemapEntries}</urlset>`));
let bytes = 0, files = 0;
async function measure(folder) {
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    const file = path.join(folder, entry.name);
    if (entry.isDirectory()) await measure(file); else { bytes += (await stat(file)).size; files++; }
  }
}
await measure(out);
console.log(`Built dist: ${files} public files, ${(bytes / 1024 / 1024).toFixed(2)} MiB, ${songs.length} pre-rendered songs, ${xPosts.items.length} X posts across ${archivePages} archive pages.`);
if (keepLocalApiCsp) console.log("Local build: CSP keeps http://127.0.0.1:3001 and http://localhost:3001 — do not deploy this dist.");
