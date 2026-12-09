/* ============================================================
   Nexolibre · Generación del Programa de Continuidad Operativa en .docx
   ------------------------------------------------------------
   Toma el modelo de contrato.js y arma un Word real, con la puesta en
   página de la plantilla final: A4, márgenes de diseño y viñetas grises.

   La librería (≈1 MB) se carga bajo demanda la primera vez que se pide
   una descarga, para no penalizar la carga de la app.
   ============================================================ */

// Puesta en página de la plantilla final (valores en twips)
const PAGINA = {
  ancho: 11906, alto: 16838,            // A4
  margen: { top: 1134, right: 1247, bottom: 1531, left: 1247, header: 709, footer: 709 },
};
const DC = {
  orange: "EF8F03", taupe: "645D56", ink: "211C16",
  mut: "8C867D", line: "D9D3CA", crema: "F4F1EC", white: "FFFFFF",
  vineta: "747474", // gris de viñetas de la plantilla final
};
// Tipografías del .docx. Antes eran "Exo" y "Helvetica Neue": el archivo se
// veía bien en una Mac con las dos, pero al pasarlo a PDF en otro programa
// (Word web, Windows, Google Docs) faltaban y salía todo en Times New Roman.
// - Texto: Arial, que está en todos lados y es casi igual a Helvetica.
// - Títulos: Exo va DENTRO del archivo (fuente embebida, licencia OFL), con
//   nombre propio para que no la pise una Exo instalada de otro peso. Es la
//   Exo Bold (peso 700) guardada como regular: la biblioteca solo embebe la
//   variante regular, así que esos textos van sin negrita y no se engrosan
//   dos veces.
const FH = "Exo Nexolibre", FB = "Arial";
const FUENTE_TITULOS = "assets/fuentes/ExoNexolibre.ttf";

let _docxCargando = null;
function cargarDocx() {
  if (_docxCargando) return _docxCargando;
  const lib = window.docx ? Promise.resolve(window.docx) : new Promise((res, rej) => {
    const s = document.createElement("script");
    // Con versión: la biblioteca tiene un ajuste propio (fontKey en mayúsculas)
    // y el navegador podía seguir usando la copia vieja.
    s.src = "vendor/docx.iife.js?v=2";
    s.onload = () => (window.docx ? res(window.docx) : rej(new Error("no se pudo inicializar docx")));
    s.onerror = () => rej(new Error("no se pudo descargar el generador de Word"));
    document.head.appendChild(s);
  });
  _docxCargando = Promise.all([lib, fetch(FUENTE_TITULOS).then((r) => {
    if (!r.ok) throw new Error("falta la tipografía de los títulos");
    return r.arrayBuffer();
  })]).then(([D, fuente]) => conTipografias(D, new Uint8Array(fuente)))
    .catch((e) => { _docxCargando = null; throw e; });
  return _docxCargando;
}

// La misma biblioteca, con la tipografía de títulos embebida en todo
// documento y sin negrita sintética sobre ella (ya es bold).
function conTipografias(D, fuente) {
  class TextRun extends D.TextRun {
    constructor(o) { super(o && typeof o === "object" && o.font === FH ? { ...o, bold: false } : o); }
  }
  class Document extends D.Document {
    // Arial también como letra por defecto: los renglones vacíos y las
    // viñetas sin fuente propia salían en Times New Roman.
    constructor(o) {
      super({ ...o, fonts: [...(o.fonts || []), { name: FH, data: fuente, characterSet: "00" }],
        styles: { ...(o.styles || {}), default: { ...(o.styles?.default || {}),
          document: { run: { font: FB, ...(o.styles?.default?.document?.run || {}) } } } } });
    }
  }
  return { ...D, TextRun, Document };
}

const _imgCache = {};
async function imagen(nombre) {
  if (!_imgCache[nombre]) {
    const r = await fetch(`assets/${nombre}`);
    if (!r.ok) throw new Error(`falta ${nombre}`);
    _imgCache[nombre] = new Uint8Array(await r.arrayBuffer());
  }
  return _imgCache[nombre];
}

// Fila de firmas: Nexolibre a la izquierda (firma del CEO, nombre y cargo,
// de firma.js) y el cliente a la derecha. La imagen va en una fila propia,
// sin bordes, encima de la línea: Word no deja superponerla como en el PDF.
// Las dos celdas de esa fila tienen la misma altura, así las líneas quedan
// parejas aunque no haya imagen.
function tablaFirmasDocx(D, etiquetaNx, celdaCliente, { plantilla = false } = {}) {
  const { Paragraph, TextRun, Table, TableRow, TableCell, WidthType, BorderStyle } = D;
  const F = NEXO_FIRMA.FIRMANTE;
  const ninguno = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
  const sinBorde = ["top", "bottom", "left", "right", "insideHorizontal", "insideVertical"].reduce((a, k) => (a[k] = ninguno, a), {});
  const img = NEXO_FIRMA.imagenDocx(D, { plantilla });
  const linea = { top: { style: BorderStyle.SINGLE, size: 6, color: DC.ink } };
  const t = (text, o = {}) => new TextRun({ text, size: o.size ?? 17, bold: o.bold, color: o.color, font: FB });
  const celdaNx = [
    new Paragraph({ children: [t(etiquetaNx, { bold: true, size: 18 })] }),
    new Paragraph({ children: [t(F.nombre)] }),
    new Paragraph({ children: [t(F.cargo, { color: DC.mut })] }),
  ];
  const ancho = celdaCliente ? 50 : 45;
  const filaImg = new TableRow({ height: { value: 1000, rule: "atLeast" }, children: [
    new TableCell({ width: { size: ancho, type: WidthType.PERCENTAGE }, borders: sinBorde, verticalAlign: "bottom",
      children: [new Paragraph({ indent: { left: 80 }, children: img ? [img] : [] })] }),
    ...(celdaCliente ? [new TableCell({ width: { size: 50, type: WidthType.PERCENTAGE }, borders: sinBorde, children: [new Paragraph({ children: [] })] })]
      : [new TableCell({ width: { size: 55, type: WidthType.PERCENTAGE }, borders: sinBorde, children: [new Paragraph({ children: [] })] })]),
  ] });
  const filaTxt = new TableRow({ cantSplit: true, children: [
    new TableCell({ width: { size: ancho, type: WidthType.PERCENTAGE }, margins: { top: 80, right: 200 }, borders: linea, children: celdaNx }),
    celdaCliente
      ? new TableCell({ width: { size: 50, type: WidthType.PERCENTAGE }, margins: { top: 80, left: 200 }, borders: linea, children: celdaCliente })
      : new TableCell({ width: { size: 55, type: WidthType.PERCENTAGE }, borders: sinBorde, children: [new Paragraph({ children: [] })] }),
  ] });
  return new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, borders: sinBorde, rows: [filaImg, filaTxt] });
}

async function generarDocx(id) {
  const c = state.data.find((x) => x.id === id);
  // Una propuesta comercial tiene su propio documento, sin cláusulas.
  if (!c) return (state.propuestas || []).some((p) => p.id === id) ? generarPropuestaDocx(id) : undefined;
  toast("Generando documento…");
  try {
    const D = await cargarDocx();
    await NEXO_FIRMA.cargar();
    const m = NEXO_CONTRATO.construirContrato(c, { plantilla: false });
    const blob = await armarDocx(D, m, c);
    const nombre = `${c.numero || "Contrato"} - ${nombreCliente(c)} - ${m.esContrato ? "Programa" : "Propuesta"} de Continuidad Operativa.docx`
      .replace(/[\/\\:*?"<>|]/g, "-");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = nombre;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    toast("Documento descargado ✓");
  } catch (e) {
    toast("No se pudo generar el .docx: " + e.message, true, true);
  }
}

async function armarDocx(D, m, c) {
  const {
    Document, Packer, Paragraph, TextRun, AlignmentType, BorderStyle,
    Table, TableRow, TableCell, WidthType, ImageRun, Footer, PageBreak, ShadingType,
  } = D;

  const dec = (s) => String(s ?? "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&nbsp;/g, " ");
  // Respeta <b> y pinta los [campos] pendientes en naranja
  const runs = (frag, { size = 20, color = DC.ink, italics = false } = {}) => {
    const out = [];
    let bold = false;
    for (const p of dec(frag).split(/(<\/?b>)/)) {
      if (p === "<b>") { bold = true; continue; }
      if (p === "</b>") { bold = false; continue; }
      if (!p) continue;
      const txt = p.replace(/<[^>]+>/g, "").replace(/\s+/g, " ");
      for (const seg of txt.split(/(\[[^\]]+\])/)) {
        if (!seg) continue;
        const ph = /^\[.+\]$/.test(seg);
        out.push(new TextRun({ text: seg, bold: bold || ph, italics, color: ph ? DC.orange : color, size, font: FB }));
      }
    }
    return out;
  };
  const P = (frag, o = {}) => new Paragraph({ children: runs(frag, o), spacing: { after: o.after ?? 120, line: 280 }, alignment: o.align });
  const H2 = (t) => new Paragraph({
    children: [new TextRun({ text: t.toUpperCase(), bold: true, color: DC.taupe, size: 24, font: FH })],
    spacing: { before: 320, after: 120 }, keepNext: true,
    border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: DC.line, space: 4 } },
  });
  const H3 = (t) => new Paragraph({
    children: [new TextRun({ text: t, bold: true, color: DC.taupe, size: 21, font: FH })],
    spacing: { before: 220, after: 60 }, keepNext: true,
  });
  const bullet = (t) => new Paragraph({
    children: runs(t, { size: 19 }), bullet: { level: 0 },
    spacing: { after: 70, line: 270 },
    run: { color: DC.vineta },
  });
  const cell = (frag, { w, head = false, bg, size = 19 } = {}) => new TableCell({
    width: { size: w, type: WidthType.PERCENTAGE },
    shading: bg ? { type: ShadingType.CLEAR, fill: bg } : undefined,
    margins: { top: 70, bottom: 70, left: 110, right: 110 },
    children: [new Paragraph({
      children: head
        ? [new TextRun({ text: dec(frag), bold: true, color: bg === DC.taupe ? DC.white : DC.taupe, size, font: FB })]
        : runs(frag, { size }),
    })],
  });
  const tbl = (rows) => new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: ["top", "bottom", "left", "right", "insideHorizontal", "insideVertical"]
      .reduce((a, k) => (a[k] = { style: BorderStyle.SINGLE, size: 4, color: DC.line }, a), {}),
    rows,
  });
  const img = async (f, w, h) => new Paragraph({
    children: [new ImageRun({ type: "png", data: await imagen(f), transformation: { width: w, height: h } })],
    spacing: { after: 60 },
  });

  const kids = [];

  // ---------- Encabezado ----------
  kids.push(await img("nexolibre-logo.png", 190, 44));
  kids.push(new Paragraph({
    children: [new TextRun({ text: "Ingeniería médica multimarca · Diagnóstico por imágenes MRI / CT", color: DC.mut, size: 17, font: FB })],
    spacing: { after: 60 },
    border: { bottom: { style: BorderStyle.SINGLE, size: 18, color: DC.orange, space: 6 } },
  }));
  kids.push(new Paragraph({ children: runs(m.kicker, { size: 16, color: DC.orange }), spacing: { before: 200, after: 40 } }));
  kids.push(new Paragraph({ children: [new TextRun({ text: m.etiquetaPub, bold: true, color: DC.orange, size: 40, font: FH })], spacing: { after: 20 } }));
  kids.push(new Paragraph({ children: [new TextRun({ text: m.subtitulo, color: DC.mut, size: 19, font: FB })], spacing: { after: 200 } }));

  // ---------- Cliente ----------
  if (m.filasCliente.length) {
    kids.push(tbl(m.filasCliente.map(([l1, v1, l2, v2]) => new TableRow({
      children: v2 === null && l2 === null
        ? [cell(l1, { w: 22, head: true, bg: DC.crema }), cell(v1 ?? "—", { w: 78 })]
        : [cell(l1, { w: 22, head: true, bg: DC.crema }), cell(v1 ?? "—", { w: 28 }),
           cell(l2, { w: 22, head: true, bg: DC.crema }), cell(v2 ?? "—", { w: 28 })],
    }))));
  }

  // ---------- Equipos ----------
  if (m.equipos.length) {
    kids.push(H2("Equipos cubiertos"));
    kids.push(tbl([
      new TableRow({
        tableHeader: true,
        children: [cell("#", { w: 6, head: true, bg: DC.taupe }), cell("Equipo", { w: 30, head: true, bg: DC.taupe }),
                   cell("Marca", { w: 20, head: true, bg: DC.taupe }), cell("Modalidad", { w: 18, head: true, bg: DC.taupe }),
                   cell("Ubicación", { w: 26, head: true, bg: DC.taupe })],
      }),
      ...m.equipos.map((e) => new TableRow({
        children: [cell(String(e.n), { w: 6 }), cell(e.modelo || "—", { w: 30 }), cell(e.marca || "—", { w: 20 }),
                   cell(e.modalidad, { w: 18 }), cell(e.ubicacion || "—", { w: 26 })],
      })),
    ]));
  }

  // ---------- Alcance / reparaciones ----------
  if (m.alcance.length) { kids.push(H2("Alcance del servicio")); m.alcance.forEach((a) => kids.push(bullet(a))); }
  if (m.reparaciones.length) { kids.push(H2("Reparaciones de partes incluidas")); m.reparaciones.forEach((r) => kids.push(bullet(r))); }

  // ---------- Económicas ----------
  if (m.economico.length) {
    kids.push(H2("Condiciones económicas"));
    kids.push(tbl(m.economico.map(([l, v]) => new TableRow({
      children: [cell(l, { w: 34, head: true, bg: DC.taupe }), cell(v, { w: 66 })],
    }))));
  }

  // ---------- Exclusiones ----------
  if (m.exclusiones.length) { kids.push(H2("Exclusiones")); m.exclusiones.forEach((e) => kids.push(bullet(e))); }

  // ---------- ANEXO I ----------
  kids.push(new Paragraph({ children: [new PageBreak()] }));
  kids.push(new Paragraph({ children: [new TextRun({ text: "ANEXO I", bold: true, color: DC.orange, size: 16, font: FB })], spacing: { after: 40 } }));
  kids.push(new Paragraph({ children: [new TextRun({ text: "Términos y Condiciones Generales del Programa", bold: true, color: DC.taupe, size: 34, font: FH })], spacing: { after: 160 } }));
  kids.push(P(m.preambulo, { size: 20, align: AlignmentType.JUSTIFIED, after: 180 }));
  for (const cl of m.clausulas) {
    kids.push(H3(cl.titulo));
    kids.push(P(cl.cuerpo, { size: 19, align: AlignmentType.JUSTIFIED, after: 140 }));
  }

  // ---------- Firmas ----------
  kids.push(new Paragraph({ text: "", spacing: { before: 300 }, keepNext: true }));
  kids.push(tablaFirmasDocx(D, "Por el Prestador · Nexolibre", [
    new Paragraph({ children: [new TextRun({ text: "Por el Cliente · ", bold: true, size: 18, font: FB }), ...runs(m.firmaCliente, { size: 18 })] }),
    new Paragraph({ children: [new TextRun({ text: "Aclaración / cargo:", size: 17, color: DC.mut, font: FB })] }),
  ], { plantilla: m.plantilla }));

  // ---------- ANEXO II ----------
  if (m.fichas.length) {
    kids.push(new Paragraph({ children: [new PageBreak()] }));
    kids.push(new Paragraph({ children: [new TextRun({ text: "ANEXO II", bold: true, color: DC.orange, size: 16, font: FB })], spacing: { after: 40 } }));
    kids.push(new Paragraph({ children: [new TextRun({ text: "Ficha Técnica por Equipo", bold: true, color: DC.taupe, size: 34, font: FH })], spacing: { after: 180 } }));
    for (const f of m.fichas) {
      kids.push(H3(`Ficha Técnica N.º ${f.n}`));
      kids.push(tbl(f.filas.map(([l1, v1, l2, v2]) => new TableRow({
        children: l2 === null
          ? [cell(l1, { w: 22, head: true, bg: DC.crema }), cell(v1 || "—", { w: 78 })]
          : [cell(l1, { w: 22, head: true, bg: DC.crema }), cell(v1 || "—", { w: 28 }),
             cell(l2, { w: 22, head: true, bg: DC.crema }), cell(v2 || "—", { w: 28 })],
      }))));
    }
    if (m.notaCT) {
      kids.push(new Paragraph({ children: runs(m.notaCT, { size: 17, color: DC.mut, italics: true }), spacing: { before: 140 } }));
    }
  }

  // ---------- Documento ----------
  const doc = new Document({
    creator: "Nexolibre",
    title: `${m.esContrato ? "Contrato" : "Propuesta"} · Programa de Continuidad Operativa NexoCare`,
    description: "Generado desde el sistema de gestión de contratos de Nexolibre",
    sections: [{
      properties: { page: { size: { width: PAGINA.ancho, height: PAGINA.alto }, margin: PAGINA.margen } },
      footers: {
        default: new Footer({
          children: [
            new Paragraph({
              alignment: AlignmentType.CENTER, spacing: { before: 100 },
              border: { top: { style: BorderStyle.SINGLE, size: 4, color: DC.line, space: 6 } },
              children: [new TextRun({ text: m.pie, color: DC.mut, size: 15, font: FB })],
            }),
            new Paragraph({
              alignment: AlignmentType.CENTER, spacing: { before: 40 },
              children: [new TextRun({ text: "Nexolibre es miembro de  ", color: DC.mut, size: 15, font: FB }),
                         new ImageRun({ type: "png", data: await imagen("gruponexo-logo.png"), transformation: { width: 74, height: 23 } })],
            }),
          ],
        }),
      },
      children: kids,
    }],
  });
  return Packer.toBlob(doc);
}

// ============================================================
//  Presupuesto en .docx (misma puesta en página y estilo)
// ============================================================
async function generarPresupuestoDocx(id) {
  const p = (state.presupuestos || []).find((x) => x.id === id);
  if (!p) return;
  toast("Generando presupuesto…");
  try {
    const D = await cargarDocx();
    await NEXO_FIRMA.cargar();
    const m = NEXO_PRESUPUESTO.construirPresupuesto(p, { plantilla: false });
    const blob = await armarPresupuestoDocx(D, m);
    const nombre = `${p.numero || "Presupuesto"}${p.version > 1 ? ` v${p.version}` : ""} - ${nombreCliente(p)} - Presupuesto ${m.tipoLabel}.docx`.replace(/[\/\\:*?"<>|]/g, "-");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = nombre;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    toast("Presupuesto descargado ✓");
  } catch (e) {
    toast("No se pudo generar el .docx: " + e.message, true, true);
  }
}
async function armarPresupuestoDocx(D, m) {
  const {
    Document, Packer, Paragraph, TextRun, AlignmentType, BorderStyle,
    Table, TableRow, TableCell, WidthType, ImageRun, Footer, ShadingType,
  } = D;

  const dec = (s) => String(s ?? "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&nbsp;/g, " ");
  const runs = (frag, { size = 19, color = DC.ink } = {}) => {
    const out = [];
    let bold = false;
    for (const part of dec(frag).split(/(<\/?b>)/)) {
      if (part === "<b>") { bold = true; continue; }
      if (part === "</b>") { bold = false; continue; }
      if (!part) continue;
      const txt = part.replace(/<[^>]+>/g, "").replace(/\s+/g, " ");
      for (const seg of txt.split(/(\[[^\]]+\])/)) {
        if (!seg) continue;
        const ph = /^\[.+\]$/.test(seg);
        out.push(new TextRun({ text: seg, bold: bold || ph, color: ph ? DC.orange : color, size, font: FB }));
      }
    }
    return out;
  };
  const P = (frag, o = {}) => new Paragraph({ children: runs(frag, o), spacing: { after: o.after ?? 120, line: 280 }, alignment: o.align });
  const H2 = (t) => new Paragraph({
    children: [new TextRun({ text: t.toUpperCase(), bold: true, color: DC.taupe, size: 24, font: FH })],
    spacing: { before: 300, after: 100 }, keepNext: true,
    border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: DC.line, space: 4 } },
  });
  const cellTxt = (frag, { w, head = false, bg, num = false, strong = false } = {}) => new TableCell({
    width: { size: w, type: WidthType.PERCENTAGE },
    shading: bg ? { type: ShadingType.CLEAR, fill: bg } : undefined,
    margins: { top: 60, bottom: 60, left: 100, right: 100 },
    children: [new Paragraph({
      alignment: num ? AlignmentType.RIGHT : AlignmentType.LEFT,
      children: head
        ? [new TextRun({ text: dec(frag), bold: true, color: DC.white, size: 18, font: FB })]
        : (strong ? [new TextRun({ text: dec(frag).replace(/<[^>]+>/g, ""), bold: true, size: 18, font: FB })] : runs(frag, { size: 18 })),
    })],
  });
  // Tabla genérica a partir de {head:[{t,w,num}], rows:[[{t,num,strong}]]}
  const tabla = (t, headBg = DC.taupe) => new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: ["top", "bottom", "left", "right", "insideHorizontal", "insideVertical"]
      .reduce((a, k) => (a[k] = { style: BorderStyle.SINGLE, size: 4, color: DC.line }, a), {}),
    rows: [
      new TableRow({ tableHeader: true, children: t.head.map((h) => cellTxt(h.t, { w: h.w, head: true, bg: headBg, num: h.num })) }),
      ...t.rows.map((r) => new TableRow({ children: r.map((c, i) => cellTxt(c.t, { w: t.head[i].w, num: t.head[i].num, strong: c.strong })) })),
    ],
  });

  const kids = [];
  kids.push(new Paragraph({
    children: [new ImageRun({ type: "png", data: await imagen("nexolibre-logo.png"), transformation: { width: 190, height: 44 } })],
    spacing: { after: 60 },
  }));
  kids.push(new Paragraph({
    children: [new TextRun({ text: "Ingeniería médica multimarca · Diagnóstico por imágenes MRI / CT", color: DC.mut, size: 17, font: FB })],
    spacing: { after: 60 }, border: { bottom: { style: BorderStyle.SINGLE, size: 18, color: DC.orange, space: 6 } },
  }));
  kids.push(new Paragraph({ children: runs(m.kicker, { size: 16, color: DC.orange }), spacing: { before: 200, after: 40 } }));
  kids.push(new Paragraph({ children: [new TextRun({ text: m.titulo, bold: true, color: DC.orange, size: 40, font: FH })], spacing: { after: 20 } }));
  kids.push(new Paragraph({ children: [new TextRun({ text: m.subtitulo, color: DC.mut, size: 19, font: FB })], spacing: { after: 200 } }));

  if (m.filasCliente.length) {
    // Datos del cliente: mismo layout de dos pares por fila que el contrato.
    kids.push(new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      borders: ["top", "bottom", "left", "right", "insideHorizontal", "insideVertical"].reduce((a, k) => (a[k] = { style: BorderStyle.SINGLE, size: 4, color: DC.line }, a), {}),
      rows: m.filasCliente.map(([l1, v1, l2, v2]) => new TableRow({
        children: v2 === null && l2 === null
          ? [cellTxt(l1, { w: 22, head: false, bg: DC.crema, strong: true }), cellTxt(v1 ?? "—", { w: 78 })]
          : [cellTxt(l1, { w: 22, bg: DC.crema, strong: true }), cellTxt(v1 ?? "—", { w: 28 }), cellTxt(l2, { w: 22, bg: DC.crema, strong: true }), cellTxt(v2 ?? "—", { w: 28 })],
      })),
    }));
  }

  kids.push(P(m.intro, { size: 20, align: AlignmentType.JUSTIFIED, after: 160 }));

  if (m.tabla.rows.length) { kids.push(H2("Detalle")); kids.push(tabla(m.tabla)); }

  // Totales (tabla a la derecha, dos columnas)
  kids.push(H2("Totales"));
  kids.push(new Table({
    width: { size: 60, type: WidthType.PERCENTAGE },
    alignment: AlignmentType.RIGHT,
    borders: ["insideHorizontal", "bottom"].reduce((a, k) => (a[k] = { style: BorderStyle.SINGLE, size: 2, color: DC.line }, a), { top: { style: BorderStyle.NONE }, left: { style: BorderStyle.NONE }, right: { style: BorderStyle.NONE }, insideVertical: { style: BorderStyle.NONE } }),
    rows: m.totales.map(([l, v, big]) => new TableRow({
      children: [
        new TableCell({ width: { size: 60, type: WidthType.PERCENTAGE }, margins: { top: 50, bottom: 50, left: 100 }, children: [new Paragraph({ children: [new TextRun({ text: l, bold: !!big, color: big ? DC.taupe : DC.ink, size: big ? 20 : 18, font: FB })] })] }),
        new TableCell({ width: { size: 40, type: WidthType.PERCENTAGE }, margins: { top: 50, bottom: 50, right: 100 }, children: [new Paragraph({ alignment: AlignmentType.RIGHT, children: [new TextRun({ text: v, bold: true, color: big ? DC.orange : DC.ink, size: big ? 22 : 18, font: FB })] })] }),
      ],
    })),
  }));

  if (m.condiciones.length) {
    kids.push(H2("Condiciones comerciales"));
    kids.push(new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      borders: ["top", "bottom", "left", "right", "insideHorizontal", "insideVertical"].reduce((a, k) => (a[k] = { style: BorderStyle.SINGLE, size: 4, color: DC.line }, a), {}),
      rows: m.condiciones.map(([l, v]) => new TableRow({ children: [cellTxt(l, { w: 28, bg: DC.crema, strong: true }), cellTxt(v, { w: 72 })] })),
    }));
  }

  if (m.notas.length) {
    kids.push(H2("Notas"));
    for (const n of m.notas) kids.push(P(`· ${n}`, { size: 18, after: 60 }));
  }

  // Anexo de garantía. Va después de la firma en el papel? No: antes, para que
  // lo que el cliente firma incluya la cobertura que se le prometió.
  if (m.garantia) {
    kids.push(H2(`Anexo I · Garantía (${m.garantia.plazo})`));
    if (m.garantia.libre) {
      kids.push(P(m.garantia.libre, { size: 18, align: AlignmentType.JUSTIFIED, after: 120 }));
    } else {
      kids.push(new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        borders: ["top", "bottom", "left", "right", "insideHorizontal", "insideVertical"].reduce((a, k) => (a[k] = { style: BorderStyle.SINGLE, size: 4, color: DC.line }, a), {}),
        rows: m.garantia.puntos.map(([l, v]) => new TableRow({
          children: [cellTxt(l, { w: 26, bg: DC.crema, strong: true }), cellTxt(v, { w: 74 })],
        })),
      }));
    }
  }

  // Firmas
  kids.push(new Paragraph({ text: "", spacing: { before: 300 }, keepNext: true }));
  kids.push(tablaFirmasDocx(D, "Por Nexolibre", [
    new Paragraph({ children: [new TextRun({ text: "Conformidad del Cliente · ", bold: true, size: 18, font: FB }), ...runs(m.firmaCliente, { size: 18 })] }),
    new Paragraph({ children: [new TextRun({ text: "Aclaración / cargo:", size: 17, color: DC.mut, font: FB })] }),
  ], { plantilla: m.plantilla }));

  const doc = new Document({
    creator: "Nexolibre",
    title: `Presupuesto · ${m.tipoLabel}`,
    description: "Presupuesto generado desde el sistema de gestión de Nexolibre",
    sections: [{
      properties: { page: { size: { width: PAGINA.ancho, height: PAGINA.alto }, margin: PAGINA.margen } },
      footers: {
        default: new Footer({
          children: [
            new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 100 }, border: { top: { style: BorderStyle.SINGLE, size: 4, color: DC.line, space: 6 } }, children: [new TextRun({ text: m.pie, color: DC.mut, size: 15, font: FB })] }),
            new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 40 }, children: [new TextRun({ text: "Nexolibre es miembro de  ", color: DC.mut, size: 15, font: FB }), new ImageRun({ type: "png", data: await imagen("gruponexo-logo.png"), transformation: { width: 74, height: 23 } })] }),
          ],
        }),
      },
      children: kids,
    }],
  });
  return Packer.toBlob(doc);
}

window.generarDocx = generarDocx;
window.generarPresupuestoDocx = generarPresupuestoDocx;

// ============================================================
//  Propuesta comercial en .docx (propuesta.js)
//  Membrete en encabezado y pie, una hoja por sección: portada,
//  alcance y propuesta económica. Sin cláusulas: eso es del contrato.
// ============================================================
async function generarPropuestaDocx(id) {
  const p = (state.propuestas || []).find((x) => x.id === id);
  if (!p) return;
  const cli = (state.clientes || []).find((c) => c.id === p.clienteId) || {};
  toast("Generando propuesta…");
  try {
    const D = await cargarDocx();
    await NEXO_FIRMA.cargar();
    const m = NEXO_PROPUESTA.construirPropuesta(p, cli);
    const blob = await armarPropuestaDocx(D, m);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${m.nombreArchivo}.docx`.replace(/[\/\\:*?"<>|]/g, "-");
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    toast("Propuesta descargada ✓");
  } catch (e) {
    toast("No se pudo generar el .docx: " + e.message, true, true);
  }
}

async function armarPropuestaDocx(D, m) {
  const {
    Document, Packer, Paragraph, TextRun, AlignmentType, BorderStyle,
    Table, TableRow, TableCell, WidthType, ImageRun, Header, Footer, PageBreak, ShadingType,
  } = D;
  const GRIS = "8C867D", OSCURO = "4A443E", RESALTE = "C47500";

  const dec = (s) => String(s ?? "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, " ");
  // <b> negrita, <em> resaltado naranja de la marca.
  const runs = (frag, { size = 20, color = DC.ink, bold: base = false, italics = false, font = FB } = {}) => {
    const out = [];
    let b = false, e = false;
    for (const part of dec(frag).split(/(<\/?(?:b|em)>)/)) {
      if (part === "<b>") { b = true; continue; }
      if (part === "</b>") { b = false; continue; }
      if (part === "<em>") { e = true; continue; }
      if (part === "</em>") { e = false; continue; }
      if (!part) continue;
      out.push(new TextRun({ text: part.replace(/<[^>]+>/g, ""), bold: base || b || e, italics, color: e ? RESALTE : color, size, font }));
    }
    return out;
  };
  const P = (frag, o = {}) => new Paragraph({ children: runs(frag, o), alignment: o.align ?? AlignmentType.JUSTIFIED,
    spacing: { before: o.before ?? 0, after: o.after ?? 140, line: 276 }, keepNext: o.keepNext });
  const kicker = () => new Paragraph({ children: [new TextRun({ text: m.kicker, bold: true, color: DC.orange, size: 16, font: FB, characterSpacing: 40 })], spacing: { before: 200, after: 60 } });
  const H1 = (frag) => new Paragraph({ children: runs(frag, { size: 34, bold: true, color: DC.taupe, font: FH }), spacing: { after: 60 } });
  const linea = () => new Paragraph({ children: [], spacing: { before: 120, after: 240 },
    border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: DC.line, space: 1 } } });
  const H3 = (frag) => P(frag, { size: 20, bold: true, color: OSCURO, font: FH, after: 40, before: 120, keepNext: true, align: AlignmentType.LEFT });
  const salto = () => new Paragraph({ children: [new PageBreak()] });
  const sinBorde = ["top", "bottom", "left", "right", "insideHorizontal", "insideVertical"]
    .reduce((a, k) => (a[k] = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" }, a), {});
  const conBorde = ["top", "bottom", "left", "right", "insideHorizontal", "insideVertical"]
    .reduce((a, k) => (a[k] = { style: BorderStyle.SINGLE, size: 4, color: DC.ink }, a), {});
  const celda = (hijos, w, o = {}) => new TableCell({ width: { size: w, type: WidthType.PERCENTAGE }, children: hijos,
    shading: o.bg ? { type: ShadingType.CLEAR, fill: o.bg } : undefined,
    margins: { top: o.pad ?? 110, bottom: o.pad ?? 110, left: 140, right: 140 } });

  const kids = [];

  // ---------- Portada ----------
  kids.push(kicker());
  kids.push(H1(`${m.titulo.pre ? m.titulo.pre + " " : ""}<em>${m.titulo.resaltado}</em>`));
  kids.push(P(`Preparado exclusivamente para <em>${m.cliente}</em>${m.plan ? ` · ${m.plan}` : ""}`, { color: GRIS, after: 20, align: AlignmentType.LEFT }));
  kids.push(P(`${m.numero ? `Propuesta ${m.numero} · ` : ""}${m.fecha}`, { color: GRIS, size: 16, after: 0, align: AlignmentType.LEFT }));
  kids.push(linea());
  kids.push(P(m.intro.destacado, { bold: true, size: 22, color: OSCURO, after: 200 }));
  m.intro.parrafos.forEach((t) => kids.push(P(t)));
  if (m.equipos.length) {
    kids.push(new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, borders: conBorde, rows: [
      new TableRow({ tableHeader: true, children: ["#", "Equipo", "Modalidad", "Ubicación", ...(m.porEquipo ? ["Canon mensual"] : [])].map((h, i) =>
        celda([P(h, { bold: true, color: OSCURO, after: 0, align: AlignmentType.LEFT })], (m.porEquipo ? [6, 36, 14, 22, 22] : [6, 50, 18, 26])[i], { bg: DC.crema, pad: 60 })) }),
      ...m.equipos.map((e) => new TableRow({ children: [String(e.n), e.equipo, e.modalidad, e.ubicacion || "—", ...(m.porEquipo ? [e.canon || "—"] : [])].map((v, i) =>
        celda([P(v, { after: 0, align: AlignmentType.LEFT })], (m.porEquipo ? [6, 36, 14, 22, 22] : [6, 50, 18, 26])[i], { pad: 60 })) })),
    ] }));
  }

  // ---------- Alcance ----------
  kids.push(salto());
  kids.push(kicker());
  kids.push(H1("Alcance del Programa"));
  kids.push(linea());
  kids.push(P(m.alcanceIntro, { after: 200 }));
  for (const a of m.alcance) {
    kids.push(H3(a.titulo));
    kids.push(P(a.porque, { after: 20, keepNext: true }));
    kids.push(P(a.que, { color: GRIS }));
  }
  if (m.opcionales) { kids.push(H3("Servicios opcionales")); kids.push(P(m.opcionales)); }

  // ---------- Propuesta económica ----------
  kids.push(salto());
  kids.push(kicker());
  kids.push(H1("Propuesta Económica"));
  kids.push(linea());
  kids.push(P(m.economicaIntro));
  if (m.referencia) { kids.push(H3("Valor de referencia del Programa")); kids.push(P(m.referencia, { bold: true, size: 24, align: AlignmentType.LEFT })); }
  if (m.precio) { kids.push(H3(m.precioTitulo)); kids.push(P(m.precio, { bold: true, size: 24, align: AlignmentType.LEFT })); }
  if (m.precioNota) kids.push(P(m.precioNota));
  kids.push(H3("Condiciones comerciales"));
  kids.push(new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, borders: conBorde,
    rows: m.condiciones.map(([l, v]) => new TableRow({ children: [
      celda([P(l, { bold: true, color: OSCURO, size: 19, after: 0, align: AlignmentType.LEFT })], 38, { bg: DC.crema }),
      celda([P(v, { size: 19, after: 0, align: AlignmentType.LEFT })], 62),
    ] })) }));
  kids.push(P(m.aviso, { italics: true, color: GRIS, size: 16, before: 120 }));
  kids.push(linea());
  kids.push(P(m.cierre));
  kids.push(new Paragraph({ text: "", spacing: { before: 200 }, keepNext: true }));
  kids.push(tablaFirmasDocx(D, "Por Nexolibre", null));

  const { header, footer } = await membretePropuestaDocx(D, celda);

  const doc = new Document({
    creator: "Nexolibre",
    title: `Propuesta · Programa de Continuidad Operativa · ${dec(m.cliente)}`,
    description: "Generado desde el sistema comercial de Nexolibre",
    sections: [{
      properties: { page: { size: { width: PAGINA.ancho, height: PAGINA.alto },
        margin: { top: 1900, right: 1500, bottom: 1700, left: 1500, header: 600, footer: 500 } } },
      headers: { default: header },
      footers: { default: footer },
      children: kids,
    }],
  });
  return Packer.toBlob(doc);
}

// Membrete de las propuestas: lema y logo arriba, oficinas y web abajo.
// Lo comparten la de mantenimiento y la de venta, para que salgan iguales.
async function membretePropuestaDocx(D, celda) {
  const { Paragraph, TextRun, AlignmentType, BorderStyle, Table, TableRow, WidthType, ImageRun, Header, Footer } = D;
  const sinBorde = ["top", "bottom", "left", "right", "insideHorizontal", "insideVertical"]
    .reduce((a, k) => (a[k] = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" }, a), {});
  const header = new Header({ children: [new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, borders: sinBorde, rows: [
    new TableRow({ children: [
      celda(["innovación", "y crecimiento", "continuo_"].map((t) => new Paragraph({ children: [new TextRun({ text: t, italics: true, color: DC.orange, size: 20, font: FB })] })), 50, { pad: 0 }),
      celda([new Paragraph({ alignment: AlignmentType.RIGHT, children: [new ImageRun({ type: "png", data: await imagen("nexolibre-logo.png"), transformation: { width: 172, height: 40 } })] })], 50, { pad: 0 }),
    ] }),
  ] })] });
  const footer = new Footer({ children: [new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, borders: sinBorde, rows: [
    new TableRow({ children: [
      ...NEXO_PROPUESTA.OFICINAS.map((o) => celda([
        new Paragraph({ children: [new TextRun({ text: o.pais, color: DC.orange, size: 13, font: FB })] }),
        ...o.lineas.map((l) => new Paragraph({ children: [new TextRun({ text: l, color: DC.taupe, size: 13, font: FB })] })),
      ], 21, { pad: 0 })),
      celda([new Paragraph({ alignment: AlignmentType.RIGHT, children: [new TextRun({ text: "www.nexolibre.com", bold: true, color: DC.orange, size: 18, font: FB })] })], 37, { pad: 0 }),
    ] }),
  ] })] });

  return { header, footer };
}

// ============================================================
//  Propuesta de venta de equipo con plan de pago en .docx
//  (propuesta-venta.js). Antes salía solo en PDF; Maxi la quiere
//  editable como la de mantenimiento, para retocarla antes de mandarla.
//  Mismo modelo que la vista previa: lo que se ve es lo que se baja.
// ============================================================
async function generarPropuestaVentaDocx(id) {
  const p = (state.propuestas || []).find((x) => x.id === id);
  if (!p) return;
  const cli = (state.clientes || []).find((c) => c.id === p.clienteId) || {};
  toast("Generando propuesta…");
  try {
    const D = await cargarDocx();
    await NEXO_FIRMA.cargar();
    const m = NEXO_PROPUESTA_VENTA.construirPropuestaVenta(p, cli);
    const blob = await armarPropuestaVentaDocx(D, m);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${m.nombreArchivo}.docx`.replace(/[\/\\:*?"<>|]/g, "-");
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    toast("Propuesta descargada ✓");
  } catch (e) {
    toast("No se pudo generar el .docx: " + e.message, true, true);
  }
}

async function armarPropuestaVentaDocx(D, m) {
  const {
    Document, Packer, Paragraph, TextRun, AlignmentType, BorderStyle,
    Table, TableRow, TableCell, WidthType, PageBreak, ShadingType,
  } = D;
  const GRIS = "8C867D", OSCURO = "4A443E", RESALTE = "C47500";
  const pctTxt = NEXO_PROPUESTA_VENTA.pctTxt;

  const dec = (s) => String(s ?? "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, " ");
  const runs = (frag, { size = 20, color = DC.ink, bold: base = false, italics = false, font = FB } = {}) => {
    const out = [];
    let b = false, e = false;
    for (const part of dec(frag).split(/(<\/?(?:b|em)>)/)) {
      if (part === "<b>") { b = true; continue; }
      if (part === "</b>") { b = false; continue; }
      if (part === "<em>") { e = true; continue; }
      if (part === "</em>") { e = false; continue; }
      if (!part) continue;
      out.push(new TextRun({ text: part.replace(/<[^>]+>/g, ""), bold: base || b || e, italics, color: e ? RESALTE : color, size, font }));
    }
    return out;
  };
  // Interlineado 1,15 solo en el texto corrido: en los títulos grandes
  // Word lo toma como alto fijo y las dos líneas del título se pisaban.
  const P = (frag, o = {}) => new Paragraph({ children: runs(frag, o), alignment: o.align ?? AlignmentType.LEFT,
    spacing: { before: o.before ?? 0, after: o.after ?? 140, ...((o.size ?? 20) <= 22 ? { line: 264 } : {}) }, keepNext: o.keepNext });
  const kicker = (t) => new Paragraph({ children: [new TextRun({ text: `● ${t.toUpperCase()}`, bold: true, color: DC.orange, size: 16, font: FB, characterSpacing: 40 })],
    spacing: { before: 220, after: 60 }, keepNext: true });
  const linea = () => new Paragraph({ children: [], spacing: { before: 60, after: 200 },
    border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: DC.line, space: 1 } } });
  const sinBorde = ["top", "bottom", "left", "right", "insideHorizontal", "insideVertical"]
    .reduce((a, k) => (a[k] = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" }, a), {});
  const bordeFilas = { ...sinBorde, insideHorizontal: { style: BorderStyle.SINGLE, size: 4, color: DC.line },
    bottom: { style: BorderStyle.SINGLE, size: 4, color: DC.line } };
  const celda = (hijos, w, o = {}) => new TableCell({ width: { size: w, type: WidthType.PERCENTAGE }, children: hijos,
    shading: o.bg ? { type: ShadingType.CLEAR, fill: o.bg } : undefined, borders: o.borders,
    margins: { top: o.pad ?? 110, bottom: o.pad ?? 110, left: 140, right: 140 } });
  const tabla = (rows, borders = sinBorde) => new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, borders, rows });
  const dosColumnas = (items, bg, size = 19) => {
    const filas = [];
    for (let i = 0; i < items.length; i += 2) {
      filas.push(new TableRow({ cantSplit: true, children: [items[i], items[i + 1]].map((t) =>
        celda([P(t || "", { size, after: 0 })], 50, { pad: bg ? 110 : 50, bg: t && bg ? bg : undefined,
          borders: t && bg ? { left: { style: BorderStyle.SINGLE, size: 18, color: DC.orange } } : undefined })) }));
    }
    return tabla(filas, { ...sinBorde, insideHorizontal: { style: BorderStyle.SINGLE, size: 24, color: DC.white },
      insideVertical: { style: BorderStyle.SINGLE, size: 24, color: DC.white } });
  };

  const kids = [];

  // ---------- Hoja 1: la propuesta ----------
  kids.push(P(`PROPUESTA COMERCIAL · PROVISIÓN DE EQUIPO · PREPARADO PARA <em>${m.cliente}</em> · ${m.fecha}${m.numero ? ` · ${m.numero}` : ""}`,
    { size: 15, color: GRIS, after: 0 }));
  kids.push(kicker("Propuesta de provisión"));
  kids.push(P(m.titulo.pre, { size: 26, bold: true, color: GRIS, font: FH, after: 0 }));
  kids.push(P(`<em>${m.titulo.resaltado}</em>`, { size: 44, bold: true, color: DC.taupe, font: FH, after: 120 }));
  kids.push(P(m.intro, { size: 22, after: 200 }));
  if (m.cifras.length) {
    const w = Math.floor(100 / m.cifras.length);
    kids.push(tabla([new TableRow({ children: m.cifras.map(([v, sub]) => celda([
      P(v, { size: 28, bold: true, color: DC.orange, font: FH, after: 20 }),
      P(sub, { size: 16, color: OSCURO, after: 0 }),
    ], w, { bg: DC.crema, pad: 160 })) })], { ...sinBorde, top: { style: BorderStyle.SINGLE, size: 18, color: DC.orange },
      insideVertical: { style: BorderStyle.SINGLE, size: 4, color: DC.line } }));
  }
  kids.push(kicker("El equipo"));
  kids.push(tabla([new TableRow({ children: [
    celda([P(m.equipo, { size: 24, bold: true, color: OSCURO, font: FH, after: m.ubicacion ? 20 : 0 }),
      ...(m.ubicacion ? [P(m.ubicacion, { size: 16, color: GRIS, after: 0 })] : [])], 60),
    celda([P(m.precio ? `${m.precio} ${m.iva}` : "", { size: 28, bold: true, color: DC.orange, font: FH, after: 0, align: AlignmentType.RIGHT }),
      ...(m.referencia ? [P(`Valor de referencia ${m.referencia}`, { size: 16, color: GRIS, after: 0, align: AlignmentType.RIGHT })] : [])], 40),
  ] })], { ...sinBorde, top: { style: BorderStyle.SINGLE, size: 4, color: DC.line }, bottom: { style: BorderStyle.SINGLE, size: 4, color: DC.line } }));
  if (m.incluye.length) {
    kids.push(kicker("Qué incluye la provisión"));
    m.incluye.forEach((t) => kids.push(new Paragraph({ children: runs(t, { size: 20 }), bullet: { level: 0 }, spacing: { after: 60 } })));
  }
  if (m.beneficios.length) {
    kids.push(kicker("Beneficios de esta propuesta"));
    kids.push(dosColumnas(m.beneficios, DC.crema));
  }

  // ---------- Hoja 2: plan de pago y condiciones ----------
  kids.push(new Paragraph({ children: [new PageBreak()] }));
  kids.push(kicker("Plan de pago"));
  kids.push(P("Cómo se compone <em>la inversión</em>", { size: 32, bold: true, color: DC.taupe, font: FH, after: 160 }));
  const color = { t: DC.taupe, a: "B9A990", f: DC.orange };
  if (m.tramos.length && m.plan.precio) {
    // La barra del PDF, como una fila de celdas con el ancho de cada parte.
    kids.push(tabla([new TableRow({ height: { value: 480, rule: "atLeast" }, children: m.tramos.map((t) =>
      celda([P(t.pct >= 9 ? pctTxt(t.pct) : "", { size: 18, bold: true, color: DC.white, after: 0, align: AlignmentType.CENTER })],
        Math.max(1, t.pct), { bg: color[t.clase], pad: 90 })) })]));
    kids.push(P(m.tramos.map((t) => `${t.etiqueta} · ${pctTxt(t.pct)}`).join("     "), { size: 16, color: OSCURO, before: 80, after: 160 }));
  }
  const fila = (a, b, c, o = {}) => new TableRow({ cantSplit: true, children: [
    celda([P(a, { size: 19, bold: o.bold, after: 0 }), ...(o.detalle ? [P(o.detalle, { size: 16, color: GRIS, after: 0 })] : [])], 56, { bg: o.bg }),
    celda([P(b, { size: 19, bold: o.bold, after: 0, align: AlignmentType.RIGHT })], 18, { bg: o.bg }),
    celda([P(c, { size: 19, bold: o.bold, after: 0, align: AlignmentType.RIGHT })], 26, { bg: o.bg }),
  ] });
  kids.push(tabla([
    fila("<b>Precio del equipo</b>", "", `<b>${m.precio || "—"}</b>`, { detalle: m.equipo }),
    ...m.tramos.map((t) => fila(t.etiqueta, pctTxt(t.pct), m.importe(t.v), { detalle: t.detalle })),
    ...(m.plan.cuotas ? [fila("Cuota mensual sin interés", `${m.plan.cuotas} cuotas`, m.importe(m.plan.importeCuota), { bold: true, bg: "FDF3E2" })] : []),
    fila(`Total ${m.iva}`, "100%", m.precio || "—", { bold: true }),
  ], bordeFilas));
  kids.push(kicker("Condiciones"));
  kids.push(dosColumnas(m.condiciones.map((t) => `● ${t}`), null, 17));
  if (m.notas) kids.push(P(`<b>Notas:</b> ${m.notas}`, { size: 19, before: 160 }));
  kids.push(tabla([new TableRow({ cantSplit: true, children: [
    celda([P("Avancemos con la provisión.", { size: 28, bold: true, color: DC.white, font: FH, after: 20 }),
      P("Con su conformidad emitimos el presupuesto de venta y coordinamos la entrega.", { size: 18, color: DC.white, after: 0 })], 65, { bg: DC.orange, pad: 180 }),
    celda([P("<b>contacto@nexolibre.com</b>", { size: 18, color: DC.white, after: 0, align: AlignmentType.RIGHT }),
      P("<b>+54 9 11 6741-0993</b>", { size: 18, color: DC.white, after: 0, align: AlignmentType.RIGHT })], 35, { bg: DC.orange, pad: 180 }),
  ] })]));
  kids.push(tablaFirmasDocx(D, "Por Nexolibre", null));
  kids.push(new Paragraph({ children: [], spacing: { before: 60, after: 60 } }));
  kids.push(P("<b>Grupo Nexo</b> · Nexolibre es miembro de Grupo Nexo · Argentina · Chile · Estados Unidos", { size: 16, color: GRIS, after: 0 }));

  const { header, footer } = await membretePropuestaDocx(D, celda);
  const doc = new Document({
    creator: "Nexolibre",
    title: `Propuesta · Provisión de equipo · ${dec(m.cliente)}`,
    description: "Generado desde el sistema comercial de Nexolibre",
    sections: [{
      properties: { page: { size: { width: PAGINA.ancho, height: PAGINA.alto },
        margin: { top: 1900, right: 1500, bottom: 1700, left: 1500, header: 600, footer: 500 } } },
      headers: { default: header },
      footers: { default: footer },
      children: kids,
    }],
  });
  return Packer.toBlob(doc);
}

window.generarPropuestaVentaDocx = generarPropuestaVentaDocx;
