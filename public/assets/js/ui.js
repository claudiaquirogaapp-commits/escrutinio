// Utilidades compartidas: formato, avisos, compresión de fotos, mapa de Córdoba, urna y efectos
export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];
export const fmt = (n) => (+n || 0).toLocaleString("es-AR");
export const pct = (a, b, d = 1) => (b ? ((a / b) * 100).toFixed(d).replace(".", ",") + "%" : "—");
export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export const norm = (s) => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
// Para buscar escuelas: ignora acentos, puntos y "N°"
export const limpiar = (s) => norm(s).replace(/\bn\s*[°º]\s*/g, " ").replace(/[.°º,]/g, "").replace(/\s+/g, " ").trim();
export const hora = (t) => new Date(t).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit" });
export const kb = (b) => (b >= 1048576 ? (b / 1048576).toFixed(1).replace(".", ",") + " MB" : Math.round(b / 1024) + " KB");

// ---------- avisos
export function toast(texto, tipo = "") {
  let t = $("#toast");
  if (!t) { t = document.createElement("div"); t.id = "toast"; t.setAttribute("role", "status"); document.body.append(t); }
  t.className = "toast on " + tipo;
  t.textContent = texto;
  clearTimeout(t._t);
  t._t = setTimeout(() => (t.className = "toast"), 3200);
}

// ---------- guardar en el navegador sin romper si no se puede
export const local = {
  get(k, d = null) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* sin espacio o modo privado */ } },
  del(k) { try { localStorage.removeItem(k); } catch { /* nada */ } },
};

// ---------- número que sube animado
export function animarNumero(el, hasta, dur = 700) {
  const desde = +el.dataset.v || 0;
  el.dataset.v = hasta;
  if (matchMedia("(prefers-reduced-motion: reduce)").matches || desde === hasta) { el.textContent = fmt(hasta); return; }
  const t0 = performance.now();
  const paso = (t) => {
    const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3);
    el.textContent = fmt(Math.round(desde + (hasta - desde) * e));
    if (k < 1) requestAnimationFrame(paso);
  };
  requestAnimationFrame(paso);
}

// ---------- COMPRESIÓN DE FOTOS
// Achica la foto (lado mayor ~1600 px), corrige la orientación del celular,
// mejora un poco el contraste para que se lean los números y la guarda en
// WebP (o JPEG si el navegador no soporta WebP) buscando ~300 KB.
export async function comprimirFoto(file, { lado = 1600, objetivoKB = 300 } = {}) {
  const img = await cargarImagen(file);
  const w0 = img.width, h0 = img.height;
  const webp = soportaWebp();
  const tipo = webp ? "image/webp" : "image/jpeg";
  let escala = Math.min(1, lado / Math.max(w0, h0));
  let blob, w, h;
  for (let intento = 0; intento < 3; intento++) {
    w = Math.round(w0 * escala); h = Math.round(h0 * escala);
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    const ctx = c.getContext("2d", { alpha: false });
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, w, h);
    ctx.imageSmoothingQuality = "high";
    if ("filter" in ctx) ctx.filter = "contrast(1.08) saturate(0.92)";
    ctx.drawImage(img, 0, 0, w, h);
    let q = 0.82;
    blob = await aBlob(c, tipo, q);
    while (blob.size > objetivoKB * 1024 && q > 0.5) { q -= 0.08; blob = await aBlob(c, tipo, q); }
    if (blob.size <= objetivoKB * 1024 * 1.25) break;
    escala *= 0.82; // si todavía pesa mucho, achica un poco más
  }
  if (img.close) img.close();
  return { blob, tipo, ext: webp ? "webp" : "jpg", ancho: w, alto: h, original: file.size, final: blob.size };
}
async function cargarImagen(file) {
  if ("createImageBitmap" in window) {
    try { return await createImageBitmap(file, { imageOrientation: "from-image" }); } catch { /* sigue abajo */ }
  }
  return await new Promise((ok, mal) => {
    const i = new Image();
    i.onload = () => ok(i);
    i.onerror = () => mal(new Error("No se pudo leer la foto. Probá sacarla de nuevo."));
    i.src = URL.createObjectURL(file);
  });
}
let _webp;
function soportaWebp() {
  if (_webp === undefined) { const c = document.createElement("canvas"); c.width = c.height = 1; _webp = c.toDataURL("image/webp").startsWith("data:image/webp"); }
  return _webp;
}
const aBlob = (c, tipo, q) => new Promise((ok) => c.toBlob((b) => ok(b), tipo, q));

// ---------- MAPA DE CÓRDOBA (26 departamentos)
let _geo;
export async function geoCordoba() {
  if (!_geo) _geo = fetch("data/cordoba.json").then((r) => r.json());
  return _geo;
}
// silueta decorativa
export async function siluetaCordoba(el, { clase = "silueta" } = {}) {
  const g = await geoCordoba(), k = Math.random().toString(36).slice(2, 7);
  el.innerHTML = `<svg class="${clase}" viewBox="-12 -12 ${g.w + 24} ${g.h + 24}" aria-hidden="true">
    <defs><linearGradient id="sg${k}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#9fd0f5"/><stop offset="1" stop-color="#3f86c6"/></linearGradient>
    <filter id="sglow${k}" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="9"/></filter></defs>
    <path d="${g.outline}" fill="#74acdf" opacity=".45" filter="url(#sglow${k})"/>
    <path d="${g.outline}" fill="url(#sg${k})" fill-opacity=".16" stroke="#9fd0f5" stroke-width="2" stroke-linejoin="round"/>
    ${Object.values(g.deps).map((d) => `<path d="${d}" fill="none" stroke="#9fd0f5" stroke-opacity=".28" stroke-width=".8"/>`).join("")}
    <circle class="pulso" cx="${g.c["Capital"][0]}" cy="${g.c["Capital"][1]}" r="5" fill="#f2b632"/>
  </svg>`;
}
// mapa de datos: valores = {departamento: número}; propias = secciones que puede ver
export async function mapaCordoba(el, valores, { propias = null, onClick = null, etiqueta = (n, v) => `${n}: ${fmt(v)} mesas` } = {}) {
  const g = await geoCordoba();
  const max = Math.max(1, ...Object.values(valores));
  const color = (v) => {
    if (!v) return "var(--mapa-vacio)";
    const k = 0.18 + 0.82 * Math.sqrt(v / max);
    return `color-mix(in srgb, #1f5f99 ${Math.round(k * 100)}%, #d6e9f8)`;
  };
  el.innerHTML = `<svg viewBox="-6 -6 ${g.w + 12} ${g.h + 12}" role="img" aria-label="Mapa de Córdoba por departamento">
    ${Object.entries(g.deps).map(([n, d]) => {
      const fuera = propias && !propias.includes(n);
      return `<path class="dep${fuera ? " fuera" : ""}" data-dep="${esc(n)}" d="${d}" fill="${fuera ? "var(--mapa-fuera)" : color(valores[n] || 0)}"><title>${esc(etiqueta(n, valores[n] || 0))}</title></path>`;
    }).join("")}
  </svg>`;
  if (onClick) el.querySelectorAll(".dep:not(.fuera)").forEach((p) => p.addEventListener("click", () => onClick(p.dataset.dep)));
}

// ---------- URNA animada
let _u = 0;
export function urnaSVG({ clase = "urna", sobres = true } = {}) {
  const k = "u" + ++_u;
  return `<svg class="${clase}" viewBox="0 0 240 230" aria-hidden="true">
    <defs>
      <linearGradient id="${k}uFrente" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#dcebf7"/></linearGradient>
      <linearGradient id="${k}uLado" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#b9d5ec"/><stop offset="1" stop-color="#8fb8dc"/></linearGradient>
      <linearGradient id="${k}uTapa" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f3f8fd"/><stop offset="1" stop-color="#c9def0"/></linearGradient>
      <linearGradient id="${k}uSobre" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f7e7c4"/><stop offset="1" stop-color="#e8cf98"/></linearGradient>
      <clipPath id="${k}uCorte"><rect x="0" y="0" width="240" height="99"/></clipPath>
    </defs>
    <ellipse cx="120" cy="214" rx="96" ry="11" fill="#0b2740" opacity=".18"/>
    ${sobres ? `<g clip-path="url(#${k}uCorte)"><g class="sobre s1"><rect x="96" y="20" width="50" height="34" rx="3" fill="url(#${k}uSobre)" stroke="#c9a65e"/><path d="M96 22 L121 40 L146 22" fill="none" stroke="#c9a65e" stroke-width="1.5"/></g>
    <g class="sobre s2"><rect x="96" y="20" width="50" height="34" rx="3" fill="url(#${k}uSobre)" stroke="#c9a65e"/><path d="M96 22 L121 40 L146 22" fill="none" stroke="#c9a65e" stroke-width="1.5"/></g></g>` : ""}
    <path d="M40 100 L200 100 L214 86 L54 86 Z" fill="url(#${k}uTapa)" stroke="#7fa9cf" stroke-width="1.5"/>
    <rect x="92" y="90" width="58" height="6" rx="3" fill="#0b2740"/>
    <path d="M200 100 L214 86 L214 196 L200 210 Z" fill="url(#${k}uLado)" stroke="#7fa9cf" stroke-width="1.5"/>
    <rect x="40" y="100" width="160" height="110" rx="4" fill="url(#${k}uFrente)" stroke="#7fa9cf" stroke-width="1.5"/>
    <rect x="40" y="118" width="160" height="10" fill="#c8102e" opacity=".9"/>
    <rect x="40" y="128" width="160" height="10" fill="#ffffff"/>
    <rect x="40" y="138" width="160" height="10" fill="#74acdf"/>
    <text x="120" y="182" text-anchor="middle" font-family="'Source Serif 4',Georgia,serif" font-weight="700" font-size="24" fill="#0b2740" letter-spacing="3">URNA</text>
    <text x="120" y="199" text-anchor="middle" font-family="'Source Sans 3',sans-serif" font-size="10" fill="#3f6788" letter-spacing="2">MESA ELECTORAL</text>
  </svg>`;
}

// ---------- confeti con los colores de Córdoba
export function confeti(n = 90) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const c = document.createElement("canvas");
  c.className = "confeti";
  document.body.append(c);
  const ctx = c.getContext("2d");
  const dpr = Math.min(2, devicePixelRatio || 1);
  const W = (c.width = innerWidth * dpr), H = (c.height = innerHeight * dpr);
  const cols = ["#c8102e", "#74acdf", "#f2b632", "#ffffff", "#3f86c6"];
  const ps = Array.from({ length: n }, () => ({
    x: W / 2 + (Math.random() - 0.5) * W * 0.3, y: H * 0.35, vx: (Math.random() - 0.5) * 14 * dpr, vy: (-Math.random() * 14 - 6) * dpr,
    r: (4 + Math.random() * 5) * dpr, a: Math.random() * 6, va: (Math.random() - 0.5) * 0.3, c: cols[(Math.random() * cols.length) | 0],
  }));
  const t0 = performance.now();
  const paso = (t) => {
    ctx.clearRect(0, 0, W, H);
    ps.forEach((p) => {
      p.vy += 0.38 * dpr; p.vx *= 0.99; p.x += p.vx; p.y += p.vy; p.a += p.va;
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.a); ctx.fillStyle = p.c; ctx.fillRect(-p.r, -p.r / 2, p.r * 2, p.r); ctx.restore();
    });
    if (t - t0 < 2600) requestAnimationFrame(paso); else c.remove();
  };
  requestAnimationFrame(paso);
}

// ---------- descarga de archivos (CSV)
export function descargar(nombre, texto, tipo = "text/csv;charset=utf-8") {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["\ufeff" + texto], { type: tipo }));
  a.download = nombre;
  document.body.append(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
