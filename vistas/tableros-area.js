/**
 * Tableros por área: el general (Inicio) y los propios de Tickets, Propuestas,
 * Equipo y Catálogo. Presupuestos, Contratos y Marketing ya tenían el suyo.
 *
 * El general muestra lo más relevante de cada área y lo que hay que hacer
 * hoy; cada área tiene su tablero con el detalle fino. Los números salen de
 * los mismos datos y funciones que las pantallas de cada área: si un tablero
 * calculara por su cuenta, tarde o temprano dos pantallas darían cifras
 * distintas para lo mismo.
 *
 * Usa las funciones y constantes de app/ (kpi, TK_ESTADOS…) por su nombre y
 * no como `window.x`: una `const` de script no cuelga de window, y el primer
 * intento así tiraba abajo el arranque. Se llaman al dibujar, con todo cargado.
 */
(function (global) {
  "use strict";
  const E = global.NEXO_ESQUEMA;
  const st = () => global.state || {};
  const hoyISO = () => E.hoy();
  /** Días entre dos fechas ISO; null si falta alguna. */
  const dias = (a, b) => {
    if (!a || !b) return null;
    return Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
  };
  const prom = (xs) => (xs.length ? Math.round(xs.reduce((s, x) => s + x, 0) / xs.length) : null);
  const conPais = (lista) => porPaisActivo(lista || []);

  /** Últimos 6 meses como [{ key: "2026-07", label: "jul" }]. */
  function ultimosMeses(n = 6) {
    const out = [];
    const now = new Date();
    for (let i = n - 1; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      out.push({ key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`,
        label: d.toLocaleDateString("es-AR", { month: "short" }) });
    }
    return out;
  }
  const porMes = (lista, leerFecha) => ultimosMeses().map((m) => {
    const n = lista.filter((x) => String(leerFecha(x) || "").slice(0, 7) === m.key).length;
    return { label: m.label, value: n, text: String(n) };
  });
  const contar = (lista, clave, etiquetas) => {
    const c = {};
    for (const x of lista) { const k = clave(x); c[k] = (c[k] || 0) + 1; }
    return Object.entries(c).map(([k, v]) => ({ label: etiquetas?.[k] || k, value: v, text: String(v) }))
      .sort((a, b) => b.value - a.value);
  };
  const cabecera = (kicker, titulo, acento, acciones = "") => `
    <div class="kicker">${kicker}</div>
    <div class="page-head"><h1>${titulo} <span class="accent">${acento}</span></h1>
      ${acciones ? `<div style="display:flex;gap:8px;flex-wrap:wrap">${acciones}</div>` : ""}</div>`;
  const vacioTxt = (t) => `<p class="muted">${t}</p>`;

  // ==========================================================================
  // Cálculos por área (los usa el general y el tablero de cada una)
  // ==========================================================================

  const TIPO_PROP = { mantenimiento: "Mantenimiento", monitoreo: "SaaS Monitoreo", venta: "Venta de equipo" };

  function datosTickets() {
    const tks = conPais(st().tickets);
    const abierto = (t) => TK_ESTADOS.find((e) => e.id === t.estado)?.grupo === "abierto";
    const props = st().propuestas || [];
    // La respuesta al pedido es el primer documento (presupuesto, propuesta o contrato).
    const respuestas = (t) => [
      ...presupuestosDeTicket(t).map((p) => p.fecha),
      ...props.filter((p) => p.ticketId === t.id).map((p) => p.fechas?.creado),
      ...(st().data || []).filter((c) => c.ticketId === t.id).map((c) => c.fechas?.creado || c.vigencia?.inicio),
    ].filter(Boolean).sort();
    const abiertos = tks.filter(abierto);
    const sinRespuesta = abiertos.filter((t) => !respuestas(t).length);
    const hoy = hoyISO();
    const edad = abiertos.map((t) => dias(t.fecha, hoy)).filter((x) => x != null);
    const tResp = tks.map((t) => dias(t.fecha, respuestas(t)[0])).filter((x) => x != null && x >= 0);
    const ganados = tks.filter((t) => t.estado === "ganado").length;
    const perdidos = tks.filter((t) => t.estado === "perdido").length;
    return { tks, abiertos, sinRespuesta, edadProm: prom(edad), tRespProm: prom(tResp),
      ganados, perdidos, winPct: NKPI ? NKPI.pct(ganados, ganados + perdidos) : null };
  }

  function datosPropuestas() {
    const props = conPais(st().propuestas);
    const abiertas = props.filter((p) => ["Borrador", "Enviada"].includes(p.estado));
    // Contratos cargados en borrador antes de que existieran las propuestas:
    // también son acuerdos por cerrar.
    const viejos = conPais(st().data).filter((c) => ["borrador", "enviada", "negociacion"].includes(c.estado));
    const canon = {}, venta = {};
    for (const p of abiertas) {
      const mon = p.economico?.moneda || "USD";
      if (p.tipo === "venta") venta[mon] = (venta[mon] || 0) + (Number(p.economico?.precio) || 0);
      else canon[mon] = (canon[mon] || 0) + (Number(p.economico?.canonMensual) || 0);
    }
    for (const c of viejos) {
      const mon = c.economico?.moneda || "USD";
      canon[mon] = (canon[mon] || 0) + (Number(c.economico?.canonMensual) || 0);
    }
    const aceptadas = props.filter((p) => p.estado === "Aceptada");
    const rechazadas = props.filter((p) => p.estado === "Rechazada");
    const sinFormalizar = typeof propuestasSinContrato === "function" ? propuestasSinContrato().filter((p) => conPais([p]).length) : [];
    const hoy = hoyISO();
    // Enviada y sin respuesta pasada su validez: hay que llamar o reenviar.
    const sinRespuesta = props.filter((p) => p.estado === "Enviada"
      && dias(p.fechas?.ultimoEnvio || p.fechas?.enviado, hoy) > (p.validezDias || 30));
    const ciclo = aceptadas.map((p) => dias(p.fechas?.enviado, p.fechas?.resuelto)).filter((x) => x != null && x >= 0);
    return { props, abiertas, viejos, canon, venta, aceptadas, rechazadas, sinFormalizar, sinRespuesta,
      cicloProm: prom(ciclo),
      aceptPct: NKPI ? NKPI.pct(aceptadas.length, aceptadas.length + rechazadas.length) : null };
  }

  function datosPresupuestos() {
    const presus = conPais(st().presupuestos);
    const abiertos = presus.filter((p) => PRE_ABIERTOS.has(p.estado));
    return { presus, abiertos, enJuego: totalesPorMoneda(abiertos),
      vencidos: presus.filter(presuVencido) };
  }

  function datosContratos() {
    const vig = conPais(st().data).filter((c) => ACTIVOS.has(c.estado));
    const al = calcAlertas();
    const enPais = (x) => conPais([x.c]).length;
    return { vig, mrr: mrrPorMoneda(vig), venc: al.venc.filter(enPais), aum: al.aum.filter(enPais),
      pend: al.pend.filter(enPais) };
  }

  function datosMarketing() {
    const leads = st().leads || [];
    const hoy = hoyISO();
    const activos = leads.filter((l) => !["Calificado", "Convertido", "Descartado"].includes(l.estado));
    const mes = hoy.slice(0, 7);
    return { leads, activos,
      delMes: leads.filter((l) => String(l.fechaCaptura || "").slice(0, 7) === mes).length,
      atrasados: activos.filter((l) => l.proximoToque && l.proximoToque < hoy).length,
      convertidos: leads.filter((l) => l.ticketId).length };
  }

  function datosCatalogo() {
    const C = global.NEXO_CATALOGO_PARTES;
    const items = st().catalogo || [];
    return { items, res: C ? C.resumen(items) : { total: 0, enWeb: 0, enStock: 0, aPedido: 0, pendientes: 0, sinFoto: 0, porTipo: {} } };
  }

  // ==========================================================================
  // Inicio: lo más relevante de cada área
  // ==========================================================================

  function tarjetaArea(titulo, ruta, filas, aviso) {
    return `<div class="card area-card">
      <h3><a href="#${ruta}">${titulo}</a></h3>
      <dl class="area-nums">${filas.map(([n, l]) => `<div><dt>${l}</dt><dd>${n}</dd></div>`).join("")}</dl>
      ${aviso ? `<p class="area-aviso">${aviso}</p>` : ""}
      <a class="area-ir" href="#${ruta}">Ver tablero →</a>
    </div>`;
  }

  function renderInicio() {
    const el = document.getElementById("view-inicio");
    const tk = datosTickets(), pr = datosPropuestas(), pe = datosPresupuestos();
    const co = datosContratos(), mk = datosMarketing(), ca = datosCatalogo();
    const com = global.resumenComisiones ? global.resumenComisiones() : null;
    const txt = (m) => moneyMapa(m);

    // Lo que hay que hacer: de cada área, lo que se pierde si nadie lo mira.
    const pendientes = [
      [tk.sinRespuesta.length, "tickets sin ningún documento", "tickets"],
      [pr.sinRespuesta.length, "propuestas enviadas sin respuesta pasada su validez", "propuestas"],
      [pr.sinFormalizar.length, "propuestas aceptadas sin contrato o presupuesto", "pipeline"],
      [pe.vencidos.length, "presupuestos con la validez vencida", "presupuestos"],
      [co.pend.length, "contratos con ajustes de canon sin registrar", "dashboard"],
      [co.venc.length, "contratos que vencen en 30 días", "agenda"],
      [com?.alertas || 0, "comisiones para revisar", "comisiones"],
      [mk.atrasados, "leads con el toque atrasado", "semana"],
      [ca.res.pendientes, "ítems del catálogo sin auditar", "catauditoria"],
    ].filter(([n]) => n > 0);

    el.innerHTML = `
      ${cabecera("Área comercial", "Resumen", "general")}
      ${barraPais()}
      <div class="card alert-panel">
        <h3>🔔 Para hacer</h3>
        ${pendientes.length ? pendientes.map(([n, t, r]) => `<div class="alert-row" onclick="location.hash='${r}'" style="cursor:pointer">
          <span class="tag pend">${n}</span> ${t} <span style="flex:1"></span><span class="muted">ver →</span></div>`).join("")
          : vacioTxt("Nada pendiente. ✅")}
      </div>
      <div class="area-grid">
        ${tarjetaArea("Tickets", "tktablero", [
          [tk.abiertos.length, "abiertos"],
          [tk.sinRespuesta.length, "sin respuesta"],
          [tk.tRespProm == null ? "—" : `${tk.tRespProm} d`, "a primera respuesta"]])}
        ${tarjetaArea("Propuestas", "proptablero", [
          [pr.abiertas.length + pr.viejos.length, "abiertas"],
          [`${txt(pr.canon)}/mes`, "canon en juego"],
          [txt(pr.venta), "ventas en juego"]],
          pr.sinFormalizar.length ? `${pr.sinFormalizar.length} aceptada(s) sin formalizar` : "")}
        ${tarjetaArea("Presupuestos", "ptablero", [
          [pe.abiertos.length, "abiertos"],
          [textoMonedas(pe.enJuego), "en juego (anualizado)"],
          [pe.vencidos.length, "validez vencida"]])}
        ${tarjetaArea("Contratos", "dashboard", [
          [co.vig.length, "vigentes"],
          [txt(co.mrr), "MRR"],
          [co.venc.length, "vencen en 30 días"]],
          co.pend.length ? `${co.pend.length} con ajustes sin registrar` : "")}
        ${com ? tarjetaArea("Equipo", "eqtablero", [
          [txt(com.totales.ACobrar) , "comisión a pagar"],
          [txt(com.totales.Devengada), "ganada, sin liberar"],
          [com.operaciones, "operaciones con comisión"]],
          com.alertas ? `${com.alertas} comisión(es) para revisar` : "") : ""}
        ${tarjetaArea("Marketing", "mktablero", [
          [mk.activos.length, "leads en secuencia"],
          [mk.delMes, "leads nuevos este mes"],
          [mk.convertidos, "convertidos a ticket"]],
          mk.atrasados ? `${mk.atrasados} toque(s) atrasado(s)` : "")}
        ${tarjetaArea("Catálogo", "cattablero", [
          [ca.res.total, "ítems cargados"],
          [ca.res.enStock, "en stock propio"],
          [ca.res.enWeb, "publicados en la web"]],
          ca.res.pendientes ? `${ca.res.pendientes} sin auditar` : "")}
      </div>`;
  }

  // ==========================================================================
  // Tablero de Tickets
  // ==========================================================================

  function renderTkTablero() {
    const el = document.getElementById("view-tktablero");
    const d = datosTickets();
    const hoy = hoyISO();
    const viejos = d.sinRespuesta.slice().sort((a, b) => String(a.fecha).localeCompare(String(b.fecha))).slice(0, 8);
    const porEstado = TK_ESTADOS.map((e) => {
      const n = d.tks.filter((t) => t.estado === e.id).length;
      return { label: e.label, value: n, text: String(n) };
    });
    const porTipo = contar(d.tks, (t) => t.tipoPedido || "otro", TK_TIPO_PEDIDO);
    el.innerHTML = `
      ${cabecera("Pedidos de cliente", "Tablero de", "tickets",
        st().soloLectura ? "" : `<a class="btn primary" href="#tkform/new">+ Nuevo ticket</a>`)}
      ${barraPais()}
      <div class="grid-kpi">
        ${kpi("Abiertos", d.abiertos.length, `${d.tks.length} en total`)}
        ${kpi("Sin respuesta", d.sinRespuesta.length, "sin ningún documento", d.sinRespuesta.length ? "warn" : "")}
        ${kpi("Antigüedad", d.edadProm == null ? "—" : `${d.edadProm} d`, "promedio de los abiertos")}
        ${kpi("Primera respuesta", d.tRespProm == null ? "—" : `${d.tRespProm} d`, "del pedido al primer documento")}
        ${kpi("Ganados", d.winPct == null ? "—" : `${d.winPct}%`, `${d.ganados}✓ / ${d.perdidos}✕`)}
      </div>
      ${viejos.length ? `<div class="card alert-panel">
        <h3>⏳ Esperando respuesta <span class="muted" style="font-weight:400">· los más viejos</span></h3>
        ${viejos.map((t) => `<div class="alert-row" onclick="location.hash='tkdetalle/${t.id}'" style="cursor:pointer">
          <span class="tag pend">${dias(t.fecha, hoy) ?? "—"} d</span>
          <b>${esc(t.numero)}</b> · ${esc(t.cliente?.nombreComercial || "—")}
          <span style="flex:1"></span><span class="muted">${esc(TK_TIPO_PEDIDO[t.tipoPedido] || "")}</span></div>`).join("")}
      </div>` : ""}
      <div class="dir-2col">
        <div class="card"><h3>Tickets por mes <span class="muted" style="font-weight:400">· últimos 6</span></h3>
          ${chartColumns(porMes(d.tks, (t) => t.fecha))}</div>
        <div class="card"><h3>Por estado</h3>
          ${d.tks.length ? chartColumns(porEstado) : vacioTxt("Sin tickets todavía.")}</div>
      </div>
      <div class="card"><h3>Qué piden</h3>
        ${porTipo.length ? `<div class="chart-donut-row">${chartDonut(porTipo, { centro: String(d.tks.length) })}${chartLegend(porTipo)}</div>`
          : vacioTxt("Sin tickets todavía.")}</div>`;
  }

  // ==========================================================================
  // Tablero de Propuestas
  // ==========================================================================

  function renderPropTablero() {
    const el = document.getElementById("view-proptablero");
    const d = datosPropuestas();
    const txt = (m) => moneyMapa(m);
    const porTipo = contar(d.abiertas, (p) => p.tipo || "mantenimiento", TIPO_PROP);
    const fila = (p, extra) => {
      const cli = (st().clientes || []).find((c) => c.id === p.clienteId)?.nombreComercial || "—";
      return `<div class="alert-row" onclick="location.hash='propdetalle/${esc(p.id)}'" style="cursor:pointer">
        <b>${esc(p.numero)}</b> · ${esc(cli)} <span class="muted">· ${esc(TIPO_PROP[p.tipo] || "Mantenimiento")}</span>
        <span style="flex:1"></span><span class="muted">${extra}</span></div>`;
    };
    el.innerHTML = `
      ${cabecera("Acuerdos y ventas con plan de pago", "Tablero de", "propuestas",
        `<a class="btn" href="#pipeline">Ver pipeline</a>${st().soloLectura ? "" : `<a class="btn primary" href="#propform">+ Nueva propuesta</a>`}`)}
      ${barraPais()}
      <div class="grid-kpi">
        ${kpi("Abiertas", d.abiertas.length + d.viejos.length, "en borrador o enviadas")}
        ${kpi("Canon en juego", `${txt(d.canon)}/mes`, "mantenimiento y monitoreo")}
        ${kpi("Ventas en juego", txt(d.venta), "equipos con plan de pago")}
        ${kpi("Aceptación", d.aceptPct == null ? "—" : `${d.aceptPct}%`, `${d.aceptadas.length}✓ / ${d.rechazadas.length}✕`)}
        ${kpi("Ciclo de cierre", d.cicloProm == null ? "—" : `${d.cicloProm} d`, "del envío a la aceptación")}
      </div>
      ${d.sinFormalizar.length || d.sinRespuesta.length ? `<div class="card alert-panel">
        ${d.sinFormalizar.length ? `<h3>✍ Aceptadas sin formalizar</h3>
          ${d.sinFormalizar.map((p) => fila(p, p.tipo === "venta" ? "falta el presupuesto" : "falta el contrato")).join("")}` : ""}
        ${d.sinRespuesta.length ? `<h3 style="margin-top:${d.sinFormalizar.length ? 16 : 0}px">📞 Enviadas sin respuesta, validez vencida</h3>
          ${d.sinRespuesta.map((p) => fila(p, `enviada ${esc(p.fechas?.ultimoEnvio || p.fechas?.enviado || "")}`)).join("")}` : ""}
      </div>` : ""}
      <div class="dir-2col">
        <div class="card"><h3>Propuestas por mes <span class="muted" style="font-weight:400">· creadas, últimos 6</span></h3>
          ${chartColumns(porMes(d.props, (p) => p.fechas?.creado))}</div>
        <div class="card"><h3>Abiertas por tipo</h3>
          ${porTipo.length ? `<div class="chart-donut-row">${chartDonut(porTipo, { centro: String(d.abiertas.length) })}${chartLegend(porTipo)}</div>`
            : vacioTxt("Ninguna propuesta abierta.")}</div>
      </div>`;
  }

  // ==========================================================================
  // Tablero de Equipo
  // ==========================================================================

  function renderEqTablero() {
    const el = document.getElementById("view-eqtablero");
    const com = global.resumenComisiones ? global.resumenComisiones() : null;
    const vnd = st().vendedores || [];
    const activos = vnd.filter((v) => v.estado !== "Inactivo");
    const txt = (m) => moneyMapa(m);
    // Las barras son en dólares, como el resto de los gráficos: lo que esté en
    // otra moneda se lista en el texto, no se suma.
    const personas = com ? Object.entries(com.porPersona)
      .map(([n, m]) => ({ n, usd: m.USD || 0, txt: txt(m) })).sort((a, b) => b.usd - a.usd) : [];
    const max = Math.max(0, ...personas.map((p) => p.usd));
    el.innerHTML = `
      ${cabecera("Equipo comercial", "Tablero del", "equipo",
        `<a class="btn" href="#vendedores">Vendedores</a><a class="btn" href="#comisiones">Comisiones</a>`)}
      ${com ? `<div class="grid-kpi">
        ${kpi("Vendedores activos", activos.length, `${vnd.length} en el legajo`)}
        ${kpi("Prevista", txt(com.totales.Prevista), "operaciones abiertas")}
        ${kpi("Ganada", txt(com.totales.Devengada), "falta que el cliente pague")}
        ${kpi("A pagar", txt(com.totales.ACobrar), "el cliente ya pagó", Object.keys(com.totales.ACobrar).length ? "warn" : "")}
        ${kpi("Pagada", txt(com.totales.Pagada), "histórico")}
      </div>
      ${com.alertas ? `<div class="card" style="margin:14px 0;border-left:4px solid var(--orange)">
        <b>⚠ ${com.alertas} comisión(es) para revisar</b> · sin reclamar, sin cobro o sin marcar.
        <a href="#comisiones">Ver comisiones</a></div>` : ""}
      <div class="card"><h3>Comisión por persona <span class="muted" style="font-weight:400">· sin anuladas</span></h3>
        ${personas.length ? personas.map((p) => `<div class="bar-row"><div class="bar-lb">${esc(p.n)}</div>
          <div class="bar-track"><div class="bar-fill" style="width:${max ? Math.max(2, Math.round(p.usd / max * 100)) : 2}%"></div></div>
          <div class="bar-val">${p.txt}</div></div>`).join("") : vacioTxt("Todavía no hay comisiones marcadas.")}
        <p class="muted" style="font-size:12.5px;margin:10px 0 0">Para saber si un cliente es nuevo hace falta todo el historial: los números finos están en <a href="#comisiones">Comisiones</a>, que lo carga.</p>
      </div>` : `<div class="grid-kpi">${kpi("Vendedores activos", activos.length, `${vnd.length} en el legajo`)}</div>`}`;
  }

  // ==========================================================================
  // Tablero de Catálogo
  // ==========================================================================

  function renderCatTablero() {
    const el = document.getElementById("view-cattablero");
    const { items, res } = datosCatalogo();
    const C = global.NEXO_CATALOGO_PARTES;
    const porTipo = Object.entries(res.porTipo).map(([k, v]) => ({ label: k || "Sin tipo", value: v, text: String(v) }))
      .sort((a, b) => b.value - a.value);
    const disp = contar(items, (x) => x.disponibilidad || "—", C?.DISPONIBILIDAD_TEXTO || {});
    el.innerHTML = `
      ${cabecera("Partes y equipos a la venta", "Tablero del", "catálogo",
        st().soloLectura ? "" : `<a class="btn primary" href="#catrapida">📷 Carga rápida</a><a class="btn" href="#catauditoria">Auditoría</a>`)}
      <div class="grid-kpi">
        ${kpi("Ítems cargados", res.total, "en el inventario")}
        ${kpi("Stock propio", res.enStock, "disponible ya")}
        ${kpi("A pedido", res.aPedido, "se consigue a terceros")}
        ${kpi("En la web", res.enWeb, "publicados")}
        ${kpi("Sin auditar", res.pendientes, res.pendientes ? "revisar" : "todo confirmado", res.pendientes ? "warn" : "")}
        ${kpi("Publicados sin foto", res.sinFoto, "se ven con un ícono genérico", res.sinFoto ? "warn" : "")}
      </div>
      <div class="dir-2col">
        <div class="card"><h3>Por tipo</h3>
          ${porTipo.length ? `<div class="chart-donut-row">${chartDonut(porTipo, { centro: String(res.total) })}${chartLegend(porTipo)}</div>`
            : vacioTxt("El catálogo está vacío.")}</div>
        <div class="card"><h3>Por disponibilidad</h3>
          ${disp.length ? chartColumns(disp) : vacioTxt("El catálogo está vacío.")}</div>
      </div>`;
  }

  global.NEXO_VISTAS = global.NEXO_VISTAS || {};
  Object.assign(global.NEXO_VISTAS, {
    inicio: renderInicio,
    tktablero: renderTkTablero,
    proptablero: renderPropTablero,
    eqtablero: renderEqTablero,
    cattablero: renderCatTablero,
  });
})(typeof window !== "undefined" ? window : globalThis);
