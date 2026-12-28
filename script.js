const pageLanguages = ["zh", "en", "ja"];
let currentLanguage = pageLanguages.includes((window.siteStorage || localStorage).getItem("language")) ? (window.siteStorage || localStorage).getItem("language") : "zh";
function pageText(zh, en) {
  return window.siteText?.(zh, en, currentLanguage) ?? (currentLanguage === "zh" ? zh : en);
}
function parseRetryAfterSeconds(value) {
  const text = String(value ?? "").trim();
  if (!text) return null;
  if (/^\d+$/.test(text)) return Math.min(3600, Math.max(1, Number(text)));
  const date = Date.parse(text);
  if (Number.isFinite(date)) return Math.min(3600, Math.max(1, Math.ceil((date - Date.now()) / 1000)));
  return null;
}
function maintenanceErrorMessage(response) {
  const seconds = parseRetryAfterSeconds(response?.headers?.get?.("Retry-After"));
  if (seconds === null) {
    if (currentLanguage === "ja") return "メッセージウォールはメンテナンス中のため一時的に投稿できません。しばらくしてからもう一度お試しください。";
    if (currentLanguage === "en") return "The message wall is under maintenance and temporarily read-only. Please try again later.";
    return "留言墙维护中，暂时无法发布留言，请稍后再试。";
  }
  if (seconds >= 60) {
    const minutes = Math.ceil(seconds / 60);
    if (currentLanguage === "ja") return `メッセージウォールはメンテナンス中のため一時的に投稿できません。約 ${minutes} 分後にもう一度お試しください。`;
    if (currentLanguage === "en") return `The message wall is under maintenance and temporarily read-only. Please try again in about ${minutes} ${minutes === 1 ? "minute" : "minutes"}.`;
    return `留言墙维护中，暂时无法发布留言，请约 ${minutes} 分钟后再试。`;
  }
  if (currentLanguage === "ja") return `メッセージウォールはメンテナンス中のため一時的に投稿できません。約 ${seconds} 秒後にもう一度お試しください。`;
  if (currentLanguage === "en") return `The message wall is under maintenance and temporarily read-only. Please try again in about ${seconds} ${seconds === 1 ? "second" : "seconds"}.`;
  return `留言墙维护中，暂时无法发布留言，请约 ${seconds} 秒后再试。`;
}
function commentErrorMessage(data, response) {
  if (data?.code === "COMMENTS_READ_ONLY") return maintenanceErrorMessage(response);
  const messages = {
    PROMOTIONAL_CONTENT: ["留言内容不能包含链接、邮箱、电话号码或广告联系方式", "Messages cannot contain links, email addresses, phone numbers, or promotional contact details."],
    DUPLICATE_COMMENT: ["相同内容请稍后再留言", "Please wait before posting the same message again."],
    COMMENT_REMOVED: ["原留言已被移除。", "The original message has been removed."],
    GUEST_RATE_LIMITED: ["游客每小时最多留言 3 条，请稍后再试", "Guests can post up to 3 messages per hour. Please try again later."],
    RATE_LIMITED: ["留言发送过于频繁，请稍后再试", "Messages are being sent too quickly. Please try again later."],
    IP_RATE_LIMITED: ["同一网络每小时最多留言 30 条，请稍后再试", "This network can post up to 30 messages per hour. Please try again later."],
    MEMBER_RATE_LIMITED: ["登录用户每小时最多留言 20 条，请稍后再试", "Signed-in members can post up to 20 messages per hour. Please try again later."],
    CLIENT_IDENTITY_UNAVAILABLE: ["暂时无法识别访客来源，请稍后重试。", "Your request source could not be identified. Please try again later."],
    TOO_MANY_LINE_BREAKS: ["留言换行太多，最多 15 个换行。", "Your message has too many line breaks (up to 15)."],
    RESERVED_NICKNAME: ["这个昵称为站长保留，请换一个昵称", "This nickname is reserved for the site owner. Please choose another one."],
    MEMBER_COMMENT_CAP: ["每个账号最多保留 100 条留言，请先删除旧留言", "Each account can keep up to 100 messages. Please delete some older ones first."]
  };
  const message = messages[data?.code];
  if (message) return pageText(message[0], message[1]);
  if (currentLanguage === "ja") {
    return response.status === 429 ? "投稿が多すぎます。しばらくしてから再試行してください。" : response.status === 400 || response.status === 413 ? "入力内容または文字数を確認して、もう一度お試しください。" : pageText("留言发布失败。", "Failed to post your message.");
  }
  if (currentLanguage === "en") {
    return response.status === 429 ? "Too many requests. Please try again later." : response.status === 400 || response.status === 413 ? "Please check your input and message length." : "Failed to post your message. Please try again.";
  }
  return response.status === 429 ? "请求过于频繁，请稍后再试。" : response.status === 400 || response.status === 413 ? "请检查输入内容和留言长度。" : "留言发布失败。";
}
let currentTheme = document.documentElement?.dataset?.theme || (window.siteStorage || localStorage).getItem("theme") || "light";
let currentSlide = 0;
const COMMENTS_API = `${window.APP_CONFIG.apiDomain}/api/comments`;
function applyLanguage() {
  document.querySelectorAll(".x-post-translation[data-en]:not([data-zh])").forEach(element => {
    if (element.textContent.trim()) element.dataset.zh = element.textContent;
  });
  document.querySelectorAll("[data-zh][data-en]").forEach((element) => {
    const text = element.dataset[currentLanguage] ?? pageText(element.dataset.zh, element.dataset.en);
    if (element.textContent !== text) element.textContent = text;
  });
  document.querySelectorAll("[data-href-zh][data-href-en]").forEach((element) => {
    const href = currentLanguage === "ja" ? (element.dataset.hrefJa || element.dataset.hrefEn) : currentLanguage === "zh" ? element.dataset.hrefZh : element.dataset.hrefEn;
    if (href) {
      element.setAttribute("href", href);
    }
  });
  document.querySelectorAll("[data-title-zh][data-title-en]").forEach(element => {
    element.title = element.dataset[`title${currentLanguage[0].toUpperCase()}${currentLanguage.slice(1)}`] || element.dataset.titleZh;
  });
  const easterImage = document.getElementById("easter-egg-image");
  if (easterImage?.dataset?.memeNumber) updateEasterEggImageAlt(easterImage, easterImage.dataset.memeNumber);
  const glitchTitle = document.querySelector(".glitch");
  if (glitchTitle) {
    glitchTitle.setAttribute("data-text", glitchTitle.dataset[currentLanguage] || glitchTitle.dataset.zh);
  }
  const langButton = document.getElementById("lang-btn");
  if (langButton) {
    langButton.innerText = { zh: "English", en: "日本語", ja: "中文" }[currentLanguage];
    // The accessible name starts with the visible text (WCAG 2.5.3 label-in-name).
    langButton.setAttribute("aria-label", { zh: "English — 切换语言，当前：中文", en: "日本語 — Switch language, current: English", ja: "中文 — 言語を切り替え、現在：日本語" }[currentLanguage]);
  }
  const nameInput = document.getElementById("message-name");
  const messageInput = document.getElementById("message-input");
  if (nameInput) {
    nameInput.placeholder = pageText("你的昵称", "Your nickname");
  }
  if (messageInput) {
    messageInput.placeholder = pageText("想对稲葉曇说些什么？", "Say something to Inabakumori…");
  }
  document.title = { zh: "气象观测站 · 稲葉曇", en: "Weather Observation Station · Inabakumori", ja: "気象観測所 · 稲葉曇" }[currentLanguage];
  const description = document.querySelector('meta[name="description"]');
  if (description) {
    description.content = { zh: "稲葉曇的气象观测站：歌曲、MV、创作链接与留言墙。", en: "Weather Observation Station — Inabakumori songs, music videos, links, and a message wall.", ja: "稲葉曇さんの楽曲、MV、リンク、メッセージを集めた観測所です。" }[currentLanguage];
  }
  document.querySelector(".site-controls")?.setAttribute("aria-label", currentLanguage === "ja" ? "ページ設定" : currentLanguage === "en" ? "Page controls" : "页面设置");
  document.querySelector(".hero-content nav")?.setAttribute("aria-label", currentLanguage === "ja" ? "メインナビゲーション" : currentLanguage === "en" ? "Main navigation" : "主导航");
  document.querySelector(".section-nav")?.setAttribute("aria-label", currentLanguage === "ja" ? "セクションナビ" : currentLanguage === "en" ? "Section navigation" : "章节导航");
  document.getElementById("tag-suggestions")?.setAttribute("aria-label", currentLanguage === "ja" ? "選択できるタグ" : currentLanguage === "en" ? "Available tags" : "可选标签");
  document.getElementById("floating-wall")?.setAttribute("aria-label", currentLanguage === "ja" ? "メッセージ" : currentLanguage === "en" ? "Messages" : "留言");
  document.querySelectorAll("[data-aria-zh]").forEach(element => {
    element.setAttribute("aria-label", element.dataset[`aria${currentLanguage[0].toUpperCase()}${currentLanguage.slice(1)}`] || element.dataset.ariaZh);
  });
  updateConnectivityStatus();
  updateMessageLoadStatus();
  if (document.body) applyTheme();
  document.documentElement.lang = { zh: "zh-CN", en: "en", ja: "ja" }[currentLanguage];
  window.dispatchEvent(new Event("languagechange"));
  // Two passes: rewrite every message first, then measure once — otherwise each message forces its
  // own synchronous layout read while the wall is being rewritten.
  const floatingMessages = document.querySelectorAll(".floating-message");
  floatingMessages.forEach((element) => element.refreshLanguage?.(true));
  floatingMessages.forEach((element) => element.refreshLayout?.());
}
function updateConnectivityStatus() {
  const status = document.getElementById("site-status");
  if (!status) return;
  const online = typeof navigator === "undefined" || navigator.onLine !== false;
  status.hidden = online;
  if (!online) {
    status.textContent = { zh: "当前处于离线状态，留言和登录功能暂时不可用。", en: "You are offline. Messages and sign-in are temporarily unavailable.", ja: "現在オフラインです。メッセージとログインは一時的に利用できません。" }[currentLanguage];
  }
}
function toggleLanguage() {
  currentLanguage = pageLanguages[(pageLanguages.indexOf(currentLanguage) + 1) % pageLanguages.length];
  (window.siteStorage || localStorage).setItem("language", currentLanguage);
  const restorePlace = captureReadingPosition();
  applyLanguage();
  if (typeof updateTagLanguage === "function") {
    updateTagLanguage();
  }
  restorePlace();
}
// Text lengths differ per language, so content above the reader can grow or shrink on a switch.
// Remember the element just below the sticky nav and put it back at the same screen position.
function captureReadingPosition() {
  const noop = () => {};
  if (typeof document.elementFromPoint !== "function" || !(window.scrollY > 0)) return noop;
  const nav = document.querySelector(".section-nav");
  const y = Math.min(window.innerHeight - 1, (nav?.getBoundingClientRect().bottom || 0) + 8);
  // Keep the whole ancestor chain: re-rendering can replace the innermost element (e.g. song tags),
  // in which case the closest ancestor that survived is used instead.
  const chain = [];
  for (let node = document.elementFromPoint(window.innerWidth / 2, y); node && node !== document.body; node = node.parentElement) {
    if (!node.closest?.("main")) break;
    if (node.getClientRects().length) chain.push([node, node.getBoundingClientRect().top]);
  }
  if (!chain.length) return noop;
  return () => {
    const kept = chain.find(([node]) => node.isConnected && node.getClientRects().length);
    if (!kept) return;
    const delta = kept[0].getBoundingClientRect().top - kept[1];
    if (Math.abs(delta) >= 1) window.scrollTo({ top: window.scrollY + delta, behavior: "instant" });
  };
}
function applyTheme() {
  const themeButton = document.getElementById("theme-btn");
  document.body.classList.toggle("dark", currentTheme === "dark");
  if (document.documentElement.dataset) document.documentElement.dataset.theme = currentTheme;
  // Manual theme overrides both media-specific theme-color tags (the HTML defaults follow the OS without JS).
  document.querySelectorAll?.('meta[name="theme-color"]').forEach(meta => meta.setAttribute("content", currentTheme === "dark" ? "#171b1f" : "#c4c4c0"));
  if (themeButton) {
    themeButton.innerText = currentTheme === "dark" ? "☀" : "☾";
    // Toggle button: a fixed name plus aria-pressed (an action name like "switch to light" would contradict pressed=true).
    themeButton.setAttribute("aria-label", { zh: "深色主题", en: "Dark theme", ja: "ダークテーマ" }[currentLanguage] || "Dark theme");
    themeButton.setAttribute("aria-pressed", String(currentTheme === "dark"));
  }
}
// iOS Safari keeps the layout viewport at its largest size while the keyboard or the collapsing
// toolbars shrink the visible area, so vh/dvh-based dialogs can end up taller than what a visitor
// can actually see (and tap). --app-vh mirrors the visual viewport for those rules.
function syncVisualViewportHeight() {
  // While pinch-zoomed the visual viewport is a magnified slice, not the visible screen height.
  if ((window.visualViewport?.scale || 1) > 1.01) return;
  const height = Math.round(window.visualViewport?.height || window.innerHeight || 0);
  if (height > 0) document.documentElement.style.setProperty("--app-vh", `${height}px`);
}
syncVisualViewportHeight();
window.visualViewport?.addEventListener("resize", syncVisualViewportHeight);
window.addEventListener("resize", syncVisualViewportHeight);
window.addEventListener("orientationchange", syncVisualViewportHeight);

function toggleTheme() {
  currentTheme = currentTheme === "light" ? "dark" : "light";
  (window.siteStorage || localStorage).setItem("theme", currentTheme);
  applyTheme();
}
const desktopHeroImages = ["images/optimized/hero/001.webp", "images/optimized/hero/002.webp", "images/optimized/hero/003.webp", "images/optimized/hero/004.webp", "images/optimized/hero/005.webp", "images/optimized/hero/006.webp", "images/optimized/hero/007.webp", "images/optimized/hero/008.webp", "images/optimized/hero/009.webp", "images/optimized/hero/010.webp", "images/optimized/hero/011.webp", "images/optimized/hero/012.webp", "images/optimized/hero/013.webp", "images/optimized/hero/014.webp", "images/optimized/hero/015.webp", "images/optimized/hero/016.webp", "images/optimized/hero/017.webp", "images/optimized/hero/018.webp", "images/optimized/hero/019.webp", "images/optimized/hero/020.webp", "images/optimized/hero/021.webp", "images/optimized/hero/022.webp", "images/optimized/hero/023.webp", "images/optimized/hero/024.webp", "images/optimized/hero/025.webp", "images/optimized/hero/026.webp", "images/optimized/hero/027.webp", "images/optimized/hero/028.webp", "images/optimized/hero/029.webp", "images/optimized/hero/031.webp", "images/optimized/hero/032.webp", "images/optimized/hero/033.webp", "images/optimized/hero/034.webp", "images/optimized/hero/035.webp", "images/optimized/hero/036.webp", "images/optimized/hero/037.webp", "images/optimized/hero/038.webp", "images/optimized/hero/039.webp", "images/optimized/hero/042.webp", "images/optimized/hero/043.webp", "images/optimized/hero/044.webp", "images/optimized/hero/045.webp", "images/optimized/hero/046.webp", "images/optimized/hero/047.webp", "images/optimized/hero/048.webp", "images/optimized/hero/049.webp", "images/optimized/hero/050.webp", "images/optimized/hero/051.webp", "images/optimized/hero/052.webp", "images/optimized/hero/054.webp", "images/optimized/hero/055.webp", "images/optimized/hero/056.webp", "images/optimized/hero/057.webp", "images/optimized/hero/058.webp", "images/optimized/hero/059.webp"];
let heroImages = desktopHeroImages;
let heroLoadVersion = 0;
const mobileHeroQuery = window.matchMedia?.("(max-width: 700px), (pointer: coarse) and (max-width: 1000px)");
const loadedHeroImages = new Map();
let heroSwitchVersion = 0;
let pendingHeroSlide = null;
function loadHeroImage(path, retry = true) {
  if (loadedHeroImages.has(path)) return loadedHeroImages.get(path);
  const request = new Promise(resolve => {
    const image = new Image();
    image.decoding = "async";
    let timer;
    const finish = value => {
      clearTimeout(timer);
      image.onload = image.onerror = null;
      resolve(value);
    };
    timer = setTimeout(() => finish(null), 12000);
    image.onload = () => finish(image);
    image.onerror = () => finish(null);
    image.src = path;
  }).then(async image => {
    if (!image) {
      loadedHeroImages.delete(path);
      if (retry && !document.hidden) return loadHeroImage(path, false);
    }
    return image;
  });
  // Keep a small decoded-image cache rather than retaining every full-size background.
  if (loadedHeroImages.size >= 3) loadedHeroImages.delete(loadedHeroImages.keys().next().value);
  loadedHeroImages.set(path, request);
  return request;
}
function setHeroSource(slide, path) {
  slide.src = path;
  const mobileSource = document.getElementById("hero-mobile-source");
  if (mobileSource) mobileSource.srcset = path;
}
function preloadNextHeroImage() {
  if (heroImages.length > 1 && !document.hidden && !(typeof navigator !== "undefined" && navigator.connection?.saveData)) void loadHeroImage(heroImages[(currentSlide + 1) % heroImages.length]);
}
async function loadMobileHeroImage(path) {
  const image = await loadHeroImage(path);
  return Boolean(image && image.naturalHeight > image.naturalWidth);
}
async function discoverHeroImages() {
  const version = ++heroLoadVersion;
  ++heroSwitchVersion;
  pendingHeroSlide = null;
  const slide = document.getElementById("hero-slide");
  currentSlide = 0;
  heroImages = mobileHeroQuery?.matches ? [] : desktopHeroImages;
  if (slide) {
    if (heroImages.length) setHeroSource(slide, heroImages[0]);
    else slide.removeAttribute("src");
    slide.hidden = !heroImages.length;
  }
  if (!mobileHeroQuery?.matches) {
    preloadNextHeroImage();
    return;
  }
  const config = window.MOBILE_BACKGROUNDS;
  if (!config) return;
  if (config.lazy && Array.isArray(config.files)) {
    heroImages = config.files.map(file => `${config.folder}${file}`);
    if (slide && heroImages.length) {
      setHeroSource(slide, heroImages[0]);
      slide.hidden = false;
    }
    preloadNextHeroImage();
    return;
  }
  if (Array.isArray(config.files)) {
    const paths = config.files.map(file => `${config.folder}${file}`);
    const available = new Set();
    for (const path of paths) {
      const loaded = await loadMobileHeroImage(path);
      if (version !== heroLoadVersion) return;
      if (!loaded) continue;
      available.add(path);
      const selected = heroImages[currentSlide];
      heroImages = paths.filter(candidate => available.has(candidate));
      currentSlide = selected ? heroImages.indexOf(selected) : 0;
      if (!selected && slide) {
        setHeroSource(slide, heroImages[0]);
        slide.hidden = false;
      }
    }
    return;
  }
  for (let number = 1; number <= config.maxImages; number++) {
    let found = false;
    for (const extension of config.extensions) {
      const path = `${config.folder}${String(number).padStart(3, "0")}.${extension}`;
      const loaded = await loadMobileHeroImage(path);
      if (version !== heroLoadVersion) return;
      if (!loaded) continue;
      heroImages.push(path);
      if (heroImages.length === 1 && slide) {
        setHeroSource(slide, path);
        slide.hidden = false;
      }
      found = true;
      break;
    }
    if (!found) break;
  }
}
// Safari before 14 only has the deprecated addListener on MediaQueryList.
if (mobileHeroQuery?.addEventListener) mobileHeroQuery.addEventListener("change", discoverHeroImages);
else mobileHeroQuery?.addListener?.(discoverHeroImages);
let easterEggOpen = false;
async function changeHeroSlide() {
  if (easterEggOpen) return;
  const heroSlide = document.getElementById("hero-slide");
  if (!heroSlide || !heroImages.length) {
    return;
  }
  if (heroImages.length === 1) {
    return;
  }
  const request = ++heroSwitchVersion;
  // Count clicks immediately, even while a previous target is still loading.
  const next = ((pendingHeroSlide ?? currentSlide) + 1) % heroImages.length;
  pendingHeroSlide = next;
  if (next === currentSlide) {
    pendingHeroSlide = null;
    return;
  }
  const path = heroImages[next];
  const image = await loadHeroImage(path);
  if (request !== heroSwitchVersion) return;
  pendingHeroSlide = null;
  if (!image) return;
  currentSlide = next;
  setHeroSource(heroSlide, path);
  preloadNextHeroImage();
}
let messageSubmitting = false;
let wallRevision = 0;
let messageLoadId = 0;
let messageLoadState = "idle";
const PUBLIC_COMMENT_CACHE_MS = 30_000;
const pendingWallMessages = new Map();
const deletedWallMessages = new Set();
window.removeWallMessage = (id) => {
  deletedWallMessages.add(id);
  pendingWallMessages.delete(id);
  document.querySelectorAll(".floating-message").forEach(element => {
    if (Number(element.dataset.commentId) === id) element.disposeMessage();
  });
  if (messageLoadState === "ready" && !document.querySelectorAll(".floating-message").length) {
    messageLoadState = "empty";
    updateMessageLoadStatus();
  }
};
let messageRetryAt = 0;
let messageRetryTimer = null;
// The visible status ticks every second; screen readers only hear the start and the end of a countdown.
let messageAnnouncedRetryAt = 0;
// Retry-After is either delta-seconds or an HTTP date; fall back to 30 s when absent or invalid.
function retryAfterSeconds(value) {
  return parseRetryAfterSeconds(value) ?? 30;
}
function updateMessageLoadStatus() {
  if (messageRetryTimer !== null) clearTimeout(messageRetryTimer);
  messageRetryTimer = null;
  const status = document.getElementById("message-load-status");
  const retry = document.getElementById("message-retry");
  const wall = document.getElementById("floating-wall");
  const announce = document.getElementById("message-load-announce");
  const retryRemaining = messageLoadState === "ratelimited" ? Math.max(0, messageRetryAt - Date.now()) : 0;
  if (status) {
    const text = { loading: ["正在加载留言…", "Loading messages…"], error: ["留言加载失败，请检查连接后重试。", "Could not load messages. Check your connection and retry."], empty: ["还没有留言，来留下第一条吧。", "No messages yet. Leave the first one."], ready: ["", ""], idle: ["", ""] };
    if (messageLoadState === "ratelimited") {
      const seconds = String(Math.ceil(retryRemaining / 1000));
      status.textContent = retryRemaining > 0
        ? pageText("留言读取过于频繁，请在 {n} 秒后重试。", "Too many requests. Please retry in {n} s.").replace("{n}", seconds)
        : { zh: "现在可以重新加载留言。", en: "You can retry loading messages now.", ja: "メッセージを再読み込みできます。" }[currentLanguage];
    } else status.textContent = pageText(...text[messageLoadState]);
    if (announce) {
      // Mid-countdown ticks leave the live region alone; only a new countdown or a state change is announced.
      const ticking = retryRemaining > 0 && messageAnnouncedRetryAt === messageRetryAt;
      if (retryRemaining > 0) messageAnnouncedRetryAt = messageRetryAt;
      else messageAnnouncedRetryAt = 0;
      if (!ticking && announce.textContent !== status.textContent) announce.textContent = status.textContent;
    }
  }
  if (retry) {
    retry.hidden = messageLoadState !== "error" && messageLoadState !== "ratelimited";
    retry.disabled = retryRemaining > 0;
  }
  if (retryRemaining > 0) messageRetryTimer = setTimeout(updateMessageLoadStatus, Math.min(1000, retryRemaining));
  wall?.setAttribute?.("aria-busy", String(messageLoadState === "loading"));
}
const MAX_NICKNAME_LENGTH = 30;
const MAX_COMMENT_LENGTH = 500;
const MAX_COMMENT_LINE_BREAKS = 15;
// Same normalisation as the server: line separators -> LF, 3+ newlines collapse to 2, then trim.
function countCommentLineBreaks(value) {
  const text = String(value ?? "").normalize("NFC").replace(/\r\n?|[\u2028\u2029]/gu, "\n").replace(/\n{3,}/gu, "\n\n").trim();
  return (text.match(/\n/gu) || []).length;
}
// Count like the server: NFC first, then code points (a decomposed "é" is one character, not two).
function unicodeLength(value) {
  return Array.from(String(value ?? "").normalize("NFC")).length;
}
// With the u flag a valid surrogate pair is one code point, so only unpaired halves match (same as the server).
const LONE_SURROGATE = /[\uD800-\uDFFF]/u;
function hasLoneSurrogate(value) {
  return LONE_SURROGATE.test(String(value ?? ""));
}
function showLengthFeedback(field) {
  if (field === "nickname") showMessageFeedback(() => pageText("昵称不能超过 {max} 个字符。", "Nicknames can be up to {max} characters.").replace("{max}", String(MAX_NICKNAME_LENGTH)));
  else showMessageFeedback(() => pageText("留言不能超过 {max} 个字符。", "Messages can be up to {max} characters.").replace("{max}", String(MAX_COMMENT_LENGTH)));
}
// While typing/pasting: trim to the limit and say so (never silently). Returns the trimmed field, if any.
function enforceCommentFieldLimits(nameInput, messageInput) {
  let trimmed = null;
  if (nameInput && unicodeLength(nameInput.value) > MAX_NICKNAME_LENGTH) {
    nameInput.value = Array.from(nameInput.value.normalize("NFC")).slice(0, MAX_NICKNAME_LENGTH).join("");
    trimmed = "nickname";
  }
  if (messageInput && unicodeLength(messageInput.value) > MAX_COMMENT_LENGTH) {
    messageInput.value = Array.from(messageInput.value.normalize("NFC")).slice(0, MAX_COMMENT_LENGTH).join("");
    trimmed = trimmed || "content";
  }
  if (trimmed) showLengthFeedback(trimmed);
  return trimmed;
}
// One key per submit action: a manual retry of the same unchanged text after a timeout
// reuses it, so the server returns the first result instead of posting a second copy.
let pendingCommentAttempt = null;
function newIdempotencyKey() {
  const webCrypto = globalThis.crypto;
  if (typeof webCrypto?.randomUUID === "function") return webCrypto.randomUUID();
  if (typeof webCrypto?.getRandomValues !== "function") return null;
  return Array.from(webCrypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, "0")).join("");
}
function commentIdempotencyKey(nickname, content) {
  if (pendingCommentAttempt?.nickname !== nickname || pendingCommentAttempt?.content !== content) {
    pendingCommentAttempt = { nickname, content, key: newIdempotencyKey() };
  }
  return pendingCommentAttempt.key;
}
async function addMessage() {
  if (messageSubmitting) return;
  const nameInput = document.getElementById("message-name");
  const messageInput = document.getElementById("message-input");
  if (!nameInput || !messageInput) return;
  // No silent truncation on submit: an over-length field is reported below and nothing is sent.
  const nickname = nameInput.value.trim();
  const content = messageInput.value.trim();
  if (!nickname || !content) {
    showMessageFeedback(!nickname ? () => pageText("请输入昵称。", "Please enter a nickname.") : () => pageText("请输入留言内容。", "Please enter a message."));
    (!nickname ? nameInput : messageInput).focus();
    return;
  }
  if (hasLoneSurrogate(nickname) || hasLoneSurrogate(content)) {
    showMessageFeedback(() => pageText("内容包含无效字符，请删除后重试。", "The text contains an invalid character. Please remove it and try again."));
    (hasLoneSurrogate(nickname) ? nameInput : messageInput).focus();
    return;
  }
  if (unicodeLength(nickname) > MAX_NICKNAME_LENGTH) {
    showLengthFeedback("nickname");
    nameInput.focus();
    return;
  }
  if (unicodeLength(content) > MAX_COMMENT_LENGTH) {
    showLengthFeedback("content");
    messageInput.focus();
    return;
  }
  if (countCommentLineBreaks(content) > MAX_COMMENT_LINE_BREAKS) {
    showMessageFeedback(() => pageText("留言换行太多，最多 15 个换行。", "Your message has too many line breaks (up to 15)."));
    messageInput.focus();
    return;
  }
  const button = document.getElementById("message-submit") || document.querySelector(".message-box button");
  const originalName = nameInput.value;
  const originalContent = messageInput.value;
  messageSubmitting = true;
  showMessageFeedback(() => pageText("正在发送…", "Posting…"), false);
  if (button) button.disabled = true;
  try {
    const idempotencyKey = commentIdempotencyKey(nickname, content);
    const headers = { "Content-Type": "application/json", ...idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {} };
    const response = await (window.siteFetch || fetch)(COMMENTS_API, { method: "POST", headers, credentials: "include", body: JSON.stringify({ nickname, content }) });
    // Gateway/proxy errors (e.g. an empty 429) carry no JSON; the status alone still picks the message.
    const data = response.ok ? await response.json() : await response.json().catch(() => null);
    if (!response.ok) {
      const failure = new Error("Comment rejected");
      failure.userMessage = () => commentErrorMessage(data, response);
      throw failure;
    }
    if (!data.comment || !Number.isSafeInteger(data.comment.id)) {
      throw new SyntaxError("Invalid comment response");
    }
    pendingCommentAttempt = null;
    if (nameInput.value === originalName) nameInput.value = "";
    if (messageInput.value === originalContent) messageInput.value = "";
    wallRevision++;
    pendingWallMessages.set(data.comment.id, { revision: wallRevision, message: data.comment, retainUntil: Date.now() + PUBLIC_COMMENT_CACHE_MS });
    // A successful post also clears an earlier load error: the wall now shows a message.
    if (messageLoadState === "empty" || messageLoadState === "error" || messageLoadState === "ratelimited") messageLoadState = "ready";
    updateMessageLoadStatus();
    createFloatingMessage(data.comment, false);
    showMessageFeedback(() => pageText("留言已贴到墙上。", "Your message is on the wall."), false);
    window.dispatchEvent(new Event("commentposted"));
  } catch (error) {
    console.error("留言发布失败：", error);
    // Only show text we localized ourselves; never surface a raw Error message.
    const networkFailure = error instanceof TypeError || error instanceof SyntaxError || error?.name === "TimeoutError" || error?.name === "AbortError";
    showMessageFeedback(typeof error?.userMessage === "function" ? error.userMessage : networkFailure ? () => pageText("无法连接服务器或响应异常，请稍后重试。", "The server is unavailable or returned an invalid response. Please try again.") : () => pageText("留言发布失败。", "Failed to post your message."));
  } finally {
    messageSubmitting = false;
    if (button) button.disabled = false;
  }
}
const messageTracks = [];
async function loadMessages() {
  const revision = wallRevision;
  const startedAt = Date.now();
  const loadId = ++messageLoadId;
  messageLoadState = "loading";
  updateMessageLoadStatus();
  try {
    // The public wall needs no cookies; an uncredentialed GET reuses the <link rel="preconnect" crossorigin> socket.
    const response = await (window.siteFetch || fetch)(COMMENTS_API, { credentials: "omit", cache: "no-store" });
    if (response.status === 429) {
      if (loadId !== messageLoadId) return;
      messageRetryAt = Date.now() + retryAfterSeconds(response.headers?.get?.("Retry-After")) * 1000;
      messageLoadState = "ratelimited";
      updateMessageLoadStatus();
      return;
    }
    if (!response.ok) throw new Error("无法读取留言");
    const data = await response.json();
    if (!Array.isArray(data.comments)) throw new Error("留言响应格式不正确");
    if (loadId !== messageLoadId) return;
    const wall = document.getElementById("floating-wall");
    if (!wall) return;
    document.querySelectorAll(".floating-message").forEach((element) => element.disposeMessage());
    messageTracks.length = 0;
    const merged = new Map(data.comments.map((message) => [message.id, message]));
    pendingWallMessages.forEach((entry, id) => {
      // Another server instance can return its older public-list cache, even
      // after a previous response already included our successfully posted row.
      if (entry.revision > revision || entry.retainUntil > startedAt) merged.set(id, entry.message);
      if (entry.retainUntil <= Date.now()) pendingWallMessages.delete(id);
    });
    const comments = [...merged.values()].filter((message) => !deletedWallMessages.has(message.id) && (!message.expiresAt || Date.parse(message.expiresAt) > Date.now()));
    const created = comments.map((message) => createFloatingMessage(message, true, true)).filter(Boolean);
    created.forEach((element) => element.refreshLayout());
    messageLoadState = comments.length ? "ready" : "empty";
    updateMessageLoadStatus();
  } catch (error) {
    if (loadId !== messageLoadId) return;
    console.error("留言读取失败：", error);
    messageLoadState = "error";
    updateMessageLoadStatus();
  }
}
// message is a string or a function returning the current-language text; functions are
// re-run on languagechange so the status follows a language switch.
function showMessageFeedback(message, error = true) {
  const render = typeof message === "function" ? message : () => message;
  const status = document.getElementById("message-submit-status");
  if (!status) { if (error) alert(render()); return; }
  status._renderFeedback = render;
  status.textContent = render();
  status.dataset.error = String(error);
}
window.addEventListener?.("languagechange", () => {
  const status = document.getElementById("message-submit-status");
  if (typeof status?._renderFeedback === "function") status.textContent = status._renderFeedback();
});
let wallInView = true;
let wallStatic = false;
const MAX_OVERLAP = 0.4;
function getVerticalOverlapRatio(y1, h1, y2, h2) {
  const top = Math.max(y1, y2);
  const bottom = Math.min(y1 + h1, y2 + h2);
  const overlap = Math.max(0, bottom - top);
  const smallerHeight = Math.min(h1, h2);
  if (smallerHeight <= 0) {
    return 0;
  }
  return overlap / smallerHeight;
}
function findSafeY(messageHeight, wallHeight) {
  const padding = 15;
  const maxY = wallHeight - messageHeight - padding;
  for (let attempt = 0; attempt < 100; attempt++) {
    const y = padding + Math.random() * Math.max(1, maxY - padding);
    let safe = true;
    for (const other of messageTracks) {
      const overlapRatio = getVerticalOverlapRatio(y, messageHeight, other.y, other.height);
      if (overlapRatio > MAX_OVERLAP) {
        safe = false;
        break;
      }
    }
    if (safe) {
      messageTracks.push({ y, height: messageHeight });
      return y;
    }
  }
  let bestY = padding;
  let bestScore = Infinity;
  for (let y = padding; y <= maxY; y += 5) {
    let worstOverlap = 0;
    for (const other of messageTracks) {
      const ratio = getVerticalOverlapRatio(y, messageHeight, other.y, other.height);
      worstOverlap = Math.max(worstOverlap, ratio);
    }
    if (worstOverlap < bestScore) {
      bestScore = worstOverlap;
      bestY = y;
    }
  }
  messageTracks.push({ y: bestY, height: messageHeight });
  return bestY;
}
const reducedMotionQuery = window.matchMedia?.("(prefers-reduced-motion: reduce)");
function createFloatingMessage(message, startInside = false, deferLayout = false) {
  const wall = document.getElementById("floating-wall");
  const expiresAt = message.expiresAt ? Date.parse(message.expiresAt) : NaN;
  if (!wall || Number.isFinite(expiresAt) && expiresAt <= Date.now()) return;
  const element = document.createElement("div");
  element.dataset.commentId = String(message.id);
  element.className = message.isGuest === true ? "floating-message guest-message"
    : message.isAdmin === true ? "floating-message user-message admin-message" : "floating-message user-message";
  if (Number.isFinite(expiresAt)) element.dataset.expiresAt = String(expiresAt);
  let track;
  let animation;
  element.refreshLanguage = (deferLayout = false) => {
    // Same identity label as the "my comments" panel (js/i18n.js siteIdentityLabel), in every site language.
    const identity = window.siteIdentityLabel?.(message.isGuest, currentLanguage, message.isAdmin === true) ?? "";
    element.textContent = (message.nickname || message.name || "Anonymous") + identity + "： " + (message.content || message.text || "");
    if (element.isConnected && !deferLayout) element.refreshLayout();
  };
  element.updateMotion = () => {
    if (!animation) return;
    if (document.hidden || reducedMotionQuery?.matches || wallStatic || !wallInView) animation.pause?.();
    else animation.play?.();
  };
  element.refreshLayout = () => {
    if (wallStatic || reducedMotionQuery?.matches) {
      animation?.cancel();
      animation = null;
      if (track) { const index = messageTracks.indexOf(track); if (index >= 0) messageTracks.splice(index, 1); track = null; }
      return;
    }
    const progress = animation ? animation.currentTime / animation.effect.getTiming().duration % 1 : startInside ? Math.random() : 0;
    if (animation) animation.cancel();
    if (track) {
      const index = messageTracks.indexOf(track);
      if (index >= 0) messageTracks.splice(index, 1);
    }
    const y = findSafeY(element.offsetHeight, wall.clientHeight);
    track = messageTracks[messageTracks.length - 1];
    const startX = wall.clientWidth + 30;
    const endX = -element.offsetWidth - 30;
    const duration = (startX - endX) / 70 * 1e3;
    animation = element.animate([{ transform: `translate3d(${startX}px, ${y}px, 0)` }, { transform: `translate3d(${endX}px, ${y}px, 0)` }], { duration, iterations: Infinity, easing: "linear" });
    animation.currentTime = reducedMotionQuery?.matches ? duration * Math.max(0.15, Math.min(0.85, progress)) : progress * duration;
    element.updateMotion();
  };
  element.disposeMessage = () => {
    if (animation) animation.cancel();
    const index = messageTracks.indexOf(track);
    if (index >= 0) messageTracks.splice(index, 1);
    element.remove();
  };
  element.refreshLanguage();
  element.style.left = "0";
  element.style.top = "0";
  // A newly posted message belongs at the top, matching the order a reload produces in static mode.
  if (!deferLayout && wall.firstChild && typeof wall.insertBefore === "function") wall.insertBefore(element, wall.firstChild);
  else wall.appendChild(element);
  // Batched callers append every message first and lay them out afterwards (perf P1: one forced layout, not one per message).
  if (deferLayout) return element;
  element.refreshLayout();
  return element;
}
function removeExpiredMessages() {
  document.querySelectorAll(".floating-message[data-expires-at]").forEach((element) => {
    if (Number(element.dataset.expiresAt) <= Date.now()) element.disposeMessage();
  });
  if (messageLoadState === "ready" && !document.querySelectorAll(".floating-message").length) {
    messageLoadState = "empty";
    updateMessageLoadStatus();
  }
}
function updateMotionState() {
  document.documentElement.classList?.toggle("page-hidden", Boolean(document.hidden));
  document.querySelectorAll(".floating-message").forEach(element => element.updateMotion?.());
}
const refreshWallForMotion = () => document.querySelectorAll(".floating-message").forEach(element => element.refreshLayout());
if (reducedMotionQuery?.addEventListener) reducedMotionQuery.addEventListener("change", refreshWallForMotion);
else reducedMotionQuery?.addListener?.(refreshWallForMotion);
// Expiry is measured in months; polling every second only burned battery.
setInterval(() => { if (!document.hidden) removeExpiredMessages(); }, 30000);
document.addEventListener("visibilitychange", () => {
  updateMotionState();
  if (!document.hidden) removeExpiredMessages();
});
let wallResizeTimer;
let wallResizeWidth = window.innerWidth;
window.addEventListener("resize", () => {
  // Height-only resizes (iOS address bar collapsing while scrolling) must not reshuffle the wall.
  if (window.innerWidth === wallResizeWidth) return;
  wallResizeWidth = window.innerWidth;
  clearTimeout(wallResizeTimer);
  wallResizeTimer = setTimeout(() => document.querySelectorAll(".floating-message").forEach(element => element.refreshLayout()), 150);
});
const OTHER_SINGER_TAG = "其他";
const TAG_PRIORITY = new Map([
  ["anticyclone", 0],
  ["weather station", 1],
  ["singles", 2]
]);
let singerTagCounts = new Map();
// js/songs.js can fail to load (flaky network/CDN); keep the pre-rendered list and the rest of the page working.
function songsAvailable() {
  return typeof SONGS !== "undefined" && Array.isArray(SONGS);
}
function buildSingerTagCounts() {
  const counts = new Map();
  if (!songsAvailable()) return counts;
  SONGS.forEach(({ singers }) => {
    const uniqueSingers = new Set(singers.map((singer) => normalizeTag(singer)));
    uniqueSingers.forEach((singer) => {
      counts.set(singer, (counts.get(singer) || 0) + 1);
    });
  });
  singerTagCounts = counts;
}
function isSingleSongSinger(tag) {
  return (singerTagCounts.get(normalizeTag(tag)) || 0) === 1;
}
// Null-prototype maps: a search for "constructor" or "__proto__" must not hit Object.prototype.
const TAG_ALIASES = Object.assign(Object.create(null), { "other": "其他", "反气旋": "anticyclone", "anticyclone": "anticyclone", "气象站": "weather station", "weather station": "weather station", "单曲": "singles", "single": "singles", "singles": "singles", "yuki": "歌爱雪", "kaai yuki": "歌爱雪", "歌爱雪 / kaai yuki": "歌爱雪", "miku": "初音未来", "hatsune miku": "初音未来", "初音未来 / hatsune miku": "初音未来", "hime": "鸣花hime", "meika hime": "鸣花hime", "鸣花hime / meika hime": "鸣花hime", "maki": "弦卷真纪", "tsurumaki maki": "弦卷真纪", "弦卷真纪 / tsurumaki maki": "弦卷真纪", "sekai": "星界", "星界 / sekai": "星界", "rime": "里命", "里命 / rime": "里命", "una": "音街鳗", "otomachi una": "音街鳗", "音街鳗 / otomachi una": "音街鳗", "nagi beta": "nagiβ", "nagiβ": "nagiβ", "kazehiki": "カゼヒキβ", "kazehiki beta": "カゼヒキβ", "kazehiki β": "カゼヒキβ", "カゼヒキβ / kazehiki β": "カゼヒキβ", "shuo": "彩澄しゅお", "asumi shuo": "彩澄しゅお", "彩澄しゅお / asumi shuo": "彩澄しゅお", "ayazumi shuo": "彩澄しゅお", "彩澄しゅお / ayazumi shuo": "彩澄しゅお", "ririse": "彩澄りりせ", "asumi ririse": "彩澄りりせ", "彩澄りりせ / asumi ririse": "彩澄りりせ", "ayazumi ririse": "彩澄りりせ", "彩澄りりせ / ayazumi ririse": "彩澄りりせ" });
const TAG_DISPLAY_NAMES = Object.assign(Object.create(null), { "anticyclone": { zh: "反气旋", en: "ANTICYCLONE" }, "weather station": { zh: "气象站", en: "WEATHER STATION" }, "singles": { zh: "单曲", en: "SINGLES" }, "歌爱雪": { zh: "歌爱雪 / Kaai Yuki", en: "Kaai Yuki" }, "初音未来": { zh: "初音未来 / Hatsune Miku", en: "Hatsune Miku" }, "鸣花hime": { zh: "鸣花Hime / MEIKA Hime", en: "MEIKA Hime" }, "弦卷真纪": { zh: "弦卷真纪 / Tsurumaki Maki", en: "Tsurumaki Maki" }, "星界": { zh: "星界 / SEKAI", en: "SEKAI" }, "里命": { zh: "里命 / RIME", en: "RIME" }, "音街鳗": { zh: "音街鳗 / Otomachi Una", en: "Otomachi Una" }, "nagiβ": { zh: "nagiβ", en: "nagiβ" }, "カゼヒキβ": { zh: "カゼヒキβ / Kazehiki β", en: "Kazehiki β" }, "彩澄しゅお": { zh: "彩澄しゅお / Asumi Shuo", en: "Asumi Shuo" }, "彩澄りりせ": { zh: "彩澄りりせ / Asumi Ririse", en: "Asumi Ririse" }, "其他": { zh: "其他", en: "Other" } });

TAG_DISPLAY_NAMES["镜音连"] = { zh: "镜音连 / Kagamine Len", en: "Kagamine Len", ja: "鏡音レン" };
TAG_ALIASES["鏡音レン"] = "镜音连";
TAG_ALIASES["kagamine len"] = "镜音连";
TAG_ALIASES["len"] = "镜音连";
TAG_DISPLAY_NAMES["镜音铃"] = { zh: "镜音铃 / Kagamine Rin", en: "Kagamine Rin", ja: "鏡音リン" };
TAG_ALIASES["鏡音リン"] = "镜音铃";
TAG_ALIASES["kagamine rin"] = "镜音铃";
TAG_ALIASES["rin"] = "镜音铃";
TAG_DISPLAY_NAMES["anticyclone"].ja = "ANTICYCLONE";
TAG_DISPLAY_NAMES["weather station"].ja = "WEATHER STATION";
TAG_DISPLAY_NAMES["singles"].ja = "シングル";
TAG_ALIASES["シングル"] = "singles";
TAG_DISPLAY_NAMES["歌爱雪"].ja = "歌愛ユキ";
TAG_ALIASES["歌愛ユキ"] = "歌爱雪";
TAG_DISPLAY_NAMES["初音未来"].ja = "初音ミク";
TAG_ALIASES["初音ミク"] = "初音未来";
TAG_DISPLAY_NAMES["鸣花hime"].ja = "鳴花ヒメ";
TAG_ALIASES["鳴花ヒメ"] = "鸣花hime";
TAG_DISPLAY_NAMES["弦卷真纪"].ja = "弦巻マキ";
TAG_ALIASES["弦巻マキ"] = "弦卷真纪";
TAG_DISPLAY_NAMES["星界"].ja = "星界";
TAG_DISPLAY_NAMES["里命"].ja = "裏命";
TAG_ALIASES["裏命"] = "里命";
TAG_DISPLAY_NAMES["音街鳗"].ja = "音街ウナ";
TAG_ALIASES["音街ウナ"] = "音街鳗";
TAG_DISPLAY_NAMES["nagiβ"].ja = "nagiβ";
TAG_DISPLAY_NAMES["カゼヒキβ"].ja = "カゼヒキβ";
TAG_DISPLAY_NAMES["彩澄しゅお"].ja = "彩澄しゅお";
TAG_DISPLAY_NAMES["彩澄りりせ"].ja = "彩澄りりせ";
TAG_DISPLAY_NAMES["其他"].ja = "その他";
TAG_ALIASES["その他"] = "其他";

TAG_DISPLAY_NAMES["星尘Infinity"] = { zh: "星尘Infinity", en: "Stardust Infinity", ja: "星塵Infinity" };
TAG_ALIASES["stardust"] = "星尘Infinity";
TAG_ALIASES["stardust infinity"] = "星尘Infinity";
TAG_ALIASES["星塵infinity"] = "星尘Infinity";
TAG_ALIASES["星塵Infinity"] = "星尘Infinity";
TAG_DISPLAY_NAMES["宮下遊"] = { zh: "宮下遊", en: "Miyashita Yuu", ja: "宮下遊" };
TAG_ALIASES["miyashita"] = "宮下遊";
TAG_ALIASES["miyashita yuu"] = "宮下遊";
TAG_ALIASES["宫下游"] = "宮下遊";
TAG_ALIASES["宮下游"] = "宮下遊";
TAG_DISPLAY_NAMES["稲葉曇"] = { zh: "稲葉曇", en: "Inabakumori", ja: "稲葉曇" };
TAG_ALIASES["inabakumori"] = "稲葉曇";
TAG_ALIASES["いなばくもり"] = "稲葉曇";
TAG_ALIASES["イナバクモリ"] = "稲葉曇";
TAG_ALIASES["稻叶昙"] = "稲葉曇";
function getTagDisplayLabel(tag) {
  const normalized = normalizeTag(tag);
  const names = TAG_DISPLAY_NAMES[normalized];
  if (!names) {
    return String(tag || "");
  }
  return names[currentLanguage] || names.zh || String(tag || "");
}
function getTagInputLabel(tag, fallback = "") {
  const normalized = normalizeTag(tag);
  const names = TAG_DISPLAY_NAMES[normalized];
  if (!names) {
    return fallback || String(tag || "");
  }
  if (currentLanguage === "zh") {
    return String(names.zh || fallback).split(" / ")[0].trim();
  }
  return names[currentLanguage] || names.en || fallback || String(tag || "");
}
function normalizeTag(tag) {
  const normalized = String(tag || "").trim().toLowerCase().replace(/\s+/g, " ");
  return TAG_ALIASES[normalized] || normalized;
}
function getCleanSongTitle(link) {
  const raw = link.dataset.songTitle || link.textContent || "";
  return raw.replace(/^\s*\d+\s*[　\s]+/, "").trim();
}
const mobileSongsQuery = window.matchMedia?.("(max-width: 700px), (pointer: coarse) and (max-width: 1000px)");
let mobileSongsExpanded = false;
// The songs phones show first are chosen in js/songs.js (mobileFeatured). The list is built from that
// data with data-mobile-featured, which the stylesheet reads too, so the filter and the CSS cannot disagree.
function isFeaturedSong(link) {
  return link.dataset.mobileFeatured === "true";
}
function renderSongs() {
  const list = document.getElementById("song-list");
  if (!list || !songsAvailable()) return;
  // Build off-document and insert once: one style/layout pass instead of one per song (perf P1).
  const fragment = document.createDocumentFragment?.() || null;
  if (!fragment) list.replaceChildren();
  const links = [];
  SONGS.forEach((song, index) => {
    const link = document.createElement("a");
    link.href = song.youtube;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.dataset.album = song.album;
    link.dataset.songTitle = song.title;
    if (song.mobileFeatured === true) link.dataset.mobileFeatured = "true";
    link._songData = song;
    link.textContent = String(index + 1).padStart(2, "0") + "　" + song.title;
    (fragment || list).appendChild(link);
    links.push(link);
  });
  prepareSongTags(links);
  if (fragment) list.replaceChildren(fragment);
  return true;
}
function prepareSongTags(links) {
  buildSingerTagCounts();
  (links || document.querySelectorAll(".song-scroll a")).forEach((link) => {
    const title = getCleanSongTitle(link);
    const albumTitle = String(link.dataset.album || "").trim();
    link.dataset.songTitle = title;
    const htmlTags = String(link.dataset.tags || "").split(",").map((tag) => tag.trim()).filter(Boolean);
    const singers = link._songData?.singers || [];
    const hasSingleSongSinger = singers.some(isSingleSongSinger);
    const forceOtherTag = link._songData?.other === true;
    const rawFilterTags = [albumTitle, ...htmlTags, ...singers, ...(hasSingleSongSinger || forceOtherTag ? [OTHER_SINGER_TAG] : [])];
    const seen = new Set();
    const filterTags = rawFilterTags.filter((tag) => {
      const normalized = normalizeTag(tag);
      if (!normalized || seen.has(normalized)) {
        return false;
      }
      seen.add(normalized);
      return true;
    });
    link._songTags = filterTags.map(normalizeTag);
    const rawDisplayTags = [albumTitle, ...singers, ...htmlTags];
    const displaySeen = new Set();
    link._songTagLabels = rawDisplayTags.filter((tag) => {
      const normalized = normalizeTag(tag);
      if (!normalized || displaySeen.has(normalized)) {
        return false;
      }
      displaySeen.add(normalized);
      return true;
    });
    renderInlineSongTags(link);
  });
}
// Same rules as tools/youtube-id.mjs (kept identical; tools/tests/youtube-id.test.cjs compares them).
function youtubeVideoId(value) {
  if (typeof value !== "string") return null;
  let url;
  try { url = new URL(value); } catch { return null; }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
  let id = null;
  if (url.hostname === "youtu.be") {
    const parts = url.pathname.split("/");
    if (parts.length === 2) id = parts[1];
  } else if (["youtube.com", "www.youtube.com", "m.youtube.com"].includes(url.hostname)) {
    if (url.pathname === "/watch") {
      const values = url.searchParams.getAll("v");
      if (values.length === 1) id = values[0];
    } else {
      id = /^\/(?:embed|shorts)\/([^/]+)$/u.exec(url.pathname)?.[1] ?? null;
    }
  }
  return id !== null && /^[A-Za-z0-9_-]{11}$/u.test(id) ? id : null;
}
function getSongThumbnailUrl(href) {
  const id = youtubeVideoId(href);
  return id ? `https://i.ytimg.com/vi/${id}/mqdefault.jpg` : null;
}
function formatChineseViews(count) {
  const units = [[100000000, "亿"], [10000, "万"]];
  const formatter = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 1, useGrouping: false });
  for (let index = 0; index < units.length; index++) {
    const [minimum, label] = units[index];
    if (count < minimum) continue;
    const formatted = formatter.format(count / minimum);
    const larger = units[index - 1];
    // One decimal can round 99,999,999 up to 10000万. Carry into the next unit instead.
    if (larger && Number(formatted) * minimum >= larger[0]) return formatter.format(count / larger[0]) + larger[1];
    return formatted + label;
  }
  return count.toLocaleString("zh-CN");
}
function renderInlineSongTags(link) {
  if (link.classList.contains("tag-ready")) return;
  const originalText = link.textContent.trim();
  link.textContent = "";
  const thumbnail = document.createElement("span");
  thumbnail.className = "song-thumbnail";
  thumbnail.setAttribute("aria-hidden", "true");
  const placeholder = document.createElement("span");
  placeholder.className = "song-thumbnail-placeholder";
  placeholder.textContent = "♪";
  thumbnail.appendChild(placeholder);
  const thumbnailUrl = getSongThumbnailUrl(link.href);
  if (thumbnailUrl) {
    const image = document.createElement("img");
    image.alt = "";
    image.width = 320;
    image.height = 180;
    image.loading = "lazy";
    image.decoding = "async";
    image.addEventListener("error", () => image.remove(), { once: true });
    image.src = thumbnailUrl;
    thumbnail.appendChild(image);
  }
  link.appendChild(thumbnail);
  const details = document.createElement("span");
  details.className = "song-details";
  const title = document.createElement("span");
  title.className = "song-title-text";
  title.lang = "ja";
  title.textContent = originalText;
  details.appendChild(title);
  const song = link._songData;
  if (Number.isSafeInteger(song?.viewCount) && song.viewCount >= 0) {
    const views = document.createElement("span");
    views.className = "song-views";
    const zhCount = formatChineseViews(song.viewCount);
    const enCount = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(song.viewCount);
    views.dataset.zh = `YouTube · ${zhCount} 次播放 · 统计于 ${song.viewsCheckedAt}`;
    views.dataset.en = `YouTube · ${enCount} views · As of ${song.viewsCheckedAt}`;
    views.dataset.ja = `YouTube · ${new Intl.NumberFormat("ja-JP", { notation: "compact", maximumFractionDigits: 1 }).format(song.viewCount)} 回再生 · ${song.viewsCheckedAt} 時点`;
    views.textContent = views.dataset[currentLanguage];
    const exactCount = song.viewCount.toLocaleString("en-US");
    views.dataset.titleZh = `${exactCount} 次播放 · ${song.viewsCheckedAt}`;
    views.dataset.titleEn = `${exactCount} ${song.viewCount === 1 ? "view" : "views"} · ${song.viewsCheckedAt}`;
    views.dataset.titleJa = `${exactCount} 回再生 · ${song.viewsCheckedAt}`;
    views.title = views.dataset[`title${currentLanguage[0].toUpperCase()}${currentLanguage.slice(1)}`];
    details.appendChild(views);
  }
  const tagList = document.createElement("span");
  tagList.className = "song-tag-list";
  (link._songTagLabels || []).forEach((tag) => {
    const tagElement = document.createElement("span");
    tagElement.className = "song-inline-tag";
    tagElement.dataset.rawTag = tag;
    tagElement.textContent = getTagDisplayLabel(tag);
    tagList.appendChild(tagElement);
  });
  details.appendChild(tagList);
  link.appendChild(details);
  link.classList.add("tag-ready");
}
function parseTagQuery(value) {
  const plain = [];
  const required = [];
  String(value || "").split(/[,，]+/).map((item) => item.trim()).filter(Boolean).forEach((item) => {
    // Full-width ＋ is what a Chinese/Japanese IME produces; treat it like the ASCII plus.
    const isRequired = /^[+＋]/u.test(item);
    const raw = isRequired ? item.slice(1).trim() : item;
    if (!raw) {
      return;
    }
    const token = normalizeTag(raw);
    if (!token) {
      return;
    }
    if (isRequired) {
      required.push(token);
    } else {
      plain.push(token);
    }
  });
  return { plain: [...new Set(plain)], required: [...new Set(required)] };
}
function normalizeTagSearchText(value) {
  return String(value || "").normalize("NFKC").trim().toLowerCase().replace(/\s+/g, " ");
}
const tagSearchTermsCache = new Map();
function fuzzyTagMatches(queryToken, canonicalTag) {
  const queryText = normalizeTagSearchText(queryToken);
  const canonical = normalizeTag(canonicalTag);
  if (!queryText || !canonical) {
    return false;
  }
  if (normalizeTag(queryText) === canonical) {
    return true;
  }
  const cacheKey = `${currentLanguage}:${canonical}`;
  let searchTerms = tagSearchTermsCache.get(cacheKey);
  if (!searchTerms) {
    const terms = new Set([canonical, getTagDisplayLabel(canonical), getTagInputLabel(canonical, canonical)]);
    Object.entries(TAG_ALIASES).forEach(([alias, target]) => {
      if (normalizeTag(target) === canonical) {
        terms.add(alias);
      }
    });
    searchTerms = [...terms].map(normalizeTagSearchText);
    tagSearchTermsCache.set(cacheKey, searchTerms);
  }
  const needle = normalizeTagSearchText(queryText);
  return searchTerms.some((term) => term.includes(needle));
}
function getAvailableTags() {
  const labels = new Map();
  document.querySelectorAll(".song-scroll a").forEach((link) => {
    const normalizedTags = link._songTags || [];
    normalizedTags.forEach((normalized) => {
      if ((singerTagCounts.get(normalized) || 0) === 1) {
        return;
      }
      if (!labels.has(normalized)) {
        labels.set(normalized, getTagDisplayLabel(normalized));
      }
    });
  });
  return [...labels.entries()].sort((a, b) => {
    const aPriority = TAG_PRIORITY.has(a[0]) ? TAG_PRIORITY.get(a[0]) : 10;
    const bPriority = TAG_PRIORITY.has(b[0]) ? TAG_PRIORITY.get(b[0]) : 10;
    if (aPriority !== bPriority) {
      return aPriority - bPriority;
    }
    if (a[0] === normalizeTag(OTHER_SINGER_TAG)) {
      return 1;
    }
    if (b[0] === normalizeTag(OTHER_SINGER_TAG)) {
      return -1;
    }
    return a[1].localeCompare(b[1], { zh: "zh-CN", en: "en", ja: "ja" }[currentLanguage], { sensitivity: "base" });
  });
}
function renderTagSuggestions() {
  const container = document.getElementById("tag-suggestions");
  const input = document.getElementById("tag-filter-input");
  if (!container || !input) {
    return;
  }
  const query = parseTagQuery(input.value);
  const selected = new Set([...query.plain, ...query.required]);
  container.replaceChildren();
  getAvailableTags().forEach(([normalized, label]) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "tag-chip";
    button.textContent = label;
    button.dataset.tag = normalized;
    const active = selected.has(normalized);
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
    button.addEventListener("click", () => {
      toggleTagInInput(normalized, getTagInputLabel(normalized, label));
    });
    container.appendChild(button);
  });
}
function toggleTagInInput(normalizedTag, displayTag) {
  const input = document.getElementById("tag-filter-input");
  if (!input) {
    return;
  }
  const parts = String(input.value || "").split(/[,，]+/).map((item) => item.trim()).filter(Boolean);
  const existsAt = parts.findIndex((part) => normalizeTag(part.replace(/^[+＋]/u, "")) === normalizedTag);
  if (existsAt >= 0) {
    parts.splice(existsAt, 1);
  } else {
    parts.push(displayTag);
  }
  input.value = parts.join(", ");
  updateTagFilter();
  input.focus();
}
function songMatchesTitle(title, query) {
  return normalizeTagSearchText(title).includes(normalizeTagSearchText(query));
}
function songMatchesSearch(link, query) {
  const matches = (token) => songMatchesTitle(getCleanSongTitle(link), token) || (link._songTags || []).some((tag) => fuzzyTagMatches(token, tag));
  return query.required.every(matches) && (!query.plain.length || query.plain.some(matches));
}
// Typing re-filters 150 ms after the last keystroke: every pass rebuilds the chips, fuzzy-matches each
// song and rewrites the result count, so per-keystroke runs were wasted work and live-region chatter.
const TAG_FILTER_DEBOUNCE_MS = 150;
let tagFilterTimer = null;
function scheduleTagFilter() {
  if (tagFilterTimer !== null) clearTimeout(tagFilterTimer);
  tagFilterTimer = setTimeout(() => {
    tagFilterTimer = null;
    updateTagFilter();
  }, TAG_FILTER_DEBOUNCE_MS);
}
function updateTagFilter() {
  // A direct call (clear button, chip, language switch) supersedes any pending debounced run.
  if (tagFilterTimer !== null) {
    clearTimeout(tagFilterTimer);
    tagFilterTimer = null;
  }
  const input = document.getElementById("tag-filter-input");
  const library = document.querySelector(".song-library");
  const emptyState = document.getElementById("tag-empty-state");
  const count = document.getElementById("tag-result-count");
  if (!input || !library) {
    return;
  }
  const query = parseTagQuery(input.value);
  const filtering = query.plain.length > 0 || query.required.length > 0;
  const favoritesOnly = document.getElementById("favorites-filter")?.getAttribute("aria-pressed") === "true";
  const sorted = ["popular", "title"].includes(document.getElementById("song-sort")?.value);
  // An incoming search/favorites/sort URL always reveals the full library, even on a phone.
  // Keep the controls open after the query is cleared so keyboard focus and the next search survive.
  if (mobileSongsQuery?.matches && (filtering || favoritesOnly || sorted)) mobileSongsExpanded = true;
  const compact = Boolean(mobileSongsQuery?.matches && !mobileSongsExpanded && !filtering && !favoritesOnly && !sorted);
  document.getElementById("songs")?.classList.toggle("song-library-expanded", !compact);
  const expand = document.getElementById("mobile-songs-expand");
  if (expand) {
    expand.hidden = !compact;
    expand.setAttribute("aria-expanded", String(!compact));
  }
  let visibleSongs = 0;
  let totalSongs = 0;
  document.querySelectorAll(".song-scroll a").forEach((link) => {
    totalSongs++;
    const matched = (!compact || isFeaturedSong(link)) && songMatchesSearch(link, query) && (window.includeFavoriteSong?.(link) ?? true);
    link.hidden = !matched;
    if (matched) {
      visibleSongs++;
    }
  });
  library.classList.toggle("tag-filtering", filtering);
  if (emptyState) {
    emptyState.hidden = visibleSongs !== 0;
    if (favoritesOnly) {
      const messages = filtering
        ? {
            zh: "没有符合当前筛选条件的收藏歌曲。",
            en: "No favorite songs match the current filters.",
            ja: "現在の条件に一致するお気に入りの曲はありません。"
          }
        : {
            zh: "还没有收藏歌曲，点击歌曲旁边的星标即可收藏。",
            en: "You haven't saved any songs yet. Select the star beside a song to save it.",
            ja: "お気に入りの曲はまだありません。曲の横にある星を押すと追加できます。"
          };
      emptyState.textContent = messages[currentLanguage];
    } else if (emptyState.dataset) emptyState.textContent = emptyState.dataset[currentLanguage] || emptyState.dataset.zh;
  }
  if (count) {
    count.textContent = currentLanguage === "ja" ? `${totalSongs} 曲中 ${visibleSongs} 曲を表示` : currentLanguage === "zh" ? `显示 ${visibleSongs} / ${totalSongs} 首` : `Showing ${visibleSongs} / ${totalSongs} songs`;
  }
  renderTagSuggestions();
  const random = document.getElementById("random-song-button");
  if (random) random.disabled = visibleSongs === 0;
  window.dispatchEvent?.(new Event("songsfiltered"));
}
function updateTagLanguage() {
  const input = document.getElementById("tag-filter-input");
  if (input) {
    input.placeholder = pageText("搜索歌名或标签，例如：ラグ / 歌爱雪", "Search titles or tags, e.g. ラグ / Kaai Yuki");
  }
  document.querySelectorAll(".song-inline-tag[data-raw-tag]").forEach((tagElement) => {
    tagElement.textContent = getTagDisplayLabel(tagElement.dataset.rawTag);
  });
  updateTagFilter();
}
function initTagFilter() {
  const input = document.getElementById("tag-filter-input");
  const clear = document.getElementById("tag-filter-clear");
  if (!input) {
    return;
  }
  if (!renderSongs()) prepareSongTags();
  const expand = document.getElementById("mobile-songs-expand");
  expand?.addEventListener("click", () => {
    mobileSongsExpanded = true;
    updateTagFilter();
    input.focus();
  });
  if (mobileSongsQuery?.addEventListener) mobileSongsQuery.addEventListener("change", updateTagFilter);
  else mobileSongsQuery?.addListener?.(updateTagFilter);
  input.addEventListener("input", scheduleTagFilter);
  if (clear) {
    clear.addEventListener("click", () => {
      input.value = "";
      updateTagFilter();
      input.focus();
    });
  }
  updateTagLanguage();
}
document.addEventListener("DOMContentLoaded", () => {
  applyLanguage();
  applyTheme();
  discoverHeroImages();
  initEasterEgg();
  // Bind controls in JS so CSP can omit script-src 'unsafe-inline'.
  document.getElementById("lang-btn")?.addEventListener("click", toggleLanguage);
  document.getElementById("theme-btn")?.addEventListener("click", toggleTheme);
  document.getElementById("auth-btn")?.addEventListener("click", event => window.openAuthModal?.(event.currentTarget));
  document.getElementById("auth-close")?.addEventListener("click", () => window.closeAuthModal?.());
  // UI only: a click on the dimmed backdrop (not the dialog itself) closes like Escape and the close button.
  const authModal = document.getElementById("auth-modal");
  onBackdropClick(authModal, () => {
    if (!authModal.classList.contains("open")) return;
    // closeAuthModal already returns focus to the trigger; do not steal it back to #auth-btn.
    window.closeAuthModal?.();
  });
  document.getElementById("auth-submit")?.addEventListener("click", () => window.submitAuth?.());
  document.getElementById("auth-switch")?.addEventListener("click", () => window.switchAuthMode?.());
  document.getElementById("auth-forgot")?.addEventListener("click", () => window.forgotPassword?.());
  document.getElementById("random-song-button")?.addEventListener("click", playRandomSong);
  document.getElementById("message-retry")?.addEventListener("click", loadMessages);
  document.getElementById("message-submit")?.addEventListener("click", addMessage);
  const messagesSection = document.getElementById("messages");
  if (typeof IntersectionObserver !== "undefined" && messagesSection) {
    const loader = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      loader.disconnect();
      loadMessages();
    }, { rootMargin: "400px" });
    loader.observe(messagesSection);
    const wallObserver = new IntersectionObserver(entries => {
      // A fast scroll can queue several entries for the wall; only the last one is current.
      wallInView = entries[entries.length - 1].isIntersecting;
      updateMotionState();
    });
    wallObserver.observe(messagesSection);
  } else loadMessages();
  const nameInput = document.getElementById("message-name");
  const messageInput = document.getElementById("message-input");
  // Never trim mid-composition (IME): cutting the field while a Japanese/Chinese candidate is open
  // breaks the input. Enforce the limit once the composition is committed instead.
  const trimCommentFields = event => { if (!event?.isComposing) enforceCommentFieldLimits(nameInput, messageInput); };
  const trimAfterComposition = () => enforceCommentFieldLimits(nameInput, messageInput);
  nameInput?.addEventListener("input", trimCommentFields);
  messageInput?.addEventListener("input", trimCommentFields);
  nameInput?.addEventListener("compositionend", trimAfterComposition);
  messageInput?.addEventListener("compositionend", trimAfterComposition);
  // Enter posts from the nickname field; the textarea keeps Enter for new lines and posts on Ctrl/Cmd+Enter.
  nameInput?.addEventListener("keydown", event => {
    if (event.key === "Enter" && !event.isComposing && event.keyCode !== 229) { event.preventDefault(); addMessage(); }
  });
  messageInput?.addEventListener("keydown", event => {
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey) && !event.isComposing) { event.preventDefault(); addMessage(); }
  });
  // Song list/tag filter last: a failure there must not leave the buttons above unbound.
  try { initTagFilter(); } catch (error) { console.error("曲库初始化失败：", error); }
  const heroBg = document.getElementById("hero-bg");
  if (heroBg) {
    heroBg.addEventListener("click", (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      changeHeroSlide();
    });
  }
});
// Another tab changed the language or theme: follow it here too. Without this the page kept its
// own copy while the auth dialog and "my comments" panel — which read storage on every render —
// switched immediately, leaving one page in two languages.
window.addEventListener?.("storage", (event) => {
  try { if (event.storageArea !== window.localStorage) return; } catch { return; }
  if (event.key === "language" || event.key === null) {
    const nextLanguage = pageLanguages.includes(event.newValue) ? event.newValue : "zh";
    if (nextLanguage !== currentLanguage) {
      currentLanguage = nextLanguage;
      const restoreReadingPosition = captureReadingPosition();
      applyLanguage();
      if (typeof updateTagLanguage === "function") updateTagLanguage();
      restoreReadingPosition();
    }
  }
  if (event.key === "theme" || event.key === null) {
    const nextTheme = ["light", "dark"].includes(event.newValue)
      ? event.newValue
      : window.matchMedia?.("(prefers-color-scheme: dark)")?.matches ? "dark" : "light";
    if (nextTheme !== currentTheme) {
      currentTheme = nextTheme;
      if (document.body) applyTheme();
    }
  }
});
// Follow the OS theme while the visitor has no saved choice, and re-read both preferences when
// the back/forward cache restores this page after they were changed on another page.
function resyncThemeFromPreferences() {
  let stored = null;
  try { stored = (window.siteStorage || localStorage).getItem("theme"); } catch { /* storage blocked */ }
  const nextTheme = ["light", "dark"].includes(stored) ? stored : window.matchMedia?.("(prefers-color-scheme: dark)")?.matches ? "dark" : "light";
  if (nextTheme === currentTheme) return;
  currentTheme = nextTheme;
  if (document.body) applyTheme();
}
const systemDarkQuery = window.matchMedia?.("(prefers-color-scheme: dark)");
if (systemDarkQuery?.addEventListener) systemDarkQuery.addEventListener("change", resyncThemeFromPreferences);
else systemDarkQuery?.addListener?.(resyncThemeFromPreferences);
window.addEventListener?.("pageshow", event => {
  if (!event.persisted) return;
  resyncThemeFromPreferences();
  let stored = null;
  try { stored = (window.siteStorage || localStorage).getItem("language"); } catch { /* storage blocked */ }
  const nextLanguage = pageLanguages.includes(stored) ? stored : "zh";
  if (nextLanguage === currentLanguage) return;
  currentLanguage = nextLanguage;
  const restoreReadingPosition = captureReadingPosition();
  applyLanguage();
  if (typeof updateTagLanguage === "function") updateTagLanguage();
  restoreReadingPosition();
});
window.addEventListener?.("online", updateConnectivityStatus);
window.addEventListener?.("offline", updateConnectivityStatus);
const MEME_COUNT = 6;
const MEME_FOLDER = "images/memes/";
// Intrinsic sizes keep the dialog from jumping while a meme loads (index = number - 1).
const MEME_SIZES = [[259, 224], [616, 532], [370, 320], [628, 542], [116, 139], [110, 59]];
let easterEggCanClose = false;
let easterEggPreviousFocus = null;
let easterEggInertState = [];
// Opening takes five quick title taps; extra taps right after it land on the backdrop while the
// box animates in, so ignore backdrop clicks briefly (Escape and the close button still work).
const EASTER_EGG_BACKDROP_GRACE_MS = 700;
let easterEggIgnoreBackdropUntil = 0;
function updateEasterEggImageAlt(image, number) {
  image.alt = currentLanguage === "ja" ? `ランダムなミーム画像 ${number}` : currentLanguage === "zh" ? `随机表情包 ${number}` : `Random meme ${number}`;
}
function showEasterEgg() {
  const overlay = document.getElementById("easter-egg-overlay");
  const image = document.getElementById("easter-egg-image");
  if (!overlay || !image || easterEggOpen) return;
  const randomNumber = Math.floor(Math.random() * MEME_COUNT) + 1;
  const filename = String(randomNumber).padStart(3, "0") + ".png";
  const [memeWidth, memeHeight] = MEME_SIZES[randomNumber - 1] || [];
  if (memeWidth && memeHeight) {
    image.width = memeWidth;
    image.height = memeHeight;
  }
  image.src = MEME_FOLDER + filename;
  image.dataset.memeNumber = String(randomNumber);
  updateEasterEggImageAlt(image, randomNumber);
  easterEggOpen = true;
  easterEggCanClose = true;
  easterEggIgnoreBackdropUntil = Date.now() + EASTER_EGG_BACKDROP_GRACE_MS;
  easterEggPreviousFocus = document.activeElement;
  easterEggInertState = [...document.body.children].filter(node => node !== overlay && node.tagName !== "SCRIPT").map(node => [node, node.inert]);
  easterEggInertState.forEach(([node]) => { node.inert = true; });
  document.body.classList.add("easter-egg-open");
  overlay.classList.add("show");
  overlay.setAttribute("aria-hidden", "false");
  createConfetti();
  document.getElementById("easter-egg-close")?.focus();
}
function createConfetti() {
  const layer = document.getElementById("confetti-layer");
  if (!layer) return;
  layer.replaceChildren();
  if (reducedMotionQuery?.matches || document.hidden) return;
  const amount = window.innerWidth < 700 ? 25 : 48;
  const symbols = ["☁", "☆", "☂"];
  let symbolIndex = 0;
  for (let i = 0; i < amount; i++) {
    const piece = document.createElement("div");
    const card = i % 3 === 0;
    piece.className = card ? "forecast-particle forecast-card" : "forecast-particle forecast-symbol";
    if (card) {
      const song = songsAvailable() && SONGS.length ? SONGS[Math.floor(Math.random() * SONGS.length)] : null;
      const number = document.createElement("small");
      number.textContent = `FM · ${String(i + 1).padStart(2, "0")}`;
      const title = document.createElement("strong");
      title.textContent = song?.title || "INABAKUMORI";
      const album = document.createElement("small");
      if (song?.album === "SINGLES") {
        album.dataset.zh = "单曲";
        album.dataset.en = "Singles";
        album.dataset.ja = "シングル";
        album.textContent = album.dataset[currentLanguage];
      } else album.textContent = song?.album || "";
      piece.append(number, title, album);
    } else piece.textContent = symbols[symbolIndex++ % symbols.length];
    piece.style.setProperty("--left", `${Math.random() * 100}%`);
    piece.style.setProperty("--drift", `${Math.random() * 180 - 90}px`);
    piece.style.setProperty("--turn", `${Math.random() * 100 - 50}deg`);
    piece.style.setProperty("--duration", `${10 + Math.random() * 10}s`);
    piece.style.setProperty("--delay", `${-Math.random() * 20}s`);
    layer.appendChild(piece);
  }
  const streamerCount = window.innerWidth < 700 ? 12 : 20;
  for (let i = 0; i < streamerCount; i++) {
    const streamer = document.createElement("div");
    const duration = 12 + Math.random() * 6;
    streamer.className = `forecast-particle forecast-streamer${i % 2 ? " forecast-streamer-dark" : ""}`;
    streamer.style.setProperty("--left", `${Math.random() * 100}%`);
    streamer.style.setProperty("--drift", `${Math.random() * 140 - 70}px`);
    streamer.style.setProperty("--turn", `${Math.random() * 80 - 40}deg`);
    streamer.style.setProperty("--duration", `${duration}s`);
    streamer.style.setProperty("--delay", `${-Math.random() * duration}s`);
    streamer.style.setProperty("--streamer-height", `${38 + Math.random() * 20}px`);
    streamer.style.setProperty("--sway-duration", `${2.5 + Math.random() * 2}s`);
    streamer.style.setProperty("--sway-delay", `${-Math.random() * 4}s`);
    layer.appendChild(streamer);
  }
}
function closeEasterEgg() {
  if (!easterEggOpen || !easterEggCanClose) return;
  const overlay = document.getElementById("easter-egg-overlay");
  if (!overlay) return;
  overlay.classList.remove("show");
  overlay.setAttribute("aria-hidden", "true");
  document.getElementById("confetti-layer")?.replaceChildren();
  document.body.classList.remove("easter-egg-open");
  easterEggInertState.forEach(([node, wasInert]) => { node.inert = wasInert; });
  easterEggInertState = [];
  easterEggPreviousFocus?.focus?.({ preventScroll: true });
  easterEggOpen = false;
  easterEggCanClose = false;
}
// A backdrop closes only when the press and the click both land on it, so a text selection or
// drag that starts inside the dialog and ends on the backdrop does not dismiss it.
function onBackdropClick(backdrop, handler) {
  if (!backdrop) return;
  let pressedOnBackdrop = false;
  backdrop.addEventListener("pointerdown", event => { pressedOnBackdrop = event.target === backdrop; });
  backdrop.addEventListener("click", event => {
    const pressed = pressedOnBackdrop;
    pressedOnBackdrop = false;
    if (pressed && event.target === backdrop) handler(event);
  });
}
function initEasterEgg() {
  const overlay = document.getElementById("easter-egg-overlay");
  if (!overlay) return;
  onBackdropClick(overlay, () => {
    if (Date.now() < easterEggIgnoreBackdropUntil) return;
    closeEasterEgg();
  });
  const closeButton = document.getElementById("easter-egg-close");
  closeButton?.addEventListener("click", closeEasterEgg);
  let taps = 0, lastTap = 0;
  document.getElementById("easter-egg-trigger")?.addEventListener("click", () => {
    const now = Date.now();
    taps = now - lastTap <= 1500 ? taps + 1 : 1;
    lastTap = now;
    if (taps >= 5) { taps = 0; showEasterEgg(); }
  });
  document.addEventListener("visibilitychange", () => {
    overlay.classList.toggle("motion-paused", document.hidden);
  });
  reducedMotionQuery?.addEventListener?.("change", () => { if (easterEggOpen) createConfetti(); });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Tab" && easterEggOpen) {
      event.preventDefault();
      closeButton?.focus();
    }
    if (event.key === "Escape" && easterEggOpen) {
      easterEggCanClose = true;
      closeEasterEgg();
    }
  });
}
function playRandomSong() {
  const songs = Array.from(document.querySelectorAll("#song-list a[href]")).filter(song => !song.hidden);
  if (!songs.length) return;
  const song = songs[Math.floor(Math.random() * songs.length)];
  window.open(song.href, "_blank", "noopener,noreferrer");
}
