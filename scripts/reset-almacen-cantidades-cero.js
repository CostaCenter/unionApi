/**
 * Pone en cero las cantidades operativas de almacén (catálogo intacto).
 * No borra historial (movimientoInventario, stockMove), ni maestros (materia, producto, kit).
 *
 * Tablas afectadas:
 *   - stocks
 *   - inventario (cantidad y cantidadComprometida)
 *   - inventarioItemFisico (cantidadDisponible)
 *   - cotizacion_compromiso y necesidadProyecto (reservas/entregas → 0, estado liberado)
 *
 * Uso:
 *   node scripts/reset-almacen-cantidades-cero.js              # dry-run
 *   node scripts/reset-almacen-cantidades-cero.js --apply      # aplica cambios
 */
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { Op } = require('sequelize');
const {
  db,
  stock,
  inventario,
  inventarioItemFisico,
  cotizacion_compromiso,
  necesidadProyecto,
} = require('../src/db/db');

const APPLY = process.argv.includes('--apply');
const BACKUPS_DIR = path.join(__dirname, 'backups');

async function snapshotCounts() {
  const [stockRows, stockSumRow] = await Promise.all([
    stock.count({ where: { cantidad: { [Op.gt]: 0 } } }),
    stock.findAll({
      attributes: [[db.fn('SUM', db.col('cantidad')), 'total']],
      raw: true,
    }),
  ]);

  const inventarioRows = await inventario.findAll({
    attributes: ['cantidad', 'cantidadComprometida'],
    raw: true,
  });
  let inventarioCantidadPos = 0;
  let inventarioComprometidaPos = 0;
  for (const row of inventarioRows) {
    if (Number(row.cantidad) > 0) inventarioCantidadPos += 1;
    if (Number(row.cantidadComprometida) > 0) inventarioComprometidaPos += 1;
  }

  const fisicoPos = await inventarioItemFisico.count({
    where: { cantidadDisponible: { [Op.gt]: 0 } },
  });

  const compromisoActivo = await cotizacion_compromiso.count({
    where: {
      [Op.or]: [
        { cantidadComprometida: { [Op.gt]: 0 } },
        { cantidadEntregada: { [Op.gt]: 0 } },
      ],
    },
  });

  const necesidadActiva = await necesidadProyecto.count({
    where: {
      [Op.or]: [
        { cantidadComprometida: { [Op.gt]: 0 } },
        { cantidadEntregada: { [Op.gt]: 0 } },
      ],
    },
  });

  return {
    stocksConCantidadPositiva: stockRows,
    stocksSumaCantidad: Number(stockSumRow[0]?.total || 0),
    inventarioFilasConCantidadPositiva: inventarioCantidadPos,
    inventarioFilasConComprometidaPositiva: inventarioComprometidaPos,
    inventarioItemFisicoConDisponiblePositivo: fisicoPos,
    cotizacionCompromisoConCantidades: compromisoActivo,
    necesidadProyectoConCantidades: necesidadActiva,
  };
}

function printSnapshot(label, snap) {
  console.log(`\n--- ${label} ---`);
  console.log(JSON.stringify(snap, null, 2));
}

(async () => {
  try {
    console.log(
      APPLY
        ? '=== RESET ALMACÉN — MODO APPLY (escribe en BD) ==='
        : '=== RESET ALMACÉN — MODO DRY-RUN (sin cambios) ==='
    );

    const antes = await snapshotCounts();
    printSnapshot('Estado actual', antes);

  const yaEnCero =
      antes.stocksConCantidadPositiva === 0 &&
      antes.stocksSumaCantidad === 0 &&
      antes.inventarioFilasConCantidadPositiva === 0 &&
      antes.inventarioFilasConComprometidaPositiva === 0 &&
      antes.inventarioItemFisicoConDisponiblePositivo === 0 &&
      antes.cotizacionCompromisoConCantidades === 0 &&
      antes.necesidadProyectoConCantidades === 0;

    if (yaEnCero) {
      console.log('\n✅ Las cantidades operativas de almacén ya están en cero. Nada que hacer.');
      return;
    }

    if (!APPLY) {
      console.log(
        '\nSe pondrán en 0: stocks.cantidad, inventario, piezas físicas, compromisos y necesidades de proyecto.'
      );
      console.log('No se modificarán: materia/producto/kit, movimientos históricos, órdenes de compra.');
      console.log('\nDry-run terminado. Ejecuta con --apply para aplicar.');
      return;
    }

    if (!fs.existsSync(BACKUPS_DIR)) {
      fs.mkdirSync(BACKUPS_DIR, { recursive: true });
    }
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backupPath = path.join(BACKUPS_DIR, `reset-almacen-${stamp}.json`);
    fs.writeFileSync(
      backupPath,
      JSON.stringify({ generatedAt: new Date().toISOString(), antes }, null, 2),
      'utf8'
    );
    console.log(`\nResumen pre-reset guardado en: ${backupPath}`);

    const t = await db.transaction();
    try {
      const [stocksUpdated] = await stock.update(
        { cantidad: 0, state: 'Agotado' },
        { where: {}, transaction: t }
      );

      const [inventarioUpdated] = await inventario.update(
        { cantidad: '0', cantidadComprometida: '0' },
        { where: {}, transaction: t }
      );

      const [fisicoUpdated] = await inventarioItemFisico.update(
        { cantidadDisponible: 0, esRemanente: false },
        { where: {}, transaction: t }
      );

      const [compUpdated] = await cotizacion_compromiso.update(
        { cantidadComprometida: 0, cantidadEntregada: 0, estado: 'liberado' },
        { where: {}, transaction: t }
      );

      const [necUpdated] = await necesidadProyecto.update(
        { cantidadComprometida: 0, cantidadEntregada: 0, estado: 'liberado' },
        { where: {}, transaction: t }
      );

      await t.commit();

      console.log('\nFilas actualizadas:');
      console.log(`  stocks: ${stocksUpdated}`);
      console.log(`  inventario: ${inventarioUpdated}`);
      console.log(`  inventarioItemFisico: ${fisicoUpdated}`);
      console.log(`  cotizacion_compromiso: ${compUpdated}`);
      console.log(`  necesidadProyecto: ${necUpdated}`);

      const despues = await snapshotCounts();
      printSnapshot('Verificación post-reset', despues);

      const quedoMal =
        despues.stocksConCantidadPositiva > 0 ||
        despues.inventarioFilasConCantidadPositiva > 0 ||
        despues.inventarioFilasConComprometidaPositiva > 0 ||
        despues.inventarioItemFisicoConDisponiblePositivo > 0;

      if (quedoMal) {
        console.error('\n⚠️ Tras el reset aún hay cantidades positivas en tablas físicas. Revisar manualmente.');
        process.exit(1);
      }

      console.log('\n✅ Reset de cantidades de almacén completado. Catálogo e historial intactos.');
    } catch (err) {
      await t.rollback();
      throw err;
    }
  } catch (err) {
    console.error('Error en reset-almacen:', err);
    process.exit(1);
  } finally {
    await db.close();
  }
})();