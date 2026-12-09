/* ============================================================
   Nexolibre · Propuesta comercial de venta de equipo con plan de pago
   ------------------------------------------------------------
   La venta de un equipo grande se negocia antes de cotizarla formalmente:
   qué equipo, cuánto se reconoce por el usado, cuánto de anticipo y en
   cuántas cuotas va el resto. Esta propuesta es eso, sin números de
   presupuesto ni cláusulas de facturación. Cuando el cliente acepta, se
   formaliza en un presupuesto de venta (generarPresupuestoVenta en
   vistas/propuestas.js), que es el que se factura.

   Lo que más pesa para quien decide es cuánto pone hoy y cuánto financia:
   por eso el documento muestra la composición del pago en porcentajes y
   los beneficios en primer plano.

   Igual que propuesta-saas.js: arma un modelo y lo pinta en HTML (vista
   previa y PDF) y docgen.js arma el .docx editable con el mismo modelo.
   ============================================================ */

(function (global) {
  "use strict";

  const escV = (s) => String(s ?? "").replace(/[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const nombreEq = (e) => {
    const marca = String(e.marca || "").trim();
    const modelo = String(e.modelo || "").trim();
    return modelo.toLowerCase().startsWith(marca.toLowerCase()) ? modelo : [marca, modelo].filter(Boolean).join(" ");
  };
  const MODALIDAD = { MRI: "Resonador Magnético", CT: "Tomógrafo" };
  const MODALIDAD_MIN = { MRI: "resonador magnético", CT: "tomógrafo" };
  const MESES = ["ENE", "FEB", "MAR", "ABR", "MAY", "JUN", "JUL", "AGO", "SEP", "OCT", "NOV", "DIC"];
  const SIM = { USD: "US$", ARS: "$", UF: "UF" };

  /** "63,2 %" con coma decimal; un entero va sin decimales. */
  const pctTxt = (v) => (v == null ? "—"
    : `${v.toLocaleString("es-AR", { minimumFractionDigits: 0, maximumFractionDigits: 1 })}%`);
  const mesesTxt = (n) => `${n} ${n === 1 ? "mes" : "meses"}`;

  function importeCon(moneda) {
    const sim = SIM[moneda] || moneda;
    return (v) => `${sim} ${Number(v).toLocaleString("es-AR", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
  }

  /**
   * El plan de pago en una frase. Es la que queda como forma de pago en el
   * presupuesto que formaliza la propuesta: así el presupuesto dice lo mismo
   * que se aceptó, sin volver a tipearlo.
   */
  function textoPlanPago(p) {
    const plan = global.NEXO_ESQUEMA.planPagoVenta(p);
    const eco = p.economico || {};
    const $ = importeCon(eco.moneda || "USD");
    const partes = [];
    if (eco.tomaUsado && plan.toma > 0) {
      partes.push(`Toma de ${eco.tomaUsado.descripcion || "equipo usado"} como parte de pago por ${$(plan.toma)}`);
    }
    if (plan.anticipo > 0) partes.push(`anticipo de ${$(plan.anticipo)}`);
    if (plan.financiado > 0 && plan.cuotas) {
      partes.push(`saldo de ${$(plan.financiado)} en ${plan.cuotas} cuotas mensuales sin interés de ${$(plan.importeCuota)}${eco.financiacion?.inicio ? `, ${eco.financiacion.inicio}` : ""}`);
    }
    if (!partes.length) return eco.formaPago || "";
    const t = partes.join("; ");
    return `${t[0].toUpperCase()}${t.slice(1)}${eco.incluyeIVA ? " (IVA incluido)" : " (más IVA)"}.${eco.formaPago ? ` ${eco.formaPago}` : ""}`;
  }

  function construirPropuestaVenta(p, cli = {}) {
    const eco = p.economico || {};
    const plan = global.NEXO_ESQUEMA.planPagoVenta(p);
    const mon = eco.moneda || "USD";
    const $ = importeCon(mon);
    const iva = eco.incluyeIVA ? "IVA incluido" : "+ IVA";
    const equipos = p.equipos || [];
    const eq = equipos[0] || {};
    const toma = eco.tomaUsado && (eco.tomaUsado.descripcion || plan.toma > 0) ? eco.tomaUsado : null;
    const garantia = Number(eco.garantiaMeses) > 0 ? Number(eco.garantiaMeses) : null;
    const ref = eco.valorReferencia == null ? null : Number(eco.valorReferencia);
    const ahorro = ref && plan.precio && ref > plan.precio ? ref - plan.precio : 0;
    const cliente = escV(cli.nombreComercial || "la institución");

    const f = p.fechas?.creado || new Date().toISOString().slice(0, 10);
    const [a, m, d] = f.split("-");
    const fmtISO = (x) => x.split("-").reverse().join("/");

    const nombreEquipo = equipos.length > 1
      ? `${equipos.length} equipos de diagnóstico por imágenes`
      : `${MODALIDAD[eq.modalidad] || ""} ${nombreEq(eq)}`.trim() || "Equipo de diagnóstico por imágenes";
    const titulo = equipos.length === 1 && MODALIDAD[eq.modalidad]
      ? { pre: MODALIDAD[eq.modalidad], resaltado: escV(nombreEq(eq)) }
      : { pre: "Provisión de", resaltado: escV(nombreEquipo) };

    // La frase que resume la operación. Se arma con lo que haya: una venta
    // al contado sin toma no habla de financiación.
    const sujeto = equipos.length === 1
      ? `un ${MODALIDAD_MIN[eq.modalidad] || "equipo"} ${escV(nombreEq(eq))}`
      : escV(nombreEquipo.toLowerCase());
    const frases = [`Nexolibre propone a <b>${cliente}</b> la provisión de ${sujeto}`];
    if (toma) frases.push(`tomando como parte de pago su equipo actual, ${escV(toma.descripcion || "el equipo usado")}`);
    let intro = frases.join(", ");
    if (plan.financiado > 0 && plan.cuotas) {
      intro += `, con un plan que financia el <b>${pctTxt(plan.pct.financiado)} de la inversión en ${plan.cuotas} cuotas sin interés</b>`;
    }
    intro += ".";

    // Cifras grandes: lo que el cliente mira primero.
    const cifras = [
      plan.financiado > 0 && plan.cuotas && [pctTxt(plan.pct.financiado), "de la inversión financiada"],
      plan.cuotas && [`${plan.cuotas}`, "cuotas mensuales sin interés"],
      plan.importeCuota && [$(plan.importeCuota), `por cuota ${iva}`],
      toma && plan.toma > 0 && [$(plan.toma), "por su equipo actual"],
      garantia && [mesesTxt(garantia), "de garantía"],
    ].filter(Boolean).slice(0, 4);

    // Beneficios que salen de los números, y después los que se cargaron.
    const beneficios = [
      toma && plan.toma > 0 && `<b>Su equipo actual como parte de pago.</b> ${escV(toma.descripcion || "El equipo usado")} se reconoce por ${$(plan.toma)}, el ${pctTxt(plan.pct.toma)} del precio, y Nexolibre se ocupa de su retiro.`,
      plan.financiado > 0 && plan.cuotas && `<b>Financiación directa sin interés.</b> El saldo de ${$(plan.financiado)} se paga en ${plan.cuotas} cuotas mensuales fijas de ${$(plan.importeCuota)}, sin tasa de interés ni intermediación bancaria.`,
      plan.anticipo > 0 && plan.precio > 0 && `<b>Inversión inicial acotada.</b> El anticipo es de ${$(plan.anticipo)}: el ${pctTxt(plan.pct.anticipo)} del precio${toma && plan.toma > 0 ? `; con la toma, ${pctTxt(Math.round((plan.pct.anticipo + plan.pct.toma) * 10) / 10)} se cubre al inicio` : ""}.`,
      garantia && `<b>Garantía de ${mesesTxt(garantia)}</b> sobre el equipo provisto, desde su puesta en marcha.`,
      ahorro && `<b>Precio especial.</b> ${$(ahorro)} por debajo del valor de referencia de ${$(ref)} (${pctTxt(Math.round((ahorro / ref) * 1000) / 10)} menos).`,
      ...(eco.beneficios || []).map(escV),
    ].filter(Boolean);

    // Composición del pago, para la barra y la tabla.
    const tramos = [
      toma && plan.toma > 0 && { clase: "t", etiqueta: "Toma del usado", detalle: escV(toma.descripcion || ""), v: plan.toma, pct: plan.pct.toma },
      plan.anticipo > 0 && { clase: "a", etiqueta: "Anticipo", detalle: "a la firma de la orden de compra", v: plan.anticipo, pct: plan.pct.anticipo },
      plan.financiado > 0 && { clase: "f", etiqueta: plan.cuotas ? `Financiado en ${plan.cuotas} cuotas` : "Saldo", detalle: plan.cuotas ? `${plan.cuotas} × ${$(plan.importeCuota)} sin interés` : "", v: plan.financiado, pct: plan.pct.financiado },
    ].filter(Boolean);

    const condiciones = [
      `<b>Valores en ${mon} ${iva}.</b>${mon === "USD" ? " Los pagos en pesos se convierten al tipo de cambio vendedor del Banco de la Nación Argentina del día de cada factura." : ""}`,
      plan.cuotas && `<b>Cuotas:</b> ${plan.cuotas} cuotas mensuales y consecutivas de ${$(plan.importeCuota)}${eco.financiacion?.inicio ? `, ${escV(eco.financiacion.inicio)}` : ""}.`,
      toma && `<b>Toma del equipo usado:</b> valor reconocido para el equipo en el estado de funcionamiento informado, que se confirma con la inspección técnica previa al retiro.`,
      eco.formaPago && `<b>Forma de pago:</b> ${escV(eco.formaPago)}`,
      p.vigenciaPropuesta?.inicioEstimado && `<b>Entrega estimada:</b> ${fmtISO(p.vigenciaPropuesta.inicioEstimado)}.`,
      `<b>Validez de la propuesta:</b> ${Number(p.validezDias) || 30} días desde su emisión.`,
      "<b>Formalización:</b> aceptada la propuesta, se emite el presupuesto de venta con estas condiciones para la orden de compra del cliente.",
    ].filter(Boolean);

    return {
      cliente, titulo, intro, cifras, beneficios, tramos, condiciones, iva,
      numero: escV(p.numero ? `${p.numero}${p.version > 1 ? ` · versión ${p.version}` : ""}` : ""),
      fecha: `${Number(d)} ${MESES[Number(m) - 1]} ${a}`,
      equipo: escV(nombreEquipo),
      ubicacion: escV(eq.ubicacion || ""),
      incluye: (eco.incluye || []).map(escV),
      precio: plan.precio ? $(plan.precio) : "",
      referencia: ahorro ? $(ref) : "",
      plan, importe: $,
      notas: escV(p.notas || ""),
      nombreArchivo: [p.numero, p.version > 1 && `v${p.version}`, cli.nombreComercial,
        "Propuesta comercial de venta"].filter(Boolean).join(" - "),
    };
  }

  function renderPropuestaVentaHTML(m) {
    const total = 2;
    const hoja = (n, derecha, cuerpo) => `<section class="pv-hoja">
      <div class="pv-hd"><img src="${NEXO_BRAND.logo}" alt="Nexolibre" /><div class="pv-hd-r">${derecha}</div></div>
      ${cuerpo}
      <div class="pv-pie"><span><b>Nexolibre</b> · Ingeniería médica MRI / CT · nexolibre.com</span><span>${String(n).padStart(2, "0")} / ${String(total).padStart(2, "0")}</span></div>
    </section>`;
    const kick = (t) => `<div class="pv-kick">● ${t}</div>`;
    const lista = (items) => `<ul class="pv-lista">${items.map((t) => `<li>${t}</li>`).join("")}</ul>`;

    return `
    <style>
      /* Margen de página 0: el navegador escribe la URL de la app, la fecha y
         «Página 1 de 2» en el margen, y con margen no hay forma de sacarlo
         desde el documento (salía al pie del PDF que se manda al cliente).
         El margen lo da cada hoja con su padding; el clone lo repite si una
         hoja se pasa a una segunda página. */
      @page { size: A4; margin: 0; }
      .pv-hoja { font-family: Helvetica, Arial, sans-serif; color: #2b2724; font-size: 12px; line-height: 1.45;
        break-after: page; page-break-after: always; position: relative; padding-bottom: 10px; }
      .pv-hoja:last-child { break-after: auto; page-break-after: auto; }
      .pv-hd { display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 26px; }
      .pv-hd img { height: 34px; width: auto; }
      .pv-hd-r { text-align: right; font-size: 10.5px; letter-spacing: .18em; color: #8c867d; line-height: 1.5; }
      .pv-hd-r b { color: #ef8f03; }
      .pv-kick { color: #ef8f03; font-weight: 700; font-size: 10px; letter-spacing: .2em; margin: 22px 0 6px; text-transform: uppercase; }
      .pv-hoja h1, .pv-hoja h2 { font-family: var(--head, Exo, sans-serif); color: #645d56; margin: 0 0 8px; line-height: 1.15; }
      .pv-hoja h1 { font-size: 30px; }
      .pv-hoja h1 small { display: block; font-size: 15px; color: #8c867d; font-weight: 600; margin-bottom: 4px; }
      .pv-hoja h2 { font-size: 20px; }
      .pv-hoja h1 em, .pv-hoja h2 em { color: #ef8f03; font-style: normal; }
      .pv-hoja p { margin: 0 0 8px; }
      .pv-intro { font-size: 13.5px; max-width: 64ch; }
      .pv-cifras { display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; border-top: 3px solid #ef8f03; background: #f4f1ec; margin: 16px 0 6px; }
      .pv-cifras > div { padding: 14px 14px; border-right: 1px solid #e3ddd3; }
      .pv-cifras > div:last-child { border-right: 0; }
      .pv-cifras .v { font-family: var(--head, Exo, sans-serif); font-weight: 800; font-size: 24px; color: #ef8f03; line-height: 1.1; }
      .pv-cifras .s { font-size: 11px; color: #5c5650; margin-top: 4px; }
      .pv-lista { margin: 6px 0 12px; padding-left: 20px; }
      .pv-lista li { margin: 5px 0; }
      .pv-benef { display: grid; grid-template-columns: 1fr 1fr; gap: 10px 22px; margin: 8px 0; }
      .pv-benef div { border-left: 3px solid #ef8f03; background: #f4f1ec; padding: 9px 12px; font-size: 11.5px; break-inside: avoid; }
      .pv-equipo { display: flex; justify-content: space-between; align-items: baseline; gap: 16px; border-top: 1px solid #e3ddd3; border-bottom: 1px solid #e3ddd3; padding: 10px 0; margin: 8px 0; }
      .pv-equipo .n { font-family: var(--head, Exo, sans-serif); font-weight: 700; font-size: 15px; color: #4a443e; }
      .pv-equipo .p { font-family: var(--head, Exo, sans-serif); font-weight: 800; font-size: 20px; color: #ef8f03; white-space: nowrap; }
      .pv-equipo .r { font-size: 11px; color: #8c867d; text-decoration: line-through; margin-right: 8px; font-weight: 400; }
      .pv-barra { display: flex; height: 34px; margin: 14px 0 6px; border-radius: 3px; overflow: hidden; }
      .pv-barra div { display: flex; align-items: center; justify-content: center; color: #fff; font-weight: 700; font-size: 12px; white-space: nowrap; overflow: hidden; }
      .pv-barra .t, .pv-ley .t::before { background: #645d56; }
      .pv-barra .a, .pv-ley .a::before { background: #b9a990; }
      .pv-barra .f, .pv-ley .f::before { background: #ef8f03; }
      .pv-ley { display: flex; gap: 18px; font-size: 11px; color: #5c5650; margin-bottom: 14px; flex-wrap: wrap; }
      .pv-ley span::before { content: ""; display: inline-block; width: 10px; height: 10px; border-radius: 2px; margin-right: 6px; vertical-align: -1px; }
      .pv-tabla { width: 100%; border-collapse: collapse; margin: 6px 0 4px; font-size: 12px; }
      .pv-tabla td { padding: 7px 10px; border-bottom: 1px solid #e3ddd3; vertical-align: top; }
      .pv-tabla td.n { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
      .pv-tabla .d { display: block; color: #8c867d; font-size: 11px; }
      .pv-tabla tr.tot td { border-top: 2px solid #645d56; border-bottom: 0; font-weight: 700; font-size: 13px; }
      .pv-tabla tr.cuota td { background: #fdf3e2; font-weight: 700; color: #4a443e; }
      .pv-conds { display: grid; grid-template-columns: 1fr 1fr; gap: 10px 26px; font-size: 11.5px; margin: 8px 0 6px; }
      .pv-conds div::before { content: "● "; color: #ef8f03; }
      .pv-cta { display: flex; justify-content: space-between; align-items: center; gap: 16px; background: #ef8f03; color: #fff; padding: 14px 20px; margin-top: 14px; break-inside: avoid; }
      .pv-cta h3 { font-family: var(--head, Exo, sans-serif); color: #fff; margin: 0 0 2px; font-size: 17px; }
      .pv-cta p { margin: 0; font-size: 11.5px; }
      .pv-cta .c { text-align: right; font-weight: 700; font-size: 12px; }
      .pv-grupo { font-size: 10.5px; color: #8c867d; margin-top: 14px; }
      .pv-pie { display: flex; justify-content: space-between; border-top: 1px solid #e3ddd3; padding-top: 8px; margin-top: 26px; font-size: 9.5px; color: #8c867d; }
      .pv-pie b { color: #4a443e; }
      @media print { .pv-hoja { padding: 14mm 16mm 6mm; box-sizing: border-box; -webkit-box-decoration-break: clone; box-decoration-break: clone; } }
    </style>

    ${hoja(1, `PROPUESTA COMERCIAL · PROVISIÓN DE EQUIPO<br>PREPARADO PARA <b>${m.cliente}</b> · <b>${m.fecha}</b>${m.numero ? `<br>${m.numero}` : ""}`, `
      ${kick("Propuesta de provisión")}
      <h1><small>${m.titulo.pre}</small><em>${m.titulo.resaltado}</em></h1>
      <p class="pv-intro">${m.intro}</p>
      ${m.cifras.length ? `<div class="pv-cifras">${m.cifras.map(([v, s]) => `<div><div class="v">${v}</div><div class="s">${s}</div></div>`).join("")}</div>` : ""}
      ${kick("El equipo")}
      <div class="pv-equipo"><div><div class="n">${m.equipo}</div>${m.ubicacion ? `<div style="font-size:11px;color:#8c867d">${m.ubicacion}</div>` : ""}</div>
        ${m.precio ? `<div class="p">${m.referencia ? `<span class="r">${m.referencia}</span>` : ""}${m.precio} <span style="font-size:11px;color:#8c867d;font-weight:600">${m.iva}</span></div>` : ""}</div>
      ${m.incluye.length ? `${kick("Qué incluye la provisión")}${lista(m.incluye)}` : ""}
      ${m.beneficios.length ? `${kick("Beneficios de esta propuesta")}<div class="pv-benef">${m.beneficios.map((b) => `<div>${b}</div>`).join("")}</div>` : ""}`)}

    ${hoja(2, `PLAN DE PAGO Y CONDICIONES<br><b>${m.cliente}</b>`, `
      ${kick("Plan de pago")}
      <h2>Cómo se compone <em>la inversión</em></h2>
      ${m.tramos.length && m.plan.precio ? `<div class="pv-barra">${m.tramos.map((t) => `<div class="${t.clase}" style="width:${t.pct}%">${t.pct >= 9 ? pctTxt(t.pct) : ""}</div>`).join("")}</div>
      <div class="pv-ley">${m.tramos.map((t) => `<span class="${t.clase}">${t.etiqueta} · ${pctTxt(t.pct)}</span>`).join("")}</div>` : ""}
      <table class="pv-tabla"><tbody>
        <tr><td><b>Precio del equipo</b><span class="d">${m.equipo}</span></td><td class="n"></td><td class="n"><b>${m.precio || "—"}</b></td></tr>
        ${m.tramos.map((t) => `<tr><td>${t.etiqueta}${t.detalle ? `<span class="d">${t.detalle}</span>` : ""}</td><td class="n">${pctTxt(t.pct)}</td><td class="n">${m.importe(t.v)}</td></tr>`).join("")}
        ${m.plan.cuotas ? `<tr class="cuota"><td>Cuota mensual sin interés</td><td class="n">${m.plan.cuotas} cuotas</td><td class="n">${m.importe(m.plan.importeCuota)}</td></tr>` : ""}
        <tr class="tot"><td>Total ${m.iva}</td><td class="n">100%</td><td class="n">${m.precio || "—"}</td></tr>
      </tbody></table>
      ${kick("Condiciones")}
      <div class="pv-conds">${m.condiciones.map((t) => `<div>${t}</div>`).join("")}</div>
      ${m.notas ? `<p style="margin-top:10px;font-size:11.5px"><b>Notas:</b> ${m.notas}</p>` : ""}
      <div class="pv-cta"><div><h3>Avancemos con la provisión.</h3><p>Con su conformidad emitimos el presupuesto de venta y coordinamos la entrega.</p></div>
        <div class="c">contacto@nexolibre.com<br>+54 9 11 6741-0993</div></div>
      ${global.NEXO_FIRMA.celdaHTML("Por Nexolibre", { estilo: `margin-top:${global.NEXO_FIRMA.MARGEN_SUPERIOR};width:40%;border-top:1px solid #645d56;padding-top:6px;font-size:11px;line-height:1.4;break-inside:avoid;page-break-inside:avoid` })}
      <p class="pv-grupo"><b>Grupo Nexo</b> · Nexolibre es miembro de Grupo Nexo · Argentina · Chile · Estados Unidos</p>`)}`;
  }

  global.NEXO_PROPUESTA_VENTA = { construirPropuestaVenta, renderPropuestaVentaHTML, textoPlanPago, pctTxt };
})(window);
