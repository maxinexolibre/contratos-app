#!/usr/bin/env node
/**
 * Exporta los datos de contratos-data a SQL para importarlos en Nexolibre
 * Gestión (Supabase), en partes de menos de 200 KB, que es lo que acepta el
 * editor de Supabase.
 *
 *   node tools/exportar-gestion.mjs --datos ../contratos-data/data/v3 \
 *        --salida <carpeta privada> --unidad <uuid de la unidad Nexolibre>
 *
 * Este archivo vive en el repo público: no tiene datos ni ids de Gestión.
 * La salida SÍ tiene datos reales y va a una carpeta privada, nunca acá.
 *
 * Reglas de la importación:
 *   · Idempotente. Cada fila lleva legado_id (pre_…, ctr_…) y se reimporta con
 *     ON CONFLICT (empresa_id, legado_id): correrla dos veces no duplica nada.
 *   · No toca filas de Gestión. Si un presupuesto o contrato ya existe allá con
 *     el mismo número y sin nuestro legado_id, no se importa: queda listado en
 *     el diagnóstico para decidir a mano. Lo mismo con clientes: no se crea
 *     ninguna razón social; lo que no cruza queda sin vincular y listado.
 *   · Los registros pasan por los normalizadores de nucleo/esquema.js antes de
 *     salir, así que llegan con la misma forma que usa la app.
 */
import { readFileSync, readdirSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { resolve, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const args = Object.fromEntries(process.argv.slice(2).reduce((a, x, i, l) =>
  (x.startsWith("--") ? [...a, [x.slice(2), l[i + 1]]] : a), []));
if (!args.datos || !args.salida || !args.unidad) {
  console.error("Uso: --datos <data/v3> --salida <carpeta> --unidad <uuid unidad Nexolibre>");
  process.exit(1);
}
if (!/^[0-9a-f-]{36}$/i.test(args.unidad)) { console.error("--unidad no es un uuid"); process.exit(1); }

const ctx = { console };
ctx.window = ctx;
ctx.globalThis = ctx;
vm.createContext(ctx);
vm.runInContext(readFileSync(resolve(RAIZ, "nucleo/esquema.js"), "utf8"), ctx, { filename: "esquema" });
const E = ctx.NEXO_ESQUEMA;

// --- lectura -----------------------------------------------------------------
const leer = (f) => JSON.parse(readFileSync(f, "utf8"));
function coleccion(entidad, archivo) {
  const base = join(args.datos, archivo);
  let crudos = [];
  if (existsSync(base + ".json")) crudos = leer(base + ".json");
  else if (existsSync(base)) for (const f of readdirSync(base).sort()) crudos.push(...leer(join(base, f)));
  const { registros, fallidos } = E.normalizarColeccion(entidad, crudos);
  if (fallidos.length) console.warn(`  ${entidad}: ${fallidos.length} registros no normalizan y no se exportan`);
  return registros;
}
const D = {
  clientes: coleccion("clientes", "clientes"),
  vendedores: coleccion("vendedores", "vendedores"),
  tickets: coleccion("tickets", "tickets"),
  presupuestos: coleccion("presupuestos", "presupuestos"),
  propuestas: coleccion("propuestas", "propuestas"),
  contratos: coleccion("contratos", "contratos"),
  marcas: coleccion("marcasComision", "marcas-comision"),
  catalogo: coleccion("catalogo", "catalogo"),
};

// --- SQL ---------------------------------------------------------------------
const q = (v) => (v == null || v === "" ? "null" : `'${String(v).replace(/'/g, "''")}'`);
// Los null van con tipo: en un INSERT … SELECT un null suelto se resuelve como
// text y Postgres rechaza meterlo en una columna date, uuid o numeric.
const n = (v) => (v == null || v === "" || !Number.isFinite(Number(v)) ? "null::numeric" : `${Number(v)}::numeric`);
const b = (v) => (v ? "true" : "false");
const j = (v) => `${q(JSON.stringify(v ?? null))}::jsonb`;
const d = (v) => (v ? `${q(v)}::date` : "null::date");
const NU = "null::uuid";
const ta = (v) => `${q('{' + (v || []).map((x) => '"' + String(x).replace(/["\\]/g, "\\$&") + '"').join(",") + '}')}::text[]`;

const EMPRESA = { AR: "grupo-nexo", CL: "nexolibre-chile", CO: "nexolibre-colombia", UY: "nexolibre-uruguay", US: "mitlabs" };
const empresa = (pais) => `(select id from public.empresas where slug = ${q(EMPRESA[pais] || EMPRESA.AR)})`;
// AR es la unidad Nexolibre dentro de grupo-nexo; las filiales usan su unidad por defecto.
const unidad = (pais) => ((pais || "AR") === "AR"
  ? `${q(args.unidad)}::uuid`
  : `(select unidad_default_id from public.empresas where slug = ${q(EMPRESA[pais])})`);

// Referencias: siempre por legado_id, y para presupuestos y contratos también
// por número (si Gestión ya lo tenía, la comisión o el contrato se cuelgan del suyo).
const rs = (cli) => `public.nx_imp_rs(${q(cli)})`;
const cli = (c) => `public.nx_imp_cliente(${q(c)})`;
const ref = (tabla, legado) => (legado ? `(select id from public.${tabla} where legado_id = ${q(legado)} limit 1)` : NU);
const presuRef = (id) => {
  const p = D.presupuestos.find((x) => x.id === id);
  if (!id) return NU;
  return `coalesce(${ref("presupuestos", id)}${p ? `, (select id from public.presupuestos where numero = ${q(p.numero)} limit 1)` : ""})`;
};

// Vendedores: los tickets guardan el nombre de usuario ("Maxi", "maxi").
const vendedorPorUsuario = (u) => D.vendedores.find((v) =>
  (v.usuarioId || "").toLowerCase() === String(u || "").toLowerCase())?.id || null;
const usuarioUuid = (u) => {
  const v = D.vendedores.find((x) => (x.usuarioId || "").toLowerCase() === String(u || "").toLowerCase());
  return v?.email ? `(select id from auth.users where lower(email) = lower(${q(v.email)}) limit 1)` : NU;
};

// Estados de la app → los del sistema (respuesta 5 de Gestión).
const ESTADO = {
  presupuestos: { Enviado: "Pendiente" },
  contratos: { Activo: "Vigente", Anulado: "Cancelado", EnRevision: "En revisión" },
  tickets: { EnPresupuesto: "En presupuesto", EnNegociacion: "En negociación" },
};
const estado = (ent, v) => ESTADO[ent][v] || v;
const PRIORIDAD = { Critica: "Crítica" };

function upsert(tabla, fila, { choqueNumero = false } = {}) {
  const cols = Object.keys(fila);
  const sets = cols.filter((c) => !["empresa_id", "legado_id"].includes(c)).map((c) => `${c} = excluded.${c}`);
  const guardia = choqueNumero
    ? `\nwhere not exists (select 1 from public.${tabla} t where t.empresa_id = x.empresa_id and t.numero = x.numero and t.legado_id is distinct from x.legado_id)`
    : "";
  return `insert into public.${tabla} (${cols.join(", ")})\nselect ${cols.map((c) => `x.${c}`).join(", ")} from (select\n  ${
    cols.map((c) => `${fila[c]} as ${c}`).join(",\n  ")})x${guardia}\non conflict (empresa_id, legado_id) where legado_id is not null do update set\n  ${sets.join(",\n  ")};\n`;
}

// --- partes ------------------------------------------------------------------
const partes = [];
const parte = (nombre, titulo, cuerpo) => partes.push({ nombre, titulo, cuerpo });

// 00 · staging de clientes, funciones de resolución y diagnóstico
{
  const filas = D.clientes.map((c) => `  (${[q(c.id), q(EMPRESA[c.pais] || EMPRESA.AR), q(c.cuit.replace(/\D/g, "")),
    q(c.razonSocial), q(c.nombreComercial), q(c.grupo), q(c.sede), q(c.localidad), q(c.provincia),
    q(c.contacto), q(c.email), q(c.telefono), `${q(`{${c.alias.map((a) => `"${a.replace(/"/g, "")}"`).join(",")}}`)}::text[]`].join(", ")})`);
  parte("00_clientes_y_diagnostico", "padrón de clientes a cruzar y diagnóstico", `
-- Tabla de trabajo de la importación. Guarda nuestro padrón tal cual y a qué
-- razón social de Gestión corresponde cada cliente. Se borra con 99_limpieza.
-- RLS activado sin políticas: solo la ve quien corre SQL en el editor.
create table if not exists public.nx_import_clientes (
  legado_id        text primary key,
  empresa_slug     text not null,
  cuit             text,
  razon_social     text,
  nombre_comercial text,
  grupo            text,
  sede             text,
  localidad        text,
  provincia        text,
  contacto         text,
  email            text,
  telefono         text,
  alias            text[] not null default '{}',
  razon_social_id  uuid references public.razones_sociales(id) on delete set null,
  criterio         text
);
alter table public.nx_import_clientes enable row level security;

insert into public.nx_import_clientes
  (legado_id, empresa_slug, cuit, razon_social, nombre_comercial, grupo, sede, localidad, provincia, contacto, email, telefono, alias)
values
${filas.join(",\n")}
on conflict (legado_id) do update set
  cuit = excluded.cuit, razon_social = excluded.razon_social, nombre_comercial = excluded.nombre_comercial,
  grupo = excluded.grupo, sede = excluded.sede, localidad = excluded.localidad, provincia = excluded.provincia,
  contacto = excluded.contacto, email = excluded.email, telefono = excluded.telefono, alias = excluded.alias;
-- razon_social_id NO se pisa al reimportar: puede venir de una revisión a mano.

-- Nombre comparable: minúsculas, sin acentos, sin signos ni sufijos societarios.
create or replace function public.nx_imp_norm(t text) returns text language sql immutable as $$
  select regexp_replace(regexp_replace(
           translate(lower(coalesce(t, '')), 'áéíóúüñ', 'aeiouun'),
           '[^a-z0-9]', '', 'g'),
         '(sa|srl|sas|sau|ltda|spa)$', '')
$$;

-- Cruce automático, solo donde el resultado es único:
--   1) la razón social ya tiene nuestro legado_id (revisión a mano previa)
--   2) mismo CUIT
--   3) mismo nombre normalizado (nombre legal, denominación técnica o
--      "cliente + sucursal")
with cand as (
  select i.legado_id, r.id, 'legado' as criterio, 1 as prioridad
    from public.nx_import_clientes i join public.razones_sociales r on r.legado_id = i.legado_id
  union all
  select i.legado_id, r.id, 'cuit', 2
    from public.nx_import_clientes i
    join public.empresas e on e.slug = i.empresa_slug
    join public.razones_sociales r on r.empresa_id = e.id
     and i.cuit <> '' and regexp_replace(coalesce(r.cuit, ''), '\\D', '', 'g') = i.cuit
  union all
  select i.legado_id, r.id, 'nombre', 3
    from public.nx_import_clientes i
    join public.empresas e on e.slug = i.empresa_slug
    join public.razones_sociales r on r.empresa_id = e.id
     and public.nx_imp_norm(i.razon_social) <> ''
     and public.nx_imp_norm(i.razon_social) in (
           public.nx_imp_norm(r.nombre_legal), public.nx_imp_norm(r.denominacion_tecnica),
           public.nx_imp_norm(r.cliente_nombre || coalesce(' ' || r.sucursal_nombre, '')))
), mejor as (
  select legado_id, min(prioridad) as p from cand group by legado_id
), unico as (
  select c.legado_id, min(c.id::text)::uuid as id, min(c.criterio) as criterio
    from cand c join mejor m on m.legado_id = c.legado_id and m.p = c.prioridad
   group by c.legado_id having count(distinct c.id) = 1
)
update public.nx_import_clientes i set razon_social_id = u.id, criterio = u.criterio
  from unico u
 where u.legado_id = i.legado_id and i.razon_social_id is null;

create or replace function public.nx_imp_rs(p_legado text) returns uuid language sql stable as $$
  select razon_social_id from public.nx_import_clientes where legado_id = p_legado
$$;
create or replace function public.nx_imp_cliente(p_legado text) returns uuid language sql stable as $$
  select r.cliente_id from public.nx_import_clientes i
    join public.razones_sociales r on r.id = i.razon_social_id
   where i.legado_id = p_legado
$$;

-- Diagnóstico 1 · clientes que no cruzaron. Para resolver a mano:
--   update public.nx_import_clientes set razon_social_id = '<id>', criterio = 'manual'
--    where legado_id = '<cli_…>';
-- y volver a correr las partes 02 a 07 (son idempotentes).
select i.legado_id, i.razon_social, i.grupo, i.sede, i.cuit,
       (select string_agg(r.cliente_nombre || coalesce(' / ' || r.sucursal_nombre, '') || ' [' || r.id || ']', ' · ')
          from public.razones_sociales r
          join public.empresas e on e.id = r.empresa_id and e.slug = i.empresa_slug
         where public.nx_imp_norm(r.cliente_nombre || coalesce(r.sucursal_nombre, '') || coalesce(r.nombre_legal, ''))
               like '%' || left(public.nx_imp_norm(coalesce(nullif(i.grupo, ''), i.razon_social)), 6) || '%') as candidatos
  from public.nx_import_clientes i
 where i.razon_social_id is null
 order by i.razon_social;
`);
}

// 01 · diagnóstico de números que ya existen en Gestión
parte("01_diagnostico_numeros", "números que ya existen en Gestión (solo lectura)", `
-- Solo lectura. Lista presupuestos y contratos nuestros cuyo número ya existe
-- en Gestión sin nuestro legado_id. Esos NO se importan (la importación no toca
-- filas de Gestión): hay que decidir a mano si son el mismo registro.
with nuestros(tabla, legado_id, numero) as (values
${[...D.presupuestos.map((p) => `  ('presupuestos', ${q(p.id)}, ${q(p.numero)})`),
   ...D.contratos.map((c) => `  ('contratos', ${q(c.id)}, ${q(c.numero)})`)].join(",\n")}
)
select n.tabla, n.numero, n.legado_id as nuestro, t.id as de_gestion
  from nuestros n
  join lateral (
    select id, legado_id from public.presupuestos where n.tabla = 'presupuestos' and numero = n.numero
    union all
    select id, legado_id from public.contratos where n.tabla = 'contratos' and numero = n.numero
  ) t on t.legado_id is distinct from n.legado_id
 order by 1, 2;
`);

// 02 · vendedores
parte("02_vendedores", "vendedores", D.vendedores.map((v) => upsert("vendedores", {
  empresa_id: empresa(v.pais), unidad_id: unidad(v.pais), legado_id: q(v.id), nombre: q(v.nombre),
  user_id: v.email ? `(select id from auth.users where lower(email) = lower(${q(v.email)}) limit 1)` : NU,
  relacion: q(v.relacion), email: q(v.email), telefono: q(v.telefono), documento: q(v.documento),
  zona: q(v.zona), estado: q(v.estado), fecha_alta: d(v.fechaAlta), fecha_baja: d(v.fechaBaja),
  area_comision: q(v.areaComision), meta_mensual: n(v.metaMensual), meta_moneda: q(v.metaMoneda), notas: q(v.notas),
})).join("\n"));

// 03 · oportunidades
parte("03_oportunidades", "oportunidades (tickets)", D.tickets.map((t) => upsert("oportunidades", {
  empresa_id: empresa(t.pais), unidad_id: unidad(t.pais), legado_id: q(t.id), numero: q(t.numero), fecha: d(t.fecha),
  cliente_id: cli(t.clienteId), razon_social_id: rs(t.clienteId),
  vendedor_id: ref("vendedores", vendedorPorUsuario(t.vendedor)), traido_por_id: ref("vendedores", t.traidoPor),
  traido_por_asignado_por: t.traidoPorAsignacion ? usuarioUuid(t.traidoPorAsignacion.por) : NU,
  traido_por_asignado_el: d(t.traidoPorAsignacion?.fecha), campana_ref: q(t.campanaId), lead_ref: q(t.leadId),
  estado: q(estado("tickets", t.estado)), tipo: q(t.tipo), prioridad: q(PRIORIDAD[t.prioridad] || t.prioridad),
  descripcion: q(t.descripcion), monto_estimado: n(t.montoEstimado), moneda: q(t.moneda), recurrencia: q(t.recurrencia),
  fecha_cierre: d(t.fechaCierre), cierre_estimado: b(t.cierreEstimado), motivo_perdida: q(t.motivoPerdida),
  historial: j(t.historial),
})).join("\n"));

// 04 · presupuestos e ítems
parte("04_presupuestos", "presupuestos e ítems", D.presupuestos.map((p) => upsert("presupuestos", {
  empresa_id: empresa(p.pais), unidad_id: unidad(p.pais), legado_id: q(p.id), numero: q(p.numero),
  oportunidad_id: ref("oportunidades", p.ticketId), fecha: d(p.fecha), validez_dias: n(p.validezDias),
  fecha_vencimiento: d(p.vence), tipo: q(p.tipo), subtipo: q(p.subtipo || null), detalle: q(p.titulo),
  razon_social_id: rs(p.clienteId), cliente_id: cli(p.clienteId), condicion_iva: q(p.condicionIVA),
  estado: q(estado("presupuestos", p.estado)), estado_origen: q(p.estadoOrigen), recurrencia: q(p.economico.recurrencia),
  moneda: q(p.economico.moneda), descuento_pct: n(p.economico.descuentoPct), iva_pct: n(p.economico.ivaPct),
  incluye_iva: b(p.economico.incluyeIVA), forma_pago: q(p.economico.formaPago),
  subtotal: n(p.subtotal), monto: n(p.total), neto: n(p.neto),
  garantia_aplica: b(p.garantia.aplica), garantia_dias: n(p.garantia.dias), garantia_texto: q(p.garantia.texto),
  vendedor_id: ref("vendedores", p.vendedorId), motivo_anulacion: q(p.motivoAnulacion), fecha_envio: d(p.fechaEnvio),
  hash: q(p.hash), notas: q(p.notas), historial_estados: j(p.historialEstados),
}, { choqueNumero: true }) + `delete from public.presupuesto_items i using public.presupuestos p
 where i.presupuesto_id = p.id and p.legado_id = ${q(p.id)};
${p.items.length ? `insert into public.presupuesto_items (empresa_id, presupuesto_id, orden, detalle, sku, cantidad, unitario, intercambio, unitario_intercambio)
select p.empresa_id, p.id, x.orden, x.detalle, x.sku, x.cantidad, x.unitario, x.intercambio, x.unitario_intercambio
  from public.presupuestos p, (values
${p.items.map((i, k) => `    (${k}, ${q(i.detalle || "-")}, ${q(i.sku)}, ${n(i.cantidad)}, ${n(i.unitario)}, ${b(i.intercambio)}, ${n(i.unitarioIntercambio)})`).join(",\n")}
  ) as x(orden, detalle, sku, cantidad, unitario, intercambio, unitario_intercambio)
 where p.legado_id = ${q(p.id)};
` : ""}`).join("\n"));

// 05 · propuestas y equipos
const textoEquipo = (e) => [e.marca, e.modelo, e.modalidad, e.ubicacion].filter(Boolean).join(" · ") || "-";
parte("05_propuestas", "propuestas y equipos", D.propuestas.map((p) => upsert("propuestas", {
  empresa_id: empresa(p.pais), unidad_id: unidad(p.pais), legado_id: q(p.id), numero: q(p.numero),
  numero_legado: q(p.numeroLegado), cliente_id: cli(p.clienteId), razon_social_id: rs(p.clienteId),
  oportunidad_id: ref("oportunidades", p.ticketId), estado: q(p.estado),
  fecha_creado: d(p.fechas.creado), fecha_enviado: d(p.fechas.enviado), fecha_ultimo_envio: d(p.fechas.ultimoEnvio),
  fecha_resuelto: d(p.fechas.resuelto), validez_dias: n(p.validezDias), motivo_rechazo: q(p.motivoRechazo),
  plan: j(p.plan), cobertura: j(p.cobertura), canon_mensual: n(p.economico.canonMensual), moneda: q(p.economico.moneda),
  iva_pct: n(p.economico.ivaPct), incluye_iva: b(p.economico.incluyeIVA), forma_pago: q(p.economico.formaPago),
  valor_referencia: n(p.economico.valorReferencia), ajuste: q(p.economico.ajuste), canon_tramos: j(p.economico.tramos),
  vigencia_meses: n(p.vigenciaPropuesta.meses), inicio_estimado: d(p.vigenciaPropuesta.inicioEstimado),
  esquema_anterior: b(p.esquemaAnterior), notas: q(p.notas), historial_estados: j(p.historialEstados),
  version: n(p.version), versiones: j(p.versiones),
  tipo: q(p.tipo), presupuesto_id: presuRef(p.presupuestoId),
  implementacion: n(p.economico.implementacion), condiciones_precio: ta(p.economico.condicionesPrecio),
  precio: n(p.economico.precio), toma_usado: p.economico.tomaUsado ? j(p.economico.tomaUsado) : "null::jsonb",
  anticipo: n(p.economico.anticipo), financiacion: j(p.economico.financiacion || { cuotas: 0, inicio: "" }),
  garantia_meses: n(p.economico.garantiaMeses), incluye: ta(p.economico.incluye), beneficios: ta(p.economico.beneficios),
}) + `${p.presupuestoId ? `update public.presupuestos set propuesta_id = (select id from public.propuestas where legado_id = ${q(p.id)})
 where id = ${presuRef(p.presupuestoId)};
` : ""}delete from public.propuesta_equipos e using public.propuestas p
 where e.propuesta_id = p.id and p.legado_id = ${q(p.id)};
${p.equipos.length ? `insert into public.propuesta_equipos (empresa_id, propuesta_id, descripcion, detalle, canon_mensual, ingreso, garantia_hasta)
select p.empresa_id, p.id, x.descripcion, x.detalle, x.canon, x.ingreso, x.garantia
  from public.propuestas p, (values
${p.equipos.map((e) => `    (${q(textoEquipo(e))}, ${j(e)}, ${n(e.canonMensual)}, ${d(e.ingreso)}, ${d(e.garantiaHasta)})`).join(",\n")}
  ) as x(descripcion, detalle, canon, ingreso, garantia)
 where p.legado_id = ${q(p.id)};
` : ""}`).join("\n"));

// 06 · contratos y equipos
parte("06_contratos", "contratos y equipos", D.contratos.map((c) => upsert("contratos", {
  empresa_id: empresa(c.pais), legado_id: q(c.id), numero: q(c.numero), numero_legado: q(c.numeroLegado),
  origen: q(c.origen), razon_social_id: rs(c.clienteId), cliente_id: cli(c.clienteId),
  propuesta_id: ref("propuestas", c.propuestaId), oportunidad_id: ref("oportunidades", c.ticketId),
  presupuesto_id: presuRef(c.presupuestoId), hash_presupuesto: q(c.hashPresupuesto),
  estado: q(estado("contratos", c.estado)), tipo: q(c.tipo), fecha_firma: d(c.fechaFirma),
  fecha_creado: d(c.fechas.creado), fecha_enviado: d(c.fechas.enviado),
  fecha_inicio: d(c.vigencia.inicio), vigencia_meses: n(c.vigencia.meses), fecha_vencimiento: d(c.vigencia.fin),
  renovacion_automatica: b(c.vigencia.renovacionAutomatica), preaviso_dias: n(c.vigencia.preavisoDias),
  canon_mensual: n(c.economico.canonMensual), moneda: q(c.economico.moneda), iva_pct: n(c.economico.ivaPct),
  incluye_iva: b(c.economico.incluyeIVA), forma_pago: q(c.economico.formaPago), canon_tramos: j(c.economico.tramos),
  facturacion: q(c.economico.facturacion), recurrencia: q(c.recurrencia), negociacion: j(c.negociacion),
  cobertura: j(c.cobertura), ajuste: j(c.ajuste), plan: j(c.plan), notas: q(c.notas), historial_estados: j(c.historialEstados),
}, { choqueNumero: true }) + `${c.propuestaId ? `update public.propuestas set contrato_id = (select id from public.contratos where legado_id = ${q(c.id)})
 where legado_id = ${q(c.propuestaId)};
` : ""}delete from public.contrato_equipos e using public.contratos c
 where e.contrato_id = c.id and c.legado_id = ${q(c.id)};
${c.equipos.length ? `insert into public.contrato_equipos (empresa_id, contrato_id, descripcion, detalle, canon_mensual, ingreso, garantia_hasta, eventos, desde)
select c.empresa_id, c.id, x.descripcion, x.detalle, x.canon, x.ingreso, x.garantia, x.eventos, coalesce(x.ingreso, c.fecha_inicio)
  from public.contratos c, (values
${c.equipos.map((e) => `    (${q(textoEquipo(e))}, ${j(e)}, ${n(e.canonMensual)}, ${d(e.ingreso)}, ${d(e.garantiaHasta)}, ${j(e.eventos || [])})`).join(",\n")}
  ) as x(descripcion, detalle, canon, ingreso, garantia, eventos)
 where c.legado_id = ${q(c.id)};
` : ""}`).join("\n"));

// 07 · marcas de comisión y pagos
const vinculoMarca = (m) => (m.origenTipo === "Propuesta" ? ref("propuestas", m.origenId) : presuRef(m.origenId));
parte("07_comisiones", "marcas de comisión y pagos", D.marcas.map((m) => upsert("comision_marcas", {
  empresa_id: empresa("AR"), legado_id: q(m.id), vinculo_tipo: q(m.origenTipo.toLowerCase()), vinculo_id: vinculoMarca(m),
  razon_social_id: rs(m.clienteId), lleva: b(m.lleva), criterio: q(m.criterio), motivo: q(m.motivo),
  primera_actividad: d(m.primeraActividad), externo_vendedor_id: ref("vendedores", m.externo?.vendedorId),
  externo_porcentaje: n(m.externo?.porcentaje), area: b(m.area), base_manual: n(m.baseManual), costos: n(m.costos),
  costos_moneda: q(m.costosMoneda), costos_tc: n(m.costosTC), historico: b(m.historico),
  decidido_por: usuarioUuid(m.decididoPor), fecha: d(m.fecha), notas: q(m.notas),
}).replace(/\non conflict/, "\nwhere x.vinculo_id is not null\non conflict") + `delete from public.comision_pagos g using public.comision_marcas m
 where g.marca_id = m.id and m.legado_id = ${q(m.id)};
${m.pagos.length ? `insert into public.comision_pagos (empresa_id, marca_id, beneficiario_id, beneficiario_nombre, tipo, fecha, monto, moneda, moneda_pago, monto_pagado, tc_valor, tc_fecha, factura_comercial, referencia, compensa_origen, registrado_por)
select m.empresa_id, m.id, x.* from public.comision_marcas m, (values
${m.pagos.map((g) => `    (${ref("vendedores", g.beneficiario)}, ${q(g.beneficiarioNombre)}, ${q(g.tipo)}, ${d(g.fecha)}, ${n(g.monto)}, ${q(g.moneda)}, ${q(g.monedaPago)}, ${n(g.montoPagado)}, ${n(g.tcValor)}, ${d(g.tcFecha)}, ${q(g.facturaComercial)}, ${q(g.referencia)}, ${ref("comision_marcas", g.compensaOrigen)}, ${usuarioUuid(g.registradoPor)})`).join(",\n")}
  ) as x
 where m.legado_id = ${q(m.id)};
` : ""}`).join("\n"));

// 08 · catálogo sobre stock
parte("08_catalogo", "catálogo de partes y equipos sobre Stock", D.catalogo.map((c) => upsert("stock_productos", {
  empresa_id: empresa(c.pais), legado_id: q(c.id), ref_publica: q(c.ref || null), tipo_producto: q(c.tipo),
  descripcion: q(c.nombre || c.ref || "-"), categoria: q(c.categoria), modalidad: q(c.modalidad), marca: q(c.marca),
  compatibilidades: q(c.modeloCompatible), codigo_fabricante: q(c.nroParte), condicion: q(c.condicion),
  disponibilidad: q(c.disponibilidad), garantia_dias: n(c.garantiaDias), descripcion_web: q(c.descripcion),
  publicar_web: b(c.publicarWeb), canal_dotmed: b(c.canales.dotmed), canal_ebay: b(c.canales.ebay),
  procedencia: q(c.procedencia), proveedor_texto: q(c.proveedor), origen_url: q(c.origenUrl), ultimo_precio: n(c.costo),
  nro_serie: q(c.nroSerie), codigo_interno: q(c.codigoInterno), ubicacion_fisica: q(c.ubicacionFisica),
  presupuesto_id: presuRef(c.presupuestoId), notas: q(c.notas), auditoria_estado: q(c.auditoria.estado),
  auditoria_fecha: d(c.auditoria.fecha), auditoria_por: usuarioUuid(c.auditoria.usuario),
  foto_url: q(c.fotos[0]?.archivo), activo: b(c.disponibilidad !== "Baja"),
}) + `insert into public.stock_producto_precios (producto_id, empresa_id, precio_venta, moneda)
select id, empresa_id, ${n(c.precio)}, ${q(c.moneda)} from public.stock_productos where legado_id = ${q(c.id)}
on conflict (producto_id) do update set precio_venta = excluded.precio_venta, moneda = excluded.moneda, updated_at = now();
delete from public.stock_producto_fotos f using public.stock_productos p
 where f.producto_id = p.id and p.legado_id = ${q(c.id)};
${c.fotos.length ? `insert into public.stock_producto_fotos (empresa_id, producto_id, archivo, orden, publicada)
select p.empresa_id, p.id, x.archivo, x.orden, x.publicada from public.stock_productos p, (values
${c.fotos.map((f, k) => `    (${q(f.archivo)}, ${k}, ${b(f.publicada)})`).join(",\n")}
  ) as x(archivo, orden, publicada)
 where p.legado_id = ${q(c.id)};
` : ""}`).join("\n"));

// 98 · verificación
parte("98_verificacion", "verificación (solo lectura)", `
-- Solo lectura. Cuántos registros nuestros quedaron en cada tabla, y cuántos
-- sin cliente vinculado (los que esperan la revisión de la parte 00).
select 'oportunidades' as tabla, count(*) as importados, count(*) filter (where razon_social_id is null) as sin_cliente from public.oportunidades where legado_id is not null
union all select 'presupuestos', count(*), count(*) filter (where razon_social_id is null) from public.presupuestos where legado_id is not null
union all select 'presupuesto_items', count(*), null from public.presupuesto_items i join public.presupuestos p on p.id = i.presupuesto_id where p.legado_id is not null
union all select 'propuestas', count(*), count(*) filter (where razon_social_id is null) from public.propuestas where legado_id is not null
union all select 'contratos', count(*), count(*) filter (where razon_social_id is null) from public.contratos where legado_id is not null
union all select 'vendedores', count(*), null from public.vendedores where legado_id is not null
union all select 'comision_marcas', count(*), count(*) filter (where razon_social_id is null) from public.comision_marcas where legado_id is not null
union all select 'stock_productos', count(*), null from public.stock_productos where legado_id is not null;
-- Esperado: oportunidades ${D.tickets.length} · presupuestos ${D.presupuestos.length} (menos los de la parte 01) · ítems ${D.presupuestos.reduce((t, p) => t + p.items.length, 0)}
--           propuestas ${D.propuestas.length} · contratos ${D.contratos.length} · vendedores ${D.vendedores.length} · marcas ${D.marcas.length} · productos ${D.catalogo.length}
`);

// 99 · limpieza
parte("99_limpieza", "limpieza, al terminar la convivencia", `
-- Correr SOLO cuando la importación esté cerrada y no se vaya a reimportar.
-- Saca la tabla y las funciones de trabajo. Los datos importados quedan.
drop function if exists public.nx_imp_rs(text);
drop function if exists public.nx_imp_cliente(text);
drop function if exists public.nx_imp_norm(text);
drop table if exists public.nx_import_clientes;
`);

// --- escritura ---------------------------------------------------------------
mkdirSync(args.salida, { recursive: true });
const LIMITE = 190 * 1024;
const fecha = new Date().toISOString().slice(0, 10);
let total = 0;
for (const p of partes) {
  // Partir en trozos que no corten una sentencia (las sentencias empiezan en línea propia).
  // Se corta solo entre sentencias completas (después de un ";" a fin de línea).
  const sentencias = p.cuerpo.split(/(?<=;)\n/);
  const trozos = [];
  let actual = "";
  for (const s of sentencias) {
    if (actual && Buffer.byteLength(actual + s) > LIMITE) { trozos.push(actual); actual = ""; }
    actual += s + "\n";
  }
  trozos.push(actual);
  trozos.forEach((t, i) => {
    const nombre = `${p.nombre}${trozos.length > 1 ? `_${String.fromCharCode(97 + i)}` : ""}.sql`;
    const cabecera = `-- Importación contratos-app → Nexolibre Gestión · ${p.titulo}${trozos.length > 1 ? ` (${i + 1} de ${trozos.length})` : ""}
-- Generado el ${fecha} con tools/exportar-gestion.mjs. Idempotente: se puede correr dos veces.
-- CONTIENE DATOS REALES: no subir a ningún repo público.
`;
    writeFileSync(join(args.salida, nombre), cabecera + t);
    total += 1;
    console.log(`  ${nombre.padEnd(36)} ${(Buffer.byteLength(cabecera + t) / 1024).toFixed(0).padStart(4)} KB`);
  });
}
console.log(`\n  ${total} archivos en ${args.salida}\n`);
