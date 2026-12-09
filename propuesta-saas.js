/* ============================================================
   Nexolibre · Propuesta comercial del SaaS de Gestión y Monitoreo Cryo
   ------------------------------------------------------------
   El SaaS no se vende como el programa de mantenimiento: lo lee quien
   decide sobre la operación del servicio de imágenes, se cotiza por equipo
   conectado y lleva un pago único de implementación. Por eso tiene su
   documento, con la forma del que ya se mandaba armado a mano, en vez de
   forzarlo dentro del de continuidad operativa (propuesta.js).

   Igual que propuesta.js: arma un modelo y lo pinta en HTML (vista previa
   y PDF). No tiene .docx: el documento de referencia circula en PDF.
   ============================================================ */

(function (global) {
  "use strict";

  const escS = (s) => String(s ?? "").replace(/[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const nombreEq = (e) => {
    const marca = String(e.marca || "").trim();
    const modelo = String(e.modelo || "").trim();
    return modelo.toLowerCase().startsWith(marca.toLowerCase()) ? modelo : [marca, modelo].filter(Boolean).join(" ");
  };
  const MODALIDAD = { MRI: "Resonador Magnético", CT: "Tomógrafo" };
  const MESES = ["ENE", "FEB", "MAR", "ABR", "MAY", "JUN", "JUL", "AGO", "SEP", "OCT", "NOV", "DIC"];

  function construirPropuestaSaaS(p, cli = {}) {
    const eco = p.economico || {};
    const equipos = p.equipos || [];
    const mon = eco.moneda === "UF" ? "UF" : eco.moneda === "ARS" ? "ARS" : "USD";
    const importe = (v) => `${mon} ${Number(v).toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    const iva = eco.incluyeIVA ? "IVA incluido" : "+ IVA";

    // El canon se cotiza por equipo. Si todos tienen el mismo, va en grande
    // como "por equipo"; si difieren, cada equipo muestra el suyo.
    const canones = equipos.map((e) => Number(e.canonMensual) || 0).filter((v) => v > 0);
    const unico = canones.length && canones.every((v) => v === canones[0]) ? canones[0] : null;
    const canonEquipo = unico ?? (equipos.length ? null : Number(eco.canonMensual) || null);
    const ref = eco.valorReferencia == null ? null : Number(eco.valorReferencia);
    const condicionesPrecio = [
      ref && canonEquipo && ref > canonEquipo ? `<b>${importe(ref)}</b> · precio de lista, por mes` : "",
      ...(eco.condicionesPrecio || []).map(escS),
    ].filter(Boolean);
    const conDescuento = condicionesPrecio.length > 0;

    const todosRM = equipos.length && equipos.every((e) => e.modalidad === "MRI");
    const hayCT = equipos.some((e) => e.modalidad === "CT");
    const meses = Number(p.vigenciaPropuesta?.meses) || 12;
    const f = p.fechas?.creado || new Date().toISOString().slice(0, 10);
    const [a, m, d] = f.split("-");
    const fmtISO = (x) => x.split("-").reverse().join("/");

    const condiciones = [
      `<b>Contrato de ${meses} meses</b> autorrenovable con facturación mensual del canon.`,
      `<b>Valores en ${mon} ${iva},</b> por equipo conectado.`,
      eco.implementacion != null && (Number(eco.implementacion) > 0
        ? "<b>Implementación:</b> pago único por equipo al momento del alta. Incluye hardware y mano de obra para la instalación."
        : "<b>Implementación sin cargo:</b> hardware y mano de obra para la instalación incluidos."),
      "<b>Puesta en marcha y capacitación</b> del equipo de trabajo incluidas.",
      "<b>Usuarios ilimitados</b> dentro de la organización.",
      "<b>Soporte técnico</b> y actualizaciones de plataforma incluidos.",
      eco.formaPago && `<b>Forma de pago:</b> ${escS(eco.formaPago)}`,
      eco.ajuste && `<b>Ajuste:</b> ${escS(eco.ajuste)}`,
      p.vigenciaPropuesta?.inicioEstimado && `<b>Inicio estimado:</b> ${fmtISO(p.vigenciaPropuesta.inicioEstimado)}.`,
      `<b>Validez de la propuesta:</b> ${Number(p.validezDias) || 30} días desde su emisión.`,
    ].filter(Boolean);

    return {
      cliente: escS(cli.nombreComercial || "el Cliente"),
      numero: escS(p.numero ? `${p.numero}${p.version > 1 ? ` · versión ${p.version}` : ""}` : ""),
      fecha: `${Number(d)} ${MESES[Number(m) - 1]} ${a}`,
      equiposTitulo: equipos.length === 1 ? "Equipo"
        : todosRM ? "Parque de resonancia" : hayCT ? "Parque de resonancia y tomografía" : "Equipos",
      equipos: equipos.map((e) => ({
        nombre: escS(`${MODALIDAD[e.modalidad] || e.modalidad || ""} ${nombreEq(e)}`.trim()),
        ubicacion: escS(e.ubicacion || ""),
        canon: unico == null && Number(e.canonMensual) > 0 ? importe(e.canonMensual) : "",
        ingreso: e.ingreso ? fmtISO(e.ingreso) : "",
      })),
      canon: canonEquipo ? importe(canonEquipo) : "",
      implementacion: eco.implementacion != null ? (Number(eco.implementacion) > 0 ? importe(eco.implementacion) : "Sin cargo") : "",
      conDescuento, condicionesPrecio, iva,
      total: equipos.length > 1 && Number(eco.canonMensual) > 0 ? `${importe(eco.canonMensual)} ${iva} por mes por los ${equipos.length} equipos` : "",
      condiciones,
      nombreArchivo: [p.numero, p.version > 1 && `v${p.version}`, cli.nombreComercial,
        "Propuesta comercial de SaaS Cryo y Gestión"].filter(Boolean).join(" - "),
    };
  }

  // Lo que entrega la plataforma. Texto comercial fijo: es el mismo para
  // todos los clientes y cambia cuando cambia el producto, no por propuesta.
  const MODULOS = [
    ["Criogenia y riesgo de quench", "Helio, presión del magneto, cold head y criocompresor en tiempo real, con alertas escalonadas e histórico."],
    ["Panel de producción", "Volumen, duración, tiempo de giro y estudios por hora, por equipo y por período."],
    ["Hallazgos automáticos", "La plataforma detecta y prioriza los desvíos por equipo, sin análisis manual."],
    ["Turnos y ocupación", "Productividad por franja horaria y mapa de calor para redistribuir la agenda."],
    ["Benchmarks", "Comparación entre los propios equipos del servicio y contra pares del sector."],
    ["Metas y alertas", "Objetivos por estación y notificaciones automáticas ante desvíos o valores críticos."],
    ["Worklist", "Agendado contra realizado: puntualidad, ausentismo y atraso medio."],
    ["Línea de tiempo", "Trazabilidad cronológica de cada estudio y sus series para análisis de protocolo."],
    ["Multi-sede", "Un único tablero para todas las sedes, equipos y marcas, con roles por usuario."],
  ];

  function renderPropuestaSaaSHTML(m) {
    const total = 3;
    const hoja = (n, derecha, cuerpo) => `<section class="ps-hoja">
      <div class="ps-hd"><img src="${NEXO_BRAND.logo}" alt="Nexolibre" /><div class="ps-hd-r">${derecha}</div></div>
      ${cuerpo}
      <div class="ps-pie"><span><b>Nexolibre</b> · Monitoreo y Operaciones con IA · nexolibre.com</span><span>${String(n).padStart(2, "0")} / ${String(total).padStart(2, "0")}</span></div>
    </section>`;
    const kick = (t) => `<div class="ps-kick">● ${t}</div>`;
    const cajas = (items) => `<div class="ps-cajas">${items.map(([t, d]) => `<div><h4>${t}</h4><p>${d}</p></div>`).join("")}</div>`;
    const lista = (items) => `<ul class="ps-lista">${items.map((t) => `<li>${t}</li>`).join("")}</ul>`;

    return `
    <style>
      /* Margen de página 0: el navegador escribe la URL de la app, la fecha y
         «Página 1 de 2» en el margen, y con margen no hay forma de sacarlo
         desde el documento (salía al pie del PDF que se manda al cliente).
         El margen lo da cada hoja con su padding; el clone lo repite si una
         hoja se pasa a una segunda página. */
      @page { size: A4; margin: 0; }
      .ps-hoja { font-family: Helvetica, Arial, sans-serif; color: #2b2724; font-size: 12px; line-height: 1.4;
        break-after: page; page-break-after: always; position: relative; padding-bottom: 10px; }
      .ps-hoja:last-child { break-after: auto; page-break-after: auto; }
      .ps-hd { display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 26px; }
      .ps-hd img { height: 34px; width: auto; }
      .ps-hd-r { text-align: right; font-size: 10.5px; letter-spacing: .18em; color: #8c867d; line-height: 1.5; }
      .ps-hd-r b { color: #ef8f03; }
      .ps-kick { color: #ef8f03; font-weight: 700; font-size: 10px; letter-spacing: .2em; margin: 22px 0 6px; text-transform: uppercase; }
      .ps-hoja h1, .ps-hoja h2 { font-family: var(--head, Exo, sans-serif); color: #645d56; margin: 0 0 8px; line-height: 1.15; }
      .ps-hoja h1 { font-size: 28px; }
      .ps-hoja h2 { font-size: 20px; }
      .ps-hoja h1 em, .ps-hoja h2 em { color: #ef8f03; font-style: normal; }
      .ps-hoja p { margin: 0 0 8px; }
      .ps-cajas { display: grid; grid-template-columns: repeat(3, 1fr); background: #f4f1ec; border: 1px solid #e3ddd3; margin: 8px 0 12px; }
      .ps-cajas > div { padding: 10px 12px; border-right: 1px solid #e3ddd3; border-bottom: 1px solid #e3ddd3; break-inside: avoid; }
      .ps-cajas > div:nth-child(3n) { border-right: 0; }
      .ps-cajas h4 { font-family: var(--head, Exo, sans-serif); margin: 0 0 3px; font-size: 12.5px; color: #4a443e; }
      .ps-cajas p { margin: 0; color: #5c5650; font-size: 11.5px; }
      .ps-param { display: grid; grid-template-columns: repeat(5, 1fr); border-top: 3px solid #ef8f03; background: #f4f1ec; margin: 8px 0 14px; }
      .ps-param div { padding: 8px; text-align: center; font-weight: 700; font-size: 11px; border-right: 1px solid #e3ddd3; color: #4a443e; }
      .ps-param div:last-child { border-right: 0; }
      .ps-nota { border-left: 4px solid #ef8f03; background: #f4f1ec; padding: 12px 16px; margin: 8px 0 12px; }
      .ps-nota h4 { margin: 0 0 4px; font-family: var(--head, Exo, sans-serif); color: #4a443e; }
      .ps-sellos { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; font-size: 11px; margin-top: 12px; }
      .ps-lista { margin: 6px 0 12px; padding-left: 22px; }
      .ps-lista li { margin: 4px 0; }
      .ps-lista .muted { color: #8c867d; }
      .ps-precio { display: grid; grid-template-columns: 1fr 1fr; border-top: 3px solid #ef8f03; background: #f4f1ec; margin: 12px 0 0; }
      .ps-precio > div { padding: 14px 18px; }
      .ps-precio .et { font-size: 10.5px; letter-spacing: .2em; color: #8c867d; }
      .ps-precio .v { font-family: var(--head, Exo, sans-serif); font-weight: 800; font-size: 30px; color: #ef8f03; margin: 6px 0; }
      .ps-precio .s { font-size: 11px; color: #5c5650; }
      .ps-tira { display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; border-top: 3px solid #ef8f03; border-bottom: 1px solid #e3ddd3; font-size: 11px; }
      .ps-tira div { padding: 10px 12px; border-right: 1px solid #e3ddd3; }
      .ps-tira div:last-child { border-right: 0; }
      .ps-conds { display: grid; grid-template-columns: 1fr 1fr; gap: 10px 26px; font-size: 11.5px; margin: 8px 0 6px; }
      .ps-conds div::before, .ps-sellos div::before { content: "● "; color: #ef8f03; }
      .ps-cta { display: flex; justify-content: space-between; align-items: center; gap: 16px; background: #ef8f03; color: #fff; padding: 16px 20px; margin-top: 18px; }
      .ps-cta h3 { font-family: var(--head, Exo, sans-serif); color: #fff; margin: 0 0 2px; font-size: 17px; }
      .ps-cta p { margin: 0; font-size: 11.5px; }
      .ps-cta .c { text-align: right; font-weight: 700; font-size: 12px; }
      .ps-grupo { font-size: 10.5px; color: #8c867d; margin-top: 14px; }
      .ps-pie { display: flex; justify-content: space-between; border-top: 1px solid #e3ddd3; padding-top: 8px; margin-top: 26px; font-size: 9.5px; color: #8c867d; }
      .ps-pie b { color: #4a443e; }
      @media print {
        .ps-hoja { padding: 14mm 16mm 16mm; box-sizing: border-box; -webkit-box-decoration-break: clone; box-decoration-break: clone; }
      }
    </style>

    ${hoja(1, `PROPUESTA COMERCIAL · MONITOREO<br>PREPARADO PARA <b>${m.cliente}</b> · <b>${m.fecha}</b>${m.numero ? `<br>${m.numero}` : ""}`, `
      ${kick("Inteligencia operativa para resonancia magnética")}
      <h1>Cada resonador, <em>midiéndose a sí mismo.</em></h1>
      <p>Un dispositivo compacto y no invasivo, más una plataforma en la nube, monitorean cada resonador las 24 horas: su <b>estado criogénico</b> —para anticipar una parada— y su <b>producción real</b> —para saber cuánta capacidad se está perdiendo—. Todo sin acceder a datos de pacientes y sin modificar el flujo de trabajo del servicio.</p>
      ${kick("Qué está en juego hoy")}
      ${cajas([
        ["Paradas no programadas", "La degradación del sistema criogénico no detectada a tiempo deja el resonador fuera de servicio por horas, días o semanas, entre diagnóstico, provisión de helio y service."],
        ["Capacidad que no se ve", "Sin medición por equipo no hay forma de saber cuánta agenda se pierde en tiempos muertos, salas ociosas y turnos desbalanceados."],
        ["Decisiones sin respaldo", "La operación, el mantenimiento y la inversión se definen por percepción, no por los datos del propio servicio."],
      ])}
      ${kick("Monitoreo criogénico · el núcleo del sistema")}
      <h2>Un quench no avisa. <em>Los parámetros que lo anticipan, sí.</em></h2>
      <p>La plataforma vigila de forma continua las variables criogénicas de cada resonador, registra su histórico y dispara una alerta escalonada cuando alguna entra en zona crítica —<b>días o semanas antes</b> de que el equipo se detenga.</p>
      <div class="ps-param"><div>Nivel de helio</div><div>Presión del magneto</div><div>Cold head</div><div>Criocompresor</div><div>Temperaturas</div></div>
      <div class="ps-nota"><h4>De la parada sorpresiva a la contingencia planificada</h4>
        Con el aviso anticipado hay margen para reprogramar la agenda, avisar a los pacientes, coordinar al service y gestionar la recarga de helio <b>antes</b> de la parada. Esa es la diferencia entre un plan de contingencia y un equipo detenido sin previo aviso.</div>
      ${kick("Qué más entrega el sistema")}
      ${cajas([
        ["Producción real por equipo", "Volumen, duración media, tiempo de giro entre pacientes y estudios por hora, sin carga manual."],
        ["Hallazgos priorizados", "Detecta los desvíos y los ordena por severidad: equipos lentos, salas ociosas y turnos desbalanceados."],
        ["Un único tablero", "Todas las sedes, equipos y marcas en una vista, con metas por estación, alertas y roles por usuario."],
      ])}
      <div class="ps-sellos">
        <div><b>Multimarca.</b> Funciona con cualquier resonador.</div>
        <div><b>Sin datos de pacientes.</b> Solo metadatos operativos.</div>
        <div><b>Sin hardware clínico.</b> No interviene el escáner.</div>
        <div><b>Operativo en días.</b> Instalación de un comando.</div>
      </div>`)}

    ${hoja(2, `ALCANCE DEL SERVICIO<br><b>${m.cliente}</b>`, `
      ${kick("Equipos alcanzados")}
      <h2>${m.equiposTitulo} <em>${m.equiposTitulo === "Equipos" ? "incluidos" : "incluido"} en esta propuesta</em></h2>
      <p>El canon se aplica por equipo conectado. Se detallan a continuación los equipos alcanzados por el servicio:</p>
      ${m.equipos.length ? lista(m.equipos.map((e) => `${e.nombre}${e.ubicacion ? ` <span class="muted">· ${e.ubicacion}</span>` : ""}${e.canon ? ` · <b>${e.canon}</b> por mes` : ""}${e.ingreso ? ` <span class="muted">· se conecta a partir del ${e.ingreso}</span>` : ""}`))
        : `<p class="muted">Los equipos se definen con la institución.</p>`}
      ${kick("Qué incluye el canon")}
      <h2>Plataforma completa, <em>por cada equipo conectado</em></h2>
      ${cajas(MODULOS)}`)}

    ${hoja(3, `OFERTA ECONÓMICA Y CONDICIONES<br><b>${m.cliente}</b>`, `
      ${kick("Oferta económica")}
      <h2>Inversión <em>por equipo conectado</em></h2>
      <p>Los valores se expresan por cada resonador conectado a la plataforma e incluyen la totalidad de los módulos descritos, sin costo de licencia adicional por usuario.</p>
      <div class="ps-precio">
        <div><div class="et">CANON MENSUAL</div><div class="v">${m.canon || "Según equipo"}</div>
          <div class="s">${m.conDescuento ? "<b>FINAL</b> · " : ""}por equipo, por mes${m.canon ? "" : " (ver detalle de equipos)"}</div></div>
        ${m.implementacion ? `<div><div class="et">IMPLEMENTACIÓN</div><div class="v">${m.implementacion}</div>
          <div class="s">${m.conDescuento ? "<b>FINAL</b> · " : ""}por equipo, pago único anticipado</div></div>` : "<div></div>"}
      </div>
      ${m.condicionesPrecio.length ? `<div class="ps-tira">${m.condicionesPrecio.map((t) => `<div>${t}</div>`).join("")}</div>` : ""}
      ${m.total ? `<p style="margin-top:8px;font-size:11px;color:#8c867d">Total: ${m.total}.</p>` : ""}
      ${kick("Condiciones")}
      <div class="ps-conds">${m.condiciones.map((t) => `<div>${t}</div>`).join("")}</div>
      ${kick("Seguridad y cumplimiento")}
      <h2>Pensado para adoptarse <em>con confianza</em></h2>
      <div class="ps-conds">
        <div><b>Sin datos de pacientes.</b> La plataforma procesa únicamente metadatos operativos: estudio, duración, modalidad y estación.</div>
        <div><b>Conexión cifrada.</b> Túnel WireGuard hacia la nube, sin abrir puertos entrantes en la red del centro.</div>
        <div><b>Control de acceso.</b> Roles por usuario, registro de auditoría y datos aislados por organización.</div>
        <div><b>No invasivo.</b> No interviene el escáner ni modifica el flujo de trabajo del servicio.</div>
      </div>
      <div class="ps-cta"><div><h3>Implementémoslo sobre sus equipos.</h3><p>Conectamos el PACS y en pocos días ven sus propios números.</p></div>
        <div class="c">contacto@nexolibre.com<br>+54 9 11 6741-0993</div></div>
      ${global.NEXO_FIRMA.celdaHTML("Por Nexolibre", { estilo: `margin-top:${global.NEXO_FIRMA.MARGEN_SUPERIOR};width:40%;border-top:1px solid #645d56;padding-top:6px;font-size:11px;line-height:1.4;break-inside:avoid;page-break-inside:avoid` })}
      <p class="ps-grupo"><b>Grupo Nexo</b> · Nexolibre es miembro de Grupo Nexo · Argentina · Chile · Estados Unidos</p>`)}`;
  }

  global.NEXO_PROPUESTA_SAAS = { construirPropuestaSaaS, renderPropuestaSaaSHTML, MODULOS };
})(window);
