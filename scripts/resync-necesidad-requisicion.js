/**
 * Una requisición / número visible de cotización.
 * Ver scripts/lib/resync-necesidad-core.js y resync-necesidad-ultimos-pedidos.js
 */
require('dotenv').config();
const { db } = require('../src/db/db');
const { resolveRequisicionId, runResyncRequisicion } = require('./lib/resync-necesidad-core');

async function main() {
  const args = process.argv.slice(2).filter((a) => a !== '--apply');
  const apply = process.argv.includes('--apply');
  const input = args[0];

  if (!input) {
    console.error('Uso: node scripts/resync-necesidad-requisicion.js [--apply] <requisicionId|numeroVisible>');
    process.exit(1);
  }

  const requisicionId = await resolveRequisicionId(input);
  const result = await runResyncRequisicion(requisicionId, { apply, soloCeros: true });

  if (!result.ok) {
    console.error(result.error);
    process.exit(1);
  }

  const { plan } = result;
  console.log(`Requisición ${plan.requisicionId} | visible ${plan.numeroVisible} | ${plan.nombre}`);
  console.log(apply ? 'Modo: APLICADO' : 'Modo: simulación\n');

  if (result.skipped || !plan.cambios.length) {
    console.log('Sin cambios necesarios (o ya coinciden / comprometida > 0).');
    await db.close();
    return;
  }

  plan.cambios.forEach((c) => {
    console.log(
      `${c.accion.padEnd(10)} ${c.label} | comp ${c.compAntes ?? '—'} → ${c.compDespues} | ent ${c.entregada}`
    );
  });

  if (apply) console.log(`\n${result.applied} línea(s) guardadas.`);
  else console.log('\nSimulación (añade --apply para guardar).');

  plan.advertencias.forEach((a) => console.log(`⚠ ${a.label}: ${a.motivo}`));

  await db.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});