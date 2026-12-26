// Tablero de control de los administradores
import { api, MODO_DEMO, SECCIONES, OTROS, compite } from "./api.js";
import { $, $$, fmt, pct, esc, norm, hora, toast, local, animarNumero, siluetaCordoba, mapaCordoba, descargar } from "./ui.js";

let perfil = null, filas = [], ELS = [], EL = null, CARGO = null, desuscribir = null, limite = 60, tRecarga = null, ultima = null, elConfig = null, intervalo = null;
const OT = OTROS.map(([k, t]) => [k, t.replace("Votos ", "").replace(/^./, (c) => c.toUpperCase())]);
const fechaTxt = (f) => f ? new Date(f + "T12:00:00").toLocaleDateString("es-AR", { day: "numeric", month: "short", year: "numeric" }) : "";

$("#chipDemo").hidden = !MODO_DEMO;
siluetaCordoba($("#silLogin"));
$("#pie").textContent = MODO_DEMO ? "Modo demo: los datos son de ejemplo y quedan guardados solo en este navegador." : "";

// ---------- sesión
(async () => { perfil = await api.perfil().catch(() => null); perfil ? entrar() : mostrarLogin(); })();
function mostrarLogin() {
  $("#login").hidden = false; $("#dash").hidden = true; $("#salir").hidden = true;
  if (MODO_DEMO) {
    $("#demoUsuarios").hidden = false;
    $("#demoUsuarios").innerHTML = `<table class="demo-u"><thead><tr><th>Usuario de prueba</th><th>Ve</th></tr></thead><tbody>
      ${[["general", "Toda la provincia y gestión de administradores y elecciones"], ["capital", "Capital"], ["sierras", "Colón, Punilla, Santa María"], ["sur", "Río Cuarto, Juárez Celman, General Roca"]]
        .map(([u, v]) => `<tr><td><button type="button" data-u="${u}">${u}</button></td><td>${v}</td></tr>`).join("")}</tbody></table>
      <p class="hint">Contraseña de todos: <b>demo2026</b></p>`;
    $("#demoUsuarios").onclick = (e) => { const b = e.target.closest("[data-u]"); if (b) { $("#usuario").value = b.dataset.u; $("#clave").value = "demo2026"; } };
  }
  setTimeout(() => $("#usuario").focus(), 50);
}
$("#loginForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const b = $("#btnLogin"); b.disabled = true; b.textContent = "Ingresando…"; $("#loginMsg").innerHTML = "";
  try { perfil = await api.login($("#usuario").value, $("#clave").value); $("#clave").value = ""; entrar(); }
  catch (err) { $("#loginMsg").innerHTML = `<div class="msg e">${esc(err.message)}</div>`; }
  finally { b.disabled = false; b.textContent = "Ingresar"; }
});
$("#salir").addEventListener("click", async () => { desuscribir?.(); clearInterval(intervalo); await api.salir(); perfil = null; filas = []; mostrarLogin(); });

async function entrar() {
  $("#login").hidden = true; $("#dash").hidden = false; $("#salir").hidden = false;
  const general = perfil.es_general;
  $("#quien").innerHTML = `<span>${esc(perfil.nombre)} · <b>${esc(perfil.usuario)}</b></span>` + (general ? `<span class="tag all">Toda la provincia</span>` : perfil.secciones.map((s) => `<span class="tag">${esc(s)}</span>`).join(""));
  $$('[data-tab="admins"],[data-tab="config"]').forEach((b) => (b.hidden = !general));
  $("#fsec").innerHTML = `<option value="">${general ? "Todas las secciones" : "Todas mis secciones"}</option>` + perfil.secciones.map((s) => `<option>${esc(s)}</option>`).join("");
  $("#kpis").innerHTML = `<div class="cargando" style="grid-column:1/-1"><span class="spin"></span>Cargando resultados…</div>`;
  await cargarElecciones();
  desuscribir?.();
  desuscribir = api.suscribir((p) => {
    if (p?.new?.mesa && p.eventType === "INSERT" && p.new.eleccion_id === EL?.id) toast(`Nueva carga: Mesa ${p.new.mesa}`, "ok");
    clearTimeout(tRecarga); tRecarga = setTimeout(recargar, 1200);
  });
  clearInterval(intervalo); intervalo = setInterval(recargar, 60000);
}

// ---------- elección y categoría elegidas
async function cargarElecciones(mantener = true) {
  ELS = await api.elecciones();
  const visibles = ELS.filter((e) => !e.archivada);
  const pref = mantener ? (EL?.id ?? local.get("tablero_eleccion")) : null;
  EL = ELS.find((e) => e.id === pref) || visibles.find((e) => e.carga_abierta) || visibles[0] || ELS[0] || null;
  pintarSelector();
  await recargar();
}
function pintarSelector() {
  const visibles = ELS.filter((e) => !e.archivada || e.id === EL?.id);
  $("#selEl").innerHTML = visibles.map((e) => `<option value="${e.id}"${e.id === EL?.id ? " selected" : ""}>${esc(e.nombre)}${e.fecha ? " · " + fechaTxt(e.fecha) : ""}${e.archivada ? " (archivada)" : ""}</option>`).join("") || "<option>Sin elecciones</option>";
  if (!EL) { $("#selCargoBox").hidden = true; $("#selEstado").textContent = ""; return; }
  if (!EL.cargos.some((c) => c.id === CARGO?.id)) CARGO = EL.cargos.find((c) => c.id === local.get("tablero_cargo")) || EL.cargos[0] || null;
  $("#selCargoBox").hidden = EL.cargos.length < 2;
  $("#selCargo").innerHTML = EL.cargos.map((c) => `<option value="${c.id}"${c.id === CARGO?.id ? " selected" : ""}>${esc(c.nombre)}</option>`).join("");
  $("#selEstado").className = "tag " + (EL.archivada ? "" : EL.carga_abierta ? "ok" : "warn");
  $("#selEstado").textContent = EL.archivada ? "Archivada" : EL.carga_abierta ? "Carga abierta" : "Carga cerrada";
  $("#eleccion").textContent = EL.nombre;
}
$("#selEl").addEventListener("change", async () => { EL = ELS.find((e) => e.id === +$("#selEl").value); local.set("tablero_eleccion", EL.id); CARGO = null; limite = 60; pintarSelector(); filas = []; await recargar(); });
$("#selCargo").addEventListener("change", () => { CARGO = EL.cargos.find((c) => c.id === +$("#selCargo").value); local.set("tablero_cargo", CARGO.id); pintar(); });

async function recargar() {
  if (!EL) { filas = []; pintar(); return; }
  try {
    filas = await api.resultados(EL.id);
    ultima = new Date();
    $("#vivo").classList.remove("off"); $("#vivoTxt").textContent = "En vivo · " + hora(ultima);
    pintar();
  } catch (e) {
    $("#vivo").classList.add("off"); $("#vivoTxt").textContent = "Sin conexión";
    toast(e.message, "err");
  }
}
$("#actualizar").addEventListener("click", async () => { await cargarElecciones(); toast("Datos actualizados"); });

// ---------- pestañas
$("#tabs").addEventListener("click", (e) => {
  const b = e.target.closest("[data-tab]"); if (!b) return;
  $$("#tabs button").forEach((x) => x.classList.toggle("on", x === b));
  $$("[data-panel]").forEach((p) => (p.hidden = p.dataset.panel !== b.dataset.tab));
  $("#selBar").hidden = b.dataset.tab === "admins" || b.dataset.tab === "config";
  if (b.dataset.tab === "admins") pintarAdmins();
  if (b.dataset.tab === "config") { elConfig = elConfig && ELS.some((x) => x.id === elConfig) ? elConfig : EL?.id; pintarConfig(); }
});
const irTab = (t) => $(`#tabs [data-tab="${t}"]`).click();

// ---------- datos de una mesa
const agrCargo = () => (EL && CARGO ? EL.agrupaciones.filter((a) => a.activa && compite(a, CARGO.id)) : []);
const cv = (r, cid = CARGO?.id) => r.cargos?.[cid] || { votos: {}, blanco: 0, nulos: 0, recurridos: 0, impugnados: 0, comando: 0, total: 0 };
function alertas(r) {
  const a = [], varias = EL.cargos.length > 1;
  if (r.votantes > r.electores) a.push("Votaron más que habilitados");
  EL.cargos.forEach((c) => { const t = cv(r, c.id).total; if (t !== r.sobres) a.push(`${varias ? c.nombre + ": t" : "T"}otal ${fmt(t)} ≠ sobres ${fmt(r.sobres)}`); });
  if (Math.abs(r.sobres - r.votantes) > 2) a.push(`Diferencia sobres/votantes: ${r.sobres - r.votantes}`);
  if (r.escuela_manual) a.push("Escuela cargada a mano");
  return a;
}

// ---------- RESUMEN
function pintar() {
  $("#tabN").textContent = fmt(filas.length);
  if (!EL) { $("#kpis").innerHTML = `<div class="card" style="grid-column:1/-1">Todavía no hay elecciones. ${perfil.es_general ? "Creá la primera en la pestaña Elecciones." : "Pedile a la administración general que cree una."}</div>`; return; }
  const votantes = filas.reduce((s, r) => s + r.votantes, 0), electores = filas.reduce((s, r) => s + r.electores, 0);
  const conAlerta = filas.filter((r) => alertas(r).length).length, verif = filas.filter((r) => r.verificada).length;
  const escs = new Set(filas.map((r) => r.escuela_cue || r.escuela_nombre)).size;
  const kp = [["Mesas cargadas", filas.length, "", ""], ["Escuelas con carga", escs, "", ""], ["Votantes", votantes, `de ${fmt(electores)} habilitados`, ""],
    ["Participación", null, pct(votantes, electores), "oro"], ["Verificadas", verif, pct(verif, filas.length, 0) + " de las mesas", "ok"], ["Con alertas", conAlerta, "para revisar", "rojo"]];
  if (!$("#kpis .kpi")) $("#kpis").innerHTML = kp.map(([t], i) => `<div class="kpi ${kp[i][3]}"><small>${t}</small><b id="k${i}" data-v="0">0</b><em id="ke${i}"></em></div>`).join("");
  kp.forEach(([, v, ex], i) => { if (v == null) $("#k" + i).textContent = ex; else animarNumero($("#k" + i), v); $("#ke" + i).textContent = v == null ? "sobre el padrón de las mesas cargadas" : ex; });
  $("#thead").innerHTML = `<tr><th>Mesa</th><th class="l">Escuela</th><th class="l">Sección</th>${agrCargo().map((a) => `<th title="${esc(a.nombre)}"><i class="sw" style="background:${esc(a.color)};display:inline-block;vertical-align:-2px"></i> ${esc(a.numero || a.nombre)}</th>`).join("")}<th>Blanco</th><th>Nulos</th><th>Total</th><th>Sobres</th><th class="l">Estado</th><th>Hora</th></tr>`;
  pintarBarras(); pintarMapa(); pintarFeed(); pintarTabla();
}
function pintarBarras() {
  const agr = agrCargo();
  const tot = Object.fromEntries(agr.map((a) => [a.id, filas.reduce((s, r) => s + (+cv(r).votos?.[a.id] || 0), 0)]));
  const otros = Object.fromEntries(OT.map(([k]) => [k, filas.reduce((s, r) => s + (cv(r)[k] || 0), 0)]));
  const positivos = Object.values(tot).reduce((a, b) => a + b, 0);
  const base = $("#base").value === "val" ? positivos + otros.blanco : positivos;
  const max = Math.max(1, ...Object.values(tot));
  $("#barras").innerHTML = [...agr].sort((a, b) => tot[b.id] - tot[a.id]).map((a) => `<div class="r"><span>${esc(a.nombre)}<small>${esc(a.numero || "")}</small></span><div class="t"><i style="width:${(tot[a.id] / max) * 100}%;background:${esc(a.color)}"></i></div><em>${pct(tot[a.id], base)}<small>${fmt(tot[a.id])} votos</small></em></div>`).join("")
    + ($("#base").value === "val" ? `<div class="r"><span>En blanco</span><div class="t"><i style="width:${(otros.blanco / max) * 100}%;background:#c9d6e2"></i></div><em>${pct(otros.blanco, base)}<small>${fmt(otros.blanco)} votos</small></em></div>` : "")
    || `<p class="vacio">Esta categoría todavía no tiene agrupaciones.</p>`;
  const emitidos = filas.reduce((s, r) => s + cv(r).total, 0);
  $("#barrasNota").textContent = `${EL.cargos.length > 1 ? CARGO.nombre + " · " : ""}Positivos: ${fmt(positivos)} · En blanco: ${fmt(otros.blanco)} · Nulos: ${fmt(otros.nulos)} · Recurridos: ${fmt(otros.recurridos)} · Total emitidos: ${fmt(emitidos)}. Resultado propio sobre las mesas cargadas, no oficial.`;
}
$("#base").addEventListener("change", pintarBarras);

function pintarMapa() {
  const porSec = {};
  filas.forEach((r) => { porSec[r.seccion] ??= { m: 0, e: new Set(), alert: 0 }; porSec[r.seccion].m++; porSec[r.seccion].e.add(r.escuela_cue || r.escuela_nombre); if (alertas(r).length) porSec[r.seccion].alert++; });
  mapaCordoba($("#mapa"), Object.fromEntries(Object.entries(porSec).map(([k, v]) => [k, v.m])), { propias: perfil.es_general ? null : perfil.secciones, onClick: (dep) => { $("#fsec").value = dep; irTab("mesas"); pintarTabla(); } });
  let items;
  if (perfil.secciones.length > 1) {
    $("#mapaT").textContent = "Mesas por sección";
    items = Object.entries(porSec).map(([k, v]) => ({ n: k, sub: `${v.e.size} escuela${v.e.size === 1 ? "" : "s"}${v.alert ? ` · ${v.alert} con alertas` : ""}`, v: v.m, sec: k }));
  } else {
    $("#mapaT").textContent = "Mesas por escuela";
    const m = {}; filas.forEach((r) => { const k = r.escuela_nombre + "|" + (r.escuela_localidad || ""); m[k] ??= { n: r.escuela_nombre, sub: r.escuela_localidad || "", v: 0, sec: r.seccion }; m[k].v++; });
    items = Object.values(m);
  }
  items.sort((a, b) => b.v - a.v);
  const max = Math.max(1, ...items.map((i) => i.v));
  $("#listaSec").innerHTML = items.slice(0, 8).map((i) => `<div class="e" data-sec="${esc(i.sec)}" data-esc="${perfil.secciones.length > 1 ? "" : esc(i.n)}"><span><b>${esc(i.n)}</b><small>${esc(i.sub)}</small></span><em>${fmt(i.v)} mesa${i.v === 1 ? "" : "s"}</em><div class="t"><i style="width:${(i.v / max) * 100}%"></i></div></div>`).join("") || `<p class="vacio">Todavía no hay mesas cargadas.</p>`;
}
$("#listaSec").addEventListener("click", (e) => { const d = e.target.closest("[data-sec]"); if (!d) return; $("#fsec").value = d.dataset.sec; $("#fq").value = d.dataset.esc || ""; irTab("mesas"); pintarTabla(); });

const itemFeed = (r, extra = "") => `<li data-mesa="${r.mesa}" style="cursor:pointer"><span class="m">${r.mesa}</span><span><b>${esc(r.escuela_nombre)}</b><small>${esc(r.escuela_localidad || "")} · ${esc(r.seccion)} · ${esc(r.fiscal_nombre)}</small>${extra}</span><small>${hora(r.actualizado_en)}</small></li>`;
function pintarFeed() {
  const ult = [...filas].sort((a, b) => new Date(b.actualizado_en) - new Date(a.actualizado_en)).slice(0, 12);
  $("#feed").innerHTML = ult.map((r) => itemFeed(r, r.correcciones ? ' <span class="tag warn">corregida</span>' : "")).join("") || `<li class="vacio">Esperando las primeras cargas…</li>`;
  const rev = filas.filter((r) => alertas(r).length && !r.verificada).slice(0, 12);
  $("#revisar").innerHTML = rev.map((r) => itemFeed(r, `<small style="color:var(--warn)">${esc(alertas(r).join(" · "))}</small>`)).join("") || `<li class="vacio">No hay mesas pendientes de revisión.</li>`;
  $("#ultAct").textContent = ultima ? "Actualizado " + hora(ultima) : "";
}
["#feed", "#revisar"].forEach((s) => $(s).addEventListener("click", (e) => { const li = e.target.closest("[data-mesa]"); if (li) abrirMesa(+li.dataset.mesa); }));

// ---------- MESAS
function filtradas() {
  const q = norm($("#fq").value.trim()), sec = $("#fsec").value, est = $("#fest").value;
  return filas.filter((r) => {
    if (sec && r.seccion !== sec) return false;
    if (q && !String(r.mesa).includes(q) && !norm(`${r.escuela_nombre} ${r.escuela_localidad} ${r.fiscal_nombre}`).includes(q)) return false;
    if (est === "alerta" && !alertas(r).length) return false;
    if (est === "sinver" && r.verificada) return false;
    if (est === "ver" && !r.verificada) return false;
    if (est === "corr" && !r.correcciones) return false;
    if (est === "manual" && !r.escuela_manual) return false;
    return true;
  });
}
function estadoTags(r) {
  const a = alertas(r);
  return (r.verificada ? '<span class="tag ok">Verificada</span> ' : "") + (a.length ? `<span class="tag warn" title="${esc(a.join(" · "))}">Revisar</span> ` : (r.verificada ? "" : '<span class="tag">OK</span> ')) + (r.correcciones ? '<span class="tag rojo">Corregida</span>' : "");
}
function pintarTabla() {
  const f = filtradas(), agr = agrCargo();
  $("#tbody").innerHTML = f.slice(0, limite).map((r) => { const d = cv(r); return `<tr class="${alertas(r).length ? "alerta" : ""}" data-mesa="${r.mesa}"><td class="c-mesa"><b>${r.mesa}</b></td><td class="l esc c-esc">${esc(r.escuela_nombre)}<small>${esc(r.escuela_localidad || "")}<span class="m-sec"> · ${esc(r.seccion)}</span></small></td><td class="l c-sec">${esc(r.seccion)}</td>${agr.map((a) => `<td class="c-v" data-l="${esc(/^\d+$/.test(String(a.numero || "").trim()) ? "Lista " + a.numero : (a.numero || a.nombre))}"><i class="sw" style="background:${esc(a.color)}"></i>${fmt(d.votos?.[a.id])}</td>`).join("")}<td class="c-v" data-l="Blanco">${fmt(d.blanco)}</td><td class="c-v" data-l="Nulos">${fmt(d.nulos)}</td><td class="c-v" data-l="Total"><b>${fmt(d.total)}</b></td><td class="c-v" data-l="Sobres">${fmt(r.sobres)}</td><td class="l c-est">${estadoTags(r)}</td><td class="c-hora">${hora(r.actualizado_en)}</td></tr>`; }).join("")
    || `<tr><td colspan="${agr.length + 9}" class="vacio">No hay mesas con estos filtros.</td></tr>`;
  $("#mas").hidden = f.length <= limite;
}
["#fq", "#fsec", "#fest"].forEach((s) => $(s).addEventListener("input", () => { limite = 60; pintarTabla(); }));
$("#verMas").addEventListener("click", () => { limite += 120; pintarTabla(); });
$("#tbody").addEventListener("click", (e) => { const tr = e.target.closest("[data-mesa]"); if (tr) abrirMesa(+tr.dataset.mesa); });

// ---------- exportar (una fila por mesa y categoría)
$("#exportar").addEventListener("click", () => {
  if (!EL) return;
  const f = filtradas(), agr = EL.agrupaciones;
  const cab = ["Elección", "Categoría", "Mesa", "Escuela", "Dirección", "Localidad", "Sección", "Escuela a mano", "Fiscal", "Teléfono", "Electores", "Votantes", "Sobres", ...agr.map((a) => `${a.numero ? a.numero + " " : ""}${a.nombre}`), ...OT.map(([, t]) => t), "Total", "Alertas", "Verificada", "Correcciones", "Comprobante", "Cargada"];
  const out = [];
  f.forEach((r) => EL.cargos.forEach((c) => { const d = cv(r, c.id); out.push([EL.nombre, c.nombre, r.mesa, r.escuela_nombre, r.escuela_direccion, r.escuela_localidad, r.seccion, r.escuela_manual ? "Sí" : "No", r.fiscal_nombre, r.fiscal_telefono, r.electores, r.votantes, r.sobres,
    ...agr.map((a) => compite(a, c.id) ? (d.votos?.[a.id] ?? 0) : ""), ...OT.map(([k]) => d[k]), d.total, alertas(r).join(" | "), r.verificada ? "Sí" : "No", r.correcciones, r.comprobante, new Date(r.actualizado_en).toLocaleString("es-AR")]); }));
  const csv = [cab, ...out].map((x) => x.map((c) => `"${String(c ?? "").replace(/"/g, '""')}"`).join(";")).join("\r\n");
  descargar(`escrutinio-${norm(EL.nombre).replace(/[^a-z0-9]+/g, "-")}-${new Date().toISOString().slice(0, 16).replace(/[T:]/g, "-")}.csv`, csv);
  toast(`Se descargaron ${fmt(f.length)} mesas`);
});

// ---------- DETALLE DE MESA
async function abrirMesa(mesa) {
  const r = filas.find((x) => x.mesa === mesa); if (!r) return;
  const a = alertas(r), varias = EL.cargos.length > 1;
  const p = document.createElement("div"); p.className = "panel";
  p.innerHTML = `<div class="caja" role="dialog" aria-modal="true" aria-label="Mesa ${r.mesa}">
    <div class="panel-h"><div><h2>Mesa ${r.mesa}</h2><small>${esc(EL.nombre)} · ${esc(r.escuela_nombre)} · ${esc(r.seccion)}</small></div><button class="x" type="button" aria-label="Cerrar">×</button></div>
    <div class="panel-b">
      <div>${estadoTags(r)} ${a.map((x) => `<span class="tag warn">${esc(x)}</span>`).join(" ")}</div>
      <div class="acta" id="acta"><div class="cargando" style="color:#ccc"><span class="spin"></span>Cargando foto del acta…</div></div>
      <div class="card"><div class="dl">
        <div><b>Escuela</b>${esc(r.escuela_nombre)}${r.escuela_manual ? ' <span class="tag warn">a mano</span>' : ""}</div><div><b>Dirección</b>${esc([r.escuela_direccion, r.escuela_localidad].filter(Boolean).join(" · ") || "—")}</div>
        <div><b>Sección</b>${esc(r.seccion)}</div><div><b>Fiscal</b>${esc(r.fiscal_nombre)}${r.fiscal_telefono ? `<br><a href="https://wa.me/54${esc(r.fiscal_telefono.replace(/\D/g, ""))}" target="_blank" rel="noopener">${esc(r.fiscal_telefono)}</a>` : ""}</div>
        <div><b>Cargada</b>${new Date(r.actualizado_en).toLocaleString("es-AR")}</div><div><b>Comprobante</b>${esc(r.comprobante)}</div>
        <div><b>Electores</b>${fmt(r.electores)}</div><div><b>Votantes</b>${fmt(r.votantes)}</div><div><b>Sobres</b>${fmt(r.sobres)}</div>
      </div></div>
      ${EL.cargos.map((c) => { const d = cv(r, c.id); return `<div class="card"><h2 style="font-size:18px;margin-bottom:8px">${varias ? "Votos · " + esc(c.nombre) : "Votos"}</h2><div class="kv">
        ${EL.agrupaciones.filter((g) => compite(g, c.id)).map((g) => `<span><i class="sw" style="background:${esc(g.color)};display:inline-block;vertical-align:-2px;margin-right:6px"></i>${esc(g.numero ? g.numero + " · " : "")}${esc(g.nombre)}</span><b>${fmt(d.votos?.[g.id])}</b>`).join("")}
        ${OT.map(([k, t]) => `<span>${t}</span><b>${fmt(d[k])}</b>`).join("")}<span style="font-weight:800">Total</span><b style="font-size:18px">${fmt(d.total)}</b></div></div>`; }).join("")}
      ${r.observaciones ? `<div class="msg i">Observación del fiscal: ${esc(r.observaciones)}</div>` : ""}
      <div class="card"><h2 style="font-size:18px">Verificación</h2>
        <p class="hint" style="margin:4px 0 0">${r.verificada ? `Verificada por ${esc(r.verificada_por || "")} ${r.verificada_en ? "a las " + hora(r.verificada_en) : ""}` : "Compará los números con la foto del acta y marcala como verificada."}</p>
        <label for="nota">Nota interna <span class="hint">(opcional)</span></label><textarea id="nota" maxlength="500">${esc(r.nota_admin || "")}</textarea>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px">
          <button class="btn ${r.verificada ? "ghost" : ""}" id="verif" type="button">${r.verificada ? "Quitar verificación" : "✓ Marcar como verificada"}</button>
          ${perfil.es_general ? `<button class="btn ghost" id="borrar" type="button" style="color:var(--err)">Eliminar carga</button>` : ""}
        </div></div>
      <div class="card" id="histC" hidden><h2 style="font-size:18px">Cargas anteriores</h2><ul class="hist" id="hist"></ul></div>
    </div></div>`;
  document.body.append(p);
  const cerrar = () => { p.remove(); removeEventListener("keydown", tecla); };
  const tecla = (e) => { if (e.key === "Escape") cerrar(); };
  addEventListener("keydown", tecla);
  p.addEventListener("click", (e) => { if (e.target === p) cerrar(); });
  p.querySelector(".x").onclick = cerrar;
  if (r.foto_path) api.urlFoto(r.foto_path).then((u) => {
    $("#acta", p).innerHTML = `<img src="${esc(u)}" alt="Foto del acta de la mesa ${r.mesa}">`;
    $("#acta", p).onclick = () => $("#acta", p).classList.toggle("zoom");
  }).catch((e) => ($("#acta", p).innerHTML = `<p style="color:#ccc;padding:20px">${esc(e.message)}</p>`));
  $("#verif", p).onclick = async () => {
    try { await api.verificar(EL.id, r.mesa, !r.verificada, $("#nota", p).value); toast(r.verificada ? "Se quitó la verificación" : "Mesa verificada", "ok"); cerrar(); await recargar(); }
    catch (e) { toast(e.message, "err"); }
  };
  $("#borrar", p)?.addEventListener("click", () => confirmar(`¿Eliminar la carga de la mesa ${r.mesa}?`, "Se borra el resultado cargado en esta elección. El fiscal puede volver a cargarla. Esta acción no se puede deshacer.", async () => {
    await api.borrarMesa(EL.id, r.mesa); toast("Carga eliminada"); cerrar(); await recargar();
  }));
  if (r.correcciones) api.historial(EL.id, r.mesa).then((h) => {
    if (!h.length) return;
    $("#histC", p).hidden = false;
    $("#hist", p).innerHTML = h.map((x) => `<li>${new Date(x.reemplazado_en).toLocaleString("es-AR")}: cargada por ${esc(x.datos.fiscal_nombre)}, sobres ${fmt(x.datos.sobres)} ${x.datos.foto_path ? `· <button class="lnk" type="button" data-foto="${esc(x.datos.foto_path)}">ver foto</button>` : ""}</li>`).join("");
    $("#hist", p).onclick = async (e) => { const b = e.target.closest("[data-foto]"); if (b) { const u = await api.urlFoto(b.dataset.foto); $("#acta", p).innerHTML = `<img src="${esc(u)}" alt="Foto anterior">`; $("#acta", p).scrollIntoView({ behavior: "smooth" }); } };
  }).catch(() => {});
}

// ---------- ventanas
function modal(html, alEnviar) {
  const m = document.createElement("div"); m.className = "modal";
  m.innerHTML = `<form class="card" novalidate>${html}<div id="mMsg"></div><div class="acc"><button type="button" class="btn ghost" data-cerrar>Cancelar</button><button type="submit" class="btn">Guardar</button></div></form>`;
  document.body.append(m);
  const cerrar = () => m.remove();
  m.addEventListener("click", (e) => { if (e.target === m || e.target.closest("[data-cerrar]")) cerrar(); });
  m.querySelector("form").addEventListener("submit", async (e) => {
    e.preventDefault(); const b = m.querySelector("[type=submit]"); b.disabled = true;
    try { await alEnviar(m); cerrar(); } catch (err) { m.querySelector("#mMsg").innerHTML = `<div class="msg e">${esc(err.message)}</div>`; } finally { b.disabled = false; }
  });
  setTimeout(() => m.querySelector("input,select,textarea")?.focus(), 50);
  return m;
}
function confirmar(titulo, texto, si) {
  const m = modal(`<h2>${esc(titulo)}</h2><p>${esc(texto)}</p>`, si);
  const b = m.querySelector("[type=submit]"); b.textContent = "Sí, confirmar"; b.className = "btn rojo";
}

// ---------- ADMINISTRADORES (solo administración general)
async function pintarAdmins() {
  try {
    const l = await api.admins();
    $("#admL").innerHTML = l.map((a) => `<div class="adm"><span class="av ${a.es_general ? "g" : ""}">${esc(a.nombre.split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase())}</span>
      <div><b>${esc(a.nombre)}</b> <small>· ${esc(a.usuario)}</small><div style="margin-top:4px">${a.es_general ? '<span class="tag all">Toda la provincia</span>' : a.secciones.map((s) => `<span class="tag">${esc(s)}</span>`).join(" ")}</div></div>
      <div class="acc">${a.es_general ? "" : `<button class="btn ghost sm" data-acc="secciones" data-id="${a.user_id}" type="button">Secciones</button>`}
        <button class="btn ghost sm" data-acc="clave" data-id="${a.user_id}" type="button">Contraseña</button>
        ${a.user_id === perfil.user_id ? "" : `<button class="btn ghost sm" data-acc="eliminar" data-id="${a.user_id}" type="button" style="color:var(--err)">Quitar</button>`}</div></div>`).join("");
    $("#admL").onclick = (e) => { const b = e.target.closest("[data-acc]"); if (b) accionAdmin(b.dataset.acc, l.find((x) => x.user_id === b.dataset.id)); };
  } catch (e) { $("#admL").innerHTML = `<div class="msg e">${esc(e.message)}</div>`; }
}
const checksSecciones = (sel = []) => `<div style="display:flex;gap:8px;margin-top:6px"><button type="button" class="lnk" data-todas>Todas</button><button type="button" class="lnk" data-ninguna>Ninguna</button></div>
  <div class="secs">${SECCIONES.map((s) => `<label><input type="checkbox" name="sec" value="${esc(s)}"${sel.includes(s) ? " checked" : ""}>${esc(s)}</label>`).join("")}</div>`;
function activarChecks(m) {
  m.querySelector("[data-todas]").onclick = () => $$("[name=sec]", m).forEach((i) => (i.checked = true));
  m.querySelector("[data-ninguna]").onclick = () => $$("[name=sec]", m).forEach((i) => (i.checked = false));
}
const elegidas = (m) => $$("[name=sec]:checked", m).map((i) => i.value);
const claveAzar = () => Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => "abcdefghjkmnpqrstuvwxyz23456789"[b % 31]).join("");

$("#nuevoAdm").addEventListener("click", () => {
  const m = modal(`<h2>Nuevo administrador</h2>
    <label for="aNom">Nombre</label><input id="aNom" maxlength="60" placeholder="Ej: Coordinación Norte">
    <div class="g2"><div><label for="aUsr">Usuario</label><input id="aUsr" maxlength="30" autocapitalize="none" spellcheck="false" placeholder="Ej: norte"></div>
    <div><label for="aClv">Contraseña <button type="button" class="lnk" id="gen" style="padding:0">generar</button></label><input id="aClv" maxlength="60" placeholder="Mínimo 8 caracteres"></div></div>
    <label class="switch"><input type="checkbox" id="aGen"> Administración general (ve toda la provincia y gestiona administradores y elecciones)</label>
    <div id="aSecs"><label>Secciones que puede ver</label>${checksSecciones()}</div>
    <p class="hint">Ve las secciones elegidas en todas las elecciones. Anotá el usuario y la contraseña para pasárselos a la persona.</p>`, async (m) => {
    await api.gestionarAdmin({ accion: "crear", nombre: $("#aNom", m).value, usuario: $("#aUsr", m).value, clave: $("#aClv", m).value, es_general: $("#aGen", m).checked, secciones: elegidas(m) });
    toast("Administrador creado", "ok"); pintarAdmins();
  });
  activarChecks(m);
  $("#gen", m).onclick = () => ($("#aClv", m).value = claveAzar());
  $("#aGen", m).onchange = (e) => ($("#aSecs", m).hidden = e.target.checked);
  $("#aNom", m).addEventListener("input", (e) => { if (!$("#aUsr", m).dataset.tocado) $("#aUsr", m).value = norm(e.target.value).replace(/^coordinacion\s+/, "").replace(/[^a-z0-9]+/g, ".").replace(/^\.|\.$/g, "").slice(0, 30); });
  $("#aUsr", m).addEventListener("input", (e) => (e.target.dataset.tocado = 1));
});
function accionAdmin(acc, a) {
  if (acc === "secciones") {
    const m = modal(`<h2>Secciones de ${esc(a.nombre)}</h2>${checksSecciones(a.secciones)}`, async (m) => { await api.gestionarAdmin({ accion: "secciones", user_id: a.user_id, secciones: elegidas(m) }); toast("Secciones actualizadas", "ok"); pintarAdmins(); });
    activarChecks(m);
  } else if (acc === "clave") {
    const m = modal(`<h2>Nueva contraseña para ${esc(a.nombre)}</h2><label for="nc">Contraseña <button type="button" class="lnk" id="gen" style="padding:0">generar</button></label><input id="nc" maxlength="60" placeholder="Mínimo 8 caracteres">`,
      async (m) => { await api.gestionarAdmin({ accion: "clave", user_id: a.user_id, clave: $("#nc", m).value }); toast("Contraseña cambiada", "ok"); });
    $("#gen", m).onclick = () => ($("#nc", m).value = claveAzar());
  } else if (acc === "eliminar") {
    confirmar(`¿Quitar a ${a.nombre}?`, "Ya no va a poder entrar al tablero. Los resultados cargados no se borran.", async () => { await api.gestionarAdmin({ accion: "eliminar", user_id: a.user_id }); toast("Administrador quitado"); pintarAdmins(); });
  }
}

// ---------- ELECCIONES (solo administración general)
async function refrescarElecciones() { ELS = await api.elecciones(); if (EL) EL = ELS.find((e) => e.id === EL.id) || null; pintarSelector(); pintarConfig(); }
function pintarConfig() {
  $("#elecL").innerHTML = ELS.map((e) => `<button type="button" class="elec${e.id === elConfig ? " on" : ""}" data-el="${e.id}"><span><b>${esc(e.nombre)}</b><small>${esc([fechaTxt(e.fecha), e.cargos.length + " categoría" + (e.cargos.length === 1 ? "" : "s"), e.agrupaciones.length + " agrupaciones"].filter(Boolean).join(" · "))}</small></span>
    <span class="tag ${e.archivada ? "" : e.carga_abierta ? "ok" : "warn"}">${e.archivada ? "Archivada" : e.carga_abierta ? "Carga abierta" : "Cerrada"}</span></button>`).join("") || `<p class="vacio">No hay elecciones. Tocá “+ Nueva”.</p>`;
  const e = ELS.find((x) => x.id === elConfig);
  $("#elForm").hidden = !e; $("#cargoL").closest(".card").hidden = !e; $("#agrL").closest(".card").hidden = !e;
  if (e) {
    $("#elFormT").textContent = e.nombre;
    $("#eNombre").value = e.nombre; $("#eFecha").value = e.fecha || ""; $("#eAbierta").checked = e.carga_abierta; $("#ePin").value = e.pin_carga || ""; $("#eArch").checked = e.archivada;
    $("#cargoL").innerHTML = e.cargos.map((c) => `<div class="cargo-r" data-id="${c.id}"><input type="number" class="ord" value="${c.orden}" min="0" max="99" aria-label="Orden"><input class="nom" value="${esc(c.nombre)}" aria-label="Nombre de la categoría"><button class="btn ghost sm" type="button" data-guardar-cargo>Guardar</button><button class="btn ghost sm" type="button" data-borrar-cargo style="color:var(--err)">Quitar</button></div>`).join("");
    $("#agrL").innerHTML = e.agrupaciones.map((a) => `<div class="agr" data-id="${a.id}"><input type="number" class="ord" value="${a.orden}" aria-label="Orden" min="0" max="99"><input class="num" value="${esc(a.numero || "")}" placeholder="Lista" aria-label="Número de lista"><input class="nom" value="${esc(a.nombre)}" aria-label="Nombre"><input type="color" class="col" value="${esc(a.color)}" aria-label="Color"><label class="switch" style="margin:0;font-size:13px"><input type="checkbox" class="act"${a.activa ? " checked" : ""}>Activa</label><button class="btn ghost sm" type="button" data-guardar-agr>Guardar</button>
      ${e.cargos.length > 1 ? `<div class="agr-cg">Compite en: ${e.cargos.map((c) => `<label><input type="checkbox" class="cg" value="${c.id}"${!a.cargos || !a.cargos.length || a.cargos.map(Number).includes(c.id) ? " checked" : ""}>${esc(c.nombre)}</label>`).join("")}</div>` : ""}</div>`).join("") || `<p class="vacio">Sin agrupaciones. Tocá “+ Agregar”.</p>`;
  }
  api.estado().then((s) => {
    $("#estado").innerHTML = `<div><b>Modo</b>${MODO_DEMO ? "Demo (sin base de datos)" : "Conectado a Supabase"}</div>
      <div><b>Último aviso anti-pausa</b>${s.ultimo_ping ? new Date(s.ultimo_ping).toLocaleString("es-AR") : "Todavía no se ejecutó"}</div>
      <div><b>Elecciones</b>${ELS.length} (${ELS.filter((x) => x.carga_abierta && !x.archivada).length} con carga abierta)</div>
      <div><b>Fotos</b>Comprimidas en el celular antes de subir (~300 KB)</div>
      ${MODO_DEMO ? `<div><b>Datos de ejemplo</b><button class="btn ghost sm" type="button" id="reiniciar">Reiniciar demo</button></div>` : ""}`;
    $("#reiniciar")?.addEventListener("click", () => { api.reiniciar(); location.reload(); });
  }).catch(() => {});
}
$("#elecL").addEventListener("click", (e) => { const b = e.target.closest("[data-el]"); if (b) { elConfig = +b.dataset.el; pintarConfig(); } });
$("#nuevaEl").addEventListener("click", () => {
  modal(`<h2>Nueva elección</h2><label for="nEl">Nombre</label><input id="nEl" maxlength="80" placeholder="Ej: Generales 2027"><label for="nFe">Fecha</label><input id="nFe" type="date">
    <p class="hint">Se crea con la carga cerrada y una categoría. Después agregás las categorías y agrupaciones, y la abrís cuando esté lista.</p>`, async (m) => {
    if ($("#nEl", m).value.trim().length < 3) throw new Error("Poné el nombre de la elección.");
    elConfig = await api.guardarEleccion({ nombre: $("#nEl", m).value.trim(), fecha: $("#nFe", m).value, carga_abierta: false });
    toast("Elección creada", "ok"); await refrescarElecciones();
  });
});
$("#elForm").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const e = ELS.find((x) => x.id === elConfig); if (!e) return;
  if ($("#eNombre").value.trim().length < 3) { toast("Poné el nombre de la elección", "err"); return; }
  if ($("#eAbierta").checked && !e.agrupaciones.some((a) => a.activa)) { toast("Agregá al menos una agrupación antes de abrir la carga", "err"); return; }
  try { await api.guardarEleccion({ id: e.id, nombre: $("#eNombre").value.trim(), fecha: $("#eFecha").value, carga_abierta: $("#eAbierta").checked, pin_carga: $("#ePin").value.replace(/\D/g, ""), archivada: $("#eArch").checked }); toast("Elección guardada", "ok"); await refrescarElecciones(); }
  catch (err) { toast(err.message, "err"); }
});
$("#borrarEl").addEventListener("click", () => {
  const e = ELS.find((x) => x.id === elConfig); if (!e) return;
  confirmar(`¿Borrar "${e.nombre}"?`, "Solo se pueden borrar elecciones sin mesas cargadas. Si ya tiene mesas, archivala.", async () => {
    await api.borrarEleccion(e.id); toast("Elección borrada"); elConfig = null; await refrescarElecciones();
    if (!EL) await cargarElecciones(false);
  });
});
$("#nuevoCargo").addEventListener("click", () => {
  const e = ELS.find((x) => x.id === elConfig); if (!e) return;
  modal(`<h2>Nueva categoría</h2><label for="nCg">Nombre</label><input id="nCg" maxlength="60" placeholder="Ej: Senadores nacionales">
    ${filasEnEleccion(e) ? `<div class="msg w">Esta elección ya tiene mesas cargadas: esas mesas no van a tener votos en la nueva categoría.</div>` : ""}`, async (m) => {
    if ($("#nCg", m).value.trim().length < 2) throw new Error("Poné el nombre de la categoría.");
    await api.guardarCargo({ eleccion_id: e.id, nombre: $("#nCg", m).value.trim(), orden: e.cargos.length + 1 });
    toast("Categoría agregada", "ok"); await refrescarElecciones();
  });
});
const filasEnEleccion = (e) => EL && e.id === EL.id && filas.length > 0;
$("#cargoL").addEventListener("click", async (ev) => {
  const f = ev.target.closest(".cargo-r"); if (!f) return;
  const id = +f.dataset.id;
  if (ev.target.closest("[data-guardar-cargo]")) {
    try { await api.guardarCargo({ id, nombre: $(".nom", f).value.trim(), orden: $(".ord", f).value }); toast("Categoría guardada", "ok"); await refrescarElecciones(); } catch (err) { toast(err.message, "err"); }
  } else if (ev.target.closest("[data-borrar-cargo]")) {
    const e = ELS.find((x) => x.id === elConfig);
    if (e.cargos.length < 2) { toast("La elección necesita al menos una categoría", "err"); return; }
    confirmar("¿Quitar esta categoría?", "Solo se puede quitar si la elección todavía no tiene mesas cargadas.", async () => { await api.borrarCargo(id); toast("Categoría quitada"); await refrescarElecciones(); });
  }
});
$("#agrL").addEventListener("click", async (ev) => {
  const b = ev.target.closest("[data-guardar-agr]"); if (!b) return;
  const f = b.closest(".agr"), e = ELS.find((x) => x.id === elConfig);
  const cg = $$(".cg", f).filter((i) => i.checked).map((i) => +i.value);
  if (e.cargos.length > 1 && !cg.length) { toast("Marcá al menos una categoría", "err"); return; }
  try {
    await api.guardarAgrupacion({ id: +f.dataset.id, orden: $(".ord", f).value, numero: $(".num", f).value.trim(), nombre: $(".nom", f).value.trim(), color: $(".col", f).value, activa: $(".act", f).checked, cargos: cg.length === e.cargos.length ? null : cg });
    toast("Agrupación guardada", "ok"); await refrescarElecciones();
  } catch (err) { toast(err.message, "err"); }
});
$("#nuevaAgr").addEventListener("click", () => {
  const e = ELS.find((x) => x.id === elConfig); if (!e) return;
  modal(`<h2>Nueva agrupación</h2><div class="g2"><div><label for="nNum">Número de lista</label><input id="nNum" placeholder="Ej: Lista 505"></div><div><label for="nCol">Color</label><input id="nCol" type="color" value="#5a6b76"></div></div>
    <label for="nNom">Nombre</label><input id="nNom" placeholder="Nombre de la agrupación"><label for="nOrd">Orden en el formulario</label><input id="nOrd" type="number" value="${e.agrupaciones.length + 1}">
    ${e.cargos.length > 1 ? `<label>Compite en</label><div class="agr-cg">${e.cargos.map((c) => `<label><input type="checkbox" class="cg" value="${c.id}" checked>${esc(c.nombre)}</label>`).join("")}</div>` : ""}`, async (m) => {
    if ($("#nNom", m).value.trim().length < 2) throw new Error("Poné el nombre de la agrupación.");
    const cg = $$(".cg", m).filter((i) => i.checked).map((i) => +i.value);
    if (e.cargos.length > 1 && !cg.length) throw new Error("Marcá al menos una categoría.");
    await api.guardarAgrupacion({ eleccion_id: e.id, numero: $("#nNum", m).value.trim(), nombre: $("#nNom", m).value.trim(), color: $("#nCol", m).value, orden: $("#nOrd", m).value, cargos: cg.length === e.cargos.length ? null : cg });
    toast("Agrupación agregada", "ok"); await refrescarElecciones();
  });
});
