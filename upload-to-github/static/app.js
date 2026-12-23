/* FaceSort front end — plain JavaScript, no build step. */
(() => {
"use strict";
document.documentElement.classList.add("js");
const REDUCED = matchMedia("(prefers-reduced-motion: reduce)").matches;

// ------------------------------------------------------------------ helpers
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const app = $("#app");
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const plural = (n, one, many) => `${n.toLocaleString()} ${n === 1 ? one : (many || one + "s")}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const I = {
  crown: '<svg class="i" viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="19" fill="#0F172A"/><g fill="none" stroke-width="2.6" stroke-linecap="round"><path d="M20 6 L27 18" stroke="#E9A03B"/><path d="M32 13 L25 25" stroke="#fff"/><path d="M33 26 L19 26" stroke="#E9A03B"/><path d="M20 34 L13 22" stroke="#fff"/><path d="M8 27 L15 15" stroke="#E9A03B"/><path d="M7 14 L21 14" stroke="#fff"/></g></svg>',
  back: '<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>',
  next: '<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>',
  close: '<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  photo: '<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-8 8"/></svg>',
  user: '<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="9" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/></svg>',
  down: '<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg>',
  link: '<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/></svg>',
  cam: '<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>',
  gear: '<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
  lock: '<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>',
  check: '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5 9-10"/></svg>',
  pen: '<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z"/></svg>',
  x: '<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M9 9l6 6M15 9l-6 6"/></svg>',
  move: '<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
  star: '<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/></svg>',
  eye: '<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
  search: '<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg>',
  plus: '<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
  wa: '<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M4 20l1.3-3.9A8 8 0 1 1 8 19z"/><path d="M9 9.5c0 3 2.5 5.5 5.5 5.5l1.2-1.4-1.9-.9-.8.8a4 4 0 0 1-2.4-2.4l.8-.8-.9-1.9z"/></svg>',
  up: '<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 16V5M7 10l5-5 5 5M5 20h14"/></svg>',
  unlock: '<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 7.6-1.7"/></svg>',
  lockAnim: '<svg class="lock-anim" viewBox="0 0 48 48" aria-hidden="true"><path class="shackle" d="M15 22v-6a9 9 0 0 1 18 0v6" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round"/><rect x="10" y="21" width="28" height="21" rx="5" fill="currentColor"/><circle cx="24" cy="31" r="3" fill="#FDF3E3"/></svg>',
  clock: '<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  wifi: '<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><path d="M2 9a15 15 0 0 1 20 0M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0"/><circle cx="12" cy="19.5" r="1" fill="currentColor"/></svg>',
  trash: '<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg>',
  sun: '<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
  moon: '<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/></svg>',
  send: '<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M21 3L10 14M21 3l-7 18-4-7-7-4z"/></svg>',
  mail: '<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/></svg>',
  phone: '<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/></svg>',
  refresh: '<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/></svg>',
};

let toastTimer;
function toast(msg, bad = false) {
  const t = $("#toast");
  t.textContent = msg;
  t.className = "on" + (bad ? " bad" : "");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.className = ""), 3200);
}

async function api(path, opts = {}) {
  const o = { credentials: "same-origin", ...opts };
  if (o.json !== undefined) {
    o.method = o.method || "POST";
    o.headers = { "Content-Type": "application/json" };
    o.body = JSON.stringify(o.json);
  }
  const r = await fetch(path, o);
  let data = null;
  try { data = await r.json(); } catch { /* empty body */ }
  if (!r.ok) {
    const err = new Error((data && data.error) || `Something went wrong (${r.status})`);
    err.status = r.status;
    if (r.status === 401 && path !== "/api/login" && !path.startsWith("/api/share/")) { state.me = null; go("/"); }
    throw err;
  }
  return data;
}

// share links carry their token so photos load without a passcode
const shareQ = () => (state.shareToken ? `?s=${encodeURIComponent(state.shareToken)}` : "");
const faceSrc = (id) => `/api/faces/${id}/img${shareQ()}`;
const thumbSrc = (id) => `/api/photos/${id}/thumb${shareQ()}`;
const viewSrc = (id) => `/api/photos/${id}/view${shareQ()}`;
const origSrc = (id) => `/api/photos/${id}/original${shareQ()}`;

function imgLoaded(root = app) {
  $$("img[data-fade]", root).forEach((im) => {
    if (im.complete) im.classList.add("ok");
    else im.addEventListener("load", () => im.classList.add("ok"), { once: true });
  });
}

const state = { me: null, timers: [], cleanups: [], shareToken: null, peopleCache: {}, find: {}, publicUrl: "", site: null };
// links you send must use the internet address (go_online), not 127.0.0.1
const siteUrl = () => state.publicUrl || location.origin;
function clearTimers() {
  state.timers.forEach(clearInterval); state.timers = [];
  state.cleanups.forEach((f) => { try { f(); } catch {} }); state.cleanups = [];
}

// ------------------------------------------------------------ motion helpers
// elements with data-reveal fade/slide in when they scroll into view
const revealIO = "IntersectionObserver" in window && !REDUCED
  ? new IntersectionObserver((es) => es.forEach((e) => {
      if (e.isIntersecting) { e.target.classList.add("in"); revealIO.unobserve(e.target); }
    }), { rootMargin: "0px 0px -6% 0px" })
  : null;
function reveal(root = app) {
  $$("[data-reveal]:not(.in)", root).forEach((el, i) => {
    if (!revealIO) return el.classList.add("in");
    el.style.setProperty("--rd", `${(i % 8) * 45}ms`);
    revealIO.observe(el);
  });
}
function shake(el) {
  if (!el) return;
  el.classList.remove("reveal", "shake");
  void el.offsetWidth;
  el.classList.add("shake");
}
const popDigits = (code) => String(code).split("").map((d, i) => `<span style="--i:${i}">${esc(d)}</span>`).join("");
function go(path) { if (location.hash !== "#" + path) location.hash = path; else render(); }

function brand(href = "#/") {
  const s = state.site || {};
  const logo = s.logo ? `<img class="logo-img" src="${esc(s.logo)}" alt="">` : I.crown;
  const txt = s.name ? `<b>${esc(s.name)}</b><small>Photos by FaceSort</small>`
                     : `<b>Face<span class="accent">Sort</span></b><small>Capture · Sort · Share</small>`;
  return `<a class="brand" href="${href}" aria-label="${esc(s.name || "FaceSort")} home"><span class="logo">${logo}</span>
    <span class="brand-txt">${txt}</span></a>`;
}

// ------------------------------------------------- site settings + colour
async function loadSite() {
  try { state.site = await (await fetch("/api/site", { credentials: "same-origin" })).json(); } catch { state.site = state.site || {}; }
  applyAccent(state.site.color);
  return state.site;
}
const hexRgb = (h) => { const n = parseInt(h.slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; };
const lum = (c) => { const f = (v) => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }; return .2126 * f(c[0]) + .7152 * f(c[1]) + .0722 * f(c[2]); };
const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
const mixc = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
const toHex = (c) => "#" + c.map((v) => v.toString(16).padStart(2, "0")).join("");
function readable(base, bg, target) {   // nudge a colour until text in it is easy to read
  const to = lum(bg) < .2 ? [255, 255, 255] : [0, 0, 0];
  for (let t = 0; t <= 1.001; t += .05) { const c = mixc(base, to, t); if (contrast(c, bg) >= target) return toHex(c); }
  return toHex(to);
}
const DARK = matchMedia("(prefers-color-scheme: dark)");
// light / dark switch: "auto" follows the device; a tap picks light or dark on this device
let THEME = "auto";
try { THEME = localStorage.getItem("fs_theme") || "auto"; } catch {}
const isDark = () => THEME === "dark" || (THEME === "auto" && DARK.matches);
function setTheme(t) {
  THEME = t;
  const root = document.documentElement;
  if (t === "auto") delete root.dataset.theme; else root.dataset.theme = t;
  const meta = document.querySelector('meta[name="color-scheme"]');
  if (meta) meta.content = t === "auto" ? "light dark" : t;
  try { if (t === "auto") localStorage.removeItem("fs_theme"); else localStorage.setItem("fs_theme", t); } catch {}
  $$("[data-theme-btn]").forEach((b) => { b.innerHTML = isDark() ? I.sun : I.moon; b.setAttribute("aria-label", isDark() ? "Switch to light mode" : "Switch to dark mode"); });
  applyAccent(state.site && state.site.color);
}
const themeBtn = () => `<button class="icon-btn" data-theme-btn type="button" aria-label="${isDark() ? "Switch to light mode" : "Switch to dark mode"}">${isDark() ? I.sun : I.moon}</button>`;
document.addEventListener("click", (e) => { if (e.target.closest("[data-theme-btn]")) setTheme(isDark() ? "light" : "dark"); });
function applyAccent(hex) {
  const st = document.documentElement.style;
  ["--amber", "--amber-text", "--amber-big", "--amber-soft", "--amber-line"].forEach((p) => st.removeProperty(p));
  if (!/^#[0-9a-f]{6}$/i.test(hex || "")) return;
  const dk = isDark(), base = hexRgb(hex), bg = dk ? [13, 17, 28] : [251, 250, 247], surf = dk ? [21, 26, 40] : [255, 255, 255];
  st.setProperty("--amber", hex);
  st.setProperty("--amber-text", readable(base, bg, 4.6));
  st.setProperty("--amber-big", readable(base, bg, 3.2));
  st.setProperty("--amber-soft", toHex(mixc(surf, base, dk ? .16 : .12)));
  st.setProperty("--amber-line", toHex(mixc(surf, base, .35)));
}
DARK.addEventListener?.("change", () => applyAccent(state.site && state.site.color));

// ------------------------------------------- magnetic buttons (mouse only)
const FINE = matchMedia("(hover: hover) and (pointer: fine)");
function magnetic(root = document) {
  if (REDUCED || !FINE.matches) return;
  $$("[data-magnetic]", root).forEach((b) => {
    if (b._mag) return;
    b._mag = true;
    b.addEventListener("pointermove", (e) => {
      const r = b.getBoundingClientRect();
      const x = Math.max(-10, Math.min(10, (e.clientX - r.left - r.width / 2) * .22));
      const y = Math.max(-7, Math.min(7, (e.clientY - r.top - r.height / 2) * .35));
      b.classList.add("mag");
      b.style.transform = `translate(${x}px, ${y}px)`;
    });
    b.addEventListener("pointerleave", () => { b.classList.remove("mag"); b.style.transform = ""; });
  });
}
new MutationObserver(() => magnetic(document)).observe(document.body, { childList: true, subtree: true });

// ---------------------------------------------------- time estimates
const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
const fmtBytes = (b) => (b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(b / 1e6))} MB`);
function fmtDur(sec) {
  if (!isFinite(sec) || sec <= 0) return "—";
  if (sec < 50) return "under a minute";
  const m = Math.round(sec / 60);
  if (m < 60) return `about ${m} min`;
  const h = Math.floor(m / 60), r = m % 60;
  return `about ${h} h${r ? ` ${r} min` : ""}`;
}
const netSeconds = (bytes, mbps) => (bytes * 8) / (mbps * 1e6) * 1.1;   // +10% for the network's own overhead
async function measureSpeed(kind = "down") {
  const key = "fs_speed_" + kind;
  try { const c = JSON.parse(sessionStorage.getItem(key) || "null"); if (c && Date.now() - c.t < 6e5) return c.mbps; } catch {}
  let mbps;
  if (kind === "down") {
    let kb = 768;
    for (let i = 0; i < 2; i++) {
      const t0 = performance.now();
      const r = await fetch(`/api/speed?kb=${kb}&r=${Math.random()}`, { cache: "no-store", credentials: "same-origin" });
      if (!r.ok) throw new Error("speed test failed");
      const n = (await r.arrayBuffer()).byteLength, sec = (performance.now() - t0) / 1000;
      mbps = (n * 8) / sec / 1e6;
      if (sec > .7 || kb >= 3072) break;
      kb = 3072;
    }
  } else {
    const data = new Uint8Array(1536 * 1024);
    for (let i = 0; i < data.length; i += 65536) crypto.getRandomValues(data.subarray(i, i + 65536));
    const t0 = performance.now();
    const r = await fetch("/api/speed", { method: "POST", body: data, credentials: "same-origin", headers: { "Content-Type": "application/octet-stream" } });
    if (!r.ok) throw new Error("speed test failed");
    mbps = (data.length * 8) / ((performance.now() - t0) / 1000) / 1e6;
  }
  try { sessionStorage.setItem(key, JSON.stringify({ mbps, t: Date.now() })); } catch {}
  return mbps;
}
const starRow = (n) => `<span class="stars" role="img" aria-label="${n} out of 5 stars">${[1, 2, 3, 4, 5].map((i) =>
  `<svg class="${i <= n ? "on" : ""}" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/></svg>`).join("")}</span>`;
function countUp(root) {
  const els = $$("[data-count]", root);
  const run = (el) => {
    const to = +el.dataset.count, t0 = performance.now(), dur = 1200;
    if (REDUCED) { el.textContent = to.toLocaleString(); return; }
    const tick = (t) => { const k = Math.min(1, (t - t0) / dur), e = 1 - (1 - k) ** 3; el.textContent = Math.round(to * e).toLocaleString(); if (k < 1) requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  };
  if (!("IntersectionObserver" in window)) return els.forEach(run);
  const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { run(e.target); io.unobserve(e.target); } }), { threshold: .4 });
  els.forEach((el) => io.observe(el));
}

// ------------------------------------------------------------- sheets
function sheet(html, { onOpen } = {}) {
  const scrim = document.createElement("div");
  scrim.className = "scrim";
  scrim.innerHTML = `<div class="sheet" role="dialog" aria-modal="true"><div class="handle"></div>${html}</div>`;
  const close = () => { scrim.remove(); document.removeEventListener("keydown", onKey); };
  const onKey = (e) => { if (e.key === "Escape") close(); };
  scrim.addEventListener("click", (e) => { if (e.target === scrim) close(); });
  document.addEventListener("keydown", onKey);
  document.body.appendChild(scrim);
  const first = $("input, button, a", scrim);
  if (first) setTimeout(() => first.focus(), 50);
  if (onOpen) onOpen(scrim, close);
  return close;
}

function confirmSheet(title, text, okLabel, danger = false) {
  return new Promise((resolve) => {
    let done = false;
    const close = sheet(`<h3>${esc(title)}</h3><p class="muted">${esc(text)}</p>
      <div class="row" style="justify-content:flex-end;margin-top:18px">
        <button class="btn ghost" data-no>Cancel</button>
        <button class="btn ${danger ? "danger" : "primary"}" data-yes>${esc(okLabel)}</button></div>`, {
      onOpen(el, c) {
        $("[data-no]", el).onclick = () => { done = true; c(); resolve(false); };
        $("[data-yes]", el).onclick = () => { done = true; c(); resolve(true); };
        new MutationObserver(() => { if (!document.body.contains(el) && !done) resolve(false); }).observe(document.body, { childList: true });
      },
    });
  });
}

// ------------------------------------------------------------ showcase
// A small animated story on the sign-in page: upload -> faces found -> folders -> link + password.
const SKIN = ["#8D5524", "#C68642", "#5C3A21", "#E0AC69", "#A0662F"];
const HAIR = ["#1F130B", "#2B1A10", "#120B06", "#3B2414", "#24160C"];
const SHIRT = ["#0F172A", "#E9A03B", "#3E7C74", "#F4F1EA", "#B4533A"];
let svgSeq = 0;
function personSvg(x, y, k) {
  const skin = SKIN[k % 5], hair = HAIR[k % 5], shirt = SHIRT[k % 5];
  return `<rect x="${x - 30}" y="${y + 30}" width="60" height="90" rx="28" fill="${shirt}"/>
    <rect x="${x - 6}" y="${y + 14}" width="12" height="20" rx="5" fill="${skin}"/>
    <circle cx="${x}" cy="${y}" r="19" fill="${skin}"/>
    <path d="M${x - 20} ${y + 2}a20 20 0 0 1 40 0q-6-12-20-12q-14 0-20 12z" fill="${hair}"/>
    <circle cx="${x - 6.5}" cy="${y + 3}" r="1.9" fill="#1b1209"/><circle cx="${x + 6.5}" cy="${y + 3}" r="1.9" fill="#1b1209"/>
    <path d="M${x - 6} ${y + 10}q6 5 12 0" stroke="#1b1209" stroke-width="1.8" fill="none" stroke-linecap="round"/>`;
}
function scenePhoto(people, sky = ["#FDE7C7", "#F4BE84"]) {
  const id = "sg" + (++svgSeq);
  return `<svg viewBox="0 0 300 200" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${sky[0]}"/><stop offset="1" stop-color="${sky[1]}"/></linearGradient></defs>
    <rect width="300" height="200" fill="url(#${id})"/>
    <circle cx="236" cy="58" r="24" fill="#FFF4DA" opacity=".85"/>
    <path d="M0 148L64 116L122 138L190 102L252 130L300 110V200H0Z" fill="#9AA3B5" opacity=".45"/>
    ${people.map(([x, y, k]) => personSvg(x, y, k)).join("")}
  </svg>`;
}
const avatarSvg = (k) => `<svg viewBox="0 0 60 60" aria-hidden="true"><rect width="60" height="60" fill="#FDF3E3"/>${personSvg(30, 25, k)}</svg>`;

const STEPS = ["Upload", "Find", "Sort", "Share"];
function showcaseHTML() {
  const GROUP = [[52, 94, 0], [118, 86, 1], [184, 92, 2], [250, 88, 3]];
  return `<div class="showcase reveal d2" aria-label="How FaceSort works">
    <div class="stage" aria-hidden="true">
      <div class="sky"></div><div class="sun"></div>
      <div class="cloud c1"></div><div class="cloud c2"></div>
      <svg class="mtn m1" viewBox="0 0 600 200" preserveAspectRatio="none"><path d="M0 120L80 70L150 100L240 30L330 90L410 45L500 85L600 40V200H0Z"/></svg>
      <svg class="mtn m2" viewBox="0 0 600 200" preserveAspectRatio="none"><path d="M0 160L110 110L200 140L300 100L390 135L480 110L600 140V200H0Z"/></svg>
      <div class="script">Better photos,<br>bigger memories</div>

      <div class="scene s1">
        <div class="pol p1"><div class="ph">${scenePhoto([[100, 92, 0], [200, 86, 1]])}</div></div>
        <div class="pol p2"><div class="ph">${scenePhoto([[70, 96, 2], [150, 84, 3], [230, 94, 4]], ["#FCE3D3", "#EFB08F"])}</div></div>
        <div class="pol p3"><div class="ph">${scenePhoto([[150, 88, 1]], ["#F3EDE3", "#E8CFA6"])}</div></div>
        <div class="scap"><span class="cic">${I.up}</span>Uploading photos<i class="mini"><b></b></i></div>
      </div>

      <div class="scene s2">
        <div class="pol big"><div class="ph">${scenePhoto(GROUP)}
          <span class="scan-line"></span>
          ${GROUP.map(([x, y], i) => `<span class="fb" style="left:${((x - 25) / 3).toFixed(2)}%;top:${((y - 27) / 2).toFixed(2)}%;--d:${(0.6 + i * 0.22).toFixed(2)}s"></span>`).join("")}
        </div></div>
        <div class="scap"><span class="cic">${I.check}</span>4 faces found</div>
      </div>

      <div class="scene s3">
        ${[0, 1, 2].map((k) => `<div class="fly" style="--k:${k};--tx:${(k - 1) * 29}cqw"><div class="ph">${scenePhoto(GROUP)}</div></div>`).join("")}
        <div class="folders">
          ${[0, 1, 2].map((k) => `<div class="folder" style="--k:${k}">
            <div class="av">${avatarSvg(k)}</div><div class="fold"></div><span class="lbl">Guest ${k + 1}</span><span class="plus">+1</span></div>`).join("")}
        </div>
        <div class="scap"><span class="cic">${I.user}</span>A folder for every guest</div>
      </div>

      <div class="scene s4">
        <div class="fan">${[0, 1, 2].map((k) => `<div class="mini-pol" style="--k:${k}"><div class="ph">${scenePhoto([[150, 88, k + 1]])}</div></div>`).join("")}</div>
        <div class="phone">
          <div class="bubble"><b>Here are your photos</b><span class="lnk">facesort/s/x7Kp2</span>
            <span class="pw">Password</span><span class="digits">${"482917".split("").map((d, i) => `<i style="--i:${i}">${d}</i>`).join("")}</span></div>
          <div class="unlocked">${I.unlock} Unlocked</div>
        </div>
        <div class="scap"><span class="cic">${I.lock}</span>Only they can open it</div>
      </div>
    </div>
    <ol class="story-steps">${STEPS.map((t, i) => `<li><button type="button" data-go="${i}"><span class="num">${i + 1}</span>${t}<i class="prog"></i></button></li>`).join("")}</ol>
  </div>`;
}

function startShowcase(root) {
  const box = $(".showcase", root);
  if (!box) return;
  const scenes = $$(".scene", box), steps = $$(".story-steps button", box);
  const STEP_MS = 3800;
  box.style.setProperty("--step-ms", STEP_MS + "ms");
  let cur = -1, timer = null, onScreen = true;
  const show = (n) => {
    const prev = scenes[cur];
    if (prev && n !== cur) {
      prev.classList.remove("on");
      prev.classList.add("leaving");
      setTimeout(() => prev.classList.remove("leaving"), 520);
    }
    const next = scenes[n];
    next.classList.remove("on", "leaving");
    void next.offsetWidth;                         // restart this scene's animations
    next.classList.add("on");
    steps.forEach((b, i) => { b.classList.remove("active"); b.setAttribute("aria-current", i === n ? "step" : "false"); });
    void steps[n].offsetWidth;
    steps[n].classList.add("active");
    cur = n;
  };
  const stop = () => { if (timer) { clearInterval(timer); timer = null; } };
  const paused = () => !onScreen || document.hidden;
  const play = () => {
    stop();
    box.classList.toggle("paused", paused() && !REDUCED);
    if (REDUCED || paused()) return;
    timer = setInterval(() => show((cur + 1) % scenes.length), STEP_MS);
    state.timers.push(timer);
  };
  steps.forEach((b, i) => (b.onclick = () => { show(i); play(); }));
  if ("IntersectionObserver" in window) {
    const io = new IntersectionObserver(([e]) => {
      const was = onScreen;
      onScreen = e.isIntersecting;
      if (onScreen && !was) show(Math.max(cur, 0));
      play();
    }, { threshold: 0.15 });
    io.observe(box);
    state.cleanups.push(() => io.disconnect());
  }
  const vis = () => { if (!document.hidden) show(Math.max(cur, 0)); play(); };
  document.addEventListener("visibilitychange", vis);
  state.cleanups.push(() => { document.removeEventListener("visibilitychange", vis); stop(); });
  show(0);
  play();
}

// ------------------------------------------------------------------ login
function photoHeroHTML(urls) {
  return `<div class="photo-hero reveal d2" aria-hidden="true">
    ${urls.map((u, i) => `<div class="ph-slide${i ? "" : " on"}"><img src="${esc(u)}" alt="" ${i ? 'loading="lazy"' : ""}></div>`).join("")}
    <div class="ph-cap"><span class="cic">${I.lock}</span>A private folder for every guest</div>
  </div>`;
}
function startPhotoHero(root) {
  const sl = $$(".ph-slide", root);
  if (sl.length < 2 || REDUCED) return;
  let i = 0;
  state.timers.push(setInterval(() => {
    if (document.hidden) return;
    sl[i].classList.remove("on");
    i = (i + 1) % sl.length;
    sl[i].classList.add("on");
  }, 5200));
}
function parallax(root) {   // the picture drifts a little slower than the page
  const el = $(".hero-visual", root);
  if (!el || REDUCED) return;
  let raf = 0;
  const on = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => el.style.setProperty("--py", `${Math.min(60, scrollY * .12)}px`)); };
  addEventListener("scroll", on, { passive: true });
  state.cleanups.push(() => removeEventListener("scroll", on));
}

function statsHTML(site) {
  const st = site.stats || {}, rt = site.rating || {};
  if (!st.photos) return "";
  return `<div class="stats-strip" data-reveal>
    <div><b data-count="${st.photos}">${st.photos.toLocaleString()}</b><span>photos sorted</span></div>
    <div><b data-count="${st.people}">${st.people.toLocaleString()}</b><span>people found</span></div>
    ${rt.count ? `<div><b>${rt.avg}</b><span>${starRow(Math.round(rt.avg))} from ${plural(rt.count, "review")}</span></div>` : ""}
  </div>`;
}
function reviewsHTML(site) {
  const rv = site.reviews || [];
  if (!rv.length) return "";
  return `<section class="l-sec" aria-labelledby="rvh">
    <div class="eyebrow" data-reveal>Reviews</div>
    <h2 id="rvh" data-reveal>What guests say</h2>
    <div class="reviews">${rv.map((r) => `<figure class="card review-c" data-reveal>
      ${starRow(r.rating)}
      ${r.text ? `<blockquote><p>“${esc(r.text)}”</p></blockquote>` : ""}
      <figcaption class="who">${esc(r.name || "A guest")} · ${new Date(r.created * 1000).toLocaleDateString(undefined, { month: "short", year: "numeric" })}</figcaption>
    </figure>`).join("")}</div>
  </section>`;
}
// owner's planner on the album page: how long uploading and sorting will take
function planHTML(photos) {
  return `<details class="card plan" id="plan">
    <summary>${I.clock}<span><b>How long will sorting take?</b><small>Estimate for your photos and your internet</small></span>${I.next}</summary>
    <label class="how-num"><span>Photos</span><input class="input" id="hn" type="number" min="1" max="100000" value="${photos || 3000}" inputmode="numeric"></label>
    <div class="how-rows">
      <div class="kv"><span>${I.up} Uploading <span class="faint" id="h-size"></span></span><b id="h-up"></b></div>
      <div class="kv"><span>${I.user} Finding and sorting faces</span><b id="h-sort"></b></div>
      <div class="kv mine"><span>Folders ready in</span><b class="ready" id="h-ready"></b></div>
    </div>
    <p class="faint" style="margin:10px 0 0" id="h-note"></p>
    <button class="btn small" id="h-test" type="button" style="margin-top:12px">${I.wifi} Test my upload speed</button>
  </details>`;
}
function wirePlan(secPerPhoto) {
  if (!$("#plan")) return;
  const measured = !!secPerPhoto, sp = secPerPhoto || 2;
  const avg = (state.site && state.site.avg_photo_bytes) || 5e6;
  let up = null;
  const paint = () => {
    const n = Math.max(0, Math.min(100000, +$("#hn").value || 0));
    const bytes = n * avg, upl = netSeconds(bytes, up || 10), sort = n * sp;
    $("#h-size").textContent = `(${fmtBytes(bytes)})`;
    $("#h-up").textContent = fmtDur(upl);
    $("#h-sort").textContent = fmtDur(sort);
    $("#h-ready").textContent = fmtDur(Math.max(upl, sort) + 60);
    $("#h-note").textContent = `Sorting starts while photos are still uploading. ${measured ? `This server sorts about one photo every ${sp < 1 ? sp.toFixed(1) : Math.round(sp * 10) / 10} s.` : "Sorting speed is a guess until your first photos are sorted."} ${up ? `Your upload speed: ${Math.round(up)} Mbps.` : "Upload time assumes 10 Mbps until you test it."}`;
  };
  $("#hn").oninput = paint;
  $("#h-test").onclick = async () => {
    const b = $("#h-test");
    b.disabled = true; b.innerHTML = `<span class="spinner"></span> Testing…`;
    try { up = await measureSpeed("up"); b.innerHTML = `${I.wifi} Test again`; }
    catch { b.innerHTML = `${I.wifi} Couldn't test, try again`; }
    b.disabled = false; paint();
  };
  paint();
}

function viewLogin() {
  const site = state.site || {};
  const words = ["Every", "face.", "Every", `<em>moment<svg class="swoosh" viewBox="0 0 200 20" preserveAspectRatio="none" aria-hidden="true"><path d="M4 14C52 4 124 3 196 10"/></svg></em>.`, "Sorted."];
  const hero = site.hero && site.hero.length;
  app.innerHTML = `
  <div class="landing">
    <header class="nav reveal">${brand("/")}<span class="row" style="gap:8px;flex-wrap:nowrap"><span class="pill">${I.lock} Private</span>${themeBtn()}</span></header>
    <div class="landing-grid">
      <div class="l-head">
        <h1 class="headline" aria-label="Every face. Every moment. Sorted."><span aria-hidden="true">${words.map((w, i) => `<span class="w" style="--i:${i}"><span>${w}</span></span>`).join(" ")}</span></h1>
        <p class="lead reveal d2">${esc(site.tagline || "You upload the event photos. FaceSort finds every person and gives each one a private link with their own password.")}</p>
      </div>
      <div class="hero-visual">${hero ? photoHeroHTML(site.hero) : showcaseHTML()}</div>
      <form class="login-card reveal d3" id="f" autocomplete="off">
        <label class="field"><span>Organiser sign-in</span>
          <input class="input pass" id="code" name="code" type="password" inputmode="text" autocapitalize="off" autocomplete="current-password" placeholder="Your passcode" aria-label="Your passcode" required>
        </label>
        <div class="error" id="err" role="alert"></div>
        <button class="btn primary big block" id="go" data-magnetic>Sign in ${I.next}</button>
      </form>
      <div class="l-more reveal d4">
        <p class="guest-note"><span class="tip-ic">${I.link}</span><span><b>Got a link for your photos?</b> Open the link and type the password that came with it. No passcode needed.</span></p>
      </div>
    </div>
    ${statsHTML(site)}
    ${reviewsHTML(site)}
    <footer class="foot"><span>© ${new Date().getFullYear()} ${esc(site.name || "FaceSort")}</span>
      <span><a href="/privacy">Privacy</a> · Photos and face data are deleted automatically</span></footer>
  </div>`;
  if (hero) startPhotoHero(app); else startShowcase(app);
  parallax(app);
  reveal(app);
  countUp(app);
  const code = $("#code");
  $("#f").onsubmit = async (e) => {
    e.preventDefault();
    $("#go").disabled = true;
    $("#err").textContent = "";
    try {
      const r = await api("/api/login", { json: { code: code.value } });
      state.me = await api("/api/me");
      go(r.role === "owner" ? "/" : `/a/${r.album}`);
    } catch (err) {
      $("#err").textContent = err.message;
      shake($("#f"));
      code.select();
    } finally { $("#go").disabled = false; }
  };
}

// ----------------------------------------------------------------- albums
async function viewAlbums() {
  if (state.me.role === "guest") return go(`/a/${state.me.album}`);
  app.innerHTML = `<div class="wrap"><div class="topbar">${brand()}
      <div class="row" style="gap:8px">${themeBtn()}<button class="icon-btn" id="site" aria-label="Start page, branding and reviews">${I.gear}</button>
      <button class="btn small ghost" id="out">Sign out</button></div></div>
    <div class="row page-head"><div class="grow"><div class="eyebrow">Your events</div><h1>Albums</h1></div>
      <button class="btn primary" id="new" data-magnetic>${I.plus} New album</button></div>
    <div id="rvnote"></div>
    <section class="albums" id="list"><div class="spinner"></div></section></div>`;
  $("#out").onclick = signOut;
  $("#new").onclick = newAlbumSheet;
  $("#site").onclick = () => siteSheet();
  api("/api/reviews").then((rv) => {
    const n = rv.filter((r) => !r.approved).length;
    if (n && $("#rvnote")) {
      $("#rvnote").innerHTML = `<button class="notice" id="rvgo">${I.star}<span><b>${plural(n, "new review")}</b> to check. Choose which ones appear on your start page.</span>${I.next}</button>`;
      $("#rvgo").onclick = () => siteSheet("reviews");
    }
  }).catch(() => {});
  const list = await api("/api/albums");
  const el = $("#list");
  if (!list.length) {
    el.outerHTML = `<div class="empty card welcome" data-reveal>
      <div class="welcome-art">${scenePhoto([[70, 96, 2], [150, 84, 3], [230, 94, 4]], ["#FCE3D3", "#EFB08F"])}</div>
      <h2>Let's sort your first event</h2>
      <p>Create an album, add the photos, and FaceSort makes a private folder for every person.</p>
      <button class="btn primary big" id="new2" data-magnetic>${I.plus} Create an album</button></div>`;
    $("#new2").onclick = newAlbumSheet;
    reveal();
    return;
  }
  el.innerHTML = list.map((a) => `
    <a class="album-card" data-reveal href="#/a/${a.id}">
      <div class="ac-img">${a.cover_photo ? `<img src="${thumbSrc(a.cover_photo)}" alt="" loading="lazy">` : `<div class="ac-empty">${I.photo}</div>`}
        ${a.queued ? `<span class="ac-badge"><span class="live">Sorting ${a.queued.toLocaleString()}</span></span>` : ""}</div>
      <div class="ac-body"><h3>${esc(a.name)}</h3>
        <div class="faint">${plural(a.photos, "photo")} · ${plural(a.people, "person", "people")}${a.expires ? ` · until ${new Date(a.expires * 1000).toLocaleDateString()}` : ""}</div></div>
    </a>`).join("");
  reveal(el);
}

function newAlbumSheet() {
  sheet(`<h3>New album</h3><p class="faint">One album per event. Each person gets their own private link and password.</p>
    <form class="stack" id="na" style="margin-top:12px">
      <label class="field"><span>Album name</span><input class="input" name="name" placeholder="e.g. Class of 2026 graduation" required maxlength="80"></label>
      <label class="field"><span>Delete photos automatically after</span>
        <select class="input" name="days"><option value="7">7 days</option><option value="30" selected>30 days</option><option value="90">90 days</option><option value="0">Never</option></select></label>
      <div class="error" id="naerr"></div>
      <button class="btn primary big block">Create album</button>
    </form>`, {
    onOpen(el, close) {
      $("#na", el).onsubmit = async (e) => {
        e.preventDefault();
        const f = new FormData(e.target);
        try {
          const a = await api("/api/albums", { json: { name: f.get("name"), days: +f.get("days") } });
          close();
          go(`/a/${a.id}`);
        } catch (err) { $("#naerr", el).textContent = err.message; }
      };
    },
  });
}

async function upFile(url, file) {
  const fd = new FormData();
  fd.append("file", file, file.name || "photo.jpg");
  const r = await fetch(url, { method: "POST", body: fd, credentials: "same-origin" });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || "Upload failed");
  return d;
}

// start page, branding and reviews (owner)
async function siteSheet(tab = "look") {
  const site = await loadSite();
  const reviews = await api("/api/reviews").catch(() => []);
  const mail = await api("/api/mail").catch(() => ({}));
  const close = sheet(`<h3>Your start page</h3>
    <div class="tabs" role="tablist" style="margin:14px 0 4px">
      <button class="chip" data-t="look" aria-pressed="${tab === "look"}">Look</button>
      <button class="chip" data-t="photos" aria-pressed="${tab === "photos"}">Photos</button>
      <button class="chip" data-t="email" aria-pressed="${tab === "email"}">Email</button>
      <button class="chip" data-t="reviews" aria-pressed="${tab === "reviews"}">Reviews${reviews.filter((r) => !r.approved).length ? ` · ${reviews.filter((r) => !r.approved).length} new` : ""}</button>
    </div>
    <div data-p="look" ${tab === "look" ? "" : "hidden"}>
      <form class="stack" id="lk" style="margin-top:12px">
        <label class="field"><span>Name shown at the top</span><input class="input" name="name" value="${esc(site.name)}" maxlength="60" placeholder="e.g. St. Mary's School"></label>
        <label class="field"><span>Short sentence under the headline</span><input class="input" name="tagline" value="${esc(site.tagline)}" maxlength="120" placeholder="Leave empty for the standard one"></label>
        <label class="field"><span>Country code for phone numbers</span><input class="input" name="phone_cc" value="${esc(site.phone_cc || "")}" inputmode="numeric" maxlength="4" placeholder="e.g. 237 for Cameroon">
          <small class="faint">Numbers typed without + get this code.</small></label>
        <label class="field"><span>Main colour</span><span class="row" style="text-transform:none;letter-spacing:0">
          <input type="color" name="color" value="${esc(site.color || "#E9A03B")}" class="color-in" aria-label="Main colour">
          <button type="button" class="btn small ghost" id="cdef">Use the standard colour</button></span></label>
        <div class="field"><span class="lbl-like">Logo</span>
          <div class="row">${site.logo ? `<img src="${esc(site.logo)}" alt="Current logo" class="logo-prev">` : ""}
            <button type="button" class="btn small" id="lgo">${I.up} ${site.logo ? "Change logo" : "Add a logo"}</button>
            ${site.logo ? `<button type="button" class="btn small ghost" id="lgx">Remove</button>` : ""}</div>
          <input type="file" id="lgf" accept="image/png,image/jpeg,image/webp" hidden></div>
        <div class="error" id="lkerr"></div>
        <button class="btn primary block">Save</button>
      </form>
    </div>
    <div data-p="photos" ${tab === "photos" ? "" : "hidden"}>
      <p class="faint" style="margin:12px 0">Up to 6 photos that slide on the start page. <b>Anyone can see them</b>, so only use photos everyone in them agreed to share.</p>
      <div class="hero-thumbs">${site.hero.map((u) => `<div><img src="${esc(u)}" alt=""><button class="icon-btn" data-hx="${esc(u.split("/").pop())}" aria-label="Remove this photo">${I.trash}</button></div>`).join("")}
        ${site.hero.length < 6 ? `<button class="hero-add" id="hadd">${I.plus}<span>Add photo</span></button>` : ""}</div>
      <input type="file" id="hf" accept="image/*" multiple hidden>
    </div>
    <div data-p="email" ${tab === "email" ? "" : "hidden"}>
      <p class="faint" style="margin:12px 0">Links are emailed from your own email account. With Gmail: turn on 2-Step Verification, then make an <b>App password</b> at myaccount.google.com/apppasswords and paste it below.</p>
      <form class="stack" id="ml">
        <label class="field"><span>Mail server</span><input class="input" name="host" value="${esc(mail.host || "smtp.gmail.com")}"></label>
        <label class="field"><span>Port</span><input class="input" name="port" value="${esc(mail.port || "587")}" inputmode="numeric"></label>
        <label class="field"><span>Your email address</span><input class="input" name="user" type="email" value="${esc(mail.user)}" autocomplete="off"></label>
        <label class="field"><span>App password</span><input class="input" name="pass" type="password" autocomplete="new-password" placeholder="${mail.has_pass ? "Saved. Type a new one to change it" : "16 letters from Google"}"></label>
        <label class="field"><span>Sender name</span><input class="input" name="from" value="${esc(mail.from || site.name || "")}" placeholder="e.g. St. Mary's School"></label>
        <div class="error" id="mlerr"></div>
        <button class="btn primary block">Save email settings</button>
      </form>
      <form class="row" id="mt" style="margin-top:12px;flex-wrap:nowrap"><input class="input" name="to" type="email" placeholder="Send a test to…" required><button class="btn">Test</button></form>
      <p class="faint" style="margin-top:8px">${mail.ready ? "Email sending is ready." : "Not set up yet."}</p>
    </div>
    <div data-p="reviews" ${tab === "reviews" ? "" : "hidden"}>
      <p class="faint" style="margin:12px 0">Guests can rate their photos. Turn on the ones you want on your start page.</p>
      ${reviews.length ? reviews.map((r) => `<div class="rv-item">
        <div class="row" style="justify-content:space-between">${starRow(r.rating)}<span class="faint">${esc(r.album || "")}</span></div>
        ${r.text ? `<p style="margin:6px 0">“${esc(r.text)}”</p>` : ""}
        <div class="row" style="justify-content:space-between"><span class="faint">${esc(r.name || "A guest")} · ${new Date(r.created * 1000).toLocaleDateString()}</span>
          <span class="row" style="gap:4px"><label class="switch small"><span>Show</span><input type="checkbox" data-ra="${r.id}" ${r.approved ? "checked" : ""}></label>
          <button class="icon-btn" data-rd="${r.id}" aria-label="Delete review">${I.trash}</button></span></div>
      </div>`).join("") : `<div class="empty" style="padding:24px 0"><div class="empty-ic">${I.star}</div><p>No reviews yet. Guests see a "How was it?" box under their photos.</p></div>`}
    </div>`, {
    onOpen(el, c) {
      $$("[data-t]", el).forEach((b) => b.onclick = () => {
        $$("[data-t]", el).forEach((x) => x.setAttribute("aria-pressed", x === b));
        $$("[data-p]", el).forEach((p) => (p.hidden = p.dataset.p !== b.dataset.t));
      });
      const reopen = (t) => { c(); siteSheet(t); };
      const form = $("#lk", el);
      form.color.oninput = () => applyAccent(form.color.value);
      $("#cdef", el).onclick = async () => { await api("/api/site", { method: "PATCH", json: { color: "" } }); await loadSite(); toast("Standard colour"); reopen("look"); };
      form.onsubmit = async (e) => {
        e.preventDefault();
        try {
          await api("/api/site", { method: "PATCH", json: { name: form.name.value, tagline: form.tagline.value, color: form.color.value, phone_cc: form.phone_cc.value } });
          await loadSite(); c(); toast("Saved"); render();
        } catch (err) { $("#lkerr", el).textContent = err.message; }
      };
      $("#ml", el).onsubmit = async (e) => {
        e.preventDefault();
        const f = e.target;
        try {
          await api("/api/mail", { method: "PATCH", json: { host: f.host.value, port: f.port.value, user: f.user.value, pass: f.pass.value, from: f.from.value } });
          toast("Email settings saved"); reopen("email");
        } catch (err) { $("#mlerr", el).textContent = err.message; }
      };
      $("#mt", el).onsubmit = async (e) => {
        e.preventDefault();
        const b = $("button", e.target); b.disabled = true; b.textContent = "Sending…";
        try { await api("/api/mail/test", { json: { to: e.target.to.value } }); toast("Test email sent. Check the inbox."); }
        catch (err) { toast(err.message, true); }
        b.disabled = false; b.textContent = "Test";
      };
      $("#lgo", el).onclick = () => $("#lgf", el).click();
      $("#lgf", el).onchange = async (e) => {
        try { await upFile("/api/site/logo", e.target.files[0]); await loadSite(); toast("Logo saved"); reopen("look"); }
        catch (err) { toast(err.message, true); }
      };
      if ($("#lgx", el)) $("#lgx", el).onclick = async () => { await api("/api/site/logo", { method: "DELETE" }); await loadSite(); reopen("look"); };
      if ($("#hadd", el)) $("#hadd", el).onclick = () => $("#hf", el).click();
      $("#hf", el).onchange = async (e) => {
        const files = [...e.target.files].slice(0, 6 - site.hero.length);
        toast("Adding photos…");
        for (const f of files) { try { await upFile("/api/site/hero", f); } catch (err) { toast(err.message, true); break; } }
        await loadSite(); reopen("photos");
      };
      $$("[data-hx]", el).forEach((b) => b.onclick = async () => { await api(`/api/site/hero/${b.dataset.hx}`, { method: "DELETE" }); await loadSite(); reopen("photos"); });
      $$("[data-ra]", el).forEach((cb) => cb.onchange = async () => {
        await api(`/api/reviews/${cb.dataset.ra}`, { method: "PATCH", json: { approved: cb.checked } });
        toast(cb.checked ? "Shown on the start page" : "Hidden");
        loadSite();
      });
      $$("[data-rd]", el).forEach((b) => b.onclick = async () => { await api(`/api/reviews/${b.dataset.rd}`, { method: "DELETE" }); reopen("reviews"); });
    },
  });
  return close;
}

async function signOut() {
  await api("/api/logout", { method: "POST" });
  state.me = null;
  go("/");
}

// ------------------------------------------------------------------ album
let uploadState = null; // {total, sent, bytesDone, bytesTotal}

async function viewAlbum(aid, tab = "people") {
  const a = await api(`/api/albums/${aid}`);
  const owner = state.me.role === "owner";
  app.innerHTML = `<div class="wrap">
    <div class="topbar">${owner ? `<a class="icon-btn" href="#/" aria-label="All albums">${I.back}</a>` : brand(`#/a/${aid}`)}
      <div class="row" style="gap:8px">
        ${themeBtn()}<a class="btn small" href="#/a/${aid}/find">${I.cam} <span class="hide-xs">Find by selfie</span></a>
        ${owner ? `<button class="icon-btn" id="settings" aria-label="Album settings">${I.gear}</button>` : `<button class="btn small ghost" id="out">Sign out</button>`}
      </div></div>
    <div class="eyebrow">${a.expires ? "Private album · until " + new Date(a.expires * 1000).toLocaleDateString() : "Private album"}</div>
    <h1 style="margin-top:6px">${esc(a.name)}</h1>
    <p class="muted" id="summary" style="margin:8px 0 0"></p>
    ${a.can_edit ? `<ol class="guide" id="steps" aria-label="Your steps">
      <li data-s="1"><b>1</b><span>Add photos</span></li>
      <li data-s="2"><b>2</b><span>Check folders, add names</span></li>
      <li data-s="3"><b>3</b><span>Send each person their link</span></li></ol>` : ""}
    ${a.can_edit ? `<section id="upl"></section>${planHTML(a.photos)}` : ""}
    <div class="row album-actions" id="dock"></div>
    <section id="sugg"></section>
    <section>
      <div class="tabs" role="tablist">
        <button class="chip" role="tab" data-tab="people">People</button>
        <button class="chip" role="tab" data-tab="unclear">Unclear faces</button>
        <button class="chip" role="tab" data-tab="photos">All photos</button>
        ${owner ? `<button class="chip" role="tab" data-tab="contacts">Contacts</button>` : ""}
      </div>
      <div class="find" id="find" role="search" hidden>${I.search}
        <input class="input" id="findq" type="search" placeholder="Find by name or guest number" aria-label="Find a person by name or guest number" autocomplete="off" spellcheck="false" maxlength="60">
        <button class="icon-btn" id="findx" type="button" aria-label="Clear search" hidden>${I.close}</button></div>
      <p class="faint" id="findn" role="status" hidden></p>
      <div id="tabbody" style="margin-top:18px"></div>
    </section>
  </div>`;
  if ($("#out")) $("#out").onclick = signOut;
  if ($("#settings")) $("#settings").onclick = () => settingsSheet(a);
  wirePlan(a.sec_per_photo);
  $$("[data-tab]").forEach((b) => {
    b.setAttribute("aria-pressed", b.dataset.tab === tab);
    b.onclick = () => { tab = b.dataset.tab; $$("[data-tab]").forEach((x) => x.setAttribute("aria-pressed", x === b)); loadTab(); };
  });

  const fq = $("#findq");
  fq.value = state.find[aid] || "";             // kept when you open someone and come back
  fq.oninput = () => { state.find[aid] = fq.value; applyFind(aid); };
  fq.onkeydown = (e) => {
    if (e.key === "Escape") { e.preventDefault(); $("#findx").onclick(); }
    if (e.key === "Enter") { const hit = $$("#tabbody .person:not([hidden])"); if (hit.length === 1 && fq.value.trim()) location.hash = hit[0].getAttribute("href"); }
  };
  $("#findx").onclick = () => { fq.value = state.find[aid] = ""; applyFind(aid); fq.focus(); };

  let lastSig = "", lastPeople = -1, lastLoad = 0;
  async function loadTab() {
    const body = $("#tabbody");
    if (!body) return;
    $("#find").hidden = tab !== "people" && tab !== "contacts";
    if ($("#find").hidden) $("#findn").hidden = true;
    if (tab === "people") return renderPeople(aid, a.can_edit);
    if (tab === "unclear") return renderUnclear(aid, a.can_edit);
    if (tab === "photos") return renderAllPhotos(aid);
    if (tab === "contacts") return renderContacts(aid);
  }

  async function refresh(force = false) {
    let cur;
    try { cur = await api(`/api/albums/${aid}`); } catch { return; }
    const sig = `${cur.done}/${cur.photos}/${cur.people}/${cur.faces}/${cur.queued}`;
    renderProgress(cur);
    if (force || sig !== lastSig) {
      const peopleChanged = cur.people !== lastPeople;
      lastSig = sig; lastPeople = cur.people;
      // while photos are still being sorted, refresh the list at most every 15 s
      const calm = Date.now() - lastLoad > 15000;
      if (force || !cur.queued || (tab === "people" && peopleChanged && calm)) { lastLoad = Date.now(); await loadTab(); }
    }
  }
  function renderProgress(cur) {
    const step = !cur.photos || uploadState ? 1 : cur.queued ? 2 : (cur.unnamed > 0 ? 2 : 3);
    $$("#steps li").forEach((li) => {
      li.classList.toggle("now", +li.dataset.s === step);
      li.classList.toggle("done", +li.dataset.s < step);
    });
    $("#summary").textContent = cur.photos
      ? `${plural(cur.people, "person", "people")} found in ${plural(cur.done, "photo")}`
      : "No photos yet";
    const dock = $("#dock");
    const dk = `${cur.people}:${owner}`;
    if (dock.dataset.k !== dk) {
      dock.dataset.k = dk;
      dock.innerHTML = cur.people ? `<a class="btn primary" href="/api/albums/${aid}/download" download data-magnetic>${I.down} Download all folders</a>
        ${owner ? `<button class="btn" id="sendall">${I.send} Send everyone their link</button>` : ""}` : "";
      if ($("#sendall")) $("#sendall").onclick = () => sendSheet(aid);
    }
    const u = $("#upl");
    if (!u) return;
    const busy = cur.queued > 0 || uploadState;
    if ($("#plan")) $("#plan").hidden = !!busy;
    let card = "";
    if (uploadState) {
      const pct = uploadState.pct ?? Math.round((uploadState.bytesDone / Math.max(1, uploadState.bytesTotal)) * 100);
      card = uploadState.checking
        ? `<div class="card stack"><b class="live">Getting ready…</b><div class="bar indeterminate"><i></i></div>
            <div class="faint">Checking which of your ${uploadState.total.toLocaleString()} photos are already here</div></div>`
        : `<div class="card stack"><div class="row" style="justify-content:space-between"><b>Uploading</b><span class="big-num">${pct}%</span></div>
        <div class="bar"><i style="width:${pct}%"></i></div>
        <div class="row" style="justify-content:space-between"><span class="faint" id="sentline">${uploadState.sent.toLocaleString()} of ${uploadState.total.toLocaleString()} photos sent</span>
          <span class="eta" id="upeta">${uploadState.eta || ""}</span></div>
        <div class="faint">${uploadState.skipped ? `${uploadState.skipped.toLocaleString()} were already here and are skipped. ` : ""}Keep this page open. Faces are found while the rest uploads.</div></div>`;
    } else if (cur.queued > 0) {
      const pct = Math.round((cur.done / Math.max(1, cur.photos)) * 100);
      const left = cur.queued;
      card = `<div class="card stack"><div class="row" style="justify-content:space-between"><b class="live">Finding faces</b><span class="big-num">${pct}%</span></div>
        ${cur.eta_seconds ? `<div class="eta">${I.clock} ${fmtDur(cur.eta_seconds)} left</div>` : ""}
        <div class="bar ${cur.processing && !cur.processing.model_ready ? "indeterminate" : ""}"><i style="width:${pct}%"></i></div>
        <div class="stats">
          <div class="stat"><b>${cur.done.toLocaleString()}</b><span>of ${cur.photos.toLocaleString()} photos</span></div>
          <div class="stat"><b>${cur.faces.toLocaleString()}</b><span>faces found</span></div>
          <div class="stat"><b>${left.toLocaleString()}</b><span>still to check</span></div>
        </div>
        ${cur.processing && !cur.processing.model_ready ? `<div class="faint">Starting the face model — the very first run downloads it (≈300 MB).</div>` : `<div class="faint">You can close this page — work continues on the server.</div>`}</div>`;
    }
    const drop = `<button class="drop" id="drop" type="button">
        <span class="gold float">${I.photo.replace('class="i"', 'width="40" height="40"')}</span>
        <strong>${cur.photos ? "Add more photos" : "Choose photos"}</strong>
        <span class="faint">JPG, PNG, WEBP or HEIC · full size · as many as you like · or drop them here</span>
      </button><input type="file" id="files" accept="image/*,.heic,.heif" multiple hidden>
      ${cur.errors ? `<div class="faint" style="margin-top:8px">${plural(cur.errors, "photo")} couldn't be read and were skipped.</div>` : ""}`;
    const key = `${busy ? "busy" : "idle"}:${cur.photos ? 1 : 0}`;
    if (u.dataset.key !== key || busy) {
      u.dataset.key = key;
      u.innerHTML = `<div class="stack">${card}${uploadState ? "" : drop}</div>`;
      wireDrop(aid, () => refresh(true));
    }
  }

  await refresh(true);
  state.timers.push(setInterval(() => refresh(false), 2500));
}

function wireDrop(aid, after) {
  const drop = $("#drop"), input = $("#files");
  if (!drop) return;
  drop.onclick = () => input.click();
  input.onchange = () => { state.picked = input; uploadFiles(aid, [...input.files], after); };   // kept, so the browser keeps its permission to read them
  ["dragenter", "dragover"].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add("over"); }));
  ["dragleave", "drop"].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove("over"); }));
  drop.addEventListener("drop", async (e) => uploadFiles(aid, await droppedFiles(e.dataTransfer), after));
}

// Files that were dropped on the page, including everything inside dropped folders.
async function droppedFiles(dt) {
  const plain = [...dt.files];
  const entries = [...(dt.items || [])].map((i) => i.webkitGetAsEntry && i.webkitGetAsEntry()).filter(Boolean);
  if (!entries.some((en) => en.isDirectory)) return plain;
  const out = [];
  const walk = async (en) => {
    if (en.isFile) { const f = await new Promise((r) => en.file(r, () => r(null))); if (f) out.push(f); return; }
    const rd = en.createReader();
    for (;;) {                                  // folders are listed about 100 files at a time
      const part = await new Promise((r) => rd.readEntries(r, () => r([])));
      if (!part.length) return;
      for (const x of part) await walk(x);
    }
  };
  for (const en of entries) await walk(en);
  return out;
}

function postWithProgress(url, form, onProgress) {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    // a connection that silently dies would otherwise hang forever: give up after a quiet minute
    let quiet;
    const watch = (secs) => { clearTimeout(quiet); quiet = setTimeout(() => x.abort(), secs * 1000); };
    const lost = () => { clearTimeout(quiet); reject(new Error("the connection dropped")); };
    x.open("POST", url);
    x.upload.onprogress = (e) => { watch(60); onProgress(e.loaded); };
    x.upload.onload = () => watch(240);          // everything sent: the server is saving it
    x.onload = () => {
      clearTimeout(quiet);
      let d = null; try { d = JSON.parse(x.responseText); } catch {}
      if (x.status < 300 && d) return resolve(d);
      const err = new Error((d && d.error) || `the server answered with an error (${x.status})`);
      err.status = x.status;
      reject(err);
    };
    x.onerror = x.onabort = lost;
    watch(60);
    x.send(form);
  });
}

// Read a photo from the computer before sending it. Some browsers (Safari above all) refuse a photo
// for a moment when hundreds were chosen, so photos are read one at a time and in several ways.
let reading = Promise.resolve();
function readPhoto(f, patient = false) {
  const job = reading.then(() => readNow(f, patient));
  reading = job.catch(() => {});
  return job;
}
async function readNow(f, patient) {
  if (!f.size) return { why: "empty" };
  const whole = () => f.arrayBuffer();
  const classic = () => new Promise((ok, no) => {
    const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => no(r.error); r.readAsArrayBuffer(f);
  });
  const pieces = async () => {
    const parts = [];
    for (let i = 0; i < f.size; i += 1048576) parts.push(await f.slice(i, i + 1048576).arrayBuffer());
    return new Blob(parts).arrayBuffer();
  };
  let why = "";
  for (const [i, way] of (patient ? [whole, classic, pieces, whole] : [whole, classic]).entries()) {
    if (i) await sleep(patient ? 600 * i : 250);
    try {
      const buf = await way();
      if (buf.byteLength === f.size) return { blob: new Blob([buf], { type: f.type }) };
      why = "the file changed";
    } catch (e) { why = (e && e.name) || "read error"; }
  }
  return { why };
}

// Wait until the server can be reached again (true), or give up after ten minutes (false).
async function waitForServer() {
  for (const end = Date.now() + 600000; Date.now() < end; await sleep(4000)) {
    try {
      const c = new AbortController(), t = setTimeout(() => c.abort(), 8000);
      const r = await fetch("/api/health", { cache: "no-store", signal: c.signal });
      clearTimeout(t);
      if (r.ok) return true;
    } catch {}
  }
  return false;
}

const PHOTO_NAME = /\.(heic|heif|jpe?g|png|webp|tiff?|bmp)$/i;

async function uploadFiles(aid, files, after) {
  const junk = /^(\.|thumbs\.db$|desktop\.ini$)/i;
  const other = files.filter((f) => !PHOTO_NAME.test(f.name) && !junk.test(f.name));
  files = files.filter((f) => PHOTO_NAME.test(f.name) && !junk.test(f.name));
  if (!files.length) return toast("Those files don't look like photos", true);
  if (uploadState) return toast("Please wait for the current upload to finish", true);
  uploadState = { total: files.length, sent: 0, bytesDone: 0, bytesTotal: 1, checking: true, skipped: 0 };
  after();
  // 1) skip photos that are already here (a dropped connection never means starting over)
  let skip = new Set(), room = Infinity;
  try {
    for (let i = 0; i < files.length; i += 5000) {
      const part = files.slice(i, i + 5000).map((f) => ({ name: f.name, size: f.size }));
      const r = await api(`/api/albums/${aid}/have`, { json: { files: part } });
      r.have.forEach((j) => skip.add(i + j));
      if (r.room != null) room = r.room;
    }
  } catch { skip = new Set(); }
  const todo = files.filter((_, i) => !skip.has(i));
  const need = todo.reduce((s, f) => s + f.size + 6e5, 0);     // each photo also gets small previews
  if (need > room) {
    uploadState = null; after();
    return sheet(`<h3>Not enough room on the server</h3>
      <p class="muted">These ${plural(todo.length, "photo")} need ${fmtBytes(need)}, but the server has ${fmtBytes(room)} left. Nothing was sent, and the photos already in your albums are safe.</p>
      <p class="muted">Delete an old album you no longer need, or give the server a bigger disk, then try again.</p>
      <div class="row" style="justify-content:flex-end"><button class="btn primary" data-close>OK</button></div>`,
      { onOpen: (el, close) => { $("[data-close]", el).onclick = close; } });
  }
  uploadState = { total: todo.length, sent: 0, bytesDone: 0, bytesTotal: Math.max(1, todo.reduce((s, f) => s + f.size, 0)),
                  skipped: skip.size, checking: false, t0: performance.now(), eta: "" };
  if (!todo.length) {
    uploadState = null; after();
    toast(`All ${plural(files.length, "photo")} are already in this album`);
    return other.length ? uploadReport(aid, after, { other }) : undefined;
  }
  after();
  const guard = (e) => { e.preventDefault(); e.returnValue = ""; };
  addEventListener("beforeunload", guard);
  // keep the computer awake: going to sleep would cut the upload
  let lock = null;
  const awake = async () => { try { if (!document.hidden) lock = await navigator.wakeLock.request("screen"); } catch {} };
  awake();
  document.addEventListener("visibilitychange", awake);
  // 2) send in small groups, three at a time. A group that fails is sent again one photo at a time.
  const batches = [];
  let cur = [], size = 0;
  for (const f of todo) {
    if (cur.length && (size + f.size > 12e6 || cur.length >= 8)) { batches.push(cur); cur = []; size = 0; }
    cur.push(f); size += f.size;
  }
  if (cur.length) batches.push(cur);
  let added = 0, dupes = 0, next = 0, stop = "", seq = 0, waiting = null;
  let unreadable = [];                       // [{f, why}]
  const lost = [], refused = [];
  const inFlight = new Map();
  const paint = () => {
    const done = uploadState.bytesDone + [...inFlight.values()].reduce((a, b) => a + b, 0);
    const pct = Math.min(100, Math.round((done / uploadState.bytesTotal) * 100));
    uploadState.pct = pct;
    const secs = (performance.now() - uploadState.t0) / 1000;
    if (uploadState.note) uploadState.eta = uploadState.note;
    else if (waiting) uploadState.eta = "Connection lost. It continues by itself when the internet is back";
    else if (secs > 4 && done > 0) uploadState.eta = `${fmtDur((uploadState.bytesTotal - done) / (done / secs))} left`;
    const ue = $("#upeta"); if (ue) ue.innerHTML = uploadState.eta ? `${I.clock} ${uploadState.eta}` : "";
    const p = $(".big-num"), bar = $(".bar > i"), sent = $("#sentline");
    if (p) p.textContent = pct + "%";
    if (bar) bar.style.width = pct + "%";
    if (sent) sent.textContent = `${uploadState.sent.toLocaleString()} of ${uploadState.total.toLocaleString()} photos sent`;
  };
  const settle = (list, arrived) => {
    uploadState.bytesDone += list.reduce((s, f) => s + f.size, 0);
    if (arrived) uploadState.sent += list.length;
    paint();
  };
  // everyone waits together while the internet is away
  const reconnect = () => {
    if (!waiting) { waiting = waitForServer().then((ok) => { waiting = null; if (!ok) stop = "the internet connection was away for too long"; paint(); }); paint(); }
    return waiting;
  };
  async function send(list) {               // list: [{f, blob}]
    const tries = list.length > 1 ? 1 : 6;
    let why = "";
    for (let n = 0; n < tries && !stop; n++) {
      const id = ++seq, fd = new FormData();
      list.forEach((x) => fd.append("files", x.blob, x.f.name));
      try {
        const r = await postWithProgress(`/api/albums/${aid}/photos`, fd, (loaded) => { inFlight.set(id, loaded); paint(); });
        inFlight.delete(id);
        added += r.added; dupes += r.duplicates; refused.push(...r.rejected);
        return settle(list.map((x) => x.f), true);
      } catch (e) {
        inFlight.delete(id);
        why = e.message;
        if (e.status === 507) stop = "the server's disk is full";
        else if (e.status === 401 || e.status === 403) stop = "you were signed out. Sign in and choose the photos again";
        else if (e.status && e.status < 500 && e.status !== 429) break;     // a real "no": asking again won't help
        else if (!e.status) await reconnect();
        if (!stop && list.length === 1) await sleep(1500 * (n + 1));
      }
    }
    if (list.length > 1 && !stop) { for (const x of list) await send([x]); return; }
    list.forEach((x) => lost.push({ f: x.f, why: stop || why }));
    settle(list.map((x) => x.f), false);
  }
  async function lane() {
    while (next < batches.length) {
      const b = batches[next++], ready = [];
      if (stop) { b.forEach((f) => lost.push({ f, why: stop })); continue; }
      for (const f of b) {
        const r = await readPhoto(f);
        if (r.blob) ready.push({ f, blob: r.blob });
        else { unreadable.push({ f, why: r.why }); settle([f], false); }
      }
      if (ready.length) await send(ready);
    }
  }
  await Promise.all([lane(), lane(), lane()]);
  // 3) photos the browser refused to read: once the rush is over, try each again, slowly
  let again = unreadable.filter((x) => x.why !== "empty");
  unreadable = unreadable.filter((x) => x.why === "empty");
  for (let round = 0, before = Infinity; round < 4 && again.length && again.length < before && !stop; round++) {
    before = again.length;
    const still = [];
    let misses = 0;
    await sleep(2500);
    for (const [i, x] of again.entries()) {
      if (stop || misses >= 15) { still.push(x); continue; }      // it isn't getting better: say so
      uploadState.note = `Trying ${plural(again.length, "photo")} again: ${i + 1} of ${again.length}`;
      paint();
      const r = await readPhoto(x.f, true);
      if (r.blob) { misses = 0; uploadState.bytesDone -= x.f.size; await send([{ f: x.f, blob: r.blob }]); continue; }
      // last way: let the browser send the file straight from the disk
      try {
        const fd = new FormData(); fd.append("files", x.f, x.f.name);
        const d = await postWithProgress(`/api/albums/${aid}/photos`, fd, () => {});
        added += d.added; dupes += d.duplicates; refused.push(...d.rejected); uploadState.sent++; misses = 0; paint();
      } catch { misses++; still.push({ f: x.f, why: r.why }); }
    }
    again = still;
  }
  unreadable.push(...again);
  removeEventListener("beforeunload", guard);
  document.removeEventListener("visibilitychange", awake);
  if (lock) lock.release().catch(() => {});
  const skipped = uploadState.skipped;
  uploadState = null;
  const parts = [`${plural(added, "photo")} added`];
  if (skipped || dupes) parts.push(`${skipped + dupes} already here`);
  const missed = unreadable.length + lost.length + refused.length;
  if (missed) parts.push(`${missed} not added`);
  toast(parts.join(" · "), !!missed);
  after();
  if (missed || other.length) uploadReport(aid, after, { unreadable, lost, refused, other });
}

// Says exactly which photos are missing, why, and what to do about each kind.
function uploadReport(aid, after, { unreadable = [], lost = [], refused = [], other = [] }) {
  const names = (list) => `<div class="up-names">${list.map((n) => `<div>${esc(n)}</div>`).join("")}</div>`;
  const n = unreadable.length + lost.length + refused.length;
  const why = [...new Set(lost.map((x) => x.why))].join("; ");
  const empty = unreadable.filter((x) => x.why === "empty"), blocked = unreadable.filter((x) => x.why !== "empty");
  const mac = /Mac|iPhone|iPad/.test(navigator.userAgent), safari = /^((?!chrome|chromium|android|crios|fxios|edg).)*safari/i.test(navigator.userAgent);
  const text = [
    ...empty.map((x) => `${x.f.name} - the file is empty (0 KB)`),
    ...blocked.map((x) => `${x.f.name} - the browser could not open it (${x.why})`),
    ...lost.map((x) => `${x.f.name} - not sent: ${x.why}`),
    ...refused.map((r) => `${r.file} - ${r.reason}`),
    ...other.map((f) => `${f.name} - not a photo type the site can read`)].join("\r\n");
  sheet(`<h3>${n ? `${plural(n, "photo")} not added` : `${plural(other.length, "file")} left out`}</h3>
    <p class="muted">Everything else is safely in the album.</p>
    ${lost.length ? `<div class="up-why"><b>${plural(lost.length, "photo")} not sent</b><p class="muted">Reason: ${esc(why)}.</p>${names(lost.map((x) => x.f.name))}
      <button class="btn small" data-again>${I.refresh} Try these again</button></div>` : ""}
    ${blocked.length ? `<div class="up-why"><b>The browser couldn't open ${plural(blocked.length, "photo")}</b>
      <p class="muted">${safari ? "Safari sometimes blocks photos when many are chosen at once. Open this page in <b>Google Chrome</b> and choose the same photos again. The ones already here are skipped." : "Choose the same photos again. The ones already here are skipped."}</p>
      <p class="muted">Still blocked? The photos may be ${mac ? "only in iCloud" : "only in OneDrive"} or on a card or drive that was unplugged. Copy them to a new folder on the Desktop first.</p>${names(blocked.map((x) => x.f.name))}</div>` : ""}
    ${empty.length ? `<div class="up-why"><b>${plural(empty.length, "photo")} ${empty.length === 1 ? "is an empty file" : "are empty files"} (0 KB)</b>
      <p class="muted">There is no picture inside, usually because saving or exporting was interrupted. Export ${empty.length === 1 ? "it" : "them"} again from your photo program.</p>${names(empty.map((x) => x.f.name))}</div>` : ""}
    ${refused.length ? `<div class="up-why"><b>${plural(refused.length, "photo")} the site couldn't accept</b>${names(refused.map((r) => `${r.file}: ${r.reason}`))}</div>` : ""}
    ${other.length ? `<div class="up-why"><b>${plural(other.length, "file")} of another type</b><p class="muted">The site reads JPG, PNG, WEBP, HEIC, TIFF and BMP. Camera RAW files and videos need to be saved as JPG first.</p>${names(other.map((f) => f.name))}</div>` : ""}
    <div class="row" style="justify-content:flex-end;margin-top:14px"><button class="btn ghost" data-list>${I.down} Save this list</button><button class="btn primary" data-close>OK</button></div>`,
    { onOpen: (el, close) => {
      $("[data-close]", el).onclick = close;
      $("[data-list]", el).onclick = () => {
        const a = document.createElement("a");
        a.href = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
        a.download = "photos not added.txt"; a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 10000);
      };
      if ($("[data-again]", el)) $("[data-again]", el).onclick = () => { close(); uploadFiles(aid, lost.map((x) => x.f), after); };
    } });
}

// Find people by name (any part, accents don't matter) or by guest number ("12", "#12", "guest 12").
const plain = (t) => String(t || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim();
function matcher(query, people) {
  const q = plain(query);
  if (!q) return () => true;
  const n = q.match(/^(?:guest|g)?\s*#?\s*(\d+)$/), words = q.split(" ");
  const byName = (p) => { const name = plain(p.name); return words.every((w) => name.includes(w)); };
  if (!n) return byName;
  const num = String(+n[1]), exact = people.some((p) => String(p.num) === num);
  // the exact guest if there is one; otherwise numbers that start like it. Names with digits count too.
  return (p) => (exact ? String(p.num) === num : String(p.num).startsWith(num)) || (p.named && byName(p));
}
function applyFind(aid) {
  const q = state.find[aid] || "", people = state.peopleCache[aid] || [], bar = $("#find"), note = $("#findn");
  if (!bar || !note) return;
  const on = !!q.trim(), hit = matcher(q, people), ids = new Set(people.filter(hit).map((p) => p.id));
  $("#findx").hidden = !on;
  $$("#tabbody [data-pid]").forEach((el) => { el.hidden = !ids.has(+el.dataset.pid); });
  $$("#tabbody [data-group]").forEach((g) => { g.hidden = on && !$$("[data-pid]", g).some((el) => !el.hidden); });
  $$("#tabbody .gnum").forEach((el) => { el.hidden = !on || !/\d/.test(q); });
  note.hidden = !on;
  note.textContent = !on ? "" : ids.size ? `${plural(ids.size, "person", "people")} found` : `Nobody matches “${q.trim()}”. Check the spelling, or try their guest number.`;
}

async function renderPeople(aid, canEdit) {
  const body = $("#tabbody");
  const d = await api(`/api/albums/${aid}/people`);
  state.peopleCache[aid] = d.people;
  const sugg = $("#sugg");
  if (sugg) {
    sugg.innerHTML = canEdit && d.suggestions.length ? `<div class="stack" style="gap:10px">${d.suggestions.slice(0, 3).map((s) => `
      <div class="card gold suggest">
        <div class="pair"><img src="${faceSrc(s.a_cover)}" alt=""><img src="${faceSrc(s.b_cover)}" alt=""></div>
        <div class="grow" style="font-size:14px;line-height:1.4"><b>${esc(s.a_name)}</b> and <b>${esc(s.b_name)}</b> may be the same person.</div>
        <div class="row" style="gap:6px"><button class="btn small ghost" data-no="${s.a},${s.b}">Different</button>
        <button class="btn small primary" data-merge="${s.a},${s.b}">Same person</button></div>
      </div>`).join("")}</div>` : "";
    $$("[data-merge]", sugg).forEach((b) => b.onclick = async () => {
      const [a, o] = b.dataset.merge.split(",").map(Number);
      b.disabled = true;
      await api(`/api/persons/${a}/merge`, { json: { other: o } });
      toast("Merged"); renderPeople(aid, canEdit);
    });
    $$("[data-no]", sugg).forEach((b) => b.onclick = async () => {
      const [a, o] = b.dataset.no.split(",").map(Number);
      await api(`/api/persons/dismiss`, { json: { a, b: o } });
      renderPeople(aid, canEdit);
    });
  }
  if (!d.people.length) {
    body.innerHTML = `<div class="empty"><div class="empty-ic">${I.user}</div><h3>No one yet</h3><p>${canEdit ? "Add photos above — people appear here as faces are found." : "Photos are still being added. Check back soon."}</p></div>`;
    return;
  }
  const multi = d.people.filter((p) => p.photos > 1);
  const once = d.people.filter((p) => p.photos === 1);
  const card = (p, i) => `<a class="person" data-pid="${p.id}" href="#/p/${p.id}" style="animation-delay:${Math.min(i, 24) * 25}ms">
      <div class="ring ${p.named ? "" : "plain"}"><img src="${faceSrc(p.cover)}" alt="" loading="lazy"></div>
      <div class="nm">${esc(p.name)}</div><div class="ct">${p.named ? `<span class="gnum" hidden>Guest ${p.num} · </span>` : ""}${plural(p.photos, "photo")}</div></a>`;
  body.innerHTML = `<div class="people" data-group>${multi.map(card).join("")}</div>
    ${once.length ? `<section data-group><div class="eyebrow" style="margin-bottom:14px">Seen in one photo · ${once.length}</div><div class="people">${once.map(card).join("")}</div></section>` : ""}
    ${d.unclear ? `<p class="faint" style="margin-top:26px">${plural(d.unclear, "face")} too small or blurry to group — see “Unclear faces”.</p>` : ""}`;
  applyFind(aid);
}

async function renderUnclear(aid, canEdit) {
  const body = $("#tabbody");
  const faces = await api(`/api/albums/${aid}/unclear`);
  if (!faces.length) { body.innerHTML = `<div class="empty"><div class="empty-ic">${I.check}</div><h3>All clear</h3><p>Every face found has been grouped.</p></div>`; return; }
  body.innerHTML = `<p class="faint" style="margin-top:0">Faces we weren't sure about. ${canEdit ? "Tap one to say who it is." : ""}</p>
    <div class="faces">${faces.map((f) => `<button class="face" data-face="${f.id}" data-photo="${f.photo_id}" aria-label="Unclear face"><img src="${faceSrc(f.id)}" alt="" loading="lazy"></button>`).join("")}</div>`;
  $$("[data-face]", body).forEach((b) => b.onclick = () => {
    if (canEdit) faceSheet({ id: +b.dataset.face, photo_id: +b.dataset.photo }, aid, null, () => renderUnclear(aid, canEdit));
    else openLightbox([{ id: +b.dataset.photo }], 0, { aid });
  });
}

async function renderAllPhotos(aid) {
  const body = $("#tabbody");
  const photos = (await api(`/api/albums/${aid}/photos`)).filter((p) => p.status === "done");
  if (!photos.length) { body.innerHTML = `<div class="empty"><div class="empty-ic">${I.photo}</div><h3>No photos yet</h3></div>`; return; }
  body.innerHTML = `<div class="grid">${photos.map((p, i) => `<button class="tile" data-reveal data-i="${i}" aria-label="Open ${esc(p.filename)}">
      <img data-fade src="${thumbSrc(p.id)}" alt="" loading="lazy">${p.faces ? "" : `<span class="badge">no faces</span>`}</button>`).join("")}</div>`;
  imgLoaded(body);
  reveal(body);
  $$("[data-i]", body).forEach((b) => b.onclick = () => openLightbox(photos, +b.dataset.i, { aid }));
}

// ---------------------------------------------------------- contacts
async function renderContacts(aid) {
  const body = $("#tabbody");
  const d = await api(`/api/albums/${aid}/contacts`);
  state.peopleCache[aid] = d.people;
  if (!d.people.length) { body.innerHTML = `<div class="empty"><div class="empty-ic">${I.user}</div><h3>No one yet</h3><p>Contacts appear here once faces are sorted.</p></div>`; return; }
  const withAny = d.people.filter((p) => p.email || p.phone).length;
  body.innerHTML = `<div class="row" style="justify-content:space-between;margin-bottom:12px">
      <p class="faint" style="margin:0">Type each person's name and how to reach them. Changes save by themselves.${d.phone_cc ? ` Numbers without + get +${esc(d.phone_cc)}.` : ""}</p>
      <button class="btn primary small" id="csend" data-magnetic>${I.send} Send links (${withAny})</button></div>
    <div class="contacts">${d.people.map((p) => `<div class="c-row" data-id="${p.id}" data-pid="${p.id}">
      <img src="${faceSrc(p.cover)}" alt="" loading="lazy">
      <div class="c-fields">
        <input class="input" data-k="name" value="${p.named ? esc(p.name) : ""}" placeholder="${esc(p.name)}: type a name" aria-label="Name" maxlength="60">
        <div class="c-two">
          <input class="input" data-k="phone" type="tel" inputmode="tel" value="${esc(p.phone)}" placeholder="Phone" aria-label="Phone number">
          <input class="input" data-k="email" type="email" inputmode="email" value="${esc(p.email)}" placeholder="Email" aria-label="Email address">
        </div>
      </div>
      <span class="c-meta">${p.named ? `<span class="gnum" hidden>Guest ${p.num}</span>` : ""}${plural(p.photos, "photo")}${p.sent_at ? `<span class="sent">${I.check} Sent</span>` : ""}</span>
    </div>`).join("")}</div>`;
  applyFind(aid);
  $("#csend").onclick = () => sendSheet(aid);
  $$(".c-row input", body).forEach((el) => {
    let last = el.value;
    el.addEventListener("change", async () => {
      const id = el.closest(".c-row").dataset.id, k = el.dataset.k;
      try {
        const r = await api(`/api/persons/${id}`, { method: "PATCH", json: { [k]: el.value } });
        if (k !== "name") el.value = r[k] || "";
        else {                                   // so the new name can be searched right away
          const p = d.people.find((x) => x.id === +id);
          p.named = !!el.value.trim(); p.name = el.value.trim() || `Guest ${p.num}`;
        }
        last = el.value;
        el.classList.add("saved"); setTimeout(() => el.classList.remove("saved"), 900);
      } catch (err) { toast(err.message, true); el.value = last; }
    });
  });
}

async function sendSheet(aid) {
  const d = await api(`/api/albums/${aid}/contacts`);
  const email = d.people.filter((p) => p.email), phone = d.people.filter((p) => p.phone);
  const none = d.people.filter((p) => !p.email && !p.phone);
  const ex = d.people.find((p) => p.named) || d.people[0];
  const close = sheet(`<h3>Send everyone their link</h3>
    <p class="faint">Each person gets your message, then their own link, then their own password.</p>
    <form class="stack" id="mf" style="margin-top:12px">
      <label class="field"><span>Your message</span><textarea class="input area" name="message" maxlength="500" placeholder="e.g. Find your Christmas pictures through this link">${esc(d.message)}</textarea>
        <small class="faint">Tip: write {name} to put the person's name in the message.</small></label>
      <label class="field"><span>Email subject</span><input class="input" name="subject" maxlength="120" value="${esc(d.subject)}"></label>
      <button class="btn small" type="submit">Save message</button>
    </form>
    ${ex ? `<div class="card soft preview"><div class="eyebrow">What ${esc(ex.name)} receives</div><pre id="pv">${esc(ex.message)}</pre></div>` : ""}
    <div class="send-counts">
      <span>${I.mail} <b>${email.length}</b> with email</span><span>${I.phone} <b>${phone.length}</b> with phone</span>
      ${none.length ? `<span class="warn-t">${none.length} with neither</span>` : ""}
    </div>
    <div class="stack" style="gap:10px;margin-top:12px">
      ${d.mail_ready
        ? `<label class="switch small"><span>Only people not sent yet</span><input type="checkbox" id="onlynew" checked></label>
           <button class="btn primary block" id="goemail" ${email.length ? "" : "disabled"}>${I.mail} Email everyone (${email.length})</button>
           <div id="eprog"></div>`
        : `<div class="card warn">Email sending isn't set up yet. <button class="btn small" id="setmail" style="margin-left:6px">Set up email</button></div>`}
      <button class="btn block" id="gophone" ${phone.length ? "" : "disabled"}>${I.phone} Send by WhatsApp or SMS (${phone.length})</button>
      <a class="btn block ghost" href="/api/albums/${aid}/links.csv" download>${I.down} Download the list (spreadsheet)</a>
    </div>
    ${none.length ? `<p class="faint" style="margin-top:12px">No contact yet: ${none.slice(0, 12).map((p) => esc(p.name)).join(", ")}${none.length > 12 ? "…" : ""}. Add them in the Contacts tab.</p>` : ""}`, {
    onOpen(el, c) {
      $("#mf", el).onsubmit = async (e) => {
        e.preventDefault();
        await api(`/api/albums/${aid}`, { method: "PATCH", json: { message: e.target.message.value, subject: e.target.subject.value } });
        toast("Message saved"); c(); sendSheet(aid);
      };
      if ($("#setmail", el)) $("#setmail", el).onclick = () => { c(); siteSheet("email"); };
      if ($("#goemail", el)) $("#goemail", el).onclick = async () => {
        const onlyNew = $("#onlynew", el).checked;
        const n = onlyNew ? email.filter((p) => !p.sent_at).length : email.length;
        if (!n) return toast("Everyone with an email was already sent their link");
        if (!(await confirmSheet(`Email ${plural(n, "person", "people")}?`, `Each one gets your message with their own link and password, from your email account.`, "Send now"))) return sendSheet(aid);
        let st;
        try { st = await api(`/api/albums/${aid}/send-email`, { json: { only_unsent: onlyNew } }); }
        catch (err) { toast(err.message, true); return; }
        progressSheet(aid, st);
      };
      $("#gophone", el).onclick = () => { c(); phoneQueue(aid, phone); };
    },
  });
  return close;
}

function progressSheet(aid, st) {
  const close = sheet(`<h3>Sending emails</h3><div class="bar" style="margin-top:14px"><i id="pbar"></i></div>
    <p class="muted" id="ptxt" style="margin:10px 0 0"></p><div class="row" style="justify-content:flex-end;margin-top:14px"><button class="btn" data-close>Close</button></div>`, {
    onOpen(el, c) { $("[data-close]", el).onclick = c; },
  });
  const paint = (s) => {
    const b = $("#pbar"), t = $("#ptxt");
    if (!b) return false;
    b.style.width = `${Math.round(((s.sent + s.failed) / Math.max(1, s.total)) * 100)}%`;
    t.textContent = s.running ? `${s.sent} of ${s.total} sent…` : `Done: ${s.sent} sent${s.failed ? `, ${s.failed} not sent (${s.error})` : ""}.`;
    return s.running;
  };
  paint(st);
  const t = setInterval(async () => {
    try { if (!paint(await api(`/api/albums/${aid}/send-email`))) clearInterval(t); } catch { clearInterval(t); }
  }, 1500);
  return close;
}

// phones: WhatsApp / SMS opens with the message ready; you tap Send, then Next
function phoneQueue(aid, list) {
  let i = Math.max(0, list.findIndex((p) => !p.sent_at));
  const show = () => {
    const p = list[i];
    const num = p.phone.replace(/\D/g, "");
    const close = sheet(`<div class="row" style="justify-content:space-between"><h3>Send by phone</h3><span class="faint">${i + 1} of ${list.length}</span></div>
      <div class="bar" style="margin:12px 0"><i style="width:${Math.round((i / list.length) * 100)}%"></i></div>
      <div class="row" style="gap:14px"><img src="${faceSrc(p.cover)}" alt="" class="q-face"><div><b>${esc(p.name)}</b><div class="faint">${esc(p.phone)}${p.sent_at ? " · sent before" : ""}</div></div></div>
      <pre class="q-msg">${esc(p.message)}</pre>
      <div class="stack" style="gap:8px">
        <a class="btn primary block" id="qwa" target="_blank" rel="noopener" href="https://wa.me/${num}?text=${encodeURIComponent(p.message)}">${I.wa} Open WhatsApp</a>
        <a class="btn block" id="qsms" href="sms:${esc(p.phone)}?&body=${encodeURIComponent(p.message)}">${I.phone} Send as SMS instead</a>
        <div class="row" style="justify-content:space-between;margin-top:4px">
          <button class="btn ghost" id="qprev" ${i ? "" : "disabled"}>${I.back} Back</button>
          <button class="btn" id="qnext">${i + 1 < list.length ? `Next ${I.next}` : "Finish"}</button></div>
      </div>`, {
      onOpen(el, c) {
        const mark = () => { api(`/api/persons/${p.id}/sent`, { method: "POST" }).catch(() => {}); p.sent_at = Date.now() / 1000; };
        $("#qwa", el).addEventListener("click", mark);
        $("#qsms", el).addEventListener("click", mark);
        $("#qprev", el).onclick = () => { c(); i--; show(); };
        $("#qnext", el).onclick = () => { c(); if (i + 1 < list.length) { i++; show(); } else { toast("All done"); render(); } };
      },
    });
    return close;
  };
  show();
}

// ----------------------------------------------------------------- settings
function settingsSheet(a) {
  const link = siteUrl() + "/";
  const invite = `Help me sort the photos of ${a.name}: ${link}\nHelper passcode: ${a.passcode}`;
  sheet(`<h3>${esc(a.name)}</h3>
    <form class="stack" id="st" style="margin-top:14px">
      <label class="field"><span>Album name</span><input class="input" name="name" value="${esc(a.name)}" maxlength="80"></label>
      <label class="field"><span>Delete everything after (days from today, 0 = never)</span><input class="input" type="number" min="0" max="3650" name="days" placeholder="unchanged"></label>
      <div class="card soft stack" style="gap:10px">
        <label class="switch"><span><b>Helpers</b><small>Let people you trust sign in and help sort. Guests never need this. They use their personal link.</small></span>
          <input type="checkbox" name="helpers" ${a.helpers_on ? "checked" : ""}></label>
        <div class="stack" id="hp" style="gap:10px" ${a.helpers_on ? "" : "hidden"}>
          <label class="field"><span>Helper passcode</span><input class="input" name="passcode" value="${esc(a.passcode)}" maxlength="40">
            <small class="faint">Helpers see every photo in this album. Changing it signs them all out.</small></label>
          <label class="switch"><span>Helpers can add photos and fix names</span><input type="checkbox" name="edit" ${a.guests_can_edit ? "checked" : ""}></label>
          <button type="button" class="btn small" id="cp">${I.link} Copy helper invite</button>
        </div>
      </div>
      <div class="error" id="sterr"></div>
      <button class="btn primary block">Save changes</button>
    </form>
    <div class="menu" style="margin-top:12px">
      <a href="/api/albums/${a.id}/links.csv" download>${I.down} Download everyone's links and passwords</a>
      ${a.helpers_on ? `<button id="revoke">${I.lock} Remove all helpers (new passcode)</button>` : ""}
      <button id="rg">${I.refresh} Re-run grouping</button>
      <button class="danger" id="del">${I.x} Delete album and all photos</button>
    </div>`, {
    onOpen(el, close) {
      const f0 = $("#st", el);
      f0.helpers.onchange = () => ($("#hp", el).hidden = !f0.helpers.checked);
      $("#cp", el).onclick = async () => { await navigator.clipboard.writeText(invite).catch(() => {}); toast("Helper invite copied"); };
      f0.onsubmit = async (e) => {
        e.preventDefault();
        const f = new FormData(e.target);
        const body = { name: f.get("name"), helpers_on: !!f.get("helpers"), guests_can_edit: !!f.get("edit") };
        if (f.get("helpers") && f.get("passcode") !== a.passcode) body.passcode = f.get("passcode");
        if (f.get("days") !== "") body.days = +f.get("days");
        try { await api(`/api/albums/${a.id}`, { method: "PATCH", json: body }); close(); toast("Saved"); render(); }
        catch (err) { $("#sterr", el).textContent = err.message; }
      };
      if ($("#revoke", el)) $("#revoke", el).onclick = async () => {
        close();
        if (await confirmSheet("Remove all helpers?", "Every helper is signed out right away and a new helper passcode is made. Guests' personal links keep working.", "Remove helpers")) {
          const r = await api(`/api/albums/${a.id}`, { method: "PATCH", json: { passcode: "" } });
          toast(`New helper passcode: ${r.passcode}`); render();
        }
      };
      $("#rg", el).onclick = async () => { close(); toast("Regrouping…"); await api(`/api/albums/${a.id}/regroup`, { method: "POST" }); toast("Done"); render(); };
      $("#del", el).onclick = async () => {
        close();
        if (await confirmSheet("Delete this album?", "All photos, faces and folders will be erased for everyone. This can't be undone.", "Delete forever", true)) {
          await api(`/api/albums/${a.id}`, { method: "DELETE" }); toast("Album deleted"); go("/");
        }
      };
    },
  });
}

// ----------------------------------------------------------------- person
async function viewPerson(pid) {
  const p = await api(`/api/persons/${pid}`);
  const canEdit = state.me.can_edit;
  const shareUrl = p.share_token ? `${siteUrl()}/s/${p.share_token}` : null;
  app.innerHTML = `<div class="wrap">
    <div class="hero">
      <a class="icon-btn back" href="#/a/${p.album_id}" aria-label="Back to people">${I.back}</a>
      <span class="hero-tr">${themeBtn()}</span>
      <div class="who">
        <div class="ring ring-in"><img src="${faceSrc(p.cover)}" alt=""></div>
        <div class="grow" style="min-width:200px">
          ${canEdit ? `${p.named ? "" : `<div class="eyebrow">${esc(p.name)}</div>`}<label class="sr" for="nm">Name</label><input class="name-edit" id="nm" value="${p.named ? esc(p.name) : ""}" placeholder="Type a name" maxlength="60" enterkeyhint="done">`
                    : `<h1>${esc(p.name)}</h1>`}
          <div class="muted" style="margin-top:6px">Appears in ${plural(p.photos.length, "photo")}</div>
          ${"phone" in p ? `<div class="contact-row">
            <label class="mini-field">${I.phone}<input class="input" id="ph" type="tel" inputmode="tel" value="${esc(p.phone || "")}" placeholder="Phone, e.g. +237 6…" aria-label="Phone number"></label>
            <label class="mini-field">${I.mail}<input class="input" id="em" type="email" inputmode="email" value="${esc(p.email || "")}" placeholder="Email" aria-label="Email address"></label>
          </div>` : ""}
        </div>
      </div>
      <div class="row" style="margin-top:18px">
        <a class="btn primary grow" href="/api/persons/${p.id}/download" download data-magnetic>${I.down} Download ${plural(p.photos.length, "photo")}</a>
        ${shareUrl ? `<button class="icon-btn" id="share" aria-label="Send this folder" style="width:52px;height:52px;border-radius:14px">${I.link}</button>` : ""}
      </div>
    </div>
    ${canEdit ? `<section><div class="row" style="justify-content:space-between"><div class="eyebrow">Is this ${esc(p.name)}?</div><div class="faint">Tap a face to fix it</div></div>
      <div class="faces" style="margin-top:12px">${p.faces.map((f) => `<button class="face" data-face="${f.id}" aria-label="Face from photo ${f.photo_id}"><img src="${faceSrc(f.id)}" alt="" loading="lazy">${f.locked ? `<span class="lock" title="Confirmed">${I.check}</span>` : ""}</button>`).join("")}</div></section>` : ""}
    <section><div class="eyebrow" style="margin-bottom:12px">Photos</div>
      <div class="grid">${p.photos.map((ph, i) => `<button class="tile" data-reveal data-i="${i}" aria-label="Open ${esc(ph.filename)}"><img data-fade src="${thumbSrc(ph.id)}" alt="" loading="lazy"></button>`).join("")}</div>
    </section></div>`;
  imgLoaded();
  reveal();
  $$("[data-i]").forEach((b) => b.onclick = () => openLightbox(p.photos, +b.dataset.i, { aid: p.album_id, focus: p.id }));
  if (canEdit) {
    const nm = $("#nm");
    const save = async () => {
      const v = nm.value.trim();
      if (v === (p.named ? p.name : "")) return;
      await api(`/api/persons/${p.id}`, { method: "PATCH", json: { name: v } });
      p.named = !!v; p.name = v || p.name;
      toast(v ? `Saved as ${v}` : "Name removed");
    };
    nm.addEventListener("blur", save);
    nm.addEventListener("keydown", (e) => { if (e.key === "Enter") nm.blur(); });
    $$("[data-face]").forEach((b) => b.onclick = () => {
      const f = p.faces.find((x) => x.id === +b.dataset.face);
      faceSheet(f, p.album_id, p, () => viewPerson(pid));
    });
  }
  if (shareUrl) $("#share").onclick = () => shareSheet(p, shareUrl);
  ["ph", "em"].forEach((id) => {
    const el = $("#" + id);
    if (!el) return;
    let last = el.value;
    el.addEventListener("change", async () => {
      const key = id === "ph" ? "phone" : "email";
      try {
        const r = await api(`/api/persons/${p.id}`, { method: "PATCH", json: { [key]: el.value } });
        el.value = r[key] || ""; last = el.value; p[key] = r[key];
        toast(el.value ? "Saved" : "Removed");
      } catch (err) { toast(err.message, true); el.value = last; }
    });
  });
}

function shareSheet(p, url) {
  const msg = `Hi${p.named ? " " + p.name : ""}! Here are your photos: ${url}\nPassword: ${p.share_pin}`;
  const local = /^https?:\/\/(127\.0\.0\.1|localhost)/.test(url);
  sheet(`<h3>Send ${esc(p.name)} their photos</h3>
    <p class="faint">This private link opens only ${esc(p.name)}'s photos, and only with the password below.</p>
    ${local ? `<div class="card warn" style="margin-top:8px">This link only works on this computer. Run <b>go_online</b> first, then open FaceSort from its online link and send links from there.</div>` : ""}
    <div class="pin-box"><div class="eyebrow">Password</div><div class="code-show digits-pop">${popDigits(p.share_pin)}</div></div>
    <input class="input" readonly value="${esc(url)}" style="font-size:14px;margin-top:8px" id="lk" aria-label="Link">
    <div class="stack" style="margin-top:14px;gap:8px">
      <a class="btn primary block" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(msg)}">${I.wa} Send on WhatsApp</a>
      <button class="btn block" id="cp">${I.link} Copy link + password</button>
    </div>
    ${navigator.share ? `<button class="btn block ghost" id="ns" style="margin-top:8px">More ways to share…</button>` : ""}
    <details class="own-pin"><summary>Choose the password yourself</summary>
      <form id="op" class="row"><input class="input" name="pin" inputmode="numeric" pattern="[0-9]{6,12}" maxlength="12" placeholder="6 to 12 numbers" aria-label="New password" required>
      <button class="btn primary">Save</button></form><div class="error" id="operr"></div></details>
    <button class="btn block ghost" id="np" style="margin-top:4px">${I.refresh} Make a new link and password</button>`, {
    onOpen(el, close) {
      $("#cp", el).onclick = async () => { await navigator.clipboard.writeText(msg).catch(() => { $("#lk", el).select(); document.execCommand("copy"); }); toast("Link and password copied"); };
      if ($("#ns", el)) $("#ns", el).onclick = () => navigator.share({ title: "Your photos", text: msg }).catch(() => {});
      $("#op", el).onsubmit = async (e) => {
        e.preventDefault();
        try {
          const r = await api(`/api/persons/${p.id}`, { method: "PATCH", json: { pin: e.target.pin.value } });
          p.share_pin = r.share_pin;
          close(); toast("Password changed. The old one no longer works."); shareSheet(p, url);
        } catch (err) { $("#operr", el).textContent = err.message; }
      };
      $("#np", el).onclick = async () => {
        close();
        if (!(await confirmSheet("Make a new link?", "The old link and password will stop working. Use this if a link was sent to the wrong person.", "Make new link"))) return;
        const r = await api(`/api/persons/${p.id}/new-pin`, { method: "POST" });
        p.share_token = r.share_token; p.share_pin = r.share_pin;
        shareSheet(p, `${siteUrl()}/s/${r.share_token}`);
      };
    },
  });
}

// face actions: not them / move / cover / ignore
function faceSheet(face, aid, person, after) {
  const name = person ? person.name : null;
  sheet(`<div class="row" style="gap:14px"><img src="${faceSrc(face.id)}" alt="" style="width:72px;height:72px;border-radius:50%;object-fit:cover">
      <div><h3>${person ? esc(name) + "?" : "Who is this?"}</h3><div class="faint">${person ? "Fix this face if it's someone else." : "Pick a person or add a new one."}</div></div></div>
    <div class="menu">
      ${person ? `<button data-a="not">${I.x} Not ${esc(name)}</button>` : ""}
      <button data-a="move">${I.move} ${person ? "It's someone else…" : "Choose a person…"}</button>
      ${person ? `<button data-a="cover">${I.star} Use as ${esc(name)}'s picture</button>` : ""}
      <button data-a="photo">${I.eye} Show the photo</button>
      <button data-a="ignore">${I.close} Not a guest — hide this face</button>
    </div>`, {
    onOpen(el, close) {
      $$("[data-a]", el).forEach((b) => b.onclick = async () => {
        const act = b.dataset.a;
        close();
        try {
          if (act === "not") { await api(`/api/faces/${face.id}/remove`, { method: "POST" }); toast(`Removed from ${name}`); }
          if (act === "cover") { await api(`/api/persons/${person.id}`, { method: "PATCH", json: { cover: face.id } }); toast("Picture updated"); }
          if (act === "ignore") { await api(`/api/faces/${face.id}/ignore`, { method: "POST" }); toast("Face hidden"); }
          if (act === "photo") return openLightbox([{ id: face.photo_id }], 0, { aid, after });
          if (act === "move") return pickPerson(aid, face, person, after);
          after && after();
        } catch (e) { toast(e.message, true); }
      });
    },
  });
}

async function pickPerson(aid, face, exclude, after) {
  const d = await api(`/api/albums/${aid}/people`);
  const list = d.people.filter((p) => !exclude || p.id !== exclude.id);
  sheet(`<div class="row" style="gap:14px"><img src="${faceSrc(face.id)}" alt="" style="width:56px;height:56px;border-radius:50%;object-fit:cover"><h3>Who is this?</h3></div>
    <form id="nw" class="row" style="margin-top:14px;flex-wrap:nowrap"><input class="input" name="n" placeholder="New person's name" maxlength="60"><button class="btn primary">Add</button></form>
    <input class="input" id="flt" placeholder="Search by name or guest number" aria-label="Search people" style="margin-top:10px;min-height:46px;font-size:15px">
    <div class="pick-list" id="pl">${list.map((p) => `<button data-p="${p.id}"><img src="${faceSrc(p.cover)}" alt="" loading="lazy"><span class="grow">${esc(p.name)}</span><span class="faint">${p.photos}</span></button>`).join("")}</div>`, {
    onOpen(el, close) {
      const assign = async (json) => {
        close();
        try { await api(`/api/faces/${face.id}/assign`, { json }); toast("Saved"); after && after(); }
        catch (e) { toast(e.message, true); }
      };
      $$("[data-p]", el).forEach((b) => b.onclick = () => assign({ person: +b.dataset.p }));
      $("#nw", el).onsubmit = (e) => { e.preventDefault(); assign({ name: new FormData(e.target).get("n") }); };
      $("#flt", el).oninput = (e) => { const hit = matcher(e.target.value, list), ids = new Set(list.filter(hit).map((p) => p.id)); $$("[data-p]", el).forEach((b) => (b.style.display = ids.has(+b.dataset.p) ? "" : "none")); };
    },
  });
}

// --------------------------------------------------------------- lightbox
function openLightbox(photos, index, { aid, focus, after } = {}) {
  const canEdit = !!(state.me && state.me.can_edit) && !state.shareToken;
  const lb = document.createElement("div");
  lb.className = "lightbox";
  lb.setAttribute("role", "dialog");
  lb.setAttribute("aria-modal", "true");
  lb.innerHTML = `<div class="lb-top"><button class="icon-btn" data-close aria-label="Close">${I.close}</button>
      <div class="grow faint" id="lbname" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap"></div>
      ${state.shareToken ? "" : `<button class="icon-btn" data-boxes aria-label="Show or hide face boxes">${I.user}</button>`}</div>
    <div class="lb-stage"><div class="lb-frame"><img alt=""></div>
      ${photos.length > 1 ? `<button class="icon-btn lb-nav prev" aria-label="Previous">${I.back}</button><button class="icon-btn lb-nav next" aria-label="Next">${I.next}</button>` : ""}</div>
    <div class="lb-bottom"><a class="btn small" data-dl download>${I.down} Download original</a>
      ${canEdit ? `<span class="faint" style="align-self:center">Tap a face to say who it is</span>` : ""}</div>`;
  document.body.appendChild(lb);
  document.body.style.overflow = "hidden";
  const img = $("img", lb), frame = $(".lb-frame", lb);
  let showBoxes = !state.shareToken;
  const close = () => { lb.remove(); document.body.style.overflow = ""; document.removeEventListener("keydown", key); after && after(); };
  const key = (e) => { if (e.key === "Escape") close(); if (e.key === "ArrowLeft") step(-1); if (e.key === "ArrowRight") step(1); };
  document.addEventListener("keydown", key);
  $("[data-close]", lb).onclick = close;
  if ($("[data-boxes]", lb)) $("[data-boxes]", lb).onclick = () => { showBoxes = !showBoxes; lb.classList.toggle("hide-boxes", !showBoxes); };
  const step = (d) => { index = (index + d + photos.length) % photos.length; show(); };
  if (photos.length > 1) { $(".prev", lb).onclick = () => step(-1); $(".next", lb).onclick = () => step(1); }
  let tx = null;
  $(".lb-stage", lb).addEventListener("touchstart", (e) => (tx = e.touches[0].clientX), { passive: true });
  $(".lb-stage", lb).addEventListener("touchend", (e) => { if (tx === null) return; const dx = e.changedTouches[0].clientX - tx; if (Math.abs(dx) > 50) step(dx < 0 ? 1 : -1); tx = null; });

  async function show() {
    const ph = photos[index];
    $$(".fbox", frame).forEach((b) => b.remove());
    img.classList.remove("in");
    img.onload = () => img.classList.add("in");
    img.src = viewSrc(ph.id);
    if (img.complete) img.classList.add("in");
    $("[data-dl]", lb).href = origSrc(ph.id);
    $("#lbname", lb).textContent = photos.length > 1 ? `${index + 1} / ${photos.length}` : (ph.filename || "");
    if (state.shareToken) return;
    let d;
    try { d = await api(`/api/photos/${ph.id}/faces`); } catch { return; }
    if (photos[index] !== ph) return;
    $("#lbname", lb).textContent = (photos.length > 1 ? `${index + 1} / ${photos.length} · ` : "") + d.photo.filename;
    d.faces.forEach((f) => {
      const b = document.createElement("button");
      b.className = "fbox" + (f.person_id ? "" : " unknown");
      Object.assign(b.style, { left: f.x1 * 100 + "%", top: f.y1 * 100 + "%", width: (f.x2 - f.x1) * 100 + "%", height: (f.y2 - f.y1) * 100 + "%" });
      if (focus && f.person_id === focus) b.style.borderColor = "#fff";
      b.setAttribute("aria-label", f.name || "Unknown face");
      b.innerHTML = `<span>${esc(f.name || "?")}</span>`;
      b.onclick = () => {
        if (canEdit) {
          const person = f.person_id ? { id: f.person_id, name: f.name } : null;
          faceSheet({ id: f.id, photo_id: ph.id }, aid, person, () => show());
        } else if (f.person_id) { close(); go(`/p/${f.person_id}`); }
      };
      frame.appendChild(b);
    });
  }
  show();
}

// ----------------------------------------------------------------- find me
function viewFind(aid) {
  app.innerHTML = `<div class="wrap narrow">
    <div class="topbar"><a class="icon-btn" href="#/a/${aid}" aria-label="Back">${I.back}</a>${brand(`#/a/${aid}`)}<span style="width:44px"></span></div>
    <div id="fm" class="stack" style="align-items:center;text-align:center"></div></div>`;
  const fm = $("#fm");
  const start = () => {
    fm.innerHTML = `<h1 class="reveal">Find your photos</h1>
      <p class="muted reveal d1" style="margin:0;max-width:300px">Take one selfie. We'll show you every photo you appear in.</p>
      <div class="oval radar reveal d2"><div><span>${I.user.replace('class="i"', 'width="88" height="88"')}</span></div></div>
      <p class="faint reveal d2" style="margin:0">Face the light · remove sunglasses · look straight</p>
      <div class="stack reveal d3" style="width:100%;margin-top:16px;gap:10px">
        <button class="btn primary big block" id="cam">${I.cam} Take a selfie</button>
        <button class="btn block" id="pick">Upload a photo instead</button>
        <p class="faint" style="margin:4px 0 0">Your selfie is only used for this search and is never saved.</p>
      </div>
      <input type="file" id="selfie" accept="image/*" capture="user" hidden><input type="file" id="gal" accept="image/*" hidden>`;
    $("#cam").onclick = () => $("#selfie").click();
    $("#pick").onclick = () => $("#gal").click();
    $("#selfie").onchange = (e) => search(e.target.files[0]);
    $("#gal").onchange = (e) => search(e.target.files[0]);
  };
  const search = async (file) => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    fm.innerHTML = `<h2>Looking for you…</h2><div class="oval scan"><img src="${url}" alt="Your selfie"></div><p class="faint">Comparing your face with every guest</p>`;
    const fd = new FormData();
    fd.append("file", file, file.name || "selfie.jpg");
    try {
      const r = await fetch(`/api/albums/${aid}/find`, { method: "POST", body: fd, credentials: "same-origin" });
      const d = await r.json();
      URL.revokeObjectURL(url);
      if (!r.ok) throw new Error(d.error || "Search failed");
      results(d);
    } catch (e) {
      fm.innerHTML = `<h2>Let's try again</h2><p class="muted">${esc(e.message)}</p><button class="btn primary big block" id="again">${I.cam} Try again</button>`;
      $("#again").onclick = start;
    }
  };
  const results = (d) => {
    if (!d.photos.length) {
      fm.innerHTML = `<h2>We couldn't find you</h2><p class="muted">Try a clearer selfie in good light — or you may not be in these photos yet.</p><button class="btn primary big block" id="again">${I.cam} Try again</button>`;
      $("#again").onclick = start;
      return;
    }
    fm.innerHTML = `<div class="eyebrow">${d.person ? "Welcome" : "Possible matches"}</div>
      <h1>${d.person ? esc(d.person.name) : "Is this you?"}</h1>
      <p class="muted" style="margin:0">You appear in ${plural(d.photos.length, "photo")}.</p>
      <div class="row" style="width:100%;margin-top:6px">
        ${d.person ? `<a class="btn primary grow" href="/api/persons/${d.person.id}/download" download>${I.down} Download all</a><a class="btn grow" href="#/p/${d.person.id}">Open my folder</a>` : ""}
        <button class="btn ghost grow" id="again">Search again</button></div>
      <div class="grid" style="width:100%;margin-top:10px">${d.photos.map((p, i) => `<button class="tile" data-reveal data-i="${i}"><img data-fade src="${thumbSrc(p.id)}" alt="" loading="lazy"></button>`).join("")}</div>`;
    imgLoaded(fm);
    reveal(fm);
    $("#again").onclick = start;
    $$("[data-i]", fm).forEach((b) => b.onclick = () => openLightbox(d.photos, +b.dataset.i, { aid, focus: d.person && d.person.id }));
  };
  start();
}

// -------------------------------------------------------------- share page
async function viewShare(token) {
  state.shareToken = token;
  const r = await fetch(`/api/share/${encodeURIComponent(token)}`, { credentials: "same-origin" });
  let d = {};
  try { d = await r.json(); } catch {}
  if (r.status === 401 && d.locked) return sharePinGate(token, d.album_name);
  if (!r.ok) {
    app.innerHTML = `<div class="wrap narrow"><div class="topbar">${brand("/")}</div><div class="empty"><div class="empty-ic">${I.link}</div><h2>Link unavailable</h2>
      <p>${esc(d.error || "This link doesn't work any more")}. The album may have ended, or the organiser made a new link. Ask them to send it again.</p></div></div>`;
    return;
  }
  const bytes = d.photos.reduce((s, p) => s + (p.size || 0), 0);
  const bg = d.photos.length ? viewSrc(d.photos[0].id) : "";
  app.innerHTML = `<div class="share-page">
    <div class="share-hero">${bg ? `<div class="sh-bg" style="background-image:url('${bg}')"></div>` : ""}
      <div class="wrap sh-in">
        <div class="topbar">${brand("/")}<span class="row" style="gap:8px;flex-wrap:nowrap"><span class="pill">${I.lock} Private</span>${themeBtn()}</span></div>
        <div class="sh-who">
          <div class="ring ring-in sh-ring"><img src="${faceSrc(d.cover)}" alt=""></div>
          <div class="eyebrow">${esc(d.album_name)}</div>
          <h1>${d.named ? esc(d.name) : "Your photos"}</h1>
          <p class="muted" style="margin:0">${plural(d.photos.length, "photo")}${bytes ? ` · ${fmtBytes(bytes)}` : ""} · full quality</p>
          <a class="btn primary big sh-dl" href="/api/persons/${d.id}/download?s=${encodeURIComponent(token)}" download data-magnetic>${I.down} Download all</a>
          <p class="faint eta-line" id="dleta">${I.clock} Checking your connection…</p>
        </div>
      </div>
    </div>
    <div class="wrap">
      <p class="faint" style="text-align:center;margin:0">Tap a photo to see it bigger or save just that one.</p>
      <section><div class="grid roomy">${d.photos.map((p, i) => `<button class="tile" data-reveal data-i="${i}" aria-label="Open photo ${i + 1}"><img data-fade src="${thumbSrc(p.id)}" alt="" loading="lazy"></button>`).join("")}</div></section>
      <details class="card plan review" id="rv">
        <summary>${I.star}<span><b>How was it?</b><small>Rate your photos (optional)</small></span>${I.next}</summary>
        <p class="faint" style="margin:0 0 12px">The organiser may show your words on the start page. Your photos are never shown.</p>
        <form id="rf" class="stack">
          <div class="star-pick" role="radiogroup" aria-label="Your rating">${[1, 2, 3, 4, 5].map((i) => `<label><input type="radio" name="r" value="${i}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/></svg><span class="sr">${i} star${i > 1 ? "s" : ""}</span></label>`).join("")}</div>
          <textarea class="input area" name="t" maxlength="300" placeholder="What did you like? (optional)" aria-label="Your comment"></textarea>
          <input class="input" name="n" maxlength="40" placeholder="Your first name (optional)" aria-label="Your first name">
          <div class="error" id="rerr"></div>
          <button class="btn primary">Send</button>
        </form>
      </details>
      <footer class="foot"><span>${esc(state.site && state.site.name || "FaceSort")}</span><a href="/privacy">Privacy</a></footer>
    </div>
  </div>`;
  imgLoaded();
  reveal();
  $$("[data-i]").forEach((b) => b.onclick = () => openLightbox(d.photos, +b.dataset.i, {}));
  const eta = $("#dleta");
  measureSpeed("down")
    .then((m) => { eta.innerHTML = `${I.clock} ${cap(fmtDur(netSeconds(bytes, m)))} to download on your connection (${Math.round(m)} Mbps)`; })
    .catch(() => { eta.innerHTML = `${I.clock} ${cap(fmtDur(netSeconds(bytes, 20)))} to download on home Wi-Fi`; });
  const rf = $("#rf"), labels = $$(".star-pick label", rf);
  const paintStars = (v) => labels.forEach((l, i) => l.classList.toggle("on", i < v));
  labels.forEach((l, i) => {
    l.onmouseenter = () => paintStars(i + 1);
    l.onmouseleave = () => paintStars(+(new FormData(rf).get("r") || 0));
  });
  $$('input[name="r"]', rf).forEach((x) => x.onchange = () => paintStars(+x.value));
  rf.onsubmit = async (e) => {
    e.preventDefault();
    const f = new FormData(rf);
    try {
      await api(`/api/share/${encodeURIComponent(token)}/review`, { json: { rating: +(f.get("r") || 0), text: f.get("t"), name: f.get("n") } });
      $("#rv").outerHTML = `<div class="card review empty" style="padding:24px 16px"><div class="empty-ic">${I.star}</div><h3>Thank you!</h3><p>Your review was sent to the organiser.</p></div>`;
    } catch (err) { $("#rerr").textContent = err.message; }
  };
}

function sharePinGate(token, albumName) {
  app.innerHTML = `<div class="wrap narrow">
    <div class="topbar">${brand("/")}${themeBtn()}</div>
    <div class="login-card pin-card reveal" style="margin-top:6vh">
      <div class="lock-wrap" id="lk">${I.lockAnim}</div>
      <div class="eyebrow">${esc(albumName || "Private photos")}</div>
      <h2 style="margin:8px 0 6px">Your <em>photos</em> are ready.</h2>
      <p class="muted" style="margin:0 0 18px">Type the password that came with your link.</p>
      <form id="pf" class="stack" autocomplete="off">
        <label class="field"><span>Password</span><input class="input code" id="pin" inputmode="numeric" maxlength="12" placeholder="••••••" required></label>
        <div class="error" id="perr"></div>
        <button class="btn primary big block" id="pgo">See my photos ${I.next}</button>
      </form>
      <p class="faint" style="margin:16px 0 0">Only someone with this password can open these photos. <a href="/privacy">Privacy</a></p>
    </div></div>`;
  const pin = $("#pin");
  setTimeout(() => pin.focus(), 200);
  $("#pf").onsubmit = async (e) => {
    e.preventDefault();
    $("#pgo").disabled = true; $("#perr").textContent = "";
    try {
      await api(`/api/share/${encodeURIComponent(token)}/unlock`, { json: { pin: pin.value } });
      $("#lk").classList.add("open");
      await sleep(REDUCED ? 0 : 650);
      viewShare(token);
    } catch (err) { $("#perr").textContent = err.message; shake($(".pin-card")); pin.select(); }
    finally { $("#pgo").disabled = false; }
  };
}

// ------------------------------------------------------------------- router
async function render() {
  clearTimers();
  $$(".scrim, .lightbox").forEach((x) => x.remove());
  document.body.style.overflow = "";
  window.scrollTo(0, 0);
  const share = location.pathname.match(/^\/s\/([\w-]+)/);
  if (share) { if (!state.site) await loadSite(); return viewShare(share[1]); }
  if (!state.me) {
    try { state.me = await api("/api/me"); } catch { state.me = { role: null }; }
  }
  try { state.publicUrl = (await (await fetch("/api/config")).json()).public_url || ""; } catch {}
  if (!state.site) await loadSite();
  if (!state.me.role) return viewLogin();
  const h = location.hash.replace(/^#/, "") || "/";
  let m;
  try {
    if ((m = h.match(/^\/a\/(\d+)\/find$/))) return viewFind(+m[1]);
    if ((m = h.match(/^\/a\/(\d+)/))) return await viewAlbum(+m[1]);
    if ((m = h.match(/^\/p\/(\d+)/))) return await viewPerson(+m[1]);
    return await viewAlbums();
  } catch (e) {
    if (e.status === 404 || e.status === 403) {
      app.innerHTML = `<div class="wrap narrow"><div class="topbar">${brand()}</div><div class="empty"><h2>Not available</h2><p>${esc(e.message)}</p><a class="btn" href="#/">Go back</a></div></div>`;
    } else toast(e.message, true);
  }
}
setTheme(THEME);
window.addEventListener("hashchange", render);
render();
})();
