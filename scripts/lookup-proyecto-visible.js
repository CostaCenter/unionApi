/**
 * Uso: node scripts/lookup-proyecto-visible.js 23670
 */
require('dotenv').config();
const { cotizacion, requisicion, necesidadProyecto, kit, client, db } = require('../src/db/db');

const OFFSET = 21719;

async function main() {
  const visible = Number(process.argv[2]);
  if (!visible) {
    console.error('Pasa el número visible del proyecto/cotización, ej: node scripts/lookup-proyecto-visible.js 23670');
    process.exit(1);
  }

  const cotId = visible - OFFSET;
  console.log(`Número en pantalla: ${visible} => cotizacionId: ${cotId}`);

  const cot = await cotizacion.findByPk(cotId, { include: [client] });
  if (!cot) {
    console.log('Cotización no encontrada en BD.');
    await db.close();
    return;
  }

  const cj = cot.toJSON();
  console.log('Cotización:', {
    id: cj.id,
    name: cj.name,
    state: cj.state,
    cliente: cj.client?.nombre || cj.client?.name,
  });

  const reqs = await requisicion.findAll({
    where: { cotizacionId: cotId },
    order: [['id', 'DESC']],
  });

  console.log(`Requisiciones vinculadas: ${reqs.length}`);
  for (const r of reqs) {
    const rj = r.toJSON();
    console.log(`\n--- requisicionId ${rj.id} | ${rj.nombre} | estado: ${rj.estado} ---`);

    const necs = await necesidadProyecto.findAll({
      where: { requisicionId: rj.id },
      include: [{ model: kit, attributes: ['id', 'name'] }],
      order: [['id', 'ASC']],
    });

    const comprometidaCero = necs.filter((n) => Number(n.cantidadComprometida) === 0);
    const totalComp = necs.reduce((a, n) => a + Number(n.cantidadComprometida || 0), 0);
    const totalEnt = necs.reduce((a, n) => a + Number(n.cantidadEntregada || 0), 0);

    console.log({
      items: necs.length,
      conComprometidaCero: comprometidaCero.length,
      sumaComprometida: totalComp,
      sumaEntregada: totalEnt,
    });

    necs.forEach((n) => {
      const nj = n.toJSON();
      console.log(
        `  np#${nj.id} kit ${nj.kitId || '-'} prod ${nj.productoId || '-'} | comp ${nj.cantidadComprometida} ent ${nj.cantidadEntregada} | ${nj.kit?.name || ''}`
      );
    });
  }

  await db.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});