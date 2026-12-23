/**
 * Barrido conservador: últimas N requisiciones (pedidos).
 * Solo ajusta líneas con cantidadComprometida 0 o crea filas faltantes.
 * No borra filas, no toca inventario ni materia prima.
 *
 * Uso:
 *   node scripts/resync-necesidad-ultimos-pedidos.js
 *   node scripts/resync-necesidad-ultimos-pedidos.js --limit 40
 *   node scripts/resync-necesidad-ultimos-pedidos.js --limit 40 --apply
 */
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { requisicion, db } = require('../src/db/db');
const { planResyncRequisicion, applyPlan } = require('./lib/resync-necesidad-core');

const BACKUPS_DIR = path.join(__dirname, 'backups');

function parseArgs(argv) {
  const apply = argv.includes('--apply');
  const limitIdx = argv.indexOf('--limit');
  const limit = limitIdx >= 0 ? Number(argv[limitIdx + 1]) : 40;
  return { apply, limit: limit > 0 ? limit : 40 };
}

function ensureBackupsDir() {
  if (!fs.existsSync(BACKUPS_DIR)) fs.mkdirSync(BACKUPS_DIR, { recursive: true });
}

async function main() {
  const { apply, limit } = parseArgs(process.argv.slice(2));

  console.log(`Barrido necesidadProyecto — últimas ${limit} requisiciones`);
  console.log(apply ? 'Modo: APLICAR (con backup previo)\n' : 'Modo: simulación (usa --apply para guardar)\n');

  const recientes = await requisicion.findAll({
    attributes: ['id', 'nombre', 'cotizacionId', 'estado', 'createdAt'],
    order: [['id', 'DESC']],
    limit,
  });

  const informe = {
    generadoEn: new Date().toISOString(),
    limit,
    apply,
    resumen: {
      revisadas: recientes.length,
      conCambios: 0,
      sinCambios: 0,
      lineasActualizadas: 0,
      advertencias: 0,
    },
    proyectos: [],
  };

  const planesPendientes = [];

  for (const r of recientes) {
    const plan = await planResyncRequisicion(r.id, { soloCeros: true });
    if (!plan) continue;

    const entrada = {
      requisicionId: plan.requisicionId,
      numeroVisible: plan.numeroVisible,
      nombre: plan.nombre,
      estado: plan.estado,
      cambios: plan.cambios.length,
      omitidos: plan.omitidos.length,
      advertencias: plan.advertencias.length,
      detalleCambios: plan.cambios,
      detalleAdvertencias: plan.advertencias,
    };

    informe.proyectos.push(entrada);
    informe.resumen.advertencias += plan.advertencias.length;

    if (plan.cambios.length > 0) {
      informe.resumen.conCambios += 1;
      informe.resumen.lineasActualizadas += plan.cambios.length;
      planesPendientes.push(plan);
    } else {
      informe.resumen.sinCambios += 1;
    }

    const tag = plan.cambios.length ? `CAMBIOS ${plan.cambios.length}` : 'OK';
    console.log(
      `[${tag}] req ${plan.requisicionId} | ${plan.numeroVisible} | ${plan.nombre?.trim() || '—'}`
    );
    if (plan.cambios.length) {
      plan.cambios.forEach((c) => {
        console.log(
          `       ${c.accion} ${c.label}: comp ${c.compAntes ?? '—'} → ${c.compDespues} (ent ${c.entregada})`
        );
      });
    }
    if (plan.advertencias.length) {
      plan.advertencias.forEach((a) => {
        console.log(`       ⚠ omitido ${a.label}: ${a.motivo}`);
      });
    }
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  ensureBackupsDir();
  const reportPath = path.join(BACKUPS_DIR, `resync-necesidad-report-${stamp}.json`);
  fs.writeFileSync(reportPath, JSON.stringify(informe, null, 2), 'utf8');
  console.log(`\nInforme: ${reportPath}`);

  if (!apply) {
    console.log(
      `\nResumen: ${informe.resumen.revisadas} revisadas, ${informe.resumen.conCambios} con cambios propuestos, ${informe.resumen.lineasActualizadas} líneas, ${informe.resumen.advertencias} advertencias.`
    );
    await db.close();
    return;
  }

  if (!planesPendientes.length) {
    console.log('Nada que aplicar.');
    await db.close();
    return;
  }

  const backupRows = [];
  for (const plan of planesPendientes) {
    for (const c of plan.cambios) {
      if (c.backup) backupRows.push(c.backup);
    }
  }

  const backupPath = path.join(BACKUPS_DIR, `resync-necesidad-backup-${stamp}.json`);
  fs.writeFileSync(
    backupPath,
    JSON.stringify(
      {
        generadoEn: new Date().toISOString(),
        requisiciones: planesPendientes.map((p) => p.requisicionId),
        filas: backupRows,
      },
      null,
      2
    ),
    'utf8'
  );
  console.log(`Backup filas previas: ${backupPath}`);

  let okReq = 0;
  let failReq = 0;

  for (const plan of planesPendientes) {
    const t = await db.transaction();
    try {
      const n = await applyPlan(plan, t);
      await t.commit();
      okReq += 1;
      console.log(`✓ req ${plan.requisicionId} (${plan.numeroVisible}): ${n} líneas`);
    } catch (err) {
      await t.rollback();
      failReq += 1;
      console.error(`✗ req ${plan.requisicionId}:`, err.message);
    }
  }

  console.log(`\nAplicado: ${okReq} requisiciones OK, ${failReq} fallidas.`);
  await db.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});