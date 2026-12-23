const { requisicion, necesidadProyecto, db } = require('../../src/db/db');
const { getRequisicionDetallada } = require('../../src/controllers/services/requsicionService');

const OFFSET_COTIZACION = 21719;

function estadoDesdeCantidades(entregada, comprometida) {
  const ent = Number(entregada || 0);
  const comp = Number(comprometida || 0);
  if (comp <= 0) return 'liberado';
  if (ent <= 0) return 'reservado';
  if (ent >= comp) return 'completo';
  return 'parcial';
}

function nearlyEqual(a, b) {
  return Math.abs(Number(a) - Number(b)) < 0.0001;
}

async function resolveRequisicionId(input) {
  const n = Number(input);
  if (!n) throw new Error('Indica requisicionId o número visible de cotización');

  let req = await requisicion.findByPk(n);
  if (req) return req.id;

  if (n > OFFSET_COTIZACION) {
    const cotizacionId = n - OFFSET_COTIZACION;
    const list = await requisicion.findAll({
      where: { cotizacionId },
      order: [['id', 'DESC']],
    });
    if (!list.length) {
      throw new Error(`No hay requisición para cotización ${cotizacionId} (número ${n})`);
    }
    return list[0].id;
  }

  throw new Error(`Requisición ${n} no encontrada`);
}

/**
 * Planifica cambios sin escribir. Por defecto solo corrige líneas con comprometida 0 o filas faltantes.
 */
async function planResyncRequisicion(requisicionId, { soloCeros = true } = {}) {
  const req = await requisicion.findByPk(requisicionId, {
    attributes: ['id', 'nombre', 'cotizacionId', 'estado'],
  });
  if (!req) return null;

  const data = await getRequisicionDetallada(requisicionId);
  if (!data) return null;

  // En BD hay una fila por (requisicionId + kitId) o (requisicionId + productoId); agrupar cotización.
  const porClave = new Map();
  for (const k of data.resumenKits) {
    const key = `kit:${k.id}`;
    const prev = porClave.get(key);
    porClave.set(key, {
      kitId: k.id,
      productoId: null,
      cantidad: (prev?.cantidad || 0) + Number(k.cantidad || 0),
      medida: k.medida,
      label: `kit ${k.id}`,
    });
  }
  for (const p of data.resumenProductos) {
    const key = `prod:${p.id}`;
    const prev = porClave.get(key);
    porClave.set(key, {
      kitId: null,
      productoId: p.id,
      cantidad: (prev?.cantidad || 0) + Number(p.cantidad || 0),
      medida: prev?.medida ?? p.medida,
      label: `producto ${p.id}`,
    });
  }
  const items = [...porClave.values()];

  const cambios = [];
  const omitidos = [];
  const advertencias = [];

  for (const item of items) {
    const objetivo = Number(item.cantidad);
    if (!objetivo || objetivo <= 0) continue;

    const where = { requisicionId };
    if (item.kitId) where.kitId = item.kitId;
    if (item.productoId) where.productoId = item.productoId;

    const record = await necesidadProyecto.findOne({ where });
    const compActual = record ? Number(record.cantidadComprometida || 0) : 0;
    const entregada = record ? Number(record.cantidadEntregada || 0) : 0;

    if (record && soloCeros && compActual > 0) {
      omitidos.push({
        ...item,
        motivo: 'comprometida ya > 0',
        compActual,
        entregada,
      });
      continue;
    }

    if (record && nearlyEqual(compActual, objetivo)) {
      omitidos.push({
        ...item,
        motivo: 'ya coincide con cotización',
        compActual,
        entregada,
      });
      continue;
    }

    if (entregada > objetivo + 0.0001) {
      advertencias.push({
        ...item,
        motivo: 'entregada supera cantidad en cotización',
        compActual,
        entregada,
        objetivo,
      });
      continue;
    }

    cambios.push({
      necesidadProyectoId: record?.id ?? null,
      kitId: item.kitId,
      productoId: item.productoId,
      label: item.label,
      compAntes: record ? compActual : null,
      compDespues: objetivo,
      entregada,
      estado: estadoDesdeCantidades(entregada, objetivo),
      accion: record ? 'actualizar' : 'crear',
      medida: item.medida,
      backup: record ? record.toJSON() : null,
    });
  }

  return {
    requisicionId: req.id,
    nombre: req.nombre,
    estado: req.estado,
    cotizacionId: req.cotizacionId,
    numeroVisible: Number(req.cotizacionId) + OFFSET_COTIZACION,
    kitsEnCotizacion: data.resumenKits.length,
    productosEnCotizacion: data.resumenProductos.length,
    cambios,
    omitidos,
    advertencias,
  };
}

async function applyPlan(plan, transaction) {
  const { requisicionId, cambios } = plan;
  let applied = 0;

  for (const c of cambios) {
    const where = { requisicionId };
    if (c.kitId) where.kitId = c.kitId;
    if (c.productoId) where.productoId = c.productoId;

    let record = c.necesidadProyectoId
      ? await necesidadProyecto.findByPk(c.necesidadProyectoId, { transaction })
      : await necesidadProyecto.findOne({ where, transaction });

    if (record) {
      record.cantidadComprometida = c.compDespues;
      record.estado = c.estado;
      if (c.medida != null && c.medida !== '') record.medida = c.medida;
      await record.save({ transaction });
    } else {
      await necesidadProyecto.create(
        {
          requisicionId,
          kitId: c.kitId,
          productoId: c.productoId,
          cantidadComprometida: c.compDespues,
          cantidadEntregada: c.entregada || 0,
          medida: c.medida || null,
          estado: c.estado,
        },
        { transaction }
      );
    }
    applied += 1;
  }

  return applied;
}

async function runResyncRequisicion(requisicionId, { apply = false, soloCeros = true } = {}) {
  const plan = await planResyncRequisicion(requisicionId, { soloCeros });
  if (!plan) return { ok: false, error: 'Requisición o detalle no encontrado' };

  if (!plan.cambios.length) {
    return { ok: true, plan, applied: 0, skipped: true };
  }

  if (!apply) {
    return { ok: true, plan, applied: 0, dryRun: true };
  }

  const t = await db.transaction();
  try {
    const applied = await applyPlan(plan, t);
    await t.commit();
    return { ok: true, plan, applied };
  } catch (err) {
    await t.rollback();
    throw err;
  }
}

module.exports = {
  OFFSET_COTIZACION,
  resolveRequisicionId,
  planResyncRequisicion,
  applyPlan,
  runResyncRequisicion,
};