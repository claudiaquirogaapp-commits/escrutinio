// Página del fiscal: asistente de 5 pasos para cargar el resultado de una mesa
import { CONFIG } from "./config.js";
import { api, escuelas, SECCIONES, MODO_DEMO, OTROS, compite } from "./api.js";
import { $, $$, fmt, esc, norm, limpiar, toast, local, comprimirFoto, siluetaCordoba, urnaSVG, confeti, kb } from "./ui.js";

const PASOS = ["Escuela y mesa", "Control", "Votos", "Foto", "Enviar"];
let paso = 1, cfg = null, EL = null, cargoIdx = 0, ESC = [], escuela = null, manual = false, foto = null, fotoSubida = null, hits = [], activo = -1;
const fecha = (f) => f ? new Date(f + "T12:00:00").toLocaleDateString("es-AR", { day: "numeric", month: "long", year: "numeric" }) : "";

// ---------- arranque
$("#chipDemo").hidden = !MODO_DEMO;
siluetaCordoba($("#sil"));
$("#urnaHero").innerHTML = urnaSVG();
$("#stepper").innerHTML = PASOS.map((p, i) => `<button type="button" data-ir="${i + 1}" disabled><i></i><span>${i + 1}. ${p}</span></button>`).join("");
$("#mSec").innerHTML += SECCIONES.map((s) => `<option>${esc(s)}</option>`).join("");

(async function iniciar() {
  try { cfg = await api.configPublica(); }
  catch (e) {
    $("#comenzar").textContent = "Reintentar"; $("#comenzar").disabled = false; $("#comenzar").onclick = () => location.reload();
    toast(e.message, "err"); return;
  }
  const abiertas = cfg.elecciones || [];
  if (!abiertas.length) { $("#cerrada").hidden = false; $("#comenzar").hidden = true; return; }
  const b = local.get("borrador");
  const previa = abiertas.find((e) => e.id === b?.eleccion_id) || abiertas.find((e) => e.id === local.get("fiscal_recuerdo", {}).eleccion_id);
  if (abiertas.length === 1) elegirEleccion(abiertas[0]);
  else {
    $("#elegirEl").hidden = false;
    $("#elegirEl").innerHTML = `<p class="el-titulo">¿Qué elección vas a cargar?</p><div class="el-opcs">${abiertas.map((e) => `<button type="button" class="el-opc" data-el="${e.id}"><i>✓</i><span><b>${esc(e.nombre)}</b><small>${esc([fecha(e.fecha), e.cargos.length > 1 ? e.cargos.map((c) => c.nombre).join(" · ") : ""].filter(Boolean).join(" · "))}</small></span></button>`).join("")}</div>`;
    $("#elegirEl").onclick = (ev) => { const x = ev.target.closest("[data-el]"); if (x) elegirEleccion(abiertas.find((e) => e.id === +x.dataset.el)); };
    if (previa) elegirEleccion(previa);
  }
  if (b && b.eleccion_id === EL?.id && (b.mesa || b.escuela)) {
    $("#borrador").hidden = false;
    $("#borrador").innerHTML = `<div class="msg i" style="margin:0 0 6px">Tenés una carga sin terminar${b.mesa ? " de la mesa " + esc(b.mesa) : ""}. Podés seguir donde quedaste.</div>`;
    $("#comenzar").textContent = "Continuar la carga";
  }
  escuelas().then((a) => { ESC = a.map((e) => ({ ...e, k: limpiar(`${e.nombre} ${e.direccion} ${e.localidad} ${e.seccion}`), kn: limpiar(e.nombre) })); $("#src").textContent = `${fmt(ESC.length)} establecimientos de la provincia de Córdoba con su dirección.`; buscar(); })
    .catch(() => { $("#src").textContent = "No se pudo cargar el listado. Usá “No encuentro mi escuela”."; });
})();

function elegirEleccion(e) {
  if (EL && EL.id !== e.id) { local.del("borrador"); $("#borrador").hidden = true; }
  EL = e; cargoIdx = 0;
  $$("#elegirEl .el-opc").forEach((x) => x.classList.toggle("on", +x.dataset.el === e.id));
  $("#eleccion").textContent = e.nombre;
  $("#pinBox").hidden = !e.requiere_pin;
  $("#comenzar").disabled = false;
  if ($("#comenzar").textContent !== "Continuar la carga") $("#comenzar").textContent = "Comenzar la carga";
  armarVotos();
}

$("#comenzar").addEventListener("click", () => {
  if (!EL) { toast("Elegí la elección que vas a cargar", "err"); return; }
  if (EL.requiere_pin && !$("#pin").value.trim()) { $("#pin").focus(); toast("Poné el PIN que te pasó tu coordinador", "err"); return; }
  restaurar();
  $("#inicio").hidden = true; $("#wiz").hidden = false; $("#navWiz").hidden = false;
  ir(1); scrollTo(0, 0);
});

// ---------- números: solo dígitos
function soloDigitos(input, { onLetra } = {}) {
  input.addEventListener("beforeinput", (e) => { if (e.data && /\D/.test(e.data)) { e.preventDefault(); onLetra?.(e.data); } });
  input.addEventListener("input", () => {
    const limpio = input.value.replace(/\D/g, "").replace(/^0+(?=\d)/, "").slice(0, +input.maxLength || 6);
    if (input.value !== limpio) { if (/\D/.test(input.value)) onLetra?.(input.value.replace(/\d/g, "")); input.value = limpio; }
  });
}
$$("input.num").forEach((i) => soloDigitos(i));
const n = (id) => { const v = document.getElementById(id)?.value ?? ""; return v === "" ? null : +v; };
const n0 = (id) => n(id) ?? 0;

// número de mesa: sin puntos, letras ni ceros adelante
const mesaIn = $("#mesa");
soloDigitos(mesaIn, { onLetra: (c) => mostrar("#mesaMsg", "w", /[.,]/.test(c) ? "Escribí el número sin puntos: 1500, no 1.500." : "Solo números: escribí 1500, no “mesa 1500”.", 3500) });
mesaIn.addEventListener("input", () => {
  mesaIn.value = mesaIn.value.replace(/^0+/, "");
  $("#mesaOk").textContent = mesaIn.value ? `✓ Se va a registrar como Mesa ${mesaIn.value}` : "";
  revisarMesa();
});
let tMesa;
function revisarMesa() {
  clearTimeout(tMesa);
  const m = +mesaIn.value; if (!m || !EL) return;
  tMesa = setTimeout(async () => {
    if (await api.mesaCargada(EL.id, m) && +mesaIn.value === m) mostrar("#mesaMsg", "w", `La mesa ${m} ya fue cargada en esta elección. Si seguís, tu carga queda como corrección y el administrador la ve.`);
  }, 500);
}
function mostrar(sel, tipo, texto, ms) {
  const el = $(sel); if (!el) return;
  el.innerHTML = texto ? `<div class="msg ${tipo}">${esc(texto)}</div>` : "";
  clearTimeout(el._t); if (ms) el._t = setTimeout(() => (el.innerHTML = ""), ms);
}

// ---------- buscador de escuelas
const q = $("#q"), opts = $("#opts");
const PIN = `<svg viewBox="0 0 24 24"><path d="M12 2a7 7 0 0 0-7 7c0 5.2 7 13 7 13s7-7.8 7-13a7 7 0 0 0-7-7zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5z"/></svg>`;
function resaltar(txt, palabras) {
  const base = norm(txt), marcas = [];
  palabras.filter((p) => p.length > 1).forEach((p) => { const i = base.indexOf(p); if (i >= 0) marcas.push([i, i + p.length]); });
  marcas.sort((x, y) => x[0] - y[0]);
  let out = "", pos = 0;
  for (const [i, f] of marcas) { if (i < pos) continue; out += esc(txt.slice(pos, i)) + "<mark>" + esc(txt.slice(i, f)) + "</mark>"; pos = f; }
  return out + esc(txt.slice(pos));
}
function buscar() {
  const t = limpiar(q.value); activo = -1;
  if (t.length < 2 || !ESC.length) { opts.innerHTML = ""; q.setAttribute("aria-expanded", "false"); return; }
  const pal = t.split(" ");
  hits = ESC.filter((e) => pal.every((p) => e.k.includes(p)));
  hits.sort((a, b) => (b.kn.startsWith(pal[0]) - a.kn.startsWith(pal[0])) || (b.kn.includes(t) - a.kn.includes(t)));
  const vis = hits.slice(0, 8);
  opts.innerHTML = vis.map((e, i) => `<li class="opt" role="option" id="o${i}" data-i="${i}"><span class="pin">${PIN}</span><b>${resaltar(e.nombre, pal)}</b><small>${esc(e.direccion || "Sin dirección")}</small><small>${esc(e.localidad)} · Sección ${esc(e.seccion)}</small></li>`).join("")
    + (hits.length > 8 ? `<li class="opt info">Hay ${fmt(hits.length - 8)} escuelas más. Sumá la calle o la localidad para encontrarla más rápido.</li>` : "")
    + (!hits.length ? `<li class="opt info">No encontramos “${esc(q.value)}”. Probá con otra palabra (por ejemplo la calle) o tocá “No encuentro mi escuela”.</li>` : "");
  q.setAttribute("aria-expanded", String(!!vis.length));
}
q.addEventListener("input", buscar);
q.addEventListener("keydown", (e) => {
  const o = $$("#opts [data-i]"); if (!o.length) return;
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault(); activo = (activo + (e.key === "ArrowDown" ? 1 : -1) + o.length) % o.length;
    o.forEach((x, i) => x.classList.toggle("on", i === activo)); o[activo].scrollIntoView({ block: "nearest" }); q.setAttribute("aria-activedescendant", o[activo].id);
  } else if (e.key === "Enter") { e.preventDefault(); elegir(hits[Math.max(0, activo)]); }
});
opts.addEventListener("click", (e) => { const li = e.target.closest("[data-i]"); if (li) elegir(hits[+li.dataset.i]); });
function elegir(e, silencioso) {
  if (!e) return;
  escuela = e; manual = false;
  $("#manual").hidden = true; $("#buscador").hidden = true; $("#btnManual").hidden = true; opts.innerHTML = "";
  $("#elegida").hidden = false;
  $("#elegida").innerHTML = `<div class="elegida"><span class="ok">✓</span><div><b>${esc(e.nombre)}</b><small>${esc(e.direccion || "")}</small><small>${esc(e.localidad)} · Sección ${esc(e.seccion)}</small></div><button type="button" class="btn ghost sm" id="cambiar">Cambiar</button></div>`;
  $("#cambiar").onclick = () => { escuela = null; $("#elegida").hidden = true; $("#buscador").hidden = false; $("#btnManual").hidden = false; q.focus(); buscar(); guardar(); };
  if (!silencioso) { guardar(); mesaIn.focus(); }
}
$("#btnManual").addEventListener("click", () => {
  manual = !manual;
  $("#manual").hidden = !manual; $("#buscador").hidden = manual;
  $("#btnManual").textContent = manual ? "Volver al buscador" : "No encuentro mi escuela";
  if (manual) $("#mNombre").focus();
  guardar();
});

// ---------- votos por categoría
const agrDe = (c) => EL.agrupaciones.filter((a) => compite(a, c.id));
function armarVotos() {
  const varias = EL.cargos.length > 1;
  $("#votosSub").textContent = varias ? `Esta elección tiene ${EL.cargos.length} categorías. Copiá los votos de cada una tal como figuran en el acta.` : "Copiá los votos de cada agrupación tal como figuran en el acta.";
  $("#cargoBox").innerHTML = EL.cargos.map((c) => `<section class="cargo" data-cargo="${c.id}" hidden>
      ${varias ? `<h3 class="cargo-tit">${esc(c.nombre)}</h3>` : ""}
      <div class="subt">Agrupaciones</div>
      ${agrDe(c).map((a) => `<div class="fila"><span><i class="sw" style="background:${esc(a.color)}"></i><span>${esc(a.numero ? a.numero + " · " : "")}${esc(a.nombre)}</span></span><input class="num voto" data-cargo="${c.id}" data-id="${a.id}" id="v${c.id}_${a.id}" inputmode="numeric" pattern="[0-9]*" maxlength="4" placeholder="0"></div>`).join("") || '<p class="hint">No hay agrupaciones en esta categoría.</p>'}
      <div class="subt">Otros votos</div>
      ${OTROS.map(([k, t]) => `<div class="fila"><span><span>${t}</span></span><input class="num" id="o${c.id}_${k}" inputmode="numeric" pattern="[0-9]*" maxlength="4" placeholder="0"></div>`).join("")}
      <div class="calc"><span>Total de votos${varias ? " · " + esc(c.nombre) : ""}</span><b id="tot${c.id}">0</b></div>
      <div id="totMsg${c.id}"></div>
    </section>`).join("");
  $$("#cargoBox input.num").forEach((i) => soloDigitos(i));
  pintarTabs();
}
function cargoCompleto(c) { return agrDe(c).every((a) => $(`#v${c.id}_${a.id}`).value !== "") && totalCargo(c.id) > 0; }
function pintarTabs() {
  if (EL.cargos.length < 2) { $("#cargoTabs").innerHTML = ""; return; }
  $("#cargoTabs").innerHTML = EL.cargos.map((c, i) => `<button type="button" role="tab" data-ci="${i}" class="${i === cargoIdx ? "on" : ""} ${cargoCompleto(c) ? "ok" : ""}">${cargoCompleto(c) ? "✓ " : ""}${esc(c.nombre)}</button>`).join("");
}
$("#cargoTabs").addEventListener("click", (e) => { const b = e.target.closest("[data-ci]"); if (b) verCargo(+b.dataset.ci); });
function verCargo(i) {
  cargoIdx = i;
  $$("#cargoBox .cargo").forEach((s, k) => (s.hidden = k !== i));
  pintarTabs(); calcular(); actualizarBotones();
}
const votosCargo = (cid) => Object.fromEntries($$(`input.voto[data-cargo="${cid}"]`).map((i) => [i.dataset.id, +i.value || 0]));
const totalCargo = (cid) => Object.values(votosCargo(cid)).reduce((a, b) => a + b, 0) + OTROS.reduce((s, [k]) => s + n0(`o${cid}_${k}`), 0);
const datosCargos = () => Object.fromEntries(EL.cargos.map((c) => [c.id, { votos: votosCargo(c.id), ...Object.fromEntries(OTROS.map(([k]) => [k, n0(`o${c.id}_${k}`)])) }]));

// ---------- cálculos en vivo
function calcular() {
  const el = n("electores"), vo = n("votantes"), so = n("sobres");
  const dif = (so ?? 0) - (vo ?? 0);
  $("#dif").textContent = (dif > 0 ? "+" : "") + dif;
  if (el != null && vo != null && vo > el) mostrar("#ctlMsg", "w", "Votaron más electores que los habilitados. Revisá el padrón.");
  else if (vo != null && so != null && Math.abs(dif) > 0) mostrar("#ctlMsg", "i", `Hay ${Math.abs(dif)} sobre${Math.abs(dif) > 1 ? "s" : ""} de ${dif > 0 ? "más" : "menos"} respecto de los votantes. Si así figura en el acta, está bien.`);
  else mostrar("#ctlMsg", "", "");
  if (!EL) return;
  EL.cargos.forEach((c) => {
    const tot = totalCargo(c.id);
    $(`#tot${c.id}`).textContent = fmt(tot);
    if (!tot || so == null) mostrar(`#totMsg${c.id}`, "", "");
    else if (tot === so) mostrar(`#totMsg${c.id}`, "k", "El total coincide con los sobres de la urna.");
    else mostrar(`#totMsg${c.id}`, "w", `El total (${fmt(tot)}) no coincide con los sobres (${fmt(so)}). Si así figura en el acta, seguí y aclaralo en observaciones.`);
  });
}
$("#form").addEventListener("input", (e) => { if (e.target.id !== "q") { calcular(); guardar(); e.target.removeAttribute("aria-invalid"); if (e.target.classList.contains("num") && paso === 3) pintarTabs(); } });

// ---------- foto: compresión antes de subir
$("#foto").addEventListener("change", async (e) => {
  const f = e.target.files[0]; if (!f) return;
  $("#fotoProc").hidden = false; $("#drop").hidden = true; $("#fotoPrev").hidden = true;
  try {
    foto = await comprimirFoto(f, { lado: CONFIG.FOTO_LADO_MAXIMO, objetivoKB: CONFIG.FOTO_PESO_OBJETIVO });
    foto.url = URL.createObjectURL(foto.blob); fotoSubida = null;
    pintarFoto();
  } catch (err) { toast(err.message, "err"); $("#drop").hidden = false; }
  finally { $("#fotoProc").hidden = true; e.target.value = ""; }
});
function pintarFoto() {
  const ahorro = foto.original > foto.final ? Math.round((1 - foto.final / foto.original) * 100) : 0;
  $("#fotoPrev").hidden = false;
  $("#fotoPrev").innerHTML = `<div class="foto-prev"><img src="${foto.url}" alt="Foto del acta"></div>
    <div class="foto-info"><span class="ahorro">✓ ${kb(foto.original)} → ${kb(foto.final)}${ahorro ? ` · ${ahorro}% menos` : ""}</span>
    <button type="button" class="btn ghost sm" id="otraFoto">Sacar otra</button></div>
    <p class="hint">Revisá que se lean los números${EL.cargos.length > 1 ? " de todas las categorías" : ""}. Si sale borrosa o con reflejo, sacá otra.</p>`;
  $("#otraFoto").onclick = () => $("#foto").click();
}

// ---------- pasos
function ir(p) {
  paso = p;
  $$(".paso").forEach((el) => (el.hidden = +el.dataset.paso !== p));
  $$("#stepper button").forEach((b, i) => { b.className = i + 1 === p ? "on" : i + 1 < p ? "ok" : ""; b.disabled = i + 1 > p; });
  if (p === 3) verCargo(Math.min(cargoIdx, EL.cargos.length - 1));
  if (p === 5) resumen();
  actualizarBotones();
  scrollTo({ top: 0, behavior: "smooth" });
}
function actualizarBotones() {
  const ultimoCargo = cargoIdx >= EL.cargos.length - 1;
  $("#atras").textContent = paso === 1 ? "Salir" : "Atrás";
  $("#sig").textContent = paso === 5 ? "Enviar resultado" : paso === 3 && !ultimoCargo ? `Siguiente: ${EL.cargos[cargoIdx + 1].nombre}` : "Siguiente";
  $("#sig").className = paso === 5 ? "btn rojo" : "btn";
}
$("#stepper").addEventListener("click", (e) => { const b = e.target.closest("[data-ir]"); if (b && !b.disabled) ir(+b.dataset.ir); });
$("#atras").addEventListener("click", () => {
  if (paso === 3 && cargoIdx > 0) { verCargo(cargoIdx - 1); scrollTo({ top: 0, behavior: "smooth" }); return; }
  if (paso === 4) cargoIdx = EL.cargos.length - 1;
  if (paso > 1) ir(paso - 1); else { $("#wiz").hidden = true; $("#navWiz").hidden = true; $("#inicio").hidden = false; }
});
$("#sig").addEventListener("click", () => {
  if (paso === 3) {
    if (!validarCargo(EL.cargos[cargoIdx])) return;
    if (cargoIdx < EL.cargos.length - 1) { verCargo(cargoIdx + 1); scrollTo({ top: 0, behavior: "smooth" }); return; }
    const falta = EL.cargos.findIndex((c) => !cargoCompleto(c));
    if (falta >= 0) { verCargo(falta); toast(`Faltan los votos de ${EL.cargos[falta].nombre}`, "err"); return; }
    ir(4); return;
  }
  if (paso < 5) { if (validar(paso)) ir(paso + 1); } else enviar();
});

function marcar(id, msg) { const el = document.getElementById(id); el?.setAttribute("aria-invalid", "true"); el?.focus(); toast(msg, "err"); return false; }
function validarCargo(c) {
  const vac = agrDe(c).find((a) => $(`#v${c.id}_${a.id}`).value === "");
  if (vac) return marcar(`v${c.id}_${vac.id}`, "Completá los votos de todas las agrupaciones (poné 0 si no tuvo votos)");
  if (!totalCargo(c.id)) return marcar(`v${c.id}_${agrDe(c)[0]?.id}`, "Cargá los votos del acta");
  return true;
}
function validar(p) {
  if (p === 1) {
    if (!manual && !escuela) return marcar("q", "Buscá y elegí tu escuela de la lista");
    if (manual && $("#mNombre").value.trim().length < 3) return marcar("mNombre", "Escribí el nombre del establecimiento");
    if (manual && !$("#mSec").value) return marcar("mSec", "Elegí la sección (departamento)");
    if (!+mesaIn.value) return marcar("mesa", "Poné el número de mesa");
    if ($("#fiscal").value.trim().length < 3) return marcar("fiscal", "Poné tu nombre y apellido");
  }
  if (p === 2) for (const k of ["electores", "votantes", "sobres"]) if (n(k) == null) return marcar(k, "Completá los tres datos de control");
  if (p === 4 && !foto) { toast("Sacá la foto del acta firmada", "err"); return false; }
  return true;
}

// ---------- revisión
function resumen() {
  const e = escuela || { nombre: $("#mNombre").value, direccion: $("#mDir").value, localidad: $("#mLoc").value, seccion: $("#mSec").value };
  const so = n0("sobres"), alertas = [];
  if (n0("votantes") > n0("electores")) alertas.push("Votaron más electores que los habilitados.");
  EL.cargos.forEach((c) => { const t = totalCargo(c.id); if (t !== so) alertas.push(`${EL.cargos.length > 1 ? c.nombre + ": e" : "E"}l total de votos (${fmt(t)}) no coincide con los sobres (${fmt(so)}).`); });
  $("#resumen").innerHTML = `
    <div class="res-b"><h3>Mesa <button type="button" class="lnk" data-ir="1">Editar</button></h3>
      <div style="font-size:26px;font-family:var(--serif);font-weight:700;color:var(--ink)">Mesa ${esc(mesaIn.value)}</div>
      <div><b>${esc(e.nombre)}</b>${manual ? ' <span class="tag warn">cargada a mano</span>' : ""}</div><div class="hint">${esc([e.direccion, e.localidad, "Sección " + e.seccion].filter(Boolean).join(" · "))}</div>
      <div class="hint">${esc(EL.nombre)} · Fiscal: ${esc($("#fiscal").value)}</div></div>
    <div class="res-b"><h3>Control <button type="button" class="lnk" data-ir="2">Editar</button></h3>
      <div class="kv"><span>Electores habilitados</span><b>${fmt(n0("electores"))}</b><span>Votaron según padrón</span><b>${fmt(n0("votantes"))}</b><span>Sobres en la urna</span><b>${fmt(so)}</b></div></div>
    ${EL.cargos.map((c, i) => `<div class="res-b"><h3>${EL.cargos.length > 1 ? "Votos · " + esc(c.nombre) : "Votos"} <button type="button" class="lnk" data-ir="3" data-ci="${i}">Editar</button></h3>
      <div class="kv">${agrDe(c).map((a) => `<span><i class="sw" style="background:${esc(a.color)};display:inline-block;vertical-align:-2px;margin-right:6px"></i>${esc(a.numero ? a.numero + " · " : "")}${esc(a.nombre)}</span><b>${fmt(+$(`#v${c.id}_${a.id}`).value || 0)}</b>`).join("")}
      ${OTROS.map(([k, t]) => `<span>${t.replace("Votos ", "").replace(/^./, (c) => c.toUpperCase())}</span><b>${fmt(n0(`o${c.id}_${k}`))}</b>`).join("")}
      <span style="font-weight:800;color:var(--ink)">Total</span><b style="font-size:18px">${fmt(totalCargo(c.id))}</b></div></div>`).join("")}
    <div class="res-b"><h3>Foto del acta <button type="button" class="lnk" data-ir="4">Cambiar</button></h3>
      ${foto ? `<img class="res-foto" src="${foto.url}" alt="">` : ""}<div class="hint">${foto ? `Lista para enviar (${kb(foto.final)}).` : "Falta la foto."}</div>
      ${$("#obs").value.trim() ? `<p style="margin:8px 0 0">“${esc($("#obs").value.trim())}”</p>` : ""}<div style="clear:both"></div></div>
    ${alertas.map((a) => `<div class="msg w">${esc(a)} Si así figura en el acta, podés enviar igual.</div>`).join("")}`;
}
$("#resumen").addEventListener("click", (e) => { const b = e.target.closest("[data-ir]"); if (!b) return; if (b.dataset.ci) cargoIdx = +b.dataset.ci; ir(+b.dataset.ir); });

// ---------- envío
function etapa(i, estado) { const el = $("#e" + i); el.className = "etapa " + estado; el.querySelector("i").textContent = estado === "ok" ? "✓" : ""; }
async function enviar() {
  if (!navigator.onLine) { mostrar("#envMsg", "e", "No hay conexión. Tus datos quedan guardados en el celular: volvé a tocar “Enviar” cuando tengas señal."); return; }
  $("#sig").disabled = true; $("#envio").hidden = false; [1, 2, 3].forEach((i) => etapa(i, ""));
  try {
    etapa(1, "on");
    if (!fotoSubida) fotoSubida = await api.subirFoto(foto.blob, EL.id, +mesaIn.value, foto.ext);
    etapa(1, "ok"); etapa(2, "on");
    const r = await api.enviar({
      eleccion_id: EL.id, mesa: +mesaIn.value, escuela_cue: manual ? null : escuela.cue,
      escuela_manual: manual ? { nombre: $("#mNombre").value.trim(), direccion: $("#mDir").value.trim(), localidad: $("#mLoc").value.trim(), seccion: $("#mSec").value } : null,
      fiscal_nombre: $("#fiscal").value.trim(), fiscal_telefono: $("#tel").value.trim(),
      electores: n0("electores"), votantes: n0("votantes"), sobres: n0("sobres"), cargos: datosCargos(),
      foto_path: fotoSubida, observaciones: $("#obs").value.trim(), pin: $("#pin").value.trim(),
    });
    etapa(2, "ok"); etapa(3, "on");
    await new Promise((ok) => setTimeout(ok, 350));
    etapa(3, "ok");
    exito(r);
  } catch (err) {
    $("#envio").hidden = true;
    mostrar("#envMsg", "e", err.message);
    toast(err.message, "err");
  } finally { $("#sig").disabled = false; }
}
function exito(r) {
  const mesa = mesaIn.value, e = escuela || { nombre: $("#mNombre").value };
  local.set("fiscal_recuerdo", { fiscal: $("#fiscal").value, tel: $("#tel").value, escuela, eleccion_id: EL.id });
  local.del("borrador");
  $("#envio").hidden = true; $("#wiz").hidden = true; $("#navWiz").hidden = true;
  const ex = $("#exito"); ex.hidden = false;
  const varias = (cfg.elecciones || []).length > 1;
  ex.innerHTML = `${urnaSVG({ clase: "urna una" })}
    <h1>¡Resultado enviado!</h1>
    <p style="color:var(--mut);margin:0">${esc(EL.nombre)}<br>Mesa ${esc(mesa)} · ${esc(e.nombre)}${r.correccion ? "<br><b>Quedó registrada como corrección de la carga anterior.</b>" : ""}</p>
    <div class="comp">${esc(r.comprobante)}</div>
    <p class="hint">Código de comprobante. Sacale una captura de pantalla.</p>
    <div class="acciones">
      ${escuela ? `<button class="btn" id="otraMesa" type="button">Cargar otra mesa en esta escuela</button>` : ""}
      <button class="btn ghost" id="nueva" type="button">Cargar en otra escuela</button>
      ${varias ? `<button class="btn ghost" id="otraEl" type="button">Cargar otra elección</button>` : ""}
    </div>`;
  scrollTo(0, 0); confeti();
  if (navigator.vibrate) navigator.vibrate([60, 40, 60]);
  const reiniciar = (mantenerEscuela) => {
    $("#form").reset(); foto = null; fotoSubida = null; manual = false; cargoIdx = 0;
    $("#fotoPrev").hidden = true; $("#drop").hidden = false; $("#mesaOk").textContent = ""; $("#mesaMsg").innerHTML = ""; $("#envMsg").innerHTML = "";
    $("#manual").hidden = true; $("#btnManual").textContent = "No encuentro mi escuela";
    const rec = local.get("fiscal_recuerdo", {}); $("#fiscal").value = rec.fiscal || ""; $("#tel").value = rec.tel || "";
    if (mantenerEscuela && escuela) elegir(escuela, true); else { escuela = null; $("#elegida").hidden = true; $("#buscador").hidden = false; $("#btnManual").hidden = false; q.value = ""; buscar(); }
    calcular(); ex.hidden = true; $("#wiz").hidden = false; $("#navWiz").hidden = false; ir(1);
    setTimeout(() => (mantenerEscuela ? mesaIn : q).focus(), 100);
  };
  $("#otraMesa")?.addEventListener("click", () => reiniciar(true));
  $("#nueva").addEventListener("click", () => reiniciar(false));
  $("#otraEl")?.addEventListener("click", () => { reiniciar(true); $("#wiz").hidden = true; $("#navWiz").hidden = true; $("#inicio").hidden = false; $("#borrador").hidden = true; $("#comenzar").textContent = "Comenzar la carga"; scrollTo(0, 0); });
}

// ---------- borrador: si se cierra el navegador, no se pierde lo cargado
function guardar() {
  if (!EL) return;
  const d = { eleccion_id: EL.id, escuela: manual ? null : escuela, manual, mesa: mesaIn.value };
  $$("#form input:not([type=file]), #form textarea, #form select").forEach((i) => { if (i.id && i.id !== "q") d[i.id] = i.value; });
  local.set("borrador", d);
}
function restaurar() {
  const d = local.get("borrador"), rec = local.get("fiscal_recuerdo", {});
  if (!d || d.eleccion_id !== EL.id) {
    if (!$("#fiscal").value) { $("#fiscal").value = rec.fiscal || ""; $("#tel").value = rec.tel || ""; }
    if (rec.escuela && !escuela) elegir(rec.escuela, true);
    return;
  }
  Object.entries(d).forEach(([k, v]) => { const el = document.getElementById(k); if (el && typeof v === "string" && el.tagName !== "BUTTON") el.value = v; });
  if (d.escuela) elegir(d.escuela, true);
  if (d.manual) { manual = true; $("#manual").hidden = false; $("#buscador").hidden = true; $("#btnManual").textContent = "Volver al buscador"; }
  if (mesaIn.value) $("#mesaOk").textContent = `✓ Se va a registrar como Mesa ${mesaIn.value}`;
  calcular();
}
addEventListener("online", () => toast("Volvió la conexión", "ok"));
addEventListener("offline", () => toast("Sin conexión: tus datos quedan guardados", "err"));
