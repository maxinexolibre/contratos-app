/**
 * Propuestas comerciales: la primera de las dos etapas del contrato.
 *
 * La propuesta vende la idea de trabajar con Nexolibre —plan, equipos,
 * cobertura y canon— sin cláusulas legales. Cuando el cliente acepta, se
 * redacta el contrato, que es un registro aparte y enlazado.
 *
 * Separarlas permite medir algo que antes era invisible: cuántas propuestas
 * hacen falta por cada contrato y cuánto tarda una en convertirse. Con un
 * registro único, una propuesta rechazada y un contrato sin firmar eran
 * indistinguibles.
 */
(function (global) {
  "use strict";

  const E = global.NEXO_ESQUEMA;
  const R = global.NEXO_REGLAS;
  const P = global.NEXO_PERMISOS;
  const T = global.NEXO_TABLA;
  const K = global.NEXO_KPI;

  const esc = (s) => String(s ?? "").replace(/[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const num = (n, d = 0) => (n === null || n === undefined ? "—"
    : Number(n).toLocaleString("es-AR", { minimumFractionDigits: d, maximumFractionDigits: d }));
  const SIM = { USD: "US$", ARS: "$", CLP: "CLP$", COP: "COP$", UYU: "$U", UF: "UF" };
  const money = (v, m = "USD") => (v === null || v === undefined ? "—" : `${SIM[m] || m} ${num(v)}`);

  const propuestas = () => global.state?.propuestas || [];
  const contratos = () => global.state?.data || [];
  const clientes = () => global.state?.clientes || [];
  const rol = () => global.state?.rol || "admin";

  const filtro = () => (global.state.filtroProp = global.state.filtroProp ||
    { pais: "", mes: "", estado: "", q: "", pagina: 1 });

  const nombreCliente = (id) => (clientes().find((c) => c.id === id)?.nombreComercial) || "—";
  const CAT = () => global.NEXO_CATALOGO;


  async function guardar(registro, mensaje) {
    const normalizado = E.ENTIDADES.propuestas.normalizar(registro);
    const anterior = propuestas().find((x) => x.id === normalizado.id) || null;
    const ctx = {
      rol: rol(), usuario: global.state?.user || "",
      propuestas: propuestas(), contratos: contratos(), clientes: clientes(),
    };
    try {
      R.validar("propuestas", anterior ? "editar" : "crear", normalizado, anterior, ctx);
    } catch (e) {
      global.toast(e.sugerencia ? `${e.message} — ${e.sugerencia}` : e.message, true, true);
      return false;
    }
    global.state.propuestas = [
      ...propuestas().filter((x) => x.id !== normalizado.id), normalizado];
    await global.persist(mensaje, "propuestas", normalizado);
    return true;
  }

  // ==========================================================================
  // Listado
  // ==========================================================================

  function renderPropuestas() {
    const f = filtro();
    const todas = propuestas();

    const filtradas = T.filtrar(todas, f, {
      pais: (p) => p.pais,
      fecha: (p) => p.fechas.creado,
      estado: (p) => p.estado,
      texto: (p) => `${p.numero} ${p.numeroLegado} ${nombreCliente(p.clienteId)}`,
    }).sort((a, b) => (b.fechas.creado || "").localeCompare(a.fechas.creado || ""));

    const pag = T.paginar(filtradas, f.pagina);

    // Conversión: de las resueltas, cuántas se aceptaron. Es el número que
    // justifica separar las dos etapas.
    const resueltas = todas.filter((p) => ["Aceptada", "Rechazada"].includes(p.estado));
    const aceptadas = todas.filter((p) => p.estado === "Aceptada");
    // Una venta aceptada espera su presupuesto; las otras, su contrato.
    const sinContrato = aceptadas.filter((p) => (p.tipo === "venta" ? !p.presupuestoId : !p.contratoId));

    document.getElementById("view-propuestas").innerHTML = `
      <div style="display:flex; align-items:center; gap:12px; flex-wrap:wrap">
        <div style="flex:1">
          <div class="kicker">Etapa 1 · comercial</div>
          <h1>Pro<span class="hl">puestas</span></h1>
        </div>
        ${P.puede(rol(), "propuestas", "crear")
          ? `<a class="btn primary" href="#propform">+ Nueva propuesta</a>` : ""}
      </div>

      <p class="muted" style="max-width:74ch">
        La propuesta ofrece el plan, los equipos alcanzados, la cobertura y el canon.
        Cuando el cliente acepta se redacta el <b>contrato</b>, con las cláusulas.
      </p>

      <div class="grid-kpi" style="margin:18px 0">
        <div class="kpi">
          <div class="label">Abiertas</div>
          <div class="num num-lg">${todas.filter((p) => ["Borrador", "Enviada"].includes(p.estado)).length}</div>
          <div class="sub">borrador + enviadas</div>
        </div>
        <div class="kpi">
          <div class="label">Conversión</div>
          <div class="num num-lg">${K.pct(aceptadas.length, resueltas.length) ?? "—"}${resueltas.length ? "%" : ""}</div>
          <div class="sub">${aceptadas.length} de ${resueltas.length} resueltas</div>
        </div>
        <div class="kpi${sinContrato.length ? " warn" : ""}">
          <div class="label">Aceptadas sin formalizar</div>
          <div class="num num-lg">${sinContrato.length}</div>
          <div class="sub">esperan contrato o presupuesto</div>
        </div>
        <div class="kpi">
          <div class="label">Canon propuesto</div>
          <div class="num num-md">${K.textoMonedas(K.porMoneda(
            // El canon vive dentro de `economico`: se aplana antes de sumar,
            // porque leerlo de la raíz da undefined y el total sale en cero.
            todas.filter((p) => ["Borrador", "Enviada"].includes(p.estado) && p.tipo !== "venta")
              .map((p) => ({ monto: p.economico.canonMensual, moneda: p.economico.moneda })),
            "monto", "moneda"))}</div>
          <div class="sub">/mes en juego</div>
        </div>
      </div>

      <div class="table-tools" style="margin-bottom:14px">
        <input type="search" id="propQ" placeholder="Buscar cliente o N.º…" value="${esc(f.q)}" />
        <select id="propEstado">
          <option value="">Todos los estados</option>
          ${E.PROPUESTA_ESTADO.map((s) =>
            `<option value="${s}"${f.estado === s ? " selected" : ""}>${s}</option>`).join("")}
        </select>
        <select id="propPais">
          <option value="">Todos los países</option>
          ${E.PAIS.map((p) =>
            `<option value="${p}"${f.pais === p ? " selected" : ""}>${esc(E.PAIS_NOMBRE[p])}</option>`).join("")}
        </select>
        <select id="propMes">
          <option value="">Todos los meses</option>
          ${T.mesesDisponibles(todas, (p) => p.fechas.creado).map((m) =>
            `<option value="${m}"${f.mes === m ? " selected" : ""}>${esc(T.etiquetaMes(m))}</option>`).join("")}
        </select>
        ${T.hayFiltro(f) ? `<button class="btn sm ghost" onclick="limpiarFiltroProp()">✕ Limpiar</button>` : ""}
        <button class="btn sm" onclick="exportarPropuestasCSV()">⬇ CSV</button>
      </div>

      ${sinContrato.length ? `<div class="card interno" style="margin-bottom:16px">
        <b>${sinContrato.length} propuesta(s) aceptadas sin formalizar</b> (contrato o, si es una venta, presupuesto).
        ${sinContrato.some((p) => p.esquemaAnterior)
          ? `Incluye registros del esquema anterior, donde una misma ficha hacía de
             propuesta y de contrato. Están operando sin documento formal.`
          : ""}
      </div>` : ""}

      ${filtradas.length ? `<div style="overflow-x:auto"><table class="data">
        <thead><tr>
          <th>N.º</th><th>Cliente</th><th>País</th><th>Creada</th>
          <th class="num">Canon / precio</th><th>Estado</th><th>Formalización</th>
        </tr></thead>
        <tbody>${pag.filas.map((p) => `<tr onclick="location.hash='propdetalle/${esc(p.id)}'">
          <td><b>${esc(p.numero)}</b>${p.tipo === "monitoreo" ? ` <span class="pill" title="SaaS de Gestión y Monitoreo Cryo">SaaS</span>` : ""}${p.tipo === "venta" ? ` <span class="pill" title="Venta de equipo con plan de pago">Venta</span>` : ""}${p.version > 1 ? ` <span class="pill" title="Versión de la negociación">v${p.version}</span>` : ""}${p.numeroLegado
            ? `<br><span class="muted" style="font-size:11px">antes ${esc(p.numeroLegado)}</span>` : ""}</td>
          <td>${esc(nombreCliente(p.clienteId))}</td>
          <td><span class="pill">${esc(p.pais)}</span></td>
          <td>${esc(p.fechas.creado || "—")}</td>
          <td class="num">${p.tipo === "venta"
            ? `${money(p.economico.precio, p.economico.moneda)}${E.planPagoVenta(p).cuotas ? `<br><span class="muted" style="font-size:11px">${E.planPagoVenta(p).cuotas} cuotas</span>` : ""}`
            : `${money(p.economico.canonMensual, p.economico.moneda)}<span class="muted">/mes</span>`}</td>
          <td><span class="pill">${esc(p.estado)}</span>${p.esquemaAnterior
            ? ` <span class="muted" title="Registro del esquema anterior: aceptada y operando, sin contrato redactado">histórico</span>` : ""}</td>
          <td>${p.contratoId
            ? `<span class="muted">${esc(numeroContrato(p.contratoId))}</span>`
            : p.presupuestoId ? `<span class="muted">${esc(numeroPresupuesto(p.presupuestoId))}</span>`
            : (p.estado === "Aceptada" ? `<span class="muted">pendiente</span>` : "—")}</td>
        </tr>`).join("")}</tbody>
      </table></div>
      ${T.pie(pag, "irPaginaProp", T.describirFiltro(f, todas.length))}`
        : `<p class="muted">${T.hayFiltro(f)
            ? "Ninguna propuesta coincide con el filtro."
            : "Todavía no hay propuestas cargadas."}</p>`}
    `;

    const bind = (id, campo) => {
      const el = document.getElementById(id);
      if (!el) return;
      el[id === "propQ" ? "oninput" : "onchange"] = (e) => {
        f[campo] = e.target.value; f.pagina = 1; global.redibujarConFoco(renderPropuestas);
      };
    };
    bind("propQ", "q"); bind("propEstado", "estado");
    bind("propPais", "pais"); bind("propMes", "mes");
  }

  const numeroContrato = (id) => (contratos().find((c) => c.id === id)?.numero) || id;
  const presupuestos = () => global.state?.presupuestos || [];
  const numeroPresupuesto = (id) => (presupuestos().find((x) => x.id === id)?.numero) || id;

  // ==========================================================================
  // Detalle
  // ==========================================================================

  function renderPropDetalle(id) {
    const p = propuestas().find((x) => x.id === id);
    if (!p) { global.go("propuestas"); return; }
    const contrato = p.contratoId ? contratos().find((c) => c.id === p.contratoId) : null;
    const puedeEditar = P.puedeSobre(rol(), "propuestas", "editar", p, global.state?.user);

    document.getElementById("view-propdetalle").innerHTML = `
      <a href="#propuestas" class="muted">← Propuestas</a>
      <div style="display:flex; align-items:center; gap:12px; flex-wrap:wrap; margin-top:8px">
        <div style="flex:1">
          <div class="kicker">Propuesta · ${esc(E.PAIS_NOMBRE[p.pais] || p.pais)}</div>
          <h1>${esc(p.numero)}${p.version > 1 ? ` <span class="muted" style="font-size:.55em">versión ${p.version}</span>` : ""}</h1>
          <p class="muted" style="margin:4px 0 0">
            ${esc(nombreCliente(p.clienteId))}
            ${p.numeroLegado ? ` · circuló como ${esc(p.numeroLegado)}` : ""}
          </p>
        </div>
        <button class="btn primary" onclick="verDocumento('propuesta','${esc(p.id)}')">👁 Ver propuesta</button>
        ${p.tipo === "monitoreo" || p.tipo === "venta"
          ? `<button class="btn" onclick="descargarPDF('propuesta','${esc(p.id)}')" title="En el cuadro de impresión elegí «Guardar como PDF»">⬇ PDF</button>` : ""}
        ${p.tipo === "venta" ? `<button class="btn" onclick="generarPropuestaVentaDocx('${esc(p.id)}')" title="Descarga un .docx editable en Word">⬇ .docx</button>`
          : p.tipo === "monitoreo" ? ""
          : `<button class="btn" onclick="generarPropuestaDocx('${esc(p.id)}')" title="Descarga un .docx editable en Word">⬇ .docx</button>`}
        ${puedeEditar && !["Aceptada", "Rechazada"].includes(p.estado)
          ? `<a class="btn ghost" href="#propform/${esc(p.id)}">Editar</a>` : ""}
        ${accionesEtapa(p, contrato)}
      </div>

      ${p.tipo === "venta" ? (!p.equipos.length || !(p.economico.precio > 0) ? `<div class="card interno" style="margin-top:16px">
        <b>La propuesta sale incompleta.</b> Falta${!p.equipos.length && !(p.economico.precio > 0) ? "n el equipo y el precio"
          : !p.equipos.length ? " el equipo ofrecido" : " el precio"}.
      </div>` : "") : p.tipo === "monitoreo" ? (!p.equipos.length ? `<div class="card interno" style="margin-top:16px">
        <b>Faltan los equipos.</b> El canon del SaaS se aplica por equipo conectado.
      </div>` : "") : !p.plan?.id || !p.equipos.length ? `<div class="card interno" style="margin-top:16px">
        <b>La propuesta sale incompleta.</b> Falta${!p.plan?.id && !p.equipos.length ? "n el plan y los equipos"
          : !p.plan?.id ? " el plan" : "n los equipos"}: el plan arma el alcance y los equipos, el título.
        ${puedeEditar && !["Aceptada", "Rechazada"].includes(p.estado)
          ? `Cargalos desde <a href="#propform/${esc(p.id)}">Editar</a>.` : ""}
      </div>` : ""}

      ${p.esquemaAnterior ? `<div class="card interno" style="margin-top:16px">
        <b>Registro del esquema anterior.</b> Esta propuesta fue aceptada y está
        operando, pero nunca se redactó el contrato con cláusulas: antes una misma
        ficha hacía de las dos cosas. No se le generó un contrato automáticamente
        porque sería fabricar un documento que nadie firmó.
        ${!contrato && puedeEditar
          ? ` Cuando quieras formalizarla, usá <b>Generar contrato</b>.` : ""}
      </div>` : ""}

      ${p.tipo === "venta" ? kpisVenta(p) : `<div class="grid-kpi" style="margin:18px 0">
        <div class="kpi">
          <div class="label">Canon propuesto</div>
          <div class="num num-md">${money(p.economico.canonMensual, p.economico.moneda)}</div>
          <div class="sub">por mes${p.economico.incluyeIVA ? " · IVA incluido" : " + IVA"}${p.tipo === "monitoreo" && canonPorEquipoUnico(p)
            ? ` · ${money(canonPorEquipoUnico(p), p.economico.moneda)} por equipo` : ""}${p.tipo === "monitoreo" && p.economico.implementacion != null
            ? ` · implementación ${p.economico.implementacion ? money(p.economico.implementacion, p.economico.moneda) + " por equipo" : "sin cargo"}` : ""}</div>
        </div>
        <div class="kpi">
          <div class="label">Estado</div>
          <div class="num num-md">${esc(p.estado)}</div>
          <div class="sub">${esc(p.fechas.resuelto || p.fechas.enviado || p.fechas.creado || "")}</div>
        </div>
        <div class="kpi">
          <div class="label">Equipos</div>
          <div class="num num-lg">${p.equipos.length}</div>
          <div class="sub">alcanzados</div>
        </div>
        <div class="kpi">
          <div class="label">Vigencia propuesta</div>
          <div class="num num-lg">${p.vigenciaPropuesta.meses}</div>
          <div class="sub">meses</div>
        </div>
      </div>`}

      ${p.presupuestoId ? `<div class="card" style="margin-bottom:18px">
        <h3>Etapa 2 · presupuesto de venta</h3>
        <p style="margin:8px 0 0">
          <b>${esc(numeroPresupuesto(p.presupuestoId))}</b> · ${esc(presupuestos().find((x) => x.id === p.presupuestoId)?.estado || "")}
          <a class="btn sm ghost" href="#presudetalle/${esc(p.presupuestoId)}" style="margin-left:10px">Ver presupuesto</a>
        </p>
      </div>` : ""}

      ${contrato ? `<div class="card" style="margin-bottom:18px">
        <h3>Etapa 2 · contrato</h3>
        <p style="margin:8px 0 0">
          <b>${esc(contrato.numero)}</b> · ${esc(contrato.estado)}
          <a class="btn sm ghost" href="#detalle/${esc(contrato.id)}" style="margin-left:10px">Ver contrato</a>
        </p>
      </div>` : ""}

      ${renderNegociacion(p)}

      <div class="card">
        <h3>Lo que se ofrece</h3>
        ${p.tipo === "monitoreo" ? `<p style="margin:8px 0 0"><span class="pill-plan">SaaS de Gestión y Monitoreo Cryo</span></p>` : ""}
        ${p.tipo === "venta" ? `<p style="margin:8px 0 0"><span class="pill-plan">Venta de equipo con plan de pago</span></p>` : ""}
        ${p.plan?.id ? `<p style="margin:8px 0 0"><span class="pill-plan">${esc(p.plan.etiquetaPublica
          || CAT().PLANES[p.plan.id]?.etiquetaPublica || p.plan.id)}</span></p>` : ""}
        ${p.equipos.length ? `<table class="data" style="margin-top:12px">
          <thead><tr><th>Equipo</th><th>Marca</th><th>Modalidad</th><th>Ubicación</th></tr></thead>
          <tbody>${p.equipos.map((eq) => `<tr>
            <td>${esc(eq.modelo)}</td><td>${esc(eq.marca)}</td>
            <td>${esc(eq.modalidad)}</td><td>${esc(eq.ubicacion || "—")}${eq.ingreso
              ? `<br><span class="muted" style="font-size:12px">entra el ${esc(fechaCorta(eq.ingreso))}${eq.garantiaHasta ? ` · garantía hasta ${esc(fechaCorta(eq.garantiaHasta))}` : ""}</span>` : ""}</td>
          </tr>`).join("")}</tbody>
        </table>` : `<p class="muted" style="margin-top:12px">Sin equipos cargados.</p>`}
        ${p.tipo === "venta" ? detalleVenta(p) : `<p style="margin-top:14px"><b>Alcance:</b> ${p.tipo === "monitoreo"
          ? "plataforma completa por equipo conectado (criogenia, producción, hallazgos, turnos, benchmarks, metas, worklist, línea de tiempo, multi-sede)."
          : esc(resumenAlcance(p.cobertura || {}, p.equipos))}</p>`}
        ${p.tipo === "monitoreo" && (p.economico.condicionesPrecio || []).length
          ? `<p style="margin-top:8px"><b>Condiciones del precio:</b> ${p.economico.condicionesPrecio.map(esc).join(" · ")}</p>` : ""}
        ${(p.economico.tramos || []).length ? `<p style="margin-top:14px"><b>Canon por tramos:</b>
          ${p.economico.tramos.map((t) => `${esc(rangoTramo(t))}, ${money(t.canonMensual, p.economico.moneda)}/mes${t.motivo ? ` (${esc(t.motivo)})` : ""}`).join("; ")}.
          Fuera de los tramos rige el canon de ${money(p.economico.canonMensual, p.economico.moneda)}.</p>` : ""}
        ${p.notas ? `<p class="muted" style="margin-top:14px"><b>Notas:</b> ${esc(p.notas)}</p>` : ""}
      </div>

      ${global.tarjetaComision ? `<div style="margin-top:18px">${global.tarjetaComision("Propuesta", p.id)}</div>` : ""}

      ${p.motivoRechazo ? `<div class="card" style="margin-top:18px">
        <h3>Motivo del rechazo</h3>
        <p style="margin-top:8px">${esc(p.motivoRechazo)}</p>
      </div>` : ""}
    `;
  }

  /** Lo que mira quien vende: precio, cuánto se financia y en cuántas cuotas. */
  function kpisVenta(p) {
    const plan = E.planPagoVenta(p);
    const mon = p.economico.moneda;
    return `<div class="grid-kpi" style="margin:18px 0">
        <div class="kpi">
          <div class="label">Precio</div>
          <div class="num num-md">${money(plan.precio, mon)}</div>
          <div class="sub">${p.economico.incluyeIVA ? "IVA incluido" : "+ IVA"}</div>
        </div>
        <div class="kpi">
          <div class="label">Financiado</div>
          <div class="num num-md">${plan.pct.financiado == null ? "—" : `${num(plan.pct.financiado, plan.pct.financiado % 1 ? 1 : 0)}%`}</div>
          <div class="sub">${plan.cuotas ? `${plan.cuotas} cuotas de ${money(plan.importeCuota, mon)}` : "sin cuotas"}</div>
        </div>
        <div class="kpi">
          <div class="label">Al inicio</div>
          <div class="num num-md">${money(plan.toma + plan.anticipo, mon)}</div>
          <div class="sub">${[plan.toma ? `toma ${money(plan.toma, mon)}` : "", plan.anticipo ? `anticipo ${money(plan.anticipo, mon)}` : ""].filter(Boolean).join(" · ") || "—"}</div>
        </div>
        <div class="kpi">
          <div class="label">Estado</div>
          <div class="num num-md">${esc(p.estado)}</div>
          <div class="sub">${esc(p.fechas.resuelto || p.fechas.enviado || p.fechas.creado || "")}</div>
        </div>
      </div>
      ${plan.excede ? `<div class="card interno" style="margin-bottom:18px"><b>La toma y el anticipo superan el precio</b> en ${money(plan.excede, mon)}.</div>` : ""}`;
  }

  function detalleVenta(p) {
    const plan = E.planPagoVenta(p);
    const eco = p.economico;
    const mon = eco.moneda;
    const fila = (l, v, pct) => `<tr><td>${l}</td><td class="num">${pct == null ? "" : `${num(pct, pct % 1 ? 1 : 0)}%`}</td><td class="num">${v}</td></tr>`;
    return `<table class="data" style="margin-top:14px">
        <thead><tr><th>Plan de pago</th><th class="num">%</th><th class="num">Importe</th></tr></thead>
        <tbody>
          ${fila("<b>Precio</b>", `<b>${money(plan.precio, mon)}</b>`, null)}
          ${eco.tomaUsado ? fila(`Toma: ${esc(eco.tomaUsado.descripcion || "equipo usado")}`, money(plan.toma, mon), plan.pct.toma) : ""}
          ${plan.anticipo ? fila("Anticipo", money(plan.anticipo, mon), plan.pct.anticipo) : ""}
          ${plan.financiado ? fila(plan.cuotas ? `Financiado: ${plan.cuotas} cuotas sin interés de ${money(plan.importeCuota, mon)}` : "Saldo sin cuotas", money(plan.financiado, mon), plan.pct.financiado) : ""}
        </tbody>
      </table>
      ${eco.garantiaMeses ? `<p style="margin-top:10px"><b>Garantía:</b> ${eco.garantiaMeses} meses.</p>` : ""}
      ${eco.incluye.length ? `<p style="margin-top:8px"><b>Incluye:</b> ${eco.incluye.map(esc).join(" · ")}</p>` : ""}
      ${eco.beneficios.length ? `<p style="margin-top:8px"><b>Otros beneficios:</b> ${eco.beneficios.map(esc).join(" · ")}</p>` : ""}`;
  }

  /** Botones que dependen de en qué etapa está la propuesta. */
  function accionesEtapa(p, contrato) {
    if (!P.puedeSobre(rol(), "propuestas", "editar", p, global.state?.user)) return "";
    if (p.estado === "Borrador") {
      return `<button class="btn primary" onclick="enviarPropuesta('${esc(p.id)}')">Marcar como enviada</button>`;
    }
    if (p.estado === "Enviada") {
      return `<button class="btn primary" onclick="aceptarPropuesta('${esc(p.id)}')">Aceptar</button>
              <button class="btn" onclick="nuevaVersionPropuesta('${esc(p.id)}')" title="El cliente pidió cambios: se guarda esta versión tal como salió y se abre la siguiente">↻ Renegociar · versión ${(p.version || 1) + 1}</button>
              <button class="btn ghost" onclick="rechazarPropuesta('${esc(p.id)}')">Rechazar</button>`;
    }
    if (p.estado === "Aceptada" && p.tipo === "venta") {
      return p.presupuestoId ? ""
        : `<button class="btn primary" onclick="generarPresupuestoVenta('${esc(p.id)}')" title="Formaliza la venta en un presupuesto con estas condiciones">Generar presupuesto</button>`;
    }
    if (p.estado === "Aceptada" && !contrato) {
      return `<button class="btn primary" onclick="generarContrato('${esc(p.id)}')">Generar contrato</button>`;
    }
    return "";
  }

  const fechaCorta = (f) => (f ? f.split("-").reverse().join("/") : "—");
  const rangoTramo = (t) => t.desde && t.hasta ? `del ${fechaCorta(t.desde)} al ${fechaCorta(t.hasta)}`
    : t.desde ? `desde el ${fechaCorta(t.desde)}` : `hasta el ${fechaCorta(t.hasta)}`;

  /** Lo que cambió de una versión a la siguiente, en una línea. */
  function diferencias(a, b) {
    const d = [];
    const ca = Number(a.economico?.canonMensual) || 0, cb = Number(b.economico?.canonMensual) || 0;
    if (ca !== cb) d.push(`canon ${money(ca, a.economico?.moneda)} → ${money(cb, b.economico?.moneda)}`);
    // Venta: lo que se renegocia es el precio y cómo se paga.
    const pa = E.planPagoVenta(a), pb = E.planPagoVenta(b);
    if (pa.precio !== pb.precio) d.push(`precio ${money(pa.precio, a.economico?.moneda)} → ${money(pb.precio, b.economico?.moneda)}`);
    if (pa.toma !== pb.toma) d.push(`toma ${money(pa.toma, a.economico?.moneda)} → ${money(pb.toma, b.economico?.moneda)}`);
    if (pa.anticipo !== pb.anticipo) d.push(`anticipo ${money(pa.anticipo, a.economico?.moneda)} → ${money(pb.anticipo, b.economico?.moneda)}`);
    if (pa.cuotas !== pb.cuotas) d.push(`cuotas ${pa.cuotas} → ${pb.cuotas}`);
    if ((a.economico?.garantiaMeses ?? null) !== (b.economico?.garantiaMeses ?? null)) d.push(`garantía ${a.economico?.garantiaMeses ?? "—"} → ${b.economico?.garantiaMeses ?? "—"} meses`);
    const clave = (e) => [e.marca, e.modelo, e.ubicacion].join("|");
    const ea = new Set((a.equipos || []).map(clave)), eb = new Set((b.equipos || []).map(clave));
    const mas = [...eb].filter((x) => !ea.has(x)).length, menos = [...ea].filter((x) => !eb.has(x)).length;
    if (mas) d.push(`+${mas} equipo${mas > 1 ? "s" : ""}`);
    if (menos) d.push(`−${menos} equipo${menos > 1 ? "s" : ""}`);
    if (JSON.stringify(a.economico?.tramos || []) !== JSON.stringify(b.economico?.tramos || [])) d.push("tramos de canon");
    if ((a.plan?.id || "") !== (b.plan?.id || "")) d.push(`plan ${a.plan?.id || "—"} → ${b.plan?.id || "—"}`);
    if ((a.vigenciaPropuesta?.meses || 0) !== (b.vigenciaPropuesta?.meses || 0)) d.push(`vigencia ${a.vigenciaPropuesta?.meses || "—"} → ${b.vigenciaPropuesta?.meses || "—"} meses`);
    if (JSON.stringify(a.cobertura || {}) !== JSON.stringify(b.cobertura || {})) d.push("cobertura");
    return d.join(" · ") || "sin cambios en las condiciones";
  }

  /** Historial de la negociación: cada vuelta como salió al cliente. */
  function renderNegociacion(p) {
    if (!(p.versiones || []).length) return "";
    const actual = { n: p.version, enviado: p.estado === "Borrador" ? null : p.fechas.ultimoEnvio,
      economico: p.economico, equipos: p.equipos, plan: p.plan, cobertura: p.cobertura,
      vigenciaPropuesta: p.vigenciaPropuesta };
    const todas = [...p.versiones.slice().sort((a, b) => a.n - b.n), actual];
    return `<div class="card" style="margin-bottom:18px">
      <h3>Negociación · ${todas.length} versiones</h3>
      <table class="data" style="margin-top:10px">
        <thead><tr><th>Versión</th><th>Enviada</th><th class="num">${p.tipo === "venta" ? "Precio" : "Canon"}</th><th>Equipos</th><th>Qué cambió</th><th>Por qué</th></tr></thead>
        <tbody>${todas.map((v, i) => `<tr${v === actual ? ' style="font-weight:600"' : ""}>
          <td>v${v.n}${v === actual ? ` <span class="pill">${p.estado === "Aceptada" ? "acuerdo final" : "actual"}</span>` : ""}</td>
          <td>${v.enviado ? esc(fechaCorta(v.enviado)) : '<span class="muted">sin enviar</span>'}</td>
          <td class="num">${money(p.tipo === "venta" ? v.economico?.precio : v.economico?.canonMensual, v.economico?.moneda)}</td>
          <td>${(v.equipos || []).length}</td>
          <td class="muted">${i ? esc(diferencias(todas[i - 1], v)) : "primera versión"}</td>
          <td class="muted">${esc((p.versiones.find((x) => x.n === v.n - 1) || {}).motivo || (i ? "" : "—"))}</td>
        </tr>`).join("")}</tbody>
      </table>
      <p class="muted" style="font-size:12.5px;margin:8px 0 0">«Por qué» es lo que pidió el cliente para pasar a esa versión. Las versiones anteriores quedan congeladas: el documento de cada una se puede reconstruir con lo que dice esta tabla.</p>
    </div>`;
  }

  /**
   * El cliente contraoferta: se congela la versión que salió y se abre la
   * siguiente en borrador para editarla. Es la misma propuesta —mismo número,
   * mismo cliente, misma comisión— en otra vuelta, no una propuesta nueva.
   */
  async function nuevaVersionPropuesta(id) {
    const p = propuestas().find((x) => x.id === id);
    if (!p || p.estado !== "Enviada") return;
    const motivo = prompt(
      `Versión ${(p.version || 1) + 1} de ${p.numero}\n\n¿Qué pidió el cliente o qué se renegocia?\n(Queda en el historial de la negociación.)`);
    if (motivo === null) return;
    const congelada = E.normalizarVersion({
      n: p.version || 1, creado: p.fechas.creado, enviado: p.fechas.ultimoEnvio || p.fechas.enviado,
      cerrado: E.hoy(), usuario: global.state?.user || "", motivo: motivo.trim(),
      economico: structuredClone(p.economico), equipos: structuredClone(p.equipos),
      plan: structuredClone(p.plan), cobertura: structuredClone(p.cobertura),
      vigenciaPropuesta: structuredClone(p.vigenciaPropuesta), validezDias: p.validezDias, notas: p.notas,
    });
    const reg = { ...p, estado: "Borrador", version: (p.version || 1) + 1,
      versiones: [...(p.versiones || []), congelada],
      historialEstados: [...(p.historialEstados || []),
        { estado: "Borrador", fecha: E.hoy(), usuario: global.state?.user || "", nota: `versión ${(p.version || 1) + 1}` }] };
    if (await guardar(reg, `Propuesta ${p.numero} · versión ${reg.version}`)) {
      global.toast(`Versión ${reg.version} abierta · editá las condiciones y volvé a enviarla`);
      global.go("propform/" + p.id);
    }
  }

  // ---- Alcance del servicio ----
  const CHECKS_ALCANCE = [
    ["correctivoManoObra", "Correctivo (mano de obra)"],
    ["soporteRemoto", "Soporte remoto"],
    ["saasMonitoreo", "SaaS Gestión y Monitoreo Cryo (RM)"],
    ["partesIncluidas", "Repuestos incluidos"],
    ["viaticosIncluidos", "Viáticos incluidos"],
    ["enviosRepuestosIncluidos", "Envío de repuestos incluido"],
    ["incluirSLA", "Niveles de servicio (SLA)"],
  ];
  function bloqueAlcance(cov) {
    return `<h3 style="margin-top:14px">Alcance del servicio</h3>
      <p class="muted" style="font-size:13px;margin-top:0">El plan lo precarga; después se ajusta a lo que se negoció. Es lo que lee el cliente en la propuesta.</p>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px">
        <button type="button" class="btn sm" onclick="alcanceDesdePlan()">↻ Cargar desde el plan</button>
        <button type="button" class="btn sm" onclick="alcanceSoloManoObra()">Solo mano de obra</button>
      </div>
      <div class="form-grid">
        <div class="field"><label for="pfcPrev">Preventivos por año</label>
          <input type="number" min="0" id="pfcPrev" value="${esc(cov.preventivoInspeccionesAnuales ?? "")}" placeholder="0 = sin preventivo" /></div>
        <div class="field"><label for="pfcBob">Reparaciones de bobinas por año (RM)</label>
          <input id="pfcBob" value="${esc(cov.reparacionBobinasPorAnio ?? "")}" placeholder="vacío = no incluye · 2 · sin límite" /></div>
        <div class="field"><label for="pfcBobAlc">El cupo de bobinas es…</label>
          <select id="pfcBobAlc"><option value="flota"${cov.bobinasAlcance !== "porEquipo" ? " selected" : ""}>Para toda la flota de RM</option>
            <option value="porEquipo"${cov.bobinasAlcance === "porEquipo" ? " selected" : ""}>Por cada equipo de RM</option></select></div>
      </div>
      <div class="field full"><label for="pfcRep">Reparaciones / partes incluidas <span class="hint">(una por línea)</span></label>
        <textarea id="pfcRep" rows="2" placeholder="Reparaciones electromecánicas de camilla paciente">${esc((cov.reparacionesIncluidas || []).join("\n"))}</textarea></div>
      <div class="check-row" style="margin:8px 0 4px">
        ${CHECKS_ALCANCE.map(([k, l]) => `<label><input type="checkbox" data-cov="${k}" ${(k === "incluirSLA" ? cov[k] !== false : cov[k]) ? "checked" : ""}> ${esc(l)}</label>`).join("")}
      </div>`;
  }
  function leerAlcance() {
    const v = (id) => document.getElementById(id).value.trim();
    const o = {
      preventivoInspeccionesAnuales: v("pfcPrev") === "" ? 0 : Number(v("pfcPrev")),
      reparacionBobinasPorAnio: v("pfcBob"),
      bobinasAlcance: v("pfcBobAlc"),
      reparacionesIncluidas: v("pfcRep").split("\n").map((x) => x.trim()).filter(Boolean),
      relevamientoInicial: document.getElementById("pfRelev").checked,
    };
    document.querySelectorAll("[data-cov]").forEach((c) => (o[c.dataset.cov] = c.checked));
    return o;
  }
  function pintarAlcance(cov) {
    document.getElementById("pfcPrev").value = cov.preventivoInspeccionesAnuales ?? "";
    document.getElementById("pfcBob").value = cov.reparacionBobinasPorAnio ?? "";
    document.getElementById("pfcBobAlc").value = cov.bobinasAlcance === "porEquipo" ? "porEquipo" : "flota";
    document.getElementById("pfcRep").value = (cov.reparacionesIncluidas || []).join("\n");
    document.querySelectorAll("[data-cov]").forEach((c) => (c.checked = c.dataset.cov === "incluirSLA" ? cov.incluirSLA !== false : !!cov[c.dataset.cov]));
  }
  function alcanceDesdePlan() {
    const planId = document.getElementById("pfPlan").value;
    if (!planId) { global.toast("Elegí un plan primero", true, true); return; }
    pintarAlcance({ ...CAT().derivarDePlan(planId, []).cobertura, incluirSLA: true });
    global.toast("Alcance cargado desde el plan");
  }
  function resumenAlcance(cov, equipos = []) {
    const rm = equipos.some((e) => e.modalidad === "MRI");
    const t = [];
    if (Number(cov.preventivoInspeccionesAnuales)) t.push(`${cov.preventivoInspeccionesAnuales} preventivos/año`);
    if (cov.correctivoManoObra) t.push("correctivo (mano de obra)");
    if (rm && cov.reparacionBobinasPorAnio) t.push(`bobinas: ${cov.reparacionBobinasPorAnio}${cov.bobinasAlcance === "porEquipo" ? " por equipo" : ""}`);
    if (cov.soporteRemoto) t.push("soporte remoto");
    if (rm && cov.saasMonitoreo) t.push("monitoreo Cryo");
    t.push(cov.partesIncluidas ? "repuestos incluidos" : "repuestos no incluidos");
    if ((cov.reparacionesIncluidas || []).length) t.push(`+${cov.reparacionesIncluidas.length} reparación/es de partes`);
    if (cov.viaticosIncluidos) t.push("viáticos incl.");
    return t.join(" · ");
  }

  /** Preventivo + correctivo de mano de obra; sin bobinas, repuestos ni monitoreo. */
  function alcanceSoloManoObra() {
    const prev = Number(document.getElementById("pfcPrev").value) || 2;
    pintarAlcance({ preventivoInspeccionesAnuales: prev, correctivoManoObra: true, soporteRemoto: true,
      reparacionBobinasPorAnio: "", reparacionesIncluidas: [], partesIncluidas: false, saasMonitoreo: false,
      viaticosIncluidos: false, enviosRepuestosIncluidos: false, incluirSLA: true });
  }

  // ==========================================================================
  // Formulario
  // ==========================================================================

  function renderPropForm(id) {
    const p = id ? propuestas().find((x) => x.id === id) : null;
    // Un ticket puede derivar directo en una propuesta (#propform/new/<ticket>),
    // igual que en un presupuesto: el pedido del cliente es el punto de partida
    // de las dos, y sin el vínculo no se sabía de qué pedido salió el acuerdo.
    const tkId = !p ? location.hash.split("/")[2] : null;
    const tk = tkId ? (global.state.tickets || []).find((t) => t.id === tkId) : null;
    const d = p || E.ENTIDADES.propuestas.normalizar({ fechas: { creado: E.hoy() },
      ticketId: tk?.id || null, pais: tk?.pais || undefined });
    const nombreIni = tk?.cliente?.nombreComercial || (nombreCliente(d.clienteId) === "—" ? "" : nombreCliente(d.clienteId));
    const bloqueado = p && ["Aceptada", "Rechazada"].includes(p.estado);

    document.getElementById("view-propform").innerHTML = `
      <a href="#propuestas" class="muted">← Propuestas</a>
      <h1 style="margin-top:8px">${p ? "Editar" : "Nueva"} <span class="hl">propuesta</span></h1>
      ${tk ? `<p class="muted">Desde el ticket <a href="#tkdetalle/${esc(tk.id)}">${esc(tk.numero)}</a></p>` : ""}

      ${bloqueado ? `<div class="card interno" style="margin-top:14px">
        Esta propuesta ya está <b>${esc(p.estado)}</b>. Las resueltas no se editan:
        para cambiar condiciones hay que hacer una propuesta nueva, y así queda
        registro de cuántas hicieron falta.
      </div>` : `
      ${p && p.version > 1 ? `<div class="card interno" style="margin-top:14px">
        Estás editando la <b>versión ${p.version}</b>. La versión ${p.version - 1} quedó guardada tal como salió${(p.versiones || []).slice(-1)[0]?.motivo ? `; el cliente pidió: <i>${esc(p.versiones.slice(-1)[0].motivo)}</i>` : ""}.
      </div>` : ""}
      <div class="card" id="pfCard" data-tipo="${esc(d.tipo || "mantenimiento")}" style="margin-top:16px">
        <div class="form-grid">
          <div class="field"><label for="pfTipo">Qué se propone</label>
            <select id="pfTipo" onchange="document.getElementById('pfCard').dataset.tipo = this.value">
              <option value="mantenimiento"${d.tipo !== "monitoreo" ? " selected" : ""}>Programa de mantenimiento (NexoCare)</option>
              <option value="monitoreo"${d.tipo === "monitoreo" ? " selected" : ""}>SaaS de Gestión y Monitoreo Cryo</option>
              <option value="venta"${d.tipo === "venta" ? " selected" : ""}>Venta de equipo con plan de pago</option>
            </select></div>
        </div>
        <div class="form-grid">
          <div class="field"><label for="pfCliente">Cliente</label>
            <input id="pfCliente" data-autocliente value="${esc(nombreIni)}"
              placeholder="Escribí y elegí de la lista" /></div>
          <div class="field"><label for="pfPais">País</label>
            <select id="pfPais" data-cliente-campo="pais">${E.PAIS.map((x) =>
              `<option value="${x}"${d.pais === x ? " selected" : ""}>${esc(E.PAIS_NOMBRE[x])}</option>`).join("")}</select></div>
          <div class="field"><label for="pfTicket">Ticket vinculado <span class="hint">(pedido del cliente)</span></label>
            <select id="pfTicket">${global.opcionesTicket(nombreIni, d.ticketId, p ? "— sin ticket —" : "— Crear un ticket nuevo al guardar —")}</select>
            <span class="hint" id="pfTicketAviso"></span></div>
        </div>
        <div class="form-grid">
          <div class="field solo-mant"><label for="pfCanon">Canon mensual propuesto (total)</label>
            <input type="number" id="pfCanon" min="0" step="50" value="${d.economico.canonMensual || ""}" />
            <span class="hint" id="pfEquiposSuma">Si cargás el canon en cada equipo, acá va la suma.</span></div>
          <div class="field"><label for="pfMoneda">Moneda</label>
            <select id="pfMoneda">${["USD", "ARS", "UF"].map((x) =>
              `<option value="${x}"${d.economico.moneda === x ? " selected" : ""}>${x}</option>`).join("")}</select></div>
          <div class="field solo-mon"><label for="pfCanonEq">Canon mensual por equipo</label>
            <input type="number" id="pfCanonEq" min="0" step="any" value="${canonPorEquipoUnico(d) ?? ""}" />
            <span class="hint">Se aplica a cada equipo conectado. El total es este valor por la cantidad de equipos.</span></div>
        </div>
        <div class="form-grid solo-mon">
          <div class="field"><label for="pfImpl">Implementación por equipo (pago único)</label>
            <input type="number" id="pfImpl" min="0" step="any" value="${d.economico.implementacion ?? ""}"
              placeholder="Vacío = no se cotiza · 0 = sin cargo" /></div>
          <div class="field"><label for="pfCondPrecio">Condiciones del precio <span class="hint">(una por línea)</span></label>
            <textarea id="pfCondPrecio" rows="2" placeholder="-20% DTO · por equipo abonado">${esc((d.economico.condicionesPrecio || []).join("\n"))}</textarea></div>
        </div>
        <div class="form-grid">
          <div class="field no-venta"><label for="pfMeses">Vigencia propuesta (meses)</label>
            <input type="number" id="pfMeses" min="1" value="${d.vigenciaPropuesta.meses}" /></div>
          <div class="field"><label for="pfValidez">Validez de la propuesta (días)</label>
            <input type="number" id="pfValidez" min="1" value="${d.validezDias}" /></div>
        </div>
        <div class="form-grid">
          <div class="field"><label for="pfReferencia">Valor de referencia (opcional)<span class="hint"> · por equipo, si el canon va por equipo</span></label>
            <input type="number" id="pfReferencia" min="0" step="50" value="${d.economico.valorReferencia ?? ""}"
              placeholder="Precio de lista, si el canon es una condición especial" /></div>
          <div class="field"><label for="pfFormaPago">Forma de pago</label>
            <input id="pfFormaPago" value="${esc(d.economico.formaPago)}" placeholder="Facturación mensual." /></div>
        </div>
        <div class="form-grid">
          <div class="field no-venta"><label for="pfAjuste">Ajuste</label>
            <input id="pfAjuste" value="${esc(d.economico.ajuste)}" placeholder="Anual, según variación de costos." /></div>
          <div class="field"><label for="pfInicio">Inicio estimado <span class="hint solo-venta">· en una venta, la entrega</span></label>
            <input type="date" id="pfInicio" value="${esc(d.vigenciaPropuesta.inicioEstimado || "")}" /></div>
        </div>
        ${bloqueVenta(d)}
        <div class="solo-mant">${global.bloqueTramos ? global.bloqueTramos(d.economico.tramos, "pfTramos") : ""}</div>
        <div class="check-row" style="margin:12px 0 12px">
          <label><input type="checkbox" id="pfIVA" ${d.economico.incluyeIVA ? "checked" : ""}> Los valores incluyen IVA</label>
          <label class="solo-mant"><input type="checkbox" id="pfRelev" ${d.cobertura?.relevamientoInicial !== false ? "checked" : ""}> Relevamiento técnico inicial sin cargo</label>
        </div>

        <div class="solo-mant">
        <h3 style="margin-top:8px">Programa NexoCare</h3>
        <div class="form-grid">
          <div class="field"><label for="pfPlan">Nivel del programa</label>
            <select id="pfPlan"><option value="">— sin nivel —</option>${CAT().PLAN_ORDEN.map((x) =>
              `<option value="${x}"${d.plan?.id === x ? " selected" : ""}>${esc(CAT().PLANES[x].label)} (${esc(CAT().PLANES[x].precioTxt)})</option>`).join("")}</select></div>
          <div class="field"><label for="pfEtiqueta">Etiqueta que ve el cliente</label>
            <input id="pfEtiqueta" value="${esc(d.plan?.etiquetaPublica || "")}" placeholder="Por defecto, la del plan" /></div>
        </div>
        ${bloqueAlcance(d.cobertura || {})}
        </div>

        <h3 style="margin-top:8px"><span class="no-venta">Equipos alcanzados</span><span class="solo-venta">Equipo ofrecido</span></h3>
        <div class="equipos-list" id="pfEquipos" data-total="#pfCanon">${(d.equipos || []).map(filaEquipo).join("")}</div>
        <button type="button" class="btn sm" onclick="const l = document.getElementById('pfEquipos'); l.insertAdjacentHTML('beforeend', filaEquipoProp()); sumarCanonEquipos(l)">+ Equipo</button>

        <div class="field" style="margin-top:14px"><label for="pfNotas">Notas</label>
          <input id="pfNotas" value="${esc(d.notas)}" /></div>
        <p class="muted" style="font-size:13px">
          Las cláusulas no van acá: son parte del contrato.
        </p>
        <div style="display:flex; gap:10px; justify-content:flex-end; margin-top:12px">
          <a class="btn ghost" href="#propuestas">Cancelar</a>
          <button class="btn primary" onclick="guardarPropuesta(${p ? `'${esc(p.id)}'` : "null"})">Guardar</button>
        </div>
      </div>`}
    `;
    // Elegir un plan precarga su alcance; después se ajusta a mano.
    const sp = document.getElementById("pfPlan");
    if (sp) sp.onchange = () => sp.value && alcanceDesdePlan();
    if (global.sumarCanonEquipos) global.sumarCanonEquipos(document.getElementById("pfEquipos"));
    global.conectarSelectorTicket("pfTicket", document.getElementById("pfCliente"), "pfTicketAviso",
      p ? "— sin ticket —" : "— Crear un ticket nuevo al guardar —");
    calcularPlanForm();
  }

  /**
   * Campos de la venta. El saldo financiado no se carga: se muestra lo que
   * queda del precio después de la toma y el anticipo, con su porcentaje.
   */
  function bloqueVenta(d) {
    const eco = d.economico || {};
    const v = (x) => (x == null ? "" : esc(x));
    return `<div class="solo-venta">
      <h3 style="margin-top:8px">Precio y plan de pago</h3>
      <div class="form-grid">
        <div class="field"><label for="pfvPrecio">Precio del equipo</label>
          <input type="number" id="pfvPrecio" min="0" step="any" value="${v(eco.precio)}" oninput="calcularPlanForm()" /></div>
        <div class="field"><label for="pfvAnticipo">Anticipo</label>
          <input type="number" id="pfvAnticipo" min="0" step="any" value="${v(eco.anticipo)}" oninput="calcularPlanForm()" placeholder="Vacío = sin anticipo" /></div>
      </div>
      <div class="form-grid">
        <div class="field"><label for="pfvTomaDesc">Equipo que se toma como parte de pago</label>
          <input id="pfvTomaDesc" value="${v(eco.tomaUsado?.descripcion)}" placeholder="Marca, modelo y campo. Vacío = sin toma" /></div>
        <div class="field"><label for="pfvTomaValor">Valor reconocido por el usado</label>
          <input type="number" id="pfvTomaValor" min="0" step="any" value="${v(eco.tomaUsado?.valor)}" oninput="calcularPlanForm()" /></div>
      </div>
      <div class="form-grid">
        <div class="field"><label for="pfvCuotas">Cuotas sin interés para el saldo</label>
          <input type="number" id="pfvCuotas" min="0" step="1" value="${eco.financiacion?.cuotas || ""}" oninput="calcularPlanForm()" /></div>
        <div class="field"><label for="pfvInicioCuotas">Desde cuándo corren las cuotas</label>
          <input id="pfvInicioCuotas" value="${v(eco.financiacion?.inicio)}" placeholder="a partir de los 30 días de la puesta en marcha" /></div>
      </div>
      <p class="muted" id="pfvResumen" style="margin:4px 0 12px"></p>
      <div class="form-grid">
        <div class="field"><label for="pfvGarantia">Garantía del equipo (meses)</label>
          <input type="number" id="pfvGarantia" min="0" step="1" value="${v(eco.garantiaMeses)}" placeholder="Vacío = no se ofrece" /></div>
        <div class="field"><label for="pfvIva">Alícuota de IVA (%)</label>
          <input type="number" id="pfvIva" min="0" step="0.5" value="${v(eco.ivaPct ?? 21)}" />
          <span class="hint">Pasa al presupuesto de venta. Revisá la que corresponde al equipo.</span></div>
      </div>
      <div class="form-grid">
        <div class="field"><label for="pfvIncluye">Qué incluye la provisión <span class="hint">(una por línea)</span></label>
          <textarea id="pfvIncluye" rows="4" placeholder="Desinstalación y retiro del equipo actual&#10;Traslado, instalación y puesta en marcha&#10;Capacitación de aplicaciones">${esc((eco.incluye || []).join("\n"))}</textarea></div>
        <div class="field"><label for="pfvBeneficios">Otros beneficios <span class="hint">(una por línea; toma, cuotas, anticipo y garantía se escriben solos)</span></label>
          <textarea id="pfvBeneficios" rows="4" placeholder="Primer preventivo sin cargo">${esc((eco.beneficios || []).join("\n"))}</textarea></div>
      </div>
    </div>`;
  }

  /** Lo que queda financiado y los porcentajes, mientras se escribe. */
  function calcularPlanForm() {
    const el = document.getElementById("pfvResumen");
    if (!el) return;
    const n = (id) => document.getElementById(id).value;
    const plan = E.planPagoVenta({ economico: { precio: n("pfvPrecio"), anticipo: n("pfvAnticipo"),
      tomaUsado: { valor: n("pfvTomaValor") }, financiacion: { cuotas: n("pfvCuotas") } } });
    const mon = document.getElementById("pfMoneda")?.value || "USD";
    const pc = (x) => (x == null ? "—" : `${num(x, x % 1 ? 1 : 0)}%`);
    el.innerHTML = !plan.precio ? "Cargá el precio para ver el plan."
      : plan.excede ? `<b style="color:var(--danger,#c0392b)">La toma y el anticipo superan el precio en ${money(plan.excede, mon)}.</b>`
      : `Toma ${pc(plan.pct.toma)} · anticipo ${pc(plan.pct.anticipo)} · <b>financiado ${money(plan.financiado, mon)} (${pc(plan.pct.financiado)})</b>${plan.cuotas
        ? ` en ${plan.cuotas} cuotas de <b>${money(plan.importeCuota, mon)}</b>` : plan.financiado ? " · <b>faltan las cuotas</b>" : ""}`;
  }

  /** El canon por equipo de un SaaS: el que comparten todos los equipos. */
  function canonPorEquipoUnico(p) {
    const v = (p.equipos || []).map((e) => Number(e.canonMensual) || 0).filter((x) => x > 0);
    if (v.length && v.every((x) => x === v[0])) return v[0];
    return !(p.equipos || []).length && Number(p.economico?.canonMensual) > 0 ? Number(p.economico.canonMensual) : null;
  }

  function filaEquipo(e = {}) {
    return `<div class="eq-row">
      <input placeholder="Marca" data-eq="marca" value="${esc(e.marca || "")}">
      <input placeholder="Modelo" data-eq="modelo" value="${esc(e.modelo || "")}">
      <select data-eq="modalidad">${["MRI", "CT"].map((m) =>
        `<option${e.modalidad === m ? " selected" : ""}>${m}</option>`).join("")}</select>
      <input placeholder="Ubicación / sede" data-eq="ubicacion" value="${esc(e.ubicacion || "")}">
      ${global.campoCanonEquipo ? global.campoCanonEquipo(e) : ""}
      ${global.camposIngreso ? global.camposIngreso(e) : ""}
      <button type="button" class="btn sm danger" aria-label="Quitar" title="Quitar" onclick="quitarEquipo(this)">✕</button>
    </div>`;
  }

  async function guardarPropuesta(id) {
    const val = (x) => document.getElementById(x).value.trim();
    const nombre = val("pfCliente");
    if (!nombre) { global.toast("Falta el cliente", true, true); return; }

    // El cliente se resuelve por nombre normalizado; si no existe, se crea.
    const clave = E.claveCliente(nombre);
    let cli = clientes().find((c) => E.claveCliente(c.nombreComercial) === clave);
    // Si viene de documentos anteriores (todavía no está en el padrón), entra
    // con lo que ya se sabía de él y no con el nombre solo.
    const ficha = global.NEXO_CLIENTES.fichasAutocompletar({ tickets: global.state.tickets,
      presupuestos: global.state.presupuestos, data: global.state.data })
      .find((f) => E.claveCliente(f.nombre) === clave);
    if (!cli) {
      const rs = ficha?.bloque.razonesSociales.find((r) => r.principal) || {};
      cli = E.ENTIDADES.clientes.normalizar({
        nombreComercial: nombre, razonSocial: rs.razonSocial || nombre, cuit: rs.cuit || "", alias: [nombre],
        contacto: ficha?.bloque.contacto, localidad: ficha?.bloque.localidad, provincia: ficha?.bloque.provincia,
        pais: ficha?.pais || val("pfPais") });
      global.state.clientes = [...clientes(), cli];
      await global.persist(`Alta cliente ${nombre}`, "clientes", cli);
    }

    const anterior = id ? propuestas().find((x) => x.id === id) : null;

    // Ticket: el elegido, o en un alta uno nuevo, así todo pedido queda en
    // Tickets. Al editar no se crea: sería inventarle un pedido de hoy.
    let ticketId = val("pfTicket") || null;
    if (!ticketId && !id) {
      try {
        const tipoTk = { venta: "equipo", monitoreo: "saas" }[val("pfTipo")] || "servicio";
        const nuevo = await global.crearTicketPara({
          cliente: { nombreComercial: cli.nombreComercial || nombre, contacto: cli.contacto || "",
            razonesSociales: cli.cuit || cli.razonSocial
              ? [{ razonSocial: cli.razonSocial || cli.nombreComercial || "", cuit: cli.cuit || "", domicilio: "", principal: true }] : [] },
          pais: val("pfPais"), tipoPedido: tipoTk,
          descripcion: { venta: "Venta de equipo con plan de pago", monitoreo: "SaaS de Gestión y Monitoreo Cryo" }[val("pfTipo")]
            || "Programa de mantenimiento" });
        ticketId = nuevo.id;
      } catch (e) { global.toast("No se pudo crear el ticket: " + e.message, true, true); return; }
    }

    // Plan y cobertura. La cobertura se deriva del plan sólo cuando el plan
    // cambia (o no había): si se rehiciera en cada guardado, pisaría los
    // ajustes que se hayan hecho a mano sobre una propuesta ya armada.
    const planId = val("pfPlan");
    const planAnt = anterior?.plan || {};
    const modulos = planAnt.modulos || [];
    const plan = planId ? { ...planAnt, id: planId, modulos,
      etiquetaPublica: val("pfEtiqueta") || CAT().PLANES[planId].etiquetaPublica } : {};
    // El alcance se lee de lo que está en pantalla: el plan sólo lo precarga.
    // Antes se derivaba del plan al guardar y no había forma de ofrecer, por
    // ejemplo, sólo mano de obra sin bobinas. Se parte de la cobertura anterior
    // para no perder claves que el formulario no muestra (banco de horas, etc.).
    const cobertura = { ...(anterior?.cobertura || {}), ...leerAlcance() };
    const equipos = [...document.querySelectorAll("#pfEquipos .eq-row")].map((row) => {
      const o = {};
      row.querySelectorAll("[data-eq]").forEach((f) => (o[f.dataset.eq] = f.value.trim()));
      o.canonMensual = Number(o.canonMensual) > 0 ? Number(o.canonMensual) : null;
      return o;
    }).filter((e) => e.marca || e.modelo || e.ubicacion);
    // Con canon por equipo, el total es la suma de los equipos.
    const sumaEquipos = E.canonPorEquipos(equipos);
    const tramos = global.leerTramos ? global.leerTramos("pfTramos") : (anterior?.economico?.tramos || []);
    const errTramo = global.tramosIncoherentes ? global.tramosIncoherentes(tramos) : "";
    if (errTramo) { global.toast(errTramo, true, true); return; }

    // SaaS: un canon por equipo conectado, sin plan ni alcance de
    // mantenimiento. El canon de cada equipo sale del campo único.
    const tipo = ["monitoreo", "venta"].includes(val("pfTipo")) ? val("pfTipo") : "mantenimiento";
    let canonTotal = sumaEquipos ?? val("pfCanon");
    const extraSaaS = {};
    if (tipo === "monitoreo") {
      const porEquipo = Number(val("pfCanonEq")) || 0;
      if (!porEquipo) { global.toast("Falta el canon mensual por equipo", true, true); return; }
      equipos.forEach((e) => (e.canonMensual = porEquipo));
      canonTotal = equipos.length ? E.canonPorEquipos(equipos) : porEquipo;
      extraSaaS.implementacion = val("pfImpl") === "" ? null : Number(val("pfImpl"));
      extraSaaS.condicionesPrecio = val("pfCondPrecio").split("\n").map((x) => x.trim()).filter(Boolean);
    }
    // Venta: sin canon. Precio, toma, anticipo y cuotas; el saldo lo calcula
    // el esquema.
    if (tipo === "venta") {
      equipos.forEach((e) => { e.canonMensual = null; delete e.ingreso; delete e.garantiaHasta; });
      canonTotal = 0;
      const lineas = (x) => val(x).split("\n").map((l) => l.trim()).filter(Boolean);
      Object.assign(extraSaaS, {
        precio: val("pfvPrecio") === "" ? null : Number(val("pfvPrecio")),
        anticipo: val("pfvAnticipo") === "" ? null : Number(val("pfvAnticipo")),
        tomaUsado: val("pfvTomaDesc") || val("pfvTomaValor") !== ""
          ? { descripcion: val("pfvTomaDesc"), valor: Number(val("pfvTomaValor")) || 0 } : null,
        financiacion: { cuotas: Number(val("pfvCuotas")) || 0, inicio: val("pfvInicioCuotas") },
        garantiaMeses: val("pfvGarantia") === "" ? null : Number(val("pfvGarantia")),
        ivaPct: val("pfvIva") === "" ? 21 : Number(val("pfvIva")),
        incluye: lineas("pfvIncluye"), beneficios: lineas("pfvBeneficios"),
      });
    }

    const reg = {
      ...(anterior || {}),
      id: id || undefined,
      numero: anterior?.numero || proximoNumero(),
      clienteId: cli.id,
      ticketId,
      pais: val("pfPais"),
      tipo,
      economico: {
        ...(anterior?.economico || {}),
        canonMensual: canonTotal, moneda: val("pfMoneda"),
        formaPago: val("pfFormaPago"), incluyeIVA: document.getElementById("pfIVA").checked,
        valorReferencia: val("pfReferencia") || null, ajuste: val("pfAjuste"),
        tramos: tipo === "mantenimiento" ? tramos : [],
        ...extraSaaS,
      },
      plan: tipo === "mantenimiento" ? plan : {}, equipos,
      // El contrato que sale de un SaaS cubre solo el monitoreo: sin esto
      // heredaba preventivos o bobinas de una cobertura cargada antes.
      cobertura: tipo === "monitoreo" ? { saasMonitoreo: true } : tipo === "venta" ? {}
        : { ...cobertura, relevamientoInicial: document.getElementById("pfRelev").checked },
      vigenciaPropuesta: { ...(anterior?.vigenciaPropuesta || {}),
        meses: val("pfMeses"), inicioEstimado: val("pfInicio") || null },
      validezDias: val("pfValidez"),
      notas: val("pfNotas"),
      fechas: anterior?.fechas || { creado: E.hoy() },
    };
    const regId = reg.id || (reg.id = E.ENTIDADES.propuestas.normalizar(reg).id);
    if (await guardar(reg, `${id ? "Edita" : "Alta"} propuesta ${reg.numero}`)) {
      const tk = ticketId ? (global.state.tickets || []).find((t) => t.id === ticketId) : null;
      try { await global.marcarTicketRespondido(tk, `Ticket ${tk?.numero}: propuesta ${reg.numero}`); } catch (e) { /* el ticket queda abierto; no frena la propuesta */ }
      // Antes volvía al listado y el documento no aparecía por ningún lado.
      // Se va al detalle, que es donde está el seguimiento, y a una propuesta
      // recién creada se le abre el documento, como hacía el alta vieja.
      global.go("propdetalle/" + regId);
      if (!id) {
        global.toast(`Propuesta ${reg.numero} creada ✓`);
        setTimeout(() => global.verDocumento("propuesta", regId), 300);
      } else {
        global.toast("Propuesta guardada");
      }
    }
  }

  /** Siguiente número de la serie PR, anual y separada de la de contratos. */
  function proximoNumero() {
    const anio = String(new Date().getFullYear());
    const rx = new RegExp(`^PR-${anio}-(\\d{4})$`);
    const max = propuestas().reduce((m, p) => {
      const g = String(p.numero || "").match(rx);
      return g ? Math.max(m, Number(g[1])) : m;
    }, 0);
    return `PR-${anio}-${String(max + 1).padStart(4, "0")}`;
  }

  // ==========================================================================
  // Cambios de etapa
  // ==========================================================================

  async function enviarPropuesta(id) {
    const p = propuestas().find((x) => x.id === id);
    if (!p) return;
    // Al enviar se decide si lleva comisión (ver vistas/comisiones.js).
    // También la venta: sin marca, la propuesta mostraba la comisión en cero
    // hasta que existiera el presupuesto. Al formalizarla, la marca pasa al
    // presupuesto, que es lo que se factura y libera la comisión cuota a cuota.
    if (global.marcarComision &&
        !global.NEXO_COMISIONES.marcaDe("Propuesta", p.id, global.state?.marcasComision) &&
        !(await global.marcarComision("Propuesta", p.id, { alGuardar: "Guardar y enviar" }))) return;
    // El primer envío no se pisa: mide cuánto tardó en convertirse. Cada
    // versión guarda el suyo en `ultimoEnvio`.
    if (await guardar({ ...p, estado: "Enviada",
        fechas: { ...p.fechas, enviado: p.fechas.enviado || E.hoy(), ultimoEnvio: E.hoy() } },
        `Propuesta ${p.numero}${p.version > 1 ? ` v${p.version}` : ""} enviada`)) {
      global.toast("Propuesta marcada como enviada");
      global.router();
    }
  }

  async function aceptarPropuesta(id) {
    const p = propuestas().find((x) => x.id === id);
    if (!p) return;
    if (await guardar({ ...p, estado: "Aceptada", fechas: { ...p.fechas, resuelto: E.hoy() } },
        `Propuesta ${p.numero} aceptada`)) {
      global.toast(p.tipo === "venta" ? "Aceptada · ahora se genera el presupuesto de venta"
        : "Aceptada · ahora se puede redactar el contrato");
      global.router();
    }
  }

  async function rechazarPropuesta(id) {
    const p = propuestas().find((x) => x.id === id);
    if (!p) return;
    const motivo = prompt(
      "Motivo del rechazo\n\nAlimenta el análisis de por qué se pierden propuestas.");
    if (!motivo) return;
    if (await guardar({ ...p, estado: "Rechazada", motivoRechazo: motivo,
        fechas: { ...p.fechas, resuelto: E.hoy() } }, `Propuesta ${p.numero} rechazada`)) {
      global.toast("Propuesta rechazada");
      global.router();
    }
  }

  /**
   * Etapa 2: crea el contrato a partir de la propuesta aceptada.
   *
   * Arrastra lo ya acordado —plan, equipos, cobertura, canon, vigencia— para
   * que nadie lo vuelva a tipear, y deja el contrato en borrador para
   * completar cláusulas y ajuste antes de firmarlo.
   */
  async function generarContrato(id) {
    const p = propuestas().find((x) => x.id === id);
    if (!p) return;
    if (p.estado !== "Aceptada") {
      global.toast("El contrato se redacta recién con la propuesta aceptada", true, true);
      return;
    }
    const cli = clientes().find((c) => c.id === p.clienteId);
    const numero = proximoNumeroContrato();

    if (!confirm(
      `Se va a crear el contrato ${numero} a partir de ${p.numero}${p.version > 1 ? ` (versión ${p.version}, acuerdo final)` : ""}.\n\n` +
      `Cliente: ${cli?.nombreComercial || "—"}\n` +
      `Canon: ${money(p.economico.canonMensual, p.economico.moneda)}/mes\n` +
      `Vigencia: ${p.vigenciaPropuesta.meses} meses\n\n` +
      `Queda en borrador para completar cláusulas y ajuste.`)) return;

    const contrato = {
      id: "ctr_" + Date.now(),
      tipo: "contrato",
      numero,
      origen: "comercial",
      propuestaId: p.id,
      clienteId: p.clienteId,
      pais: p.pais,
      estado: "borrador",
      cliente: {
        nombreComercial: cli?.nombreComercial || "",
        razonesSociales: cli?.cuit
          ? [{ razonSocial: cli.razonSocial, cuit: cli.cuit, domicilio: "", principal: true }] : [],
        contacto: cli?.contacto || "", localidad: cli?.localidad || "", provincia: cli?.provincia || "",
      },
      plan: p.plan, equipos: p.equipos, cobertura: p.cobertura,
      economico: p.economico,
      vigencia: { inicio: p.vigenciaPropuesta.inicioEstimado || "",
        meses: p.vigenciaPropuesta.meses, fin: "", renovacionAutomatica: true, preavisoDias: 30 },
      ajuste: {}, archivos: [],
      // La implementación del SaaS es un pago único: el contrato modela el
      // canon mensual, así que queda anotada para facturarla al alta.
      notas: p.tipo === "monitoreo" && Number(p.economico.implementacion) > 0
        ? `SaaS de Gestión y Monitoreo Cryo. Implementación: ${money(p.economico.implementacion, p.economico.moneda)} por equipo, pago único al alta.`
        : p.tipo === "monitoreo" ? "SaaS de Gestión y Monitoreo Cryo." : "",
      fechas: { creado: E.hoy(), enviado: "", firmado: "" },
      historialEstados: [{ estado: "borrador", fecha: E.hoy(), usuario: global.state?.user || "—" }],
      // Qué vuelta de la negociación es la que se firma: con varias versiones,
      // sin esto no se sabe cuál de los documentos enviados es el acuerdo.
      negociacion: { desviaciones: [], versionPropuesta: p.version || 1 },
    };

    global.state.data = [...contratos(), contrato];
    await global.persist(`Contrato ${numero} desde ${p.numero}`, "contratos", contrato);
    // El vínculo de vuelta: sin esto la propuesta no sabría que ya se convirtió.
    await guardar({ ...p, contratoId: contrato.id }, `Propuesta ${p.numero} → ${numero}`);

    global.toast(`Contrato ${numero} creado en borrador`);
    location.hash = "detalle/" + contrato.id;
  }

  /**
   * Etapa 2 de una venta: el presupuesto que formaliza lo aceptado.
   *
   * Lleva el equipo al precio pactado, el plan de pago como forma de pago y
   * la garantía en el anexo, para que nadie tenga que volver a tipearlos. El
   * presupuesto cuelga de un ticket (es la regla de todos los presupuestos):
   * si la propuesta no tenía uno, se abre como pedido de venta de equipo.
   */
  async function generarPresupuestoVenta(id) {
    const p = propuestas().find((x) => x.id === id);
    if (!p || p.tipo !== "venta") return;
    if (p.estado !== "Aceptada") {
      global.toast("El presupuesto se emite recién con la propuesta aceptada", true, true);
      return;
    }
    if (p.presupuestoId) { location.hash = "presudetalle/" + p.presupuestoId; return; }
    const plan = E.planPagoVenta(p);
    const eco = p.economico;
    const cli = clientes().find((c) => c.id === p.clienteId) || {};
    const eq = p.equipos[0] || {};
    const MOD = { MRI: "Resonador Magnético", CT: "Tomógrafo" };
    const nombreEq = [eq.marca, eq.modelo].filter(Boolean).join(" ").trim();
    const titulo = `Provisión de ${[MOD[eq.modalidad], nombreEq].filter(Boolean).join(" ") || "equipo"}`;

    if (!confirm(
      `Se va a crear el presupuesto de venta a partir de ${p.numero}${p.version > 1 ? ` (versión ${p.version})` : ""}.\n\n` +
      `Cliente: ${cli.nombreComercial || "—"}\n${titulo}: ${money(plan.precio, eco.moneda)}\n\n` +
      `Queda en borrador para revisarlo antes de enviarlo.`)) return;

    const hoyF = E.hoy();
    const usuario = global.state?.user || "—";
    const bloqueCli = {
      nombreComercial: cli.nombreComercial || "",
      razonesSociales: cli.cuit || cli.razonSocial
        ? [{ razonSocial: cli.razonSocial || cli.nombreComercial || "", cuit: cli.cuit || "", domicilio: "", principal: true }] : [],
      contacto: cli.contacto || "", localidad: cli.localidad || "", provincia: cli.provincia || "",
    };

    let numeroPre = null;
    let tk = p.ticketId ? (global.state.tickets || []).find((t) => t.id === p.ticketId) : null;
    try {
      if (!tk) {
        tk = { id: "tk_" + Date.now(), numero: global.proxNumeroTicket(), fecha: hoyF, cliente: structuredClone(bloqueCli),
          tipoPedido: "equipo", pais: p.pais, descripcion: `${titulo} · ${p.numero}`, estado: "abierto", presupuestoIds: [],
          usuario, historial: [{ estado: "abierto", fecha: hoyF, usuario }] };
        // Ticket y presupuesto comparten correlativo: el presupuesto lleva el
        // número del pedido (TK-20261205 → P20261205).
        numeroPre = tk.numero.replace(/^TK-/, "P");
        global.state.tickets = [...(global.state.tickets || []), tk];
        await global.persist(`Ticket ${tk.numero} desde ${p.numero}`, "tickets", tk);
      }
      const V = global.NEXO_PROPUESTA_VENTA;
      const pre = {
        id: "pre_" + Date.now(), numero: global.numeroConPais(numeroPre || global.proxNumeroPresu(), p.pais),
        tipo: "venta", subtipo: "equipo", titulo, estado: "borrador", fecha: hoyF, pais: p.pais,
        ticketId: tk.id, ticketNumero: tk.numero, propuestaId: p.id,
        cliente: structuredClone(bloqueCli),
        items: [{ detalle: [MOD[eq.modalidad], nombreEq].filter(Boolean).join(" ") || "Equipo", sku: "", cantidad: 1, unitario: plan.precio }],
        garantia: Number(eco.garantiaMeses) > 0
          ? { aplica: true, dias: Math.round(Number(eco.garantiaMeses) * 30), texto: "" }
          : { aplica: false, dias: 90, texto: "" },
        economico: { moneda: eco.moneda, ivaPct: eco.ivaPct, incluyeIVA: eco.incluyeIVA, validezDias: 15,
          formaPago: V ? V.textoPlanPago(p) : eco.formaPago, descuentoPct: 0, recurrencia: "unica" },
        notas: [
          ...(eco.incluye || []).map((x) => `Incluye: ${x}`),
          eco.tomaUsado ? `La toma de ${eco.tomaUsado.descripcion || "el equipo usado"} se confirma con la inspección técnica previa al retiro.` : "",
          `Formaliza la propuesta ${p.numero}${p.version > 1 ? ` (versión ${p.version})` : ""}.`,
        ].filter(Boolean).join("\n"),
        archivos: [], usuario, historialEstados: [{ estado: "borrador", fecha: hoyF, usuario }],
      };
      global.state.presupuestos = [...(global.state.presupuestos || []), pre];
      await global.persist(`Presupuesto ${pre.numero} desde ${p.numero}`, "presupuestos", pre);
      // La comisión decidida en la propuesta sigue en el presupuesto: los
      // cobros se registran contra él y así no se cuenta la venta dos veces.
      await global.trasladarMarcaComision?.("Propuesta", p.id, "Presupuesto", pre);
      if (!tk.presupuestoIds.includes(pre.id)) {
        tk.presupuestoIds.push(pre.id);
        if (tk.estado === "abierto") { tk.estado = "presupuestado"; tk.historial.push({ estado: "presupuestado", fecha: hoyF, usuario }); }
        await global.persist(`Ticket ${tk.numero}: presupuesto ${pre.numero}`, "tickets", tk);
      }
      // El vínculo de vuelta: sin esto la propuesta seguiría "sin formalizar".
      await guardar({ ...p, presupuestoId: pre.id, ticketId: tk.id }, `Propuesta ${p.numero} → ${pre.numero}`);
      global.toast(`Presupuesto ${pre.numero} creado en borrador`);
      location.hash = "presudetalle/" + pre.id;
    } catch (e) {
      global.toast("Error: " + e.message, true, true);
    }
  }

  function proximoNumeroContrato() {
    const anio = String(new Date().getFullYear());
    const rx = new RegExp(`^CT-${anio}-(\\d{4})$`);
    const max = contratos().reduce((m, c) => {
      const g = String(c.numero || "").match(rx);
      return g ? Math.max(m, Number(g[1])) : m;
    }, 0);
    return `CT-${anio}-${String(max + 1).padStart(4, "0")}`;
  }

  // ==========================================================================

  function exportarPropuestasCSV() {
    const f = filtro();
    const filas = T.filtrar(propuestas(), f, {
      pais: (p) => p.pais, fecha: (p) => p.fechas.creado,
      estado: (p) => p.estado,
      texto: (p) => `${p.numero} ${p.numeroLegado} ${nombreCliente(p.clienteId)}`,
    });
    T.exportarCSV(filas, [
      { titulo: "numero", valor: (p) => p.numero },
      { titulo: "numero_anterior", valor: (p) => p.numeroLegado },
      { titulo: "cliente", valor: (p) => nombreCliente(p.clienteId) },
      { titulo: "pais", valor: (p) => p.pais },
      { titulo: "estado", valor: (p) => p.estado },
      { titulo: "creada", valor: (p) => p.fechas.creado },
      { titulo: "enviada", valor: (p) => p.fechas.enviado },
      { titulo: "resuelta", valor: (p) => p.fechas.resuelto },
      { titulo: "tipo", valor: (p) => p.tipo },
      { titulo: "canon_mensual", valor: (p) => p.economico.canonMensual },
      { titulo: "precio_venta", valor: (p) => (p.tipo === "venta" ? p.economico.precio : "") },
      { titulo: "pct_financiado", valor: (p) => (p.tipo === "venta" ? E.planPagoVenta(p).pct.financiado : "") },
      { titulo: "moneda", valor: (p) => p.economico.moneda },
      { titulo: "meses", valor: (p) => p.vigenciaPropuesta.meses },
      { titulo: "contrato", valor: (p) => (p.contratoId ? numeroContrato(p.contratoId) : "") },
      { titulo: "esquema_anterior", valor: (p) => (p.esquemaAnterior ? "si" : "no") },
      { titulo: "motivo_rechazo", valor: (p) => p.motivoRechazo },
    ], "propuestas");
    global.toast(`CSV: ${filas.length} propuesta(s)${T.hayFiltro(f) ? " (filtradas)" : ""}`);
  }

  function limpiarFiltroProp() {
    global.state.filtroProp = { pais: "", mes: "", estado: "", q: "", pagina: 1 };
    renderPropuestas();
  }
  function irPaginaProp(n) { filtro().pagina = Number(n); renderPropuestas(); }

  global.NEXO_VISTAS = global.NEXO_VISTAS || {};
  Object.assign(global.NEXO_VISTAS, {
    propuestas: renderPropuestas,
    propdetalle: () => renderPropDetalle(location.hash.split("/")[1]),
    propform: () => renderPropForm(location.hash.split("/")[1]),
  });

  Object.assign(global, {
    filaEquipoProp: filaEquipo, guardarPropuesta, enviarPropuesta, aceptarPropuesta, rechazarPropuesta,
    nuevaVersionPropuesta, alcanceDesdePlan, alcanceSoloManoObra,
    generarContrato, generarPresupuestoVenta, calcularPlanForm, exportarPropuestasCSV, limpiarFiltroProp, irPaginaProp,
  });
})(typeof window !== "undefined" ? window : globalThis);
