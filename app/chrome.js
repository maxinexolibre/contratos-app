/**
 * Arranque, router, navegación, tema claro/oscuro y alertas.
 *
 * Parte de la aplicación, dividida por dominio. Todos los archivos de
 * app/ comparten el ámbito global: se cargan en orden y las constantes
 * declaradas antes son visibles después. El orden importa.
 */

async function init() {
  bindChrome();
  const pat = localStorage.getItem(LS.pat);
  if (pat) {
    try {
      state.mode = "connected";
      await cargarDesdeRepositorio();
      state.soloLectura = !(await ghPuedeEscribir());
    } catch (e) {
      toast("No se pudo conectar: " + e.message + " — modo demo", true, true);
      loadDemo();
    }
  } else {
    loadDemo();
  }
  // La firma se baja en segundo plano: cuando alguien abre un documento ya
  // está, y si no, cada documento la espera antes de armarse.
  if (state.mode === "connected") NEXO_FIRMA.cargar();
  refreshWho();
  router();
}
function loadDemo() {
  state.mode = "demo";
  // Si la semilla cambió de versión, la copia guardada queda obsoleta y se descarta:
  // si no, un navegador con datos viejos nunca vería los registros nuevos.
  const ver = localStorage.getItem(LS.demoVer);
  const vigente = ver === DEMO_VERSION;
  for (const store of Object.keys(STORE_DEF)) {
    const def = STORE_DEF[store];
    const saved = localStorage.getItem(def.ls);
    state[def.key] = vigente && saved ? def.migrate(JSON.parse(saved)) : def.migrate(structuredClone(def.seed()));
    state[def.shaKey] = null;
  }
  localStorage.setItem(LS.demoVer, DEMO_VERSION);
}
// Cierra la sesión en este navegador: olvida el token y pasa a la vista de
// ejemplo. No toca ningún dato, ni del repo ni de la copia demo guardada.
// Antes había acá un "Restablecer datos demo" que pasaba a los datos de
// ejemplo sin olvidar el token: se apretó creyendo que desconectaba, la
// pantalla quedó con datos ficticios y pareció que se había borrado todo.
function desconectar() {
  localStorage.removeItem(LS.pat);
  repo = null;
  state.soloLectura = false;
  loadDemo();
  closeSetup();
  refreshWho();
  router();
  toast("Sesión cerrada en este navegador. Tus datos siguen en el repositorio.");
}
function refreshWho() {
  const el = document.getElementById("who");
  const modo = state.mode === "connected"
    ? `<b>${esc(state.user || "—")}</b> · conectado${state.soloLectura ? ' <span class="pill-ro">👁 solo lectura</span>' : ""}`
    : `<b>demo</b> · sin conexión`;
  el.innerHTML = modo;
  // En modo consulta no se ofrece dar de alta nada.
  const bn = document.getElementById("btnNuevo");
  if (bn) bn.style.display = state.soloLectura ? "none" : "";
}

// ============================================================
//  Router / navegación
// ============================================================
// Las áreas del trabajo comercial, en el orden del circuito: el pedido del
// cliente (ticket) deriva en una propuesta o en un presupuesto, y de ahí en
// un contrato o una venta. Cada área abre con su tablero; Inicio junta lo más
// relevante de todas. Antes las propuestas colgaban de Contratos y los tickets
// de Presupuestos: había que adivinar dónde estaba cada cosa.
// Clientes, Facturación y Reportes sirven a todas: van en Inicio. La
// administración de la empresa es otro sistema, que se conecta con este.
const SUBNAV = {
  inicio: [["inicio", "Resumen"], ["clientes", "Clientes"], ["facturacion", "Facturación"], ["reportes", "Reportes"]],
  tickets: [["tktablero", "Tablero"], ["tickets", "Tickets"]],
  propuestas: [["proptablero", "Tablero"], ["pipeline", "Pipeline"], ["propuestas", "Propuestas"]],
  presupuestos: [["ptablero", "Tablero"], ["presupuestos", "Presupuestos"]],
  contratos: [["dashboard", "Tablero"], ["listado", "Contratos"], ["agenda", "Vencimientos"]],
  equipo: [["eqtablero", "Tablero"], ["vendedores", "Vendedores"], ["comisiones", "Comisiones"]],
  marketing: [["mktablero", "Tablero"], ["semana", "Esta semana"], ["campanas", "Campañas"], ["leads", "Leads"], ["canales", "Canales"]],
  catalogo: [["cattablero", "Tablero"], ["catalogo", "Inventario"], ["catrapida", "Carga rápida"], ["catauditoria", "Auditoría"], ["catpublicar", "Publicar en la web"]],
};
// A qué área pertenece cada vista/ruta. Las rutas no cambian: los enlaces
// guardados y los que arman las otras pantallas siguen andando.
const VIEW_WS = {
  inicio: "inicio", clientes: "inicio", cliform: "inicio", facturacion: "inicio", cambio: "inicio", reportes: "inicio", direccion: "inicio",
  tktablero: "tickets", tickets: "tickets", tkdetalle: "tickets", tkform: "tickets",
  proptablero: "propuestas", pipeline: "propuestas", propuestas: "propuestas", propdetalle: "propuestas", propform: "propuestas",
  ptablero: "presupuestos", presupuestos: "presupuestos", presudetalle: "presupuestos", presuform: "presupuestos", presuimportar: "presupuestos",
  dashboard: "contratos", listado: "contratos", agenda: "contratos", detalle: "contratos", form: "contratos",
  eqtablero: "equipo", vendedores: "equipo", vnddetalle: "equipo", vndform: "equipo", comisiones: "equipo", comhistorico: "equipo",
  mktablero: "marketing", campanas: "marketing", campdetalle: "marketing", campform: "marketing",
  leads: "marketing", leadform: "marketing", canales: "marketing",
  semana: "marketing", importar: "marketing",
  cattablero: "catalogo", catalogo: "catalogo", catform: "catalogo", catauditoria: "catalogo", catpublicar: "catalogo", catrapida: "catalogo",
};
const WS_HOME = Object.fromEntries(Object.entries(SUBNAV).map(([ws, vs]) => [ws, vs[0][0]]));
const WS_ULTIMA = {};
const SUBNAV_VISTAS = new Set(Object.values(SUBNAV).flat().map(([v]) => v));

function router() {
  const view = (location.hash.replace("#", "") || "inicio").split("/");
  const name = view[0];
  state.ws = VIEW_WS[name] || state.ws;
  if (SUBNAV_VISTAS.has(name) && VIEW_WS[name]) WS_ULTIMA[VIEW_WS[name]] = name;
  document.querySelectorAll(".view").forEach((v) => v.classList.remove("active"));
  // Las vistas nuevas (marketing, facturación) viven en módulos aparte y
  // crean su propia sección: así no hay que tocar index.html ni engordar más
  // este archivo cada vez que se suma una pantalla.
  const seccion = (id) => {
    let el = document.getElementById("view-" + id);
    if (!el && window.NEXO_VISTAS && window.NEXO_VISTAS[id]) {
      el = document.createElement("section");
      el.className = "view";
      el.id = "view-" + id;
      document.getElementById("contenido").insertBefore(
        el, document.querySelector(".footer-legend"));
    }
    return el;
  };
  // El home del área también puede ser una vista de módulo, así que pasa por
  // el mismo camino. Y si nada existe se cae al tablero de contratos, que
  // siempre está en el HTML: sin esto una ruta desconocida rompe la app.
  const target = seccion(name) || seccion(WS_HOME[state.ws]) ||
    document.getElementById("view-dashboard");
  target.classList.add("active");
  renderSubnav(name);
  const R = {
    dashboard: renderDashboard, ptablero: renderPTablero, pipeline: renderPipeline, listado: renderListado, agenda: renderAgenda,
    detalle: () => renderDetalle(view[1]), form: () => renderForm(view[1]),
    presupuestos: renderPresupuestos, presudetalle: () => renderPresuDetalle(view[1]), presuform: () => renderPresuForm(view[1], view[2]), presuimportar: renderPresuImportar,
    tickets: renderTickets, tkdetalle: () => renderTicketDetalle(view[1]), tkform: () => renderTicketForm(view[1]),
    reportes: renderReportes, direccion: renderPTablero,
    // Vistas registradas por los módulos de nucleo/vistas.
    ...(window.NEXO_VISTAS || {}),
  };
  (R[name] || (() => go(WS_HOME[state.ws])))();
  enhanceA11y();
}
// Sub-nav contextual del área activa + estado del switch de área.
function renderSubnav(name) {
  const nav = document.getElementById("nav");
  // Las comisiones colgadas se ven en el menú: si hay que entrar a buscarlas,
  // nadie las encuentra.
  const alertasCom = state.ws === "equipo" && window.cantidadAlertasComision ? window.cantidadAlertasComision() : 0;
  const etiqueta = (v, l) => (v === "comisiones" && alertasCom
    ? `${l} <span class="badge vencida" title="Comisiones para revisar">${alertasCom}</span>` : l);
  nav.innerHTML = (SUBNAV[state.ws] || []).map(([v, l]) =>
    `<button type="button" data-view="${v}" class="${v === name ? "active" : ""}"${v === name ? ' aria-current="page"' : ""}>${etiqueta(v, l)}</button>`).join("");
  nav.querySelectorAll("button").forEach((b) => (b.onclick = () => go(b.dataset.view)));
  document.querySelectorAll("#wsSwitch button").forEach((b) => {
    const on = b.dataset.ws === state.ws;
    b.classList.toggle("active", on);
    b.setAttribute("aria-selected", on ? "true" : "false");
  });
}
// Hace accesibles por teclado las filas clicables generadas en cada render:
// las convierte en focusables con rol de botón (el keydown global las activa).
function enhanceA11y() {
  document.querySelectorAll("tr[onclick]").forEach((tr) => {
    if (tr.hasAttribute("tabindex")) return;
    tr.tabIndex = 0;
    tr.setAttribute("role", "button");
  });
}
// Enter / Espacio sobre una fila enfocada = click.
document.addEventListener("keydown", (e) => {
  if ((e.key === "Enter" || e.key === " ") && e.target.matches?.("tr[onclick]")) {
    e.preventDefault();
    e.target.click();
  }
});
window.addEventListener("hashchange", router);
const go = (h) => (location.hash = h);

// ---- Tema claro / oscuro ----
// El oscuro es el taupe de marca (el mundo "software"). La preferencia queda
// en el navegador; sin elección guardada se sigue la del sistema.
const temaActual = () => document.documentElement.getAttribute("data-theme") || "light";
function alternarTema() {
  const nuevo = temaActual() === "dark" ? "light" : "dark";
  document.documentElement.setAttribute("data-theme", nuevo);
  localStorage.setItem(LS.tema, nuevo);
  refrescarBotonTema();
  // Los gráficos llevan el color en atributos SVG, no en CSS: hay que repintarlos.
  router();
}
function refrescarBotonTema() {
  const b = document.getElementById("btnTema");
  if (!b) return;
  const oscuro = temaActual() === "dark";
  b.textContent = oscuro ? "☀" : "☾";
  b.title = oscuro ? "Cambiar a tema claro" : "Cambiar a tema oscuro";
  b.setAttribute("aria-label", b.title);
}

// El botón "+ Nuevo" crea la entidad del área activa.
function nuevoDesdeContexto() {
  // En el catálogo, "+ Nuevo" abre la carga rápida: es la que sirve desde el celular.
  if (state.ws === "catalogo") return go("catrapida");
  // Antes, fuera de Presupuestos todo caía en "nuevo contrato", incluso
  // parado en el pipeline de propuestas o en Marketing.
  const NUEVO = { tickets: "tkform/new", propuestas: "propform", presupuestos: "presuform/new",
    contratos: "form/new", marketing: "leadform", equipo: "vndform" };
  return go(NUEVO[state.ws] || "tkform/new");
}

function bindChrome() {
  document.querySelectorAll("#wsSwitch button").forEach((b) => (b.onclick = () => { state.ws = b.dataset.ws; go(WS_ULTIMA[state.ws] || WS_HOME[state.ws]); }));
  document.getElementById("btnNuevo").onclick = nuevoDesdeContexto;
  document.getElementById("btnTema").onclick = alternarTema;
  refrescarBotonTema();
  document.getElementById("btnConfig").onclick = openSetup;
  document.getElementById("setupCancel").onclick = closeSetup;
  document.getElementById("setupSave").onclick = saveSetup;
  document.getElementById("repoName").textContent = `${CFG.owner}/${CFG.dataRepo}`;
  document.getElementById("repoName2").textContent = `${CFG.owner}/${CFG.dataRepo}`;
}

// ============================================================
//  Alertas / cálculos de portfolio
// ============================================================
function calcAlertas() {
  const venc = [], aum = [], pend = [], toma = [];
  for (const c of state.data) {
    if (!ACTIVOS.has(c.estado)) continue;
    // Equipos que entran al contrato y tramos reducidos que terminan: los dos
    // cambian lo que se factura, y si nadie se acuerda se sigue cobrando de menos.
    for (const e of c.equipos || []) {
      const d = daysUntil(parseDate(e.ingreso));
      if (d !== null && d >= 0 && d <= 45) toma.push({ c, tipo: "Toma", fecha: parseDate(e.ingreso), dias: d,
        detalle: `entra ${[e.marca, e.modelo].filter(Boolean).join(" ")}${e.ubicacion ? " (" + e.ubicacion + ")" : ""}` });
    }
    // Una pausa larga es plata que no entra (o servicio que se presta sin
    // cobrar): pasado un mes, se avisa para decidir.
    for (const e of c.equipos || []) {
      const dp = NEXO_ESQUEMA.diasEnPausa(e, new Date().toISOString().slice(0, 10));
      if (dp !== null && dp >= 30) toma.push({ c, tipo: "Pausa", fecha: hoy(), dias: 0,
        detalle: `${[e.marca, e.modelo].filter(Boolean).join(" ")}${e.ubicacion ? " (" + e.ubicacion + ")" : ""} en pausa hace ${dp} días` });
    }
    for (const t of c.economico?.tramos || []) {
      const d = daysUntil(parseDate(t.hasta));
      if (d !== null && d >= 0 && d <= 45) toma.push({ c, tipo: "Canon", fecha: parseDate(t.hasta), dias: d,
        detalle: `termina el tramo de ${money(t.canonMensual, c.economico?.moneda)}${t.motivo ? " · " + t.motivo : ""}` });
    }
    const fin = computeFin(c), dv = daysUntil(fin);
    if (dv !== null && dv <= 30) venc.push({ c, fin, dias: dv });
    const pa = computeProximoAjuste(c), da = daysUntil(pa);
    if (da !== null && da <= 15 && da >= -3) aum.push({ c, fecha: pa, dias: da });
    const p = ajustesPendientes(c);
    if (p.length) pend.push({ c, fechas: p, dias: -daysUntil(p[p.length - 1]) });
  }
  venc.sort((a, b) => a.dias - b.dias);
  aum.sort((a, b) => a.dias - b.dias);
  pend.sort((a, b) => b.dias - a.dias);
  toma.sort((a, b) => a.dias - b.dias);
  return { venc, aum, pend, toma };
}

// ============================================================
//  Vista: Dashboard
// ============================================================
