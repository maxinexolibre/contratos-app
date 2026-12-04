/* ============================================================
   Nexolibre · Firma de los documentos
   ------------------------------------------------------------
   Todo documento que Nexolibre firma (presupuesto, propuesta, contrato)
   sale firmado por Gabriel V. Carmona, CEO. Este es el único lugar donde
   está quién firma y cómo se dibuja el bloque: las plantillas HTML y el
   .docx lo toman de acá.

   La imagen de la firma NO vive en este repo, que es público y se sirve
   en Pages: una firma manuscrita recortada y sin fondo, descargable por
   cualquiera, es justo lo que hace falta para falsificar un documento.
   Vive en el repo privado de datos (`CFG.firmaPath`) y se baja con el
   token del usuario, como el resto de los datos. Sin conexión (demo) o si
   el archivo no está, el bloque sale con nombre y cargo y el espacio para
   firmar a mano.

   En modo plantilla tampoco va la imagen: un modelo en blanco con la
   firma del CEO puesto se completa con cualquier cosa.
   ============================================================ */
(function (global) {
  "use strict";

  const FIRMANTE = { nombre: "Gabriel V. Carmona", cargo: "CEO" };
  // Proporción del PNG recortado (ancho / alto). Se usa en el .docx, que
  // necesita las medidas explícitas.
  const PROPORCION = 400 / 350;

  let dataUrl = null, bytes = null, cargando = null;

  async function bajar() {
    const CFG = global.NEXO_CONFIG || {};
    const pat = global.localStorage?.getItem("nexo_pat");
    if (!CFG.firmaPath || !pat || typeof global.ghHeaders !== "function") return;
    const r = await fetch(`https://api.github.com/repos/${CFG.owner}/${CFG.dataRepo}/contents/${CFG.firmaPath}?ref=${CFG.branch}`,
      { headers: { ...global.ghHeaders(), Accept: "application/vnd.github.raw" } });
    if (!r.ok) {
      if (r.status !== 404) console.warn(`No se pudo bajar la firma: GitHub ${r.status}`);
      return;
    }
    const buf = new Uint8Array(await r.arrayBuffer());
    let bin = "";
    for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    bytes = buf;
    dataUrl = `data:image/png;base64,${btoa(bin)}`;
  }

  /**
   * Baja la imagen una vez por sesión. Se llama al arrancar y antes de
   * armar cada documento; las llamadas siguientes devuelven la misma promesa.
   * Nunca falla: sin imagen, el documento sale igual.
   */
  function cargar() {
    if (!cargando) {
      cargando = bajar().catch((e) => { console.warn("Firma no disponible:", e.message); })
        .finally(() => { if (!dataUrl) cargando = null; }); // sin imagen se reintenta la próxima
    }
    return cargando;
  }

  /**
   * Celda de firma de Nexolibre, para la fila `.sign` de las plantillas.
   * La imagen va en absoluto sobre la línea, como una firma real que la
   * pisa, así la línea del cliente queda a la misma altura sin firma.
   * Los estilos van en línea porque el mismo HTML se ve en el visor y en
   * #printRoot, y cada documento trae su propia hoja de estilos.
   */
  function celdaHTML(etiqueta, { plantilla = false, estilo = "" } = {}) {
    const img = dataUrl && !plantilla
      ? `<img src="${dataUrl}" alt="Firma de ${FIRMANTE.nombre}" style="position:absolute;left:4px;bottom:100%;height:76px;width:auto;margin-bottom:-8px;pointer-events:none" />`
      : "";
    return `<div style="position:relative;${estilo}">${img}<b>${etiqueta}</b><br>${FIRMANTE.nombre}<br><span style="color:#8c867d">${FIRMANTE.cargo}</span></div>`;
  }

  /** Espacio que deja la fila de firmas para que la imagen no pise el texto de arriba. */
  const MARGEN_SUPERIOR = "92px";

  /**
   * Imagen para el .docx (ImageRun) o null. `alto` en píxeles.
   */
  function imagenDocx(D, { alto = 62, plantilla = false } = {}) {
    if (!bytes || plantilla) return null;
    return new D.ImageRun({ type: "png", data: bytes, transformation: { width: Math.round(alto * PROPORCION), height: alto } });
  }

  global.NEXO_FIRMA = {
    FIRMANTE, MARGEN_SUPERIOR, cargar, celdaHTML, imagenDocx,
    get disponible() { return !!dataUrl; },
  };
})(window);
