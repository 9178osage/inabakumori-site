// GitHub Pages cannot send a frame-ancestors header, so refuse to render inside another
// site's frame (clickjacking of login, comment and admin buttons).
if (window.top !== window.self) {
  document.documentElement.hidden = true;
  try { window.top.location.replace(window.location.href); } catch { /* Sandboxed frame: stay hidden. */ }
}
// Preferences must never prevent the site from opening in private/restricted browsers.
(() => {
  const memory = new Map();
  window.siteStorage = {
    getItem(key) {
      if (memory.has(key)) return memory.get(key);
      try { return localStorage.getItem(key); }
      catch { return memory.get(key) ?? null; }
    },
    setItem(key, value) {
      const stored = String(value);
      try {
        localStorage.setItem(key, stored);
        // Never keep a shadow copy: it would hide updates written by other tabs (language, theme,
        // favourites) for the rest of this tab's life. Memory is only a fallback for storage that
        // refuses to write (private mode, quota).
        memory.delete(key);
      } catch {
        memory.set(key, stored);
      }
    }
  };
  // A later successful write in another tab supersedes a quota fallback here too.
  // Read storage again instead of retaining the older in-memory preference forever.
  window.addEventListener?.("storage", event => {
    try { if (event.storageArea !== window.localStorage) return; } catch { return; }
    if (event.key === null) memory.clear();
    else memory.delete(event.key);
  });
  const theme = window.siteStorage.getItem("theme");
  const resolved = ["light", "dark"].includes(theme)
    ? theme : window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  document.documentElement.dataset.theme = resolved;
  document.documentElement.dataset.js = "1";
  const themeColors = typeof document.querySelectorAll === "function" ? document.querySelectorAll('meta[name="theme-color"]') : [];
  themeColors.forEach(meta => meta.setAttribute("content", resolved === "dark" ? "#171b1f" : "#c4c4c0"));
})();
