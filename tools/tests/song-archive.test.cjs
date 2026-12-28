const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const repo = path.resolve(__dirname, "../..");
const songs = () => {
  const context = vm.createContext({});
  vm.runInContext(fs.readFileSync(path.join(repo, "js/songs.js"), "utf8"), context);
  return JSON.parse(JSON.stringify(vm.runInContext("SONGS", context)));
};
const data = () => JSON.parse(fs.readFileSync(path.join(repo, "data/song-archive.json"), "utf8"));
const redirects = () => JSON.parse(fs.readFileSync(path.join(repo, "data/song-redirects.json"), "utf8"));
const post = (id, publishedAt, text, links = []) => ({ id, publishedAt, text, links });

test("song video IDs accept trusted short/watch links and reject deceptive origins or URL forms", async () => {
  const { youtubeId, songPageName } = await import("../song-archive.mjs");
  const id = "UnIhRpIT7nc";
  for (const url of [
    `https://youtu.be/${id}`, `https://youtu.be/${id}?t=20`,
    `https://youtube.com/watch?v=${id}`, `https://www.youtube.com/watch?v=${id}&t=20`,
    `https://m.youtube.com/watch?v=${id}`
  ]) {
    assert.equal(youtubeId(url), id, url);
    assert.equal(songPageName({ youtube: url }), `song-${id}.html`);
  }
  for (const url of [
    `https://evil.example/?v=${id}`, `https://youtube.com.evil.example/watch?v=${id}`,
    `https://evil.example/youtu.be/${id}`, `https://www.youtu.be/${id}`,
    `https://youtu.be.evil.example/${id}`, `https://www.youtube.com/playlist?v=${id}`,
    `https://youtube.com/?v=${id}`, `https://youtu.be/${id}/extra`,
    `https://user@youtu.be/${id}`, `https://user:password@www.youtube.com/watch?v=${id}`,
    `https://youtube.com@evil.example/watch?v=${id}`, `https://www.youtube.com:444/watch?v=${id}`,
    `http://youtu.be/${id}`, `ftp://www.youtube.com/watch?v=${id}`,
    `javascript:alert(1)?v=${id}`, `https://www.youtube.com/watch?v=${id}&v=AAAAAAAAAAA`
  ]) assert.throws(() => youtubeId(url), /Invalid YouTube URL/u, url);
  const current = songs();
  assert.ok(current.length > 0);
  assert.equal(new Set(current.map(songPageName)).size, current.length, "all current links retain distinct page paths as songs are added");
});

test("a legal watch link generates the same song page and index path as its short form", async () => {
  const { renderArchivePages } = await import("../render-archive-pages.mjs");
  const song = { title: "Synthetic song", youtube: "https://www.youtube.com/watch?v=UnIhRpIT7nc", singers: [], album: "SINGLES" };
  const result = renderArchivePages({ songs: [song], xPosts: { version: 1, coverage: [], items: [] },
    xTranslations: new Map(), xPostsRenderer: { posts: () => [], renderPost: () => "" },
    songDetailsSource: { version: 1, songs: {} },
    updatesHtml: fs.readFileSync(path.join(repo, "updates.html"), "utf8") });
  assert.ok(result.files.has("song-UnIhRpIT7nc.html"));
  assert.match(result.files.get("songs.html"), /href="song-UnIhRpIT7nc\.html"/u);
  assert.match(result.files.get("song-UnIhRpIT7nc.html"), /data-song-id="UnIhRpIT7nc"/u);
  assert.ok(![...result.files.keys()].some(name => name.includes("undefined")));
});

test("each generated song share card uses its linked video's cover and escaped song title", async () => {
  const { renderArchivePages } = await import("../render-archive-pages.mjs");
  const list = songs();
  list.push({ title: 'A <song> & "cover"', youtube: "https://www.youtube.com/watch?v=AAAAAAAAAAA", singers: [], album: "SINGLES" });
  const result = renderArchivePages({ songs: list, xPosts: { version: 1, coverage: [], items: [] },
    xTranslations: new Map(), xPostsRenderer: { posts: () => [], renderPost: () => "" },
    songDetailsSource: { version: 1, songs: {} },
    updatesHtml: fs.readFileSync(path.join(repo, "updates.html"), "utf8") });
  for (const song of list) {
    const url = new URL(song.youtube);
    const id = url.hostname === "youtu.be" ? url.pathname.slice(1) : url.searchParams.get("v");
    const page = result.files.get(`song-${id}.html`);
    const expectedCover = `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
    assert.equal(page.match(/<meta property="og:image" content="([^"]*)"/u)?.[1], expectedCover, song.title);
    assert.equal(page.match(/<meta name="twitter:image" content="([^"]*)"/u)?.[1], expectedCover, song.title);
    assert.match(page, /<meta name="twitter:card" content="summary_large_image"/u);
    assert.match(page, /<meta property="og:image:width" content="480"/u);
    assert.match(page, /<meta property="og:image:height" content="360"/u);
    const alt = page.match(/<meta property="og:image:alt" content="([^"]*)"/u)?.[1];
    assert.equal(page.match(/<meta name="twitter:image:alt" content="([^"]*)"/u)?.[1], alt);
    assert.ok(alt?.endsWith(" · 稲葉曇"), "share image identifies the song and artist");
    assert.equal(page.match(/<meta property="og:title" content="([^"]*)"/u)?.[1], `${alt.slice(0, -" · 稲葉曇".length)} · 歌曲观测档案`);
  }
  assert.match(result.files.get("song-AAAAAAAAAAA.html"), /content="A &lt;song&gt; &amp; &quot;cover&quot; · 稲葉曇"/u);
  for (const name of ["songs.html"]) {
    assert.doesNotMatch(result.files.get(name), /(?:og:image|twitter:image|twitter:card)/u, `${name} keeps its default metadata`);
  }
});

test("verified details exist only for checked songs and carry official sources", async () => {
  const { validateSongDetails } = await import("../song-archive.mjs");
  const details = validateSongDetails(data(), songs());
  const lost = details["DeKLpgzh-qQ"], lag = details["UnIhRpIT7nc"];
  assert.equal(lost.releasedAt, "2018-02-27T13:00:36Z");
  assert.equal(lag.releasedAt, "2020-07-16T11:00:13Z");
  for (const entry of [lost, lag]) {
    assert.equal(entry.vocal, "歌愛ユキ");
    assert.ok(entry.sources.some(source => source.url.startsWith("https://www.youtube.com/watch?v=")));
    assert.deepEqual(entry.credits.find(credit => credit.role === "illustration"), { role: "illustration", name: "ぬくぬくにぎりめし", url: "https://x.com/NKNK_NGRMS" });
  }
  assert.deepEqual(lost.unverified, ["movie"], "Lost Umbrella's movie credit was not confirmed and stays blank");
  assert.ok(!lost.credits.some(credit => credit.role === "movie"));
});

test("song aliases must be strings of at least two folded characters", async () => {
  const { validateSongDetails } = await import("../song-archive.mjs");
  const base = data();
  const id = Object.keys(base.songs)[0];
  for (const aliases of ["Lagtrain", [1], ["a"], [""], [null]]) {
    const copy = structuredClone(base);
    copy.songs[id].aliases = aliases;
    assert.throws(() => validateSongDetails(copy, songs()), /Invalid aliases/u, JSON.stringify(aliases));
  }
  const ok = structuredClone(base);
  ok.songs[id].aliases = ["Lost Umbrella", "雨傘"];
  assert.doesNotThrow(() => validateSongDetails(ok, songs()));
});

test("all current songs have a reviewed record without inventing missing release dates or vocals", async () => {
  const { validateSongDetails, renderSongPage, renderSongIndex } = await import("../song-archive.mjs");
  const list = songs(), details = validateSongDetails(data(), list);
  assert.equal(Object.keys(details).length, list.length);
  for (const [i, song] of list.entries()) {
    const entry = details[song.youtube.slice(-11)];
    assert.ok(entry, song.title);
    const page = renderSongPage(song, i, { details: entry, linked: [], renderPost: () => "" });
    assert.doesNotMatch(page, /undefined|Invalid Date/u, song.title);
    if (!entry.releasedAt) assert.doesNotMatch(page, /<time/u, song.title);
  }
  assert.equal((renderSongIndex(list, details, new Map()).match(/class="song-checked"/gu) || []).length, list.length);
  assert.equal(details.KK9nXYdmkiM.releasedAt, "2019-04-12", "the 2019 day comes from a dated source, not the 2023 reupload");
  assert.ok(details.KK9nXYdmkiM.sources.some(source => source.url.includes("/status/1116676713637761024")), "the dated source is listed");
  assert.equal(details.QpKaP3oGBXE.releasedAt, "2020-03-19", "the 2020 day comes from the creator's post, not the 2023 reupload");
  for (const id of ["KK9nXYdmkiM", "QpKaP3oGBXE"]) {
    assert.equal(details[id].releaseConfidence, "inferred", `${id}: indirect dating remains an estimate`);
    const song = list.find(item => item.youtube.endsWith(id));
    assert.match(renderSongPage(song, 0, { details: details[id], linked: [], renderPost: () => "" }), /推定/u);
  }
  for (const id of ["e5d-DvD55OI", "io5HEdBNqWk", "v03uVgQZOOM", "2A46CwhV4aE", "KK9nXYdmkiM", "QpKaP3oGBXE", "Vb-z6AR-2F0"]) assert.equal(details[id].vocal, undefined, `unofficial vocal records stay out of the verified field: ${id}`);
  assert.equal(details.QpKaP3oGBXE.vocal, undefined, "hearing a familiar voice is not a vocal credit");
  const unofficial = { "e5d-DvD55OI": "歌愛ユキ", KK9nXYdmkiM: "歌愛ユキ", QpKaP3oGBXE: "歌愛ユキ", "2A46CwhV4aE": "歌愛ユキ", io5HEdBNqWk: "初音ミク", v03uVgQZOOM: "歌愛ユキ & 初音ミク" };
  assert.deepEqual(Object.keys(details).filter(id => details[id].unofficialVocal).sort(), Object.keys(unofficial).sort(), "only songs with a database-backed record carry one; the medley stays blank");
  for (const [id, name] of Object.entries(unofficial)) assert.equal(details[id].unofficialVocal.name, name, id);
  assert.equal(details.FRFgNWBAa8k.videoKind, "reupload");
});

test("validation refuses invented or unsourced credits", async () => {
  const { validateSongDetails } = await import("../song-archive.mjs");
  const list = songs();
  const mutate = change => { const copy = data(); change(copy.songs["UnIhRpIT7nc"], copy); return copy; };
  for (const [name, change] of [
    ["unknown song", (_, copy) => { copy.songs.AAAAAAAAAAA = copy.songs["UnIhRpIT7nc"]; }],
    ["unknown role", entry => entry.credits.push({ role: "mixing", name: "someone" })],
    ["non-official credit link", entry => { entry.credits[1].url = "https://example.com/artist"; }],
    ["no sources", entry => { entry.sources = []; }],
    ["fan-wiki source", entry => { entry.sources = [{ label: "wiki", url: "https://example.com/wiki" }]; }],
    ["deceptive niconico source", entry => { entry.sources = [{ label: "niconico", url: "https://www.nicovideo.jp.example.com/watch/sm42576236" }]; }],
    ["credited and unverified", entry => { entry.unverified = ["movie"]; }],
    ["bad date", entry => { entry.releasedAt = "soon"; }]
  ]) assert.throws(() => validateSongDetails(mutate(change), list), undefined, name);
  assert.doesNotThrow(() => validateSongDetails(mutate(entry => {
    entry.sources = [{ label: "niconico", url: "https://www.nicovideo.jp/watch/sm37198038" }];
    delete entry.fieldSources;
  }), list));
});

test("field sources point to recorded evidence and correction links include the song", async () => {
  const { renderSongPage, validateSongDetails } = await import("../song-archive.mjs");
  const list = songs(), details = data().songs;
  const song = list.find(item => item.youtube.endsWith("FRFgNWBAa8k"));
  const page = renderSongPage(song, 0, { details: details.FRFgNWBAa8k, linked: [], renderPost: () => "", contactAddress: "contact@example.org" });
  const interview = 'data-zh="Real Sound（作者本人专访）" data-en="Real Sound interview with the artist" data-ja="Real Sound（作者本人へのインタビュー）"';
  assert.equal(page.split(interview).length - 1, 2, "the vocal field and the page bibliography both localize the interview link");
  assert.match(page, /data-en="Kaai Yuki, joined by MEIKA Hime in the chorus" data-ja="歌愛ユキ（サビでは鳴花ヒメも参加）"/u);
  assert.match(page, /该项来源待逐项对应/u);
  assert.match(page, /mailto:contact@example\.org\?subject=Song%20archive%20feedback/u);
  assert.match(page, /Video%20ID%3A%20FRFgNWBAa8k/u);
  const copy = data();
  copy.songs.FRFgNWBAa8k.fieldSources.vocal = ["invented source"];
  assert.throws(() => validateSongDetails(copy, list), /Unknown field source/u);
});

test("release dates keep source precision and the Japanese day at midnight", async () => {
  const { renderSongPage } = await import("../song-archive.mjs");
  const song = songs()[0];
  const details = data().songs["UnIhRpIT7nc"];
  for (const [releasedAt, day] of [["2025-08-01", "2025-08-01"], ["2023-08-05T00:00:00+09:00", "2023-08-05"]]) {
    const page = renderSongPage(song, 0, { details: { ...details, releasedAt }, linked: [], renderPost: () => "" });
    assert.ok(page.includes(`<time datetime="${releasedAt}" data-local-time>${day} JST</time>`), "do not invent a time for day-only evidence or move Japanese midnight to the previous date");
  }
});

test("posts link by video ID or title, short titles only in quotes, and are categorised", async () => {
  const { linkPosts } = await import("../song-archive.mjs");
  const list = [
    { title: "ラグトレイン", youtube: "https://youtu.be/UnIhRpIT7nc", album: "WEATHER STATION", singers: [] },
    { title: "もち", youtube: "https://youtu.be/BBBBBBBBBBB", album: "SINGLES", singers: [] },
    { title: "ラグトレイン (Remix)", youtube: "https://youtu.be/CCCCCCCCCCC", album: "SINGLES", singers: [] }
  ];
  const posts = [
    post("1", "2020-07-16T11:05:00Z", "新曲です", [{ label: "youtu.be/UnIhRpIT7nc", url: "https://youtu.be/UnIhRpIT7nc" }]),
    post("2", "2021-03-01T00:00:00Z", "ﾗｸﾞﾄﾚｲﾝ 1000万回再生ありがとう"),
    post("3", "2022-01-01T00:00:00Z", "ラグトレインのメモ"),
    post("4", "2022-01-02T00:00:00Z", "もちを食べた"),
    post("5", "2022-01-03T00:00:00Z", "『もち』を聴いて")
  ];
  const linked = linkPosts(list, posts, data().songs);
  assert.deepEqual(linked.get("UnIhRpIT7nc").map(item => [item.id, item.category]), [["1", "release"], ["2", "milestone"], ["3", "note"]]);
  assert.deepEqual(linked.get("BBBBBBBBBBB").map(item => item.id), ["5"]);
  assert.deepEqual(linked.get("CCCCCCCCCCC"), [], "versions match by video ID only");
  const sourced = linkPosts(list, posts, { CCCCCCCCCCC: { sources: [{ url: "https://x.com/inabakumori/status/3" }] } });
  assert.deepEqual(sourced.get("CCCCCCCCCCC").map(item => item.id), ["3"], "explicit source posts link a version without broadening its title matches");
});

test("song pages show blanks as unverified and never fabricate credits", async () => {
  const { renderSongPage } = await import("../song-archive.mjs");
  const details = data().songs;
  const list = songs();
  const lost = list.find(song => song.youtube.endsWith("DeKLpgzh-qQ"));
  const page = renderSongPage(lost, 0, { details: details["DeKLpgzh-qQ"], linked: [], renderPost: () => "" });
  assert.match(page, /ぬくぬくにぎりめし/u);
  assert.match(page, /data-zh="影像"[\s\S]*?未核对/u);
  const other = { ...list.find(song => song.singers.length), title: "Unreviewed test song" };
  const plain = renderSongPage(other, 1, { details: undefined, linked: [], renderPost: () => "" });
  assert.doesNotMatch(plain, /ぬくぬくにぎりめし|<time/u);
  assert.equal((plain.match(/class="song-unverified"/gu) || []).length, 4, "release date and three credits stay blank");
  assert.match(plain, /站内歌曲表/u);
  const hostile = renderSongPage({ ...other, title: '<img src=x onerror=alert(1)>"' }, 1, { details: undefined, linked: [], renderPost: () => "" });
  assert.doesNotMatch(hostile, /<img src=x/u);
});

test("reviewed songs retain unknown fields and distinguish reuploads, audio and scoped credits", async () => {
  const { renderSongPage, validateSongDetails } = await import("../song-archive.mjs");
  const song = songs()[0];
  const entry = { checkedAt: "2026-10-29", videoKind: "reupload",
    releaseNote: { zh: "只确认早期收录，未确认首发日期。", en: "Only an early album appearance is confirmed.", ja: "初出の日付は未確認。" },
    creditNote: { zh: "原作与改编分别署名。", en: "Original and arrangement credits are separate.", ja: "原作と編曲を区別。" },
    credits: [{ role: "music", name: "Original creator" }, { role: "remix", name: "Remixer" }],
    unverified: ["illustration", "animation", "movie"],
    sources: [{ label: "Artist release", url: "https://booth.pm/en/items/3896396" }] };
  assert.doesNotThrow(() => validateSongDetails({ version: 1, songs: { [song.youtube.slice(-11)]: entry } }, [song]));
  const page = renderSongPage(song, 0, { details: entry, linked: [], renderPost: () => "" });
  assert.doesNotMatch(page, /undefined|<time|站内歌曲表/u);
  assert.match(page, /只确认早期收录/u);
  assert.match(page, /视频（非官方转载）/u);
  assert.match(page, /作曲[\s\S]*?Original creator/u);
  assert.match(page, /重混[\s\S]*?Remixer/u);
  assert.equal((page.match(/class="song-unverified"/gu) || []).length, 5);
  const audio = renderSongPage(song, 0, { details: { ...entry, videoKind: "topic" }, linked: [], renderPost: () => "" });
  assert.match(audio, /专辑音轨/u);
});

test("new first-party source hosts reject lookalikes, credentials and invalid field values", async () => {
  const { validateSongDetails } = await import("../song-archive.mjs");
  for (const change of [
    entry => { entry.sources = [{ label: "lookalike", url: "https://booth.pm.evil.example/items/1" }]; },
    entry => { entry.sources = [{ label: "userinfo", url: "https://user:password@booth.pm/items/1" }]; },
    entry => { entry.sources = [{ label: "port", url: "https://soundcloud.com:444/inabakumori/track" }]; },
    entry => { entry.sources = [{ label: "lookalike", url: "https://music.apple.com.evil.example/jp/album/1574839476" }]; },
    entry => { entry.vocal = {}; },
    entry => { entry.creditNote = { zh: "note" }; },
    entry => { entry.videoKind = "fan-wiki"; }
  ]) {
    const copy = data();
    change(copy.songs["UnIhRpIT7nc"]);
    assert.throws(() => validateSongDetails(copy, songs()));
  }
});

test("unofficial vocal records are labelled, link their reference pages and never count as verified", async () => {
  const { renderSongPage, validateSongDetails } = await import("../song-archive.mjs");
  const { renderArchivePages } = await import("../render-archive-pages.mjs");
  const list = songs(), details = validateSongDetails(data(), list);
  const vocalRow = id => {
    const song = list.find(item => item.youtube.endsWith(id));
    const page = renderSongPage(song, 0, { details: details[id], linked: [], renderPost: () => "" });
    return page.match(/<dt><span data-zh="演唱"[\s\S]*?<\/dd>/u)[0];
  };
  const kagaribi = vocalRow("2A46CwhV4aE");
  assert.match(kagaribi, /<span lang="ja">歌愛ユキ<\/span> <span class="song-unofficial" data-zh="非官方记载" data-en="Unofficial record" data-ja="非公式の記載">非官方记载<\/span>/u);
  assert.match(kagaribi, /href="https:\/\/vocadb\.net\/S\/341483" target="_blank" rel="noopener noreferrer"/u);
  assert.match(kagaribi, /href="https:\/\/music\.163\.com\/song\?id=1858071864" target="_blank" rel="noopener noreferrer"/u);
  assert.match(kagaribi, /data-en="NetEase Cloud Music \(release details\)" data-ja="NetEase Cloud Music（リリース情報）"/u);
  assert.match(kagaribi, /官方来源未确认/u);
  assert.doesNotMatch(kagaribi, /song-unverified|该项来源待逐项对应|>来源：</u, "an unofficial record is neither a blank nor a verified field with official sources");
  assert.match(vocalRow("e5d-DvD55OI"), /vocadb\.net\/S\/258423[\s\S]*w\.atwiki\.jp\/hmiku\/pages\/62974\.html/u);
  assert.match(vocalRow("io5HEdBNqWk"), /<span lang="ja">初音ミク<\/span>[\s\S]*vocadb\.net\/S\/668155/u);
  assert.match(vocalRow("v03uVgQZOOM"), /<span lang="ja">歌愛ユキ &amp; 初音ミク<\/span> <span class="song-unofficial"[\s\S]*href="https:\/\/vocadb\.net\/S\/610762" target="_blank" rel="noopener noreferrer"/u);
  assert.doesNotMatch(vocalRow("v03uVgQZOOM"), /song-unverified/u);
  assert.match(vocalRow("Vb-z6AR-2F0"), /song-unverified/u, "the medley has no usable reference and stays blank");
  assert.doesNotMatch(vocalRow("Vb-z6AR-2F0"), /song-unofficial/u);
  const index = renderArchivePages({ songs: list, xPosts: { version: 1, coverage: [], items: [] }, xTranslations: new Map(),
    xPostsRenderer: { posts: () => [], renderPost: () => "" }, songDetailsSource: data(),
    updatesHtml: fs.readFileSync(path.join(repo, "updates.html"), "utf8") }).files.get("songs.html");
  assert.match(index, /“非官方记载”/u);
  assert.match(index, /labelled “unofficial record”/u);
  assert.match(index, /「非公式の記載」/u);
});

test("unofficial vocal records accept only exact reference pages and never replace an official vocal", async () => {
  const { validateSongDetails } = await import("../song-archive.mjs");
  const list = songs();
  const mutate = change => { const copy = data(); change(copy.songs.QpKaP3oGBXE, copy); return copy; };
  const reference = url => entry => { entry.unofficialVocal.sources = [{ label: "reference", url }]; };
  for (const [name, change] of [
    ["an official vocal alongside the record", entry => { entry.vocal = "歌愛ユキ"; }],
    ["a blank name", entry => { entry.unofficialVocal.name = " "; }],
    ["a bare string", entry => { entry.unofficialVocal = "歌愛ユキ"; }],
    ["no reference pages", entry => { entry.unofficialVocal.sources = []; }],
    ["a host outside the reference list", reference("https://example.com/S/371151")],
    ["a lookalike host", reference("https://vocadb.net.evil.example/S/371151")],
    ["user info", reference("https://vocadb.net@evil.example/S/371151")],
    ["a custom port", reference("https://vocadb.net:444/S/371151")],
    ["plain http", reference("http://vocadb.net/S/371151")],
    ["a non-song page", reference("https://vocadb.net/Ar/46824")],
    ["a query string", reference("https://vocadb.net/S/371151?redirect=1")],
    ["a fragment", reference("https://w.atwiki.jp/hmiku/pages/44844.html#top")],
    ["another wiki on the same host", reference("https://w.atwiki.jp/other/pages/44844.html")],
    ["the wiki top page without a page id", reference("https://w.atwiki.jp/hmiku/")],
    ["a reference page listed as an official source", entry => { entry.sources.push({ label: "VocaDB", url: "https://vocadb.net/S/371151" }); }]
  ]) assert.throws(() => validateSongDetails(mutate(change), list), undefined, name);
  assert.doesNotThrow(() => validateSongDetails(mutate(entry => { entry.sources.push({ label: "Apple Music", url: "https://music.apple.com/jp/album/1574839476" }); }), list), "Apple Music is an official store listing");
  assert.doesNotThrow(() => validateSongDetails(mutate(entry => { entry.unofficialVocal.sources = [{ label: "NetEase", url: "https://music.163.com/song?id=1858071864" }]; }), list));
});

test("Kagaribi links the official audio track and follows the store-recorded date while explaining the earlier announcement", async () => {
  const { validateSongDetails, renderSongPage } = await import("../song-archive.mjs");
  const list = songs(), details = validateSongDetails(data(), list);
  const song = list.find(item => item.youtube.endsWith("2A46CwhV4aE"));
  assert.equal(song.title, "篝火 (feat. 稲葉曇)");
  assert.equal(song.youtube, "https://youtu.be/2A46CwhV4aE", "the page links the official TuneCore Japan track, not the former reupload");
  assert.ok(!list.some(item => item.youtube.includes("dmG60q44PJQ")), "the old reupload is no longer linked");
  assert.equal(details.dmG60q44PJQ, undefined, "the archive entry moved with the link");
  const entry = details["2A46CwhV4aE"];
  assert.equal(entry.videoKind, "topic");
  assert.equal(entry.videoNote, undefined, "the unofficial-reupload explanation no longer applies");
  assert.equal(entry.releasedAt, "2021-07-02");
  assert.equal(entry.albumRelease, "2021-07-02");
  assert.deepEqual(entry.fieldSources.releasedAt, ["YouTube 官方发行音轨（TuneCore Japan）", "Apple Music（《二面性 / 濁》）"]);
  const urls = entry.sources.map(source => source.url);
  assert.ok(urls.includes("https://www.youtube.com/watch?v=2A46CwhV4aE"), "the linked video is one of the checked official sources");
  assert.ok(urls.includes("https://music.apple.com/jp/album/1574839476?i=1574839670"));
  assert.ok(urls.includes("https://x.com/inabakumori/status/1410199640243245058"), "the creator's remix post still links its X posts to the song");
  for (const language of ["zh", "en", "ja"]) assert.match(entry.releaseNote[language], /07-02/u, language);
  assert.match(entry.releaseNote.zh, /7 月 3 日/u, "the earlier announced date stays explained");
  const page = renderSongPage(song, 0, { details: entry, linked: [], renderPost: () => "" });
  assert.match(page, /data-zh="专辑音轨"/u, "labelled as the album audio track");
  assert.doesNotMatch(page, /非官方转载|unofficial reupload|非公式転載/u, "no reupload wording remains on the page");
  assert.match(page, /href="https:\/\/www\.youtube\.com\/watch\?v=2A46CwhV4aE"/u);
});

test("Kagaribi's former address redirects at once to the official track's page and stays out of the sitemap list", async () => {
  const { renderArchivePages } = await import("../render-archive-pages.mjs");
  const { validateSongRedirects } = await import("../song-archive.mjs");
  const list = songs();
  assert.deepEqual(validateSongRedirects(redirects(), list), { dmG60q44PJQ: "2A46CwhV4aE" });
  const result = renderArchivePages({ songs: list, xPosts: { version: 1, coverage: [], items: [] },
    xTranslations: new Map(), xPostsRenderer: { posts: () => [], renderPost: () => "" },
    songDetailsSource: data(), songRedirectsSource: redirects(),
    updatesHtml: fs.readFileSync(path.join(repo, "updates.html"), "utf8") });
  assert.deepEqual([...result.redirects.keys()], ["song-dmG60q44PJQ.html"]);
  assert.ok(!result.files.has("song-dmG60q44PJQ.html"), "the redirect page is not an archive page, so the sitemap never lists it");
  const stub = result.redirects.get("song-dmG60q44PJQ.html");
  const real = result.files.get("song-2A46CwhV4aE.html");
  assert.match(stub, /<meta http-equiv="refresh" content="0; url=song-2A46CwhV4aE\.html"\/>/u, "instant redirect, relative so it works on any host");
  assert.match(stub, /<link rel="canonical" href="https:\/\/osagechan\.top\/song-2A46CwhV4aE\.html"\/>/u, "search engines are told which page is the real one");
  assert.match(stub, /<meta property="og:url" content="https:\/\/osagechan\.top\/song-2A46CwhV4aE\.html"\/>/u);
  assert.match(stub, /<a href="song-2A46CwhV4aE\.html" lang="ja">篝火 \(feat\. 稲葉曇\)<\/a>/u, "a visible link covers browsers that skip the refresh");
  const meta = (html, pattern) => pattern.exec(html)?.[1];
  for (const pattern of [/<title>([^<]*)<\/title>/u, /<meta property="og:title" content="([^"]*)"/u, /<meta property="og:description" content="([^"]*)"/u, /<meta property="og:image" content="([^"]*)"/u, /<meta http-equiv="Content-Security-Policy" content="([^"]*)"/u]) {
    assert.equal(meta(stub, pattern), meta(real, pattern), `${pattern} matches the real page, so previews and the archive CSP are unchanged`);
  }
  assert.doesNotMatch(stub, /<script(?![^>]*\bsrc=)[^>]*>/u, "no inline script");
  assert.doesNotMatch(stub, /\son[a-z]+=/u, "no inline handler");
  assert.doesNotMatch(real, /http-equiv="refresh"/u, "the real page never redirects");
  assert.match(real, /<link rel="canonical" href="https:\/\/osagechan\.top\/song-2A46CwhV4aE\.html"\/>/u);
  assert.ok(!result.files.get("songs.html").includes("dmG60q44PJQ"), "no archive page links the retired address");
});

test("song redirects refuse entries that could shadow a page, chain, loop or name an unknown song", async () => {
  const { validateSongRedirects, youtubeId } = await import("../song-archive.mjs");
  const list = songs();
  const [first, second] = list.map(song => youtubeId(song.youtube));
  const retired = "AAAAAAAAAAA", other = "BBBBBBBBBBB";
  assert.deepEqual(validateSongRedirects({ version: 1, redirects: {} }, list), {});
  assert.deepEqual(validateSongRedirects({ version: 1, redirects: { [retired]: first, [other]: first } }, list), { [retired]: first, [other]: first }, "two old addresses may share one replacement");
  for (const [name, value] of [
    ["an unsupported version", { version: 2, redirects: {} }],
    ["no redirect map", { version: 1 }],
    ["a list instead of a map", { version: 1, redirects: [] }],
    ["a source that is still a song, which would shadow its page", { version: 1, redirects: { [first]: second } }],
    ["a replacement that is not a song", { version: 1, redirects: { [retired]: other } }],
    ["a chain of redirects", { version: 1, redirects: { [retired]: other, [other]: first } }],
    ["a loop", { version: 1, redirects: { [retired]: other, [other]: retired } }],
    ["a malformed source", { version: 1, redirects: { short: first } }],
    ["a path-like source", { version: 1, redirects: { "../etc/pass": first } }],
    ["a malformed replacement", { version: 1, redirects: { [retired]: "x/../y" } }],
    ["a replacement that is not text", { version: 1, redirects: { [retired]: 5 } }],
    ["a prototype key", JSON.parse(`{"version":1,"redirects":{"__proto__":"${first}"}}`)]
  ]) assert.throws(() => validateSongRedirects(value, list), undefined, name);
});

test("renderArchivePages refuses duplicate song video IDs immediately instead of overwriting silently (audit P3-09)", async () => {
  const { renderArchivePages } = await import("../render-archive-pages.mjs");
  const duplicateSongs = [
    { title: "First song", youtube: "https://youtu.be/UnIhRpIT7nc", singers: [], album: "SINGLES" },
    { title: "Conflicting song", youtube: "https://www.youtube.com/watch?v=UnIhRpIT7nc", singers: [], album: "SINGLES" }
  ];
  assert.throws(
    () => renderArchivePages({
      songs: duplicateSongs,
      xPosts: { version: 1, coverage: [], items: [] },
      xTranslations: new Map(),
      xPostsRenderer: { posts: () => [], renderPost: () => "" },
      songDetailsSource: { version: 1, songs: {} },
      updatesHtml: fs.readFileSync(path.join(repo, "updates.html"), "utf8")
    }),
    /Duplicate song archive page song-UnIhRpIT7nc\.html.*First song.*Conflicting song/u
  );
});
