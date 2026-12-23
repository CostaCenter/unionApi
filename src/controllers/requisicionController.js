const express = require('express');
const { materia, producto, productPrice, productoCotizacion, cotizacion, serviceCotizacion, service, client, user, armado, kitCotizacion, armadoKits, areaCotizacion, armadoCotizacion, proveedor, extension, price, kit, itemKit, linea, categoria, requisicion, itemRequisicion, 
    comprasCotizacion,  ComprasCotizacionProyecto, comprasCotizacionItem, cotizacion_compromiso, itemToProject, necesidadProyecto, priceKit, db, Op} = require('../db/db');
const { searchPrice, addPriceMt, updatePriceState,  } = require('./services/priceServices');
const { searchKit, createKitServices, addItemToKit, deleteDeleteItemOnKit, changeState } = require('./services/kitServices');
const { default: axios } = require('axios');
const { nuevaCompra, addItemToCotizacion, addServicioLibreToCotizacion, attachProyectosToComprasItem, inferTipoComprasItem, updateItems, giveNecesidadToProject, getRequisicionDetallada, addProductoRequisicion, addMateriaRequisicion, getNecesidadProjecto, tryCerrarOrdenCompraSiRecepcionCompleta } = require('./services/requsicionService');
const dayjs = require('dayjs');
const { render } = require('ejs');
const { createCompromiso } = require('./services/inventarioServices');
const { normalizarCantidadCompromisoMateriaPrima } = require('./services/materiaUnidadCompromiso');
const { sendNotificationFromController, sendNotificationToMultipleUsersFromController } = require('./services/notificationServices');

// Obtener todas las requisiciones
const getAllRequisiciones = async (req, res) => {
    try {
        const searchReq = await requisicion.findAll({
            where:{
                estado: {
                    [Op.in]: ['pendiente', 'comprando', 'comprado']
                }
            },
            include: [{
                model: cotizacion,
                attributes: ['id', 'name', 'state', 'createdAt'], // Traemos solo datos clave
                include: [
                    { model: client },
                    { model: user, attributes: ['id', 'name'] }
                ]
            }],
            order: [['fecha', 'DESC']]
        });

        if (!searchReq || !searchReq.length) {
            return res.status(404).json({ msg: 'Sin resultados.' });
        }
        
        res.status(200).json(searchReq);
    } catch (err) {
        console.log(err);
        res.status(500).json({ msg: 'Ha ocurrido un error en el servidor' });
    }
}

const realRequisicion = async (req, res) => {
    try{
        // Recibimos datos por params
        const { reqId } = req.params
        // Validamos
        if(!reqId) return res.status(400).json({msg: 'Parámetro invalido'});

        // PASO 1, 2 y 3: Se mantienen igual. Traemos los datos en dos consultas.
        const searchReq = await requisicion.findByPk(reqId, {
            include: [{
                model: cotizacion,
                include: [{model: client}]
            }, {
                model: itemRequisicion,
                include: [{
                    model: materia
                }]
            }]
        });

        if(!searchReq) return res.status(404).json({msg: 'NO hemos encontrado esto'});

        res.status(200).json(searchReq)
    }catch(err){
        console.log(err);
        res.status(500).json({msg: 'Ha ocurrido un error en la principal.'});
    }
}

// Obtener multiples requisiciones
const getRealProyectosRequisicion = async (req, res) => {
  try {
    const { ids } = req.body;
    if (!ids || !ids.length) {
      return res.status(400).json({ msg: 'Parámetro inválido' });
    }

    const multiReq = await requisicion.findAll({
      where: { id: { [Op.in]: ids } },
      include: [
        {
          model: cotizacion,
          include: [
            { model: client },
            {
              model: areaCotizacion,
              required: false,
              include: [
                {
                  model: kit, // relación muchos a muchos
                  as: 'kits',
                  through: { attributes: ['cantidad', 'precio', 'descuento'] }, // tabla intermedia: kitCotizacion
                  required: false
                }
              ]
            }
          ]
        },
        {
          model: itemRequisicion,
          include: [
            {
              model: materia,
              include: [
                {
                  model: price,
                  where: { state: 'active' },
                  required: false
                }, {
                    model: linea
                }
              ],
              required: false
            },
            {
              model: producto,
              include: [
                { 
                  model: productPrice,
                  where: { state: 'active' },
                  required: false,
                },
                {
                    model: productoCotizacion
                }
              ],
              required: false
            }
          ] 
        }
      ]
    });

    if (!multiReq.length) {
      return res
        .status(404)
        .json({ msg: 'No encontramos requisiciones con esos IDs' });
    }


    // -------------------------------
    // NUEVO: traer solo productoCotizacions relevantes DIRECTAMENTE desde BD
    // (ahora productoCotizacion está ligado a areaCotizacion -> cotizacion)
    // -------------------------------
    // colectar todos los areaCotizacionIds y productoIds presentes
    const areaIdsSet = new Set();
    const prodIdsSet = new Set();

    multiReq.forEach(r => {
      // si la requisición tiene cotizacion y ésta tiene areaCotizacions, colectar sus ids
      if (r.cotizacion && Array.isArray(r.cotizacion.areaCotizacions)) {
        r.cotizacion.areaCotizacions.forEach(ac => {
          if (ac && (ac.id || ac.areaCotizacionId || ac.area_id)) {
            areaIdsSet.add(ac.id || ac.areaCotizacionId || ac.area_id);
          }
        });
      }
      // recorrer items para colectar productos presentes
      if (r.itemRequisicions && Array.isArray(r.itemRequisicions)) {
        r.itemRequisicions.forEach(it => {
          if (it.producto && (it.producto.id || it.producto.productoId)) {
            prodIdsSet.add(it.producto.id || it.producto.productoId);
          }
        });
      }
    });

    const areaIds = Array.from(areaIdsSet);
    const prodIds = Array.from(prodIdsSet);

    // mapa que guardará las productoCotizacions por clave "productoId-areaCotizacionId"
    const prodCotMap = {};

    if (areaIds.length && prodIds.length) {
      // Traigo solo las productoCotizacions que coinciden con esas areas y productos
      const prodCotRows = await productoCotizacion.findAll({
        where: {
          areaCotizacionId: { [Op.in]: areaIds },
          productoId: { [Op.in]: prodIds }
        },
        raw: true
      });

      prodCotRows.forEach(pc => {
        const pId = pc.productoId || pc.producto || pc.producto_id;
        const aId = pc.areaCotizacionId || pc.areaCotizacion || pc.area_cotizacion_id;
        const key = `${pId}-${aId}`;
        if (!prodCotMap[key]) prodCotMap[key] = [];
        prodCotMap[key].push(pc);
      });
    }
    // -------------------------------
    // Fin nuevo bloque de carga eficiente ligado por areaCotizacion
    // -------------------------------
 
    const consolidado = {};
    const plainReqs = multiReq.map(r => r.toJSON());
    const kitsMap = {}; // { kitId: { id, nombre, totalKits, precioUnidad } }
    const productoTermMap = {}; // { prodId: { id, nombre, totalProductos, precioUnidad, productoCotizacion } }

    // -------------------------------
    // 1️⃣ Consolidado de materias y productos
    // -------------------------------
    plainReqs.forEach(req => {
      req.itemRequisicions.forEach(item => {
        if (item.materium) {
          const matId = `mat-${item.materium.id}`;
          if (!consolidado[matId]) {
            consolidado[matId] = {
              tipo: 'materia',
              id: item.materium.id,
              nombre: item.materium.description,
              medida: item.materium.medida,
              unidad: item.materium.unidad,
              linea: item.materium.linea.id,
              precios: item.materium.prices,
              medida: item.medida,
              entregado: 0,
              totalCantidad: 0
            };
          }
          consolidado[matId].totalCantidad += Number(item.cantidad);
          consolidado[matId].entregado += Number(item.cantidadEntrega);
        }

        if (item.producto) {
            // -------------------------------
            // Consolidado (ID + medida)
            // -------------------------------
            const prodId = `prod-${item.producto.id}-${item.medida}`;
            if (!consolidado[prodId]) {
              consolidado[prodId] = {
                tipo: 'producto',
                id: item.producto.id,
                nombre: item.producto.item,
                medida: item.medida,
                unidad: item.producto.unidad,
                precios: item.producto.productPrices,
                cotizado: item.producto.productoCotizacion,
                entregado: 0,
                totalCantidad: 0
              };
            }
          
            consolidado[prodId].totalCantidad += Number(item.cantidad || 0);
            consolidado[prodId].entregado += Number(item.cantidadEntrega || 0);
          
            // -------------------------------
            // Producto terminado consolidado (ID + medida)
            // -------------------------------
            const pid = `${item.producto.id}-${item.medida}`;
            const qty = Number(item.cantidad || 0);
          
            // obtener precio unitario desde productPrices
            let precioUnidad = 0;
            const pPrices = item.producto.productPrices || [];
            if (Array.isArray(pPrices) && pPrices.length) {
              const activePrice = pPrices.find(pp => pp.state === 'active') || pPrices[0];
              if (activePrice) {
                precioUnidad = Number(
                  activePrice.precio ??
                  activePrice.price ??
                  activePrice.valor ??
                  0
                );
              }
            }
          
            // obtener productoCotizacion según áreas de la cotización
            const areaArr =
              (req.cotizacion && Array.isArray(req.cotizacion.areaCotizacions))
                ? req.cotizacion.areaCotizacions
                : [];
          
            let prodCotizArr = [];
            if (areaArr.length) {
              areaArr.forEach(ac => {
                const aId = ac.id || ac.areaCotizacionId || ac.area_id;
                const key = `${pid}-${aId}`;
                if (prodCotMap[key] && prodCotMap[key].length) {
                  prodCotizArr = prodCotizArr.concat(prodCotMap[key]);
                }
              });
          
              // eliminar duplicados
              if (prodCotizArr.length) {
                const seen = new Set();
                prodCotizArr = prodCotizArr.filter(pc => {
                  const uniq =
                    pc.id ||
                    `${pc.productoId}-${pc.areaCotizacionId}-${pc.someUnique}`;
                  if (seen.has(uniq)) return false;
                  seen.add(uniq);
                  return true;
                });
              }
            }
          
            if (!productoTermMap[pid]) {
              productoTermMap[pid] = {
                tipo: 'producto',
                id: item.producto.id,
                nombre:
                  item.producto.item ||
                  item.producto.name ||
                  `Producto ${item.producto.id}`,
                cantidadTotal: 0,
                medida: item.producto.medida,
                precioUnidad: precioUnidad || 0,
                productoCotizacion: prodCotizArr || []
              };
            }
          
            // acumulamos correctamente
            productoTermMap[pid].cantidadTotal += qty;
          
            // asignar precio si antes no tenía
            if (
              (!productoTermMap[pid].precioUnidad ||
                productoTermMap[pid].precioUnidad === 0) &&
              precioUnidad
            ) {
              productoTermMap[pid].precioUnidad = precioUnidad;
            }
          
            // actualizar productoCotizacion si aplica
            if (Array.isArray(prodCotizArr) && prodCotizArr.length) {
              productoTermMap[pid].productoCotizacion = prodCotizArr;
            }
          }
          
      });
    });

    // -------------------------------
    // 2️⃣ Consolidado de kits (desde areaCotizacion -> kits -> kitCotizacion)
    // -------------------------------
    plainReqs.forEach(req => {
      const cot = req.cotizacion;
      if (!cot || !cot.areaCotizacions) return;

      cot.areaCotizacions.forEach(area => {
        if (!area.kits) return;

        area.kits.forEach(k => {
          const kitData = k.kitCotizacion; // tabla intermedia
          const cantidad = Number(kitData?.cantidad || 0);
          const precioUnidad = Number(kitData?.precio || 0);
          const kitId = k.id;

          if (!kitsMap[kitId]) {
            kitsMap[kitId] = {
              tipo: 'kit',
              id: kitId,
              nombre: k.name || k.item || `Kit ${kitId}`,
              totalKits: 0,
              precioUnidad
            };
          }

          kitsMap[kitId].totalKits += cantidad;
          if (!kitsMap[kitId].precioUnidad && precioUnidad)
            kitsMap[kitId].precioUnidad = precioUnidad;

          // también lo añadimos al consolidado general (opcional)
          const key = `kit-${kitId}`;
          if (!consolidado[key]) {
            consolidado[key] = {
              tipo: 'kit',
              id: kitId,
              nombre: k.nombre || k.item || `Kit ${kitId}`,
              medida: null,
              unidad: null,
              precios: [{ precioUnidad }],
              entregado: 0,
              totalCantidad: 0
            };
          }
          consolidado[key].totalCantidad += cantidad;
        });
      });
    });

    // -------------------------------
    // 3️⃣ Estructura final
    // -------------------------------
    const resultado = Object.values(consolidado);
    const kitsConsolidados = Object.values(kitsMap);
    const productoTerminadoConsolidado = Object.values(productoTermMap); // <--- nuevo campo

    const result = {
      proyectos: multiReq,
      consolidado: resultado,
      totalRequisiciones: multiReq.length,
      kitsConsolidados, // nuevo campo (no rompe nada)
      productoTerminadoConsolidado // <-- agregado exactamente aquí
    };

    res.status(200).json(result);
  } catch (err) {
    console.log(err);
    res
      .status(500)
      .json({ msg: 'Ha ocurrido un error en la principal', error: err.message });
  }
};







// Obtener materia prima en proceso de comprar
const getMateriaByComprar =  async (req, res) => {
    try{
        // Recibo la materia prima por ID y los proyectos que puedan venir
        const { mpId, ids } = req.body;
        // Validamos entrada
        if(!mpId || !ids) return res.status(400).json({msg: 'Los parámetros no son validos.'});
        // Caso contrario, avanzamos...

        const dataMP = await materia.findByPk(mpId, {
            include:[{
                model: itemRequisicion,
                where: { requisicionId: { [Op.in]: ids } },
                include: [ {
                    model: requisicion, 
                    required: false,
                    include: [{
                        model: comprasCotizacionItem,
                        required: false
                    }]
                }]
            }, {
                model: price,
                where: {
                    state: 'active'
                },
                include:[{
                    model: proveedor,
                    include:[{
                        model: price, 
                        where: {
                            state: 'active',
                            materiumId: mpId
                        },
                        required:true
                    },{  
                        model: comprasCotizacion,
                        where: {
                            estadoPago: null
                        },
                        required: false 
                    }]
                }]
            }]
        })

        if(!dataMP) return res.status(404).json({msg: 'NO hay resultados'});
        // Caso contrario, avanzamos
        console.log(dataMP)
        res.status(201).json(dataMP)

    }catch(err){
        console.log(err);
        res.status(500).json({msg: 'Ha ocurrido un error en la principal.'})
    }
}

const getProductosByComprar =  async (req, res) => {
    try{
        // Recibo la materia prima por ID y los proyectos que puedan venir
        const { mpId, ids } = req.body;
        // Validamos entrada
        if(!mpId || !ids) return res.status(400).json({msg: 'Los parámetros no son validos.'});
        // Caso contrario, avanzamos...

        const dataMP = await producto.findByPk(mpId, {
            include:[{
                model: itemRequisicion,
                where: { requisicionId: { [Op.in]: ids } },
                include: [ {model: requisicion}]
            }, {
                model: productPrice,
                where: {
                    state: 'active'
                },
                include:[{
                    model: proveedor,
                    include:[{
                        model: productPrice, 
                        where: {
                            state: 'active',
                            productoId: mpId
                        },
                        required:true
                    }, {  
                        model: comprasCotizacion,
                        where: {
                            estadoPago: null
                        },
                        required: false 
                    }]
                }] 
            }]
        })

        if(!dataMP) return res.status(404).json({msg: 'NO hay resultados'});
        // Caso contrario, avanzamos
        res.status(201).json(dataMP)

    }catch(err){
        console.log(err);
        res.status(500).json({msg: 'Ha ocurrido un error en la principal.'})
    }
}
// Cotizar en tiempo real
const getProveedoresComunes = async (req, res) => {
  try {
    const { materiaIds } = req.body; // ej: [6, 7, 10]
    if (!materiaIds || materiaIds.length < 1) {
      return res.status(400).json({ msg: "Debes enviar al menos 1 materia prima" });
    }

    // 1. Traer materias con precios y proveedores
    const materias = await materia.findAll({
      where: { id: { [Op.in]: materiaIds } },
      include: [{
        model: price,
        where: {
            state: 'active'
        },
        include: [ proveedor ]
      }]
    });

    if (!materias.length) {
      return res.status(404).json({ msg: "No encontramos materias primas" });
    }

    // 2. Extraer proveedores de cada materia
    const proveedoresPorMateria = materias.map(m =>
      m.prices.map(p => p.proveedorId)
    );

    // 3. Calcular intersección
    let comunes = proveedoresPorMateria[0];
    for (let i = 1; i < proveedoresPorMateria.length; i++) {
      comunes = comunes.filter(id => proveedoresPorMateria[i].includes(id));
    }

    // 4. Construir respuesta con precios
    const resultado = comunes.map(provId => {
      const prov = materias[0].prices.find(p => p.proveedorId === provId).proveedor;

      const preciosPorMateria = materias.map(m => {
        const precio = m.prices.find(p => p.proveedorId === provId);
        return {
          materiaId: m.id,
          nombreMateria: m.description,
          materia: m,
          unidad: m.unidad,
          precio: precio ? precio.valor : null
        };
      });

      return {
        proveedor: prov,
        materias: preciosPorMateria
      };
    });

    res.status(200).json({
      proveedoresComunes: resultado,
      materiasCotizadas: materiaIds
    });

  } catch (err) {
    console.error(err);
    res.status(500).json({ msg: "Error en la búsqueda de proveedores comunes" });
  }
};

const getProveedoresComunesPT = async (req, res) => {
  try {
    const { materiaIds } = req.body; // ej: [6, 7, 10]
    if (!materiaIds || materiaIds.length < 1) {
      return res.status(400).json({ msg: "Debes enviar al menos 1 materia prima" });
    }

    // 1. Traer materias con precios y proveedores
    const materias = await producto.findAll({
      where: { id: { [Op.in]: materiaIds } },
      include: [{
        model: productPrice,
        where: {
            state: 'active'
        },
        include: [ proveedor ]
      }]
    });

    if (!materias.length) {
      return res.status(404).json({ msg: "No encontramos materias primas" });
    }

    // 2. Extraer proveedores de cada materia
    const proveedoresPorMateria = materias.map(m =>
      m.productPrices.map(p => p.proveedorId)
    );

    // 3. Calcular intersección
    let comunes = proveedoresPorMateria[0];
    for (let i = 1; i < proveedoresPorMateria.length; i++) {
      comunes = comunes.filter(id => proveedoresPorMateria[i].includes(id));
    }

    // 4. Construir respuesta con precios
    const resultado = comunes.map(provId => {
      const prov = materias[0].productPrices.find(p => p.proveedorId === provId).proveedor;

      const preciosPorMateria = materias.map(m => {
        const precio = m.productPrices.find(p => p.proveedorId === provId);
        return {
            tipo: 'producto',
            materiaId: m.id,
            nombreMateria: m.description,
            materia: m,
            unidad: m.unidad,
            precio: precio ? precio.valor : null
        };
      });

      return {
        tipo: 'producto',
        proveedor: prov,
        materias: preciosPorMateria
      };
    });

    res.status(200).json({
      proveedoresComunes: resultado,
      materiasCotizadas: materiaIds
    });

  } catch (err) {
    console.error(err);
    res.status(500).json({ msg: "Error en la búsqueda de proveedores comunes" });
  }
};



const getRequisicion = async (req, res) => {
    try {
        const { reqId } = req.params;
        const data = await getRequisicionDetallada(reqId);
        
        if (!data) return res.status(404).json({ msg: 'No encontrado' });

        return res.status(200).json(data);
    } catch (err) {
        console.log(err)
        res.status(500).json({ msg: 'Error' });
    }
};

// Actualizamos item compra
const updateItemCompra = async (req, res) => {
    try{
        const { cantidadEntrega, comprasItemCotizacion, cantidadIgualar, requisicionId, materiaId, productoId } = req.body
        if(!comprasItemCotizacion) return res.status(400).json({msg: 'Parametros no validos'})
        
        // Buscar requisicion
        const searchRequisicion = await requisicion.findByPk(requisicionId);
        if(!searchRequisicion) return res.status(404).json({msg: 'No hemos encontrado esta requisicion'});
        // Avanzamos
        const updateThat = await itemRequisicion.update({
            cantidadEntrega: cantidadEntrega,
        }, {
            where: {
                id: comprasItemCotizacion                
            }
        });

        let entregaEnCompromiso = Number(cantidadEntrega);
        if (materiaId && !productoId) {
            const mat = await materia.findByPk(materiaId, { attributes: ['id', 'unidad', 'medida'] });
            const compromisoRef = await cotizacion_compromiso.findOne({
                where: {
                    cotizacionId: searchRequisicion.cotizacionId,
                    [Op.or]: [{ materiaId }, { materiumId: materiaId }],
                },
            });
            entregaEnCompromiso = normalizarCantidadCompromisoMateriaPrima(cantidadEntrega, mat, {
                cantidadComprometida: compromisoRef ? compromisoRef.cantidadComprometida : undefined,
            });
        }

        if(cantidadIgualar){
            const updateTooNecesidad = await cotizacion_compromiso.update({
                cantidadEntregada: entregaEnCompromiso,
            }, {
                where: {
                    cotizacionId: searchRequisicion.cotizacionId,
                    materiaId: materiaId,
                    productoId: productoId,
                    cantidadComprometida: cantidadIgualar                
                }
            });

            return res.status(200).json({msg: 'Actualizado con exito'});

        }else{
            const updateTooNecesidad = await cotizacion_compromiso.update({
                cantidadEntregada: entregaEnCompromiso,
            }, {
                where: {
                    cotizacionId: searchRequisicion.cotizacionId,
                    materiaId: materiaId,
                    productoId: productoId               
                }
            });

            return res.status(200).json({msg: 'Actualizado con exito'});
        }
        

    }catch(err){
        console.log(err);
        res.status(500).json({msg: 'Ha ocurrido un error en la principal.'});
    }
}
// VER KIT O PRODUCTO NECESITADO EN PRODUCCIÓN
const getKitOProductFromProduction = async (req, res) => {
    try{
        // Recibimos datos por params
        const { requisicionId, kitId, productId } = req.query;
        if(!requisicionId) return res.status(400).json({msg: 'Parámetro no valido.'});
        if(!kitId && !productId) return res.status(400).json({msg: 'Parámetro no valido.'});
        // Caso contrario, avanzamos

        if(kitId){
            const searchItem = await necesidadProyecto.findOne({
                where: {
                    kitId,
                    requisicionId
                },
                include:[{
                    model: kit,
                    include:[{
                        model: extension
                    }]
                }]
            })

            if(!searchItem) return res.status(404).json({msg: 'No hemos encontrado esto'})
            // Caso contrario
            res.status(200).json(searchItem)
        }else{
            const searchItem = await necesidadProyecto.findOne({
                where: {
                    productoId: productId,
                    requisicionId
                },
                include:[{
                    model: producto
                }]
            })

            if(!searchItem) return res.status(404).json({msg: 'No hemos encontrado esto'})
            // Caso contrario
            res.status(200).json(searchItem)
        }
    }catch(err){
        console.log(err);
        res.status(500).json({msg: 'Ha ocurrido un error en la principal.'});
    }
}
// Obtenemos proyecto en producción
const getProjectByProduccion = async(req, res) => {
    try{
        // Recibimos datos por params
        const { requisicionId } = req.params;
        if(!requisicionId) return res.status(400).json({msg: 'Parámetro no es valido'});
        // Caso contrario, avanzamos
        
        const searchProject = await requisicion.findByPk(requisicionId, {
            include:[{
                model: necesidadProyecto,
                include:[{
                    model: kit,
                    include:[{ 
                        model: priceKit,
                        where: {
                            state: 'active'
                        }
                    }, {
                        model: extension
                    }]
                }, {
                    model: producto,
                    include:[{
                        model: productPrice,
                        where: {
                            state: 'active'
                        }
                    }]
                }]
            }, { 
                model: cotizacion,
                include:[{
                    model: cotizacion_compromiso,
                    include:[{
                        model: materia
                    }, {model: producto}],
                    required: true,
                },{
                    model: client
                },{
                    model: requisicion,
                    as: 'requisiciones',
                    include:[{
                        model: comprasCotizacionItem,
                        include:[{ 
                            model: materia,
                        }, {model: producto}]
                    }]
                }]
            }]
        })


        // const searchOrden = await comprasCotizacion.findByPk(ordenId,{
        //     where: {
        //         estadoPago: 'comprado'
        //     },
        //     include:[{
        //         model:proveedor
        //     },{
        //         model: comprasCotizacionItem,
        //         include:[{
        //             model: requisicion
        //         }, {
        //             model: materia
        //         }, {
        //             model: producto
        //         }]
        //     },{
        //         model: requisicion,
        //         as: 'requisiciones',
        //         through: { attributes: [] }
        //     } ]
        // });
        if(!searchProject) return res.status(404).json({msg: 'No hemos encontrado esto'});

        // Caso contrario, avanzamos
        res.status(200).json(searchProject)
    }catch(err){
        console.log(err);
        res.status(500).json({msg: 'Ha ocurrido un error en la principal.'})
    }
}

// const getNecesidadProject = async(req, res) => {
//     try{
//         // Recibimos datos por parmas
//         const { requisicionId } = req.params;
//         // Si no existe, returnamos null
//         if(!requisicionId) return res.status(400).json({msg: 'Los parámetros no son validos.'});
//         // Caso contrario, avanzamos

//         const getData = await axios.get(`https://unionapi-production.up.railway.app/api/requisicion/get/${requisicionId}`)
//         .then((res) => {
//             console.log(res.data);
//             return res;
//         })
//         .then(res => res.data);

//         getData.resumenKits.map(async (r) => {
//             const asignarResumen = await giveNecesidadToProject(requisicionId, r.id, null, r.cantidad, )
//         })

//         getData.resumenProductos.map(async (r) => { 
//             const asignarResumen = await giveNecesidadToProject(requisicionId, null, r.id,  r.cantidad)
//         })


//         return res.status(201).json({msg: 'Exito!'})
//     }catch(err){
//         console.log(err);
//         res.status(500).json({msg: 'Ha ocurrido un error en la principal.'});
//     }
// }







// 2. EL QUE PROCESA (El que adaptamos con Promise.all)


const getNecesidadProject = async (req, res) => {
    try {
        const { requisicionId } = req.params;
        // 1. Obtenemos los datos del servicio (vienen separados por medida)
        const data = await getRequisicionDetallada(requisicionId); 

        if (!data) return res.status(404).json({ msg: 'No encontrado' });

        // 🔍 DEBUG: Ver qué datos llegan
        console.log('📊 CANTIDADES RECIBIDAS:', JSON.stringify(data.cantidades, null, 2));
        console.log('📊 RESUMEN PRODUCTOS:', JSON.stringify(data.resumenProductos, null, 2));
        console.log('📊 RESUMEN KITS:', JSON.stringify(data.resumenKits, null, 2));

        // 2. Procesamos los KITS (incluyen medida si está disponible)
        for (const r of data.resumenKits) {
            console.log(`🔵 Procesando KIT - ID: ${r.id}, Cantidad: ${r.cantidad}`);
            await giveNecesidadToProject(
                requisicionId, 
                r.id, 
                null, 
                r.cantidad, 
                r.medida || null
            );
        }

        // 3. Procesamos los PRODUCTOS (incluyen medida)
        for (const prod of data.resumenProductos) {
            console.log(`🟢 Procesando PRODUCTO - ID: ${prod.id}, Cantidad: ${prod.cantidad}`);
            await giveNecesidadToProject(
                requisicionId, 
                null, 
                prod.id, 
                prod.cantidad,
                prod.medida || null
            );
        }

        return res.status(201).json({ msg: 'Exito!' });

    } catch (err) {
        console.error("Error en getNecesidadProject:", err);
        res.status(500).json({ msg: 'Error al procesar el proyecto' });
    }
};

const addAllItems = async (req, res) => {
    try {
        // Recibimos datos por params
        const { requisicionId } = req.params;

        // Si no existe, returnamo
        const getData = await axios.get(`https://unionapi-production.up.railway.app/api/requisicion/get/${requisicionId}`)
        .then((res) => {
            console.log(res.data);
            return res;
        })
        .then(res => res.data);

        if (!getData) return res.status(404).json({ msg: 'nada' });
        // Crear items materia Prima
        await Promise.all(
            getData.cantidades.map(async val => {
                let unidad = val.unidad;
                let consumo = Number(val.cantidad);

                let original = 0;
                if (unidad !== 'mt2') {
                    original = Number(val.medidaOriginal);
                }

                let productoLados = 0;
                if (unidad === 'mt2') {
                    const [ladoA, ladoB] = val.medidaOriginal.split('X').map(Number);
                    if (!isNaN(ladoA) && !isNaN(ladoB)) {
                        productoLados = ladoA * ladoB;
                    }
                }

                let comprometer = 1;
                if ((unidad === 'kg' || unidad === 'mt' || unidad === 'unidad') && original > 0) {
                    comprometer = consumo;
                } else if (unidad === 'mt2' && productoLados > 0) {
                    comprometer = consumo ;
                }

 

                let body = {
                    requisicionId,
                    materiaId: val.id,
                    cantidad: comprometer
                }; 
                let b = await createCompromiso(val.id, comprometer, getData.requisicion.cotizacionId); // Llamada para crear compromiso
                let c = await axios.post(`https://unionapi-production.up.railway.app/api/requisicion/post/addMateria/req`, body)
                return c;
            })
        );

        // Crear items Productos
        await Promise.all(
            getData.resumenProductos.map(async val => {
                let unidad = val.unidad;
                let consumo = Number(val.cantidad);

                let body = {
                    requisicionId,
                    productoId: val.id,
                    cantidad: consumo,
                    medida: val.medida
                };

                let a = await createCompromiso(null, consumo, getData.requisicion.cotizacionId, val.id, medida); // Llamada para crear compromiso
                return await axios.post(`https://unionapi-production.up.railway.app/api/requisicion/post/addItem/req`, body)
            })
        );
        res.status(201).json({ msg: 'Éxito' });

    } catch (err) {
        console.log(err);
        res.status(500).json({ msg: 'Ha ocurrido un error en la principal.' });
    }
};

// VAMOS A CONSTRUIR UNA ÚNICA FUNCIÓN

const newFunctionToAvanceCotizacion = async (req, res) => {
    const t = await db.transaction();

    try {
        const { requisicionId } = req.params;
        if (!requisicionId) {
            await t.rollback();
            return res.status(400).json({ msg: 'Parámetros inválidos' });
        }

        const getData = await getRequisicionDetallada(requisicionId);
        if (!getData) {
            await t.rollback();
            return res.status(404).json({ msg: 'No encontrado' });
        }

        // 🔹 Materia prima
        for (const val of getData.cantidades) {
            await addMateriaRequisicion(
                requisicionId,
                val.id,
                val.cantidad,
                val.medida,
                t
            );

            await createCompromiso(
                val.id,
                val.cantidad,
                getData.requisicion.cotizacionId,
                null,
                val.medida,
                t
            );
        }

        // 🔹 Productos
        for (const val of getData.resumenProductos) {
            await addProductoRequisicion(
                requisicionId,
                val.id,
                val.cantidad,
                val.medida,
                t
            );

            await createCompromiso(
                null,
                val.cantidad,
                getData.requisicion.cotizacionId,
                val.id,
                val.medida,
                t
            );
        }

        // 🔹 Producción (MISMA TRANSACCIÓN)
        const producido = await getNecesidadProjecto(requisicionId, t);
        if (!producido) {
            throw new Error('No se pudo generar producción');
        }

        // ✅ TODO OK
        await t.commit();

        return res.status(200).json({
            msg: 'Cotización avanzada correctamente'
        });

    } catch (err) {
        await t.rollback();
        console.error('Rollback ejecutado:', err);
        return res.status(500).json({
            msg: 'Error al avanzar cotización'
        });
    }
};



const addProductToReq = async (req, res) => {
    try{ 
        // Recibimos datos por body
        const { productoId, cantidad, requisicionId } = req.body;
        if(!productoId || !requisicionId) return res.status(400).json({msg: 'Parámetros invalidos'});
        // Caso contrario, avanzamos...
        
        const searchAwait = await itemRequisicion.findOne({
            where: {
                requisicionId,
                productoId
            }
        });
        if(searchAwait) return res.status(200).json({msg: 'Ya existe.'});

        const addItem = await itemRequisicion.create({
            requisicionId,
            productoId,
            cantidad,
            cantidadEntrega: 0,
            estado: 'pendiente',
            medida: medida || null
        });

        res.status(201).json(addItem)
    }catch(err){
        console.log(err);
        res.status(500).json({msg: 'Ha ocurido un error en la principal'})
    }
}

const addMateriaReq = async (req, res) => {
    try{ 
        // Recibimos datos por body
        const { materiaId, cantidad, medida, requisicionId } = req.body;
        if(!materiaId || !requisicionId) return res.status(400).json({msg: 'Parámetros invalidos'});
        // Caso contrario, avanzamos...
        
        const searchAwait = await itemRequisicion.findOne({
            where: {
                requisicionId,
                materiumId: materiaId
            }
        }); 

        if(searchAwait) return res.status(200).json({msg: 'Ya existe.'});
        const addItem = await itemRequisicion.create({
            requisicionId,
            materiumId: materiaId,
            cantidad: cantidad,
            cantidadEntrega: 0,
            estado: 'pendiente',
            medida: medida || null
        });

        res.status(201).json(addItem)
    }catch(err){
        console.log(err);
        res.status(500).json({msg: 'Ha ocurido un error en la principal'})
    }
}

const getMultipleReq = async (req, res) => {
    try {
        const { ids } = req.body;
        if (!ids || !ids.length) return res.status(400).json({ msg: 'Parámetro inválido' });

        // --- PASO 1: Traemos la estructura de TODAS las requisiciones seleccionadas ---
        const multiReq = await requisicion.findAll({
            where: { id: { [Op.in]: ids } },
            include: [{
                model: cotizacion,
                include: [{
                    model: areaCotizacion,
                    include: [
                        { model: kit, through: { attributes: ['cantidad'] } },
                        { model: armado, through: { attributes: ['cantidad'] }, include: [{ model: kit, as: 'kits', through: { attributes: ['cantidad'] } }] }
                    ]
                }]
            }]
        });

        if (!multiReq || !multiReq.length) {
            return res.status(404).json({ msg: 'No se encontraron resultados.' });
        }
        
        const cotizacionesConsultadas = multiReq.map(req => req.cotizacion);
        // --- PASO 2: Recolectamos todos los IDs de kits únicos de todas las requisiciones ---
        const kitIds = new Set();
        multiReq.forEach(req => {
            req.cotizacion.areaCotizacions.forEach(area => {
                area.kits.forEach(k => kitIds.add(k.id));
                area.armados.forEach(a => a.kits.forEach(k => kitIds.add(k.id)));
            });
        });

        // --- PASO 3: Hacemos UNA SOLA consulta para traer los detalles de TODOS esos kits ---
        const kitsConMateria = await kit.findAll({
            where: { id: [...kitIds] },
            include: [{
                model: itemKit,
                include: [materia] // Usando el nombre de modelo 'materia'
            }]
        });

        // --- PASO 4: Lógica de cálculo para agregar las cantidades ---
        const totalMateriaPrima = {};
        const totalKits = {}; // Objeto para consolidar kits

        // Iteramos sobre cada requisición encontrada
        multiReq.forEach(req => {
            // Navegamos por su estructura para encontrar los kits y armados
            req.cotizacion.areaCotizacions.forEach(area => {
                // Procesamos los KITS directos
                area.kits.forEach(kitEnCoti => {
                    const cantidadKitEnCoti = kitEnCoti.kitCotizacion?.cantidad || 0;

                    const kitId = kitEnCoti.id;
                    if (!totalKits[kitId]) {
                        // Asumo que el nombre del kit está en la propiedad 'name'
                        totalKits[kitId] = { id: kitId, nombre: kitEnCoti.name, cantidad: 0 };
                    }
                    totalKits[kitId].cantidad = Number(totalKits[kitId].cantidad) + Number(cantidadKitEnCoti);
                    const kitDetallado = kitsConMateria.find(k => k.id === kitEnCoti.id);

                    if (kitDetallado && kitDetallado.itemKits) {
                        kitDetallado.itemKits.forEach(item => {
                            const key = `${item.materium.id}`;
                            const cantidadTotal = Number(item.medida) * Number(cantidadKitEnCoti);
                            if (!totalMateriaPrima[key]) {
                                totalMateriaPrima[key] = { id: item.materium.id, cguno: item.materium.item,nombre: item.materium.description, medidaOriginal: item.materium.medida, unidad: item.materium.unidad, cantidad: 0 };
                            }
                            totalMateriaPrima[key].cantidad += cantidadTotal;
                        });
                    }
                });

                // Procesamos los ARMADOS
                area.armados.forEach(armadoEnCoti => {
                    const cantidadArmadoEnCoti = armadoEnCoti.armadoCotizacion?.cantidad || 0;
                    armadoEnCoti.kits.forEach(kitEnArmado => {
                        const cantidadKitEnArmado = kitEnArmado.armadoKits?.cantidad || 0;
                        const kitDetallado = kitsConMateria.find(k => k.id === kitEnArmado.id);

                        if (kitDetallado && kitDetallado.itemKits) {
                            kitDetallado.itemKits.forEach(item => {
                                const key = `${item.materium.id}`;
                                const cantidadTotal = Number(item.medida) * Number(cantidadKitEnArmado) * Number(cantidadArmadoEnCoti);
                                if (!totalMateriaPrima[key]) {
                                    totalMateriaPrima[key] = { id: item.materium.id, nombre: item.materium.description, medidaOriginal: item.materium.medida, unidad: item.materium.unidad, cantidad: 0 };
                                }
                                totalMateriaPrima[key].cantidad += cantidadTotal;
                            });
                        }
                    });
                });
            });
        });

        res.status(200).json({
            // Puedes enviar las requisiciones si las necesitas en el frontend
            // requisiciones: multiReq, 
            requisicion: cotizacionesConsultadas,
            resumenKits: Object.values(totalKits), // Se añade el nuevo resumen
            cantidades: Object.values(totalMateriaPrima)
        });

    } catch (err) {
        console.log(err);
        res.status(500).json({ msg: 'Ha ocurrido un error en la principal.' });
    }
}

const changeStateOfReq = async (req, res) => {
    try{
        // Recibimos datos por body
        const { reqId, state} = req.body;
        // Validamos que lo datos entren correctamente
        if(!reqId || !state) return res.status(400).json({msg: 'Los parámetros no son validos'});
        // Caso contrario, avanzamos
        // Generamos la consultado para actualizar
        const updateReq = await requisicion.update({
            estado: state
        }, {
            where: {
                id: reqId
            }
        });
        // Validamos la respuesta de la actualización.
        if(!updateReq) return res.status(502).json({msg: 'No hemos logrado actualizar esto'});
        // caso contrario
        res.status(200).json({msg: 'Actualizado con éxito'})
    }catch(err){
        console.log(err);
        res.status(500).json({msg: 'Ha ocurrido un error en la principal'});
    }
} 


// COMPRAS Y SUS COTIZACIONES
const newCotizacionProvider = async (req, res) => {
    try{
        // Recibimos datos por body
        const { name, description, proveedor, proyectos } = req.body;
        // Validamos
        if(!name || !proveedor) return res.status(400).json({msg: 'Parámetros no son validos.'});
        // Caso contrario, avanzamos
        // Verificamos duplicado: si hay proyectos filtramos por ellos, si no solo por nombre+proveedor
        const includeRequisiciones = proyectos && proyectos.length
            ? [{
                model: requisicion,
                as: 'requisiciones',
                through: { where: { requisicionId: proyectos } },
                required: true
            }]
            : [];

        const searchCotizacion = await comprasCotizacion.findOne({
            where: { name, proveedorId: proveedor },
            include: includeRequisiciones
        });

        if(searchCotizacion) return res.status(200).json({msg: 'Ya existe una cotización con este nombre'});

        // Caso contrario, avanzamos...
        const addNuevo = await nuevaCompra(req.body);

        if(!addNuevo) return res.status(501).json({msg: 'No hemos logrado crear esto.'});
        // Caso contrario, avanzamos...
        res.status(201).json(addNuevo);

    }catch(err){
        console.log(err);
        res.status(500).json({msg: 'Ha ocurrido un error en la principal'});
    }
}

const giveNoteToOrden = async(req, res) => {
    try{
        // Recibo datos por body
        const { ordenId, description } = req.body;
        // Validamos que los datos entres
        if(!ordenId || !description) return res.status(400).json({msg: 'Los parámetros no son validos.'});
        // Caso contrario, avanzamos

        // Consultamos que la orden exista
        const searchOrden = await comprasCotizacion.findByPk(ordenId)

        if(!searchOrden) return res.status(404).json({msg: 'No hemos encontrado esto.'});
        // Caso contrario, avanzamos

        searchOrden.description = description;
        await searchOrden.save()

        res.status(200).json(searchOrden)
    }catch(err){
        console.log(err);
        res.status(500).json({msg: 'Ha ocurrido un error en la principal'});
    }
}


const changeToCompras = async (req, res) => {
    try{
        const { comprasCotizacionId } = req.params;

        if(!comprasCotizacionId) return res.status(400).json({msg: 'Parámetro invalido'});
        const hoy = dayjs();
        // Caso contrario, avanzamos...
        const searchData = await comprasCotizacion.findOne({
            where: {
                id: comprasCotizacionId,
            },
            include: [{
                model: proveedor,
                attributes: ['id', 'nombre']
            }]
        });

        if(!searchData) return res.status(404).json({msg: 'No hemos encotrado esto.'});
        // Caso contrario, actualizamos 
        const updateData = await comprasCotizacion.update({
            estadoPago: 'compras',
            dayCompras: hoy.format('YYYY-MM-DD')
        }, {
            where: {
                id: comprasCotizacionId
            }
        }).then(async (result) => {
            const updateItemsCotizacions = await comprasCotizacionItem.update({
                estado: 'enProceso',
            }, {
                where: {
                    comprasCotizacionId
                }
            })

            return result;
        })

        if(!updateData) return res.status(501).json({msg: 'No hemos logrado actualizar esto'});

        try {
            const nombreOrden = searchData.name || `Orden #${comprasCotizacionId}`;
            const nombreProveedor = searchData.proveedor?.nombre;

            await sendNotificationFromController({
                userId: 4,
                title: 'Orden de compra pendiente de aprobación',
                body: nombreProveedor
                    ? `La orden "${nombreOrden}" del proveedor ${nombreProveedor} está pendiente de tu aprobación.`
                    : `La orden "${nombreOrden}" está pendiente de tu aprobación.`,
                category: 'Ordenes de compra',
                actionUrl: `/admin/ordenCompras/?orden=${comprasCotizacionId}`,
                targetId: comprasCotizacionId,
                groupKey: `orden_compra_${comprasCotizacionId}`
            }, req);
        } catch (notificationError) {
            console.error('Error enviando notificación de orden de compra:', notificationError);
        }

        // Caso contrario, avanzamos
        res.status(200).json({msg: 'Actualizado...'});
    }catch(err){
        console.log(err);
        res.status(500).json({msg: 'Ha ocurrido un error en la principal'})
    }
}

// Actualizar a comprado
const changeToComprasToComprado = async (req, res) => {
    try {
      const { comprasCotizacionId } = req.params;
  
      if (!comprasCotizacionId) {
        return res.status(400).json({ msg: 'Parámetro inválido' });
      }
  
      const hoy = dayjs().format('YYYY-MM-DD');
  
      // 1️⃣ Validar existencia de la cotización
      const cotizacion = await comprasCotizacion.findByPk(comprasCotizacionId, {
        include: [{
          model: proveedor,
          attributes: ['id', 'nombre']
        }]
      });
  
      if (!cotizacion) {
        return res.status(404).json({ msg: 'No se encontró la cotización' });
      }
  
      // 2️⃣ Marcar cotización como comprada
      const [updated] = await comprasCotizacion.update(
        {
          estadoPago: 'comprado',
          daysFinish: hoy,
        },
        {
          where: { id: comprasCotizacionId },
        }
      );
  
      if (updated === 0) {
        return res.status(500).json({ msg: 'No se pudo actualizar la cotización' });
      }
  
      // 3️⃣ Marcar items de la cotización como aprobados
      await comprasCotizacionItem.update(
        { estado: 'aprobado' },
        { where: { comprasCotizacionId } }
      );

      // Servicios libres no pasan por almacén: se marcan recibidos al aprobar
      await comprasCotizacionItem.update(
        { estado: 'Entregado', entregado: true },
        { where: { comprasCotizacionId, tipo: 'servicio_libre' } }
      );
  
      // 4️⃣ 🔥 Actualizar cantidades + estados de requisición
      await updateItems(comprasCotizacionId);

      try {
        const nombreOrden = cotizacion.name || `Orden #${comprasCotizacionId}`;
        const nombreProveedor = cotizacion.proveedor?.nombre;

        await sendNotificationToMultipleUsersFromController({
          title: 'Orden de compra aprobada',
          body: nombreProveedor
            ? `La orden "${nombreOrden}" del proveedor ${nombreProveedor} fue aprobada y marcada como comprada.`
            : `La orden "${nombreOrden}" fue aprobada y marcada como comprada.`,
          category: 'Ordenes de compra',
          actionUrl: `/compras/?orden=${comprasCotizacionId}`,
          targetId: comprasCotizacionId,
          groupKey: `orden_compra_aprobada_${comprasCotizacionId}`
        }, [1, 2], req);
      } catch (notificationError) {
        console.error('Error enviando notificaciones de orden aprobada:', notificationError);
      }
  
      // 5️⃣ Respuesta final
      return res.status(200).json({
        msg: 'Cotización comprada y requisiciones actualizadas correctamente',
      });
  
    } catch (err) {
      console.error(err);
      return res.status(500).json({
        msg: 'Ha ocurrido un error al procesar la compra',
      });
    }
  };
  


// OBTENEMOS TODAS LAS ORDENES DE COMPRAS
const getAllOrdenesCompras = async (req, res) => {
    try{
        // Realizamos peticion
        const searchAll = await comprasCotizacion.findAll({
            where: {
                estadoPago: 'compras'
            },
            include:[{
                model: requisicion,
                as: 'requisiciones',
                through: { attributes: [] }
            },{
                model: comprasCotizacionItem,
                include:[{
                    model: requisicion
                }]
            }]
        });
        // Validamos la respuesta
        if(!searchAll || !searchAll.length) return res.status(404).json({msg: 'No hemos encontrado esto'});
        // Caso contrario, enviamos respuesta
        res.status(200).json(searchAll)
    }catch(err){
        console.log(err);
        res.status(500).json({msg: 'Ha ocurrido un error en la principal'})
    }
}
// Obtenemos ordenes de compras por filtro 
// controllers/comprasController.js (ejemplo)

function parseCsvIds(raw) {
  if (!raw) return null;
  if (Array.isArray(raw)) return raw.map(Number).filter(Boolean);
  return String(raw)
    .split(',')
    .map(s => Number(s.trim()))
    .filter(Boolean);
}
// QUERYS PARA BUSQUEDAS
// Materia
const buscarPorQueryMateria = async (req, res) => {
    try { 
      const { q, lineaId } = req.query; // ejemplo: /buscar?q=mesa
  
      const whereClause = {
        };
        // 2. Aplicamos la lógica condicional para la búsqueda.
        if (!isNaN(q) && q.trim() !== '') {
            // SI ES UN NÚMERO, busca solo por ID.
            whereClause.id = q;
        } else {
                  // SI ES TEXTO, busca solo por nombre.
            whereClause.description = { [Op.iLike]: `%${q}%` };
        }

        // Si llega un 'lineaId', se añade al filtro
        if (lineaId) {
            whereClause.lineaId = lineaId;

        }

      const resultados = await materia.findAll({
        where: whereClause, 
        include:[{
            model: price,
            where: {
                state: 'active'
            }
        },{
            model: linea,
        }, {
            model: categoria
        }],
      });
  
      res.json(resultados);
  
    } catch (error) {
      console.error(error);
      res.status(500).json({ message: 'Error en la búsqueda' });
    }
}
// Requisicion
const buscarPorQueryRequisicion = async (req, res) => {
    try { 
      const { q } = req.query; // ejemplo: /buscar?q=mesa
  
      const whereClause = {
        };
        // 2. Aplicamos la lógica condicional para la búsqueda.
        if (!isNaN(q) && q.trim() !== '') {
            // SI ES UN NÚMERO, busca solo por ID.
            whereClause.id = q;
        } else {
                  // SI ES TEXTO, busca solo por nombre.
            whereClause.nombre = { [Op.iLike]: `%${q}%` };
        }

        // Si llega un 'lineaId', se añade al filtro

      const resultados = await requisicion.findAll({
        where: whereClause, 
        include:[{
            model: cotizacion,
            include:[{
                model: client
            }]
        }],
      });
  
      res.json(resultados);
  
    } catch (error) {
      console.error(error);
      res.status(500).json({ message: 'Error en la búsqueda' });
    }
}

// Buscar requisicion por cliente, nombre, o número de cotización o número de requisicion
const buscarPorQueryRequisicionComplete = async (req, res) => {
  try { 
    const { q } = req.query; 
    const texto = String(q || '').trim();

    const whereClause = {};

    // Si no hay query: devolver todo
    if (!texto) {
      const resultadosAll = await requisicion.findAll({
        include: [{
          model: cotizacion,
          include: [{ model: client }]
        }],
      });
      return res.json(resultadosAll);
    }

    const isNumeric = !isNaN(texto);

    if (isNumeric) {
      const numeroIngresado = Number(texto);

      // Número real de cotización = q - 21719
      const numeroCotReal = numeroIngresado - 21719;

      whereClause[Op.or] = [
        { id: numeroIngresado },               // ID requisición (directo)
        { ['$cotizacion.id$']: numeroCotReal } // ID cotización (aplica -21719)
      ];

    } else {
      const like = { [Op.iLike]: `%${texto}%` };

      whereClause[Op.or] = [
        { nombre: like },                       // nombre requisición
        { ['$cotizacion.client.nombre$']: like }  // nombre cliente
      ];
    }

    const resultados = await requisicion.findAll({
      where: whereClause,
      include: [{
        model: cotizacion,
        include: [{ model: client }]
      }],
    });

    res.json(resultados);
  
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Error en la búsqueda' });
  }
};



// Proveedor
const buscarPorQueryProveedor = async (req, res) => {
    try { 
      const { q } = req.query; // ejemplo: /buscar?q=mesa
  
      const whereClause = {
        };
        // 2. Aplicamos la lógica condicional para la búsqueda.
        if (!isNaN(q) && q.trim() !== '') {
            // SI ES UN NÚMERO, busca solo por ID.
            whereClause.id = q;
        } else {
                  // SI ES TEXTO, busca solo por nombre.
            whereClause.nombre = { [Op.iLike]: `%${q}%` };
        }

        // Si llega un 'lineaId', se añade al filtro

      const resultados = await proveedor.findAll({
        where: whereClause,
      });
  
      res.json(resultados);
  
    } catch (error) {
      console.error(error);
      res.status(500).json({ message: 'Error en la búsqueda' });
    }
}
// Orden
const buscarPorQueryOrden = async (req, res) => {
    try { 
      const { q } = req.query; // ejemplo: /buscar?q=mesa
  
      const whereClause = {
        };
        // 2. Aplicamos la lógica condicional para la búsqueda.
        if (!isNaN(q) && q.trim() !== '') {
            // SI ES UN NÚMERO, busca solo por ID.
            whereClause.id = q;
        } else {
                  // SI ES TEXTO, busca solo por nombre.
            whereClause.name = { [Op.iLike]: `%${q}%` };
        }

        // Si llega un 'lineaId', se añade al filtro

      const resultados = await comprasCotizacion.findAll({
        where: whereClause,
      });
  
      res.json(resultados);
  
    } catch (error) {
      console.error(error);
      res.status(500).json({ message: 'Error en la búsqueda' });
    }
}

// GET /api/ordenes (ejemplo)
// GET /api/ordenes (ejemplo)
const getAllOrdenesComprasFiltro = async (req, res) => {
    // Asegúrate de que tienes 'Op' importado desde Sequelize en este archivo o globalmente.
    // Ejemplo de importación si fuera necesario: const { Op } = require('sequelize');
    
    try {
        // 1. Incluir los nuevos parámetros de fecha en la desestructuración
        const { proveedorIds, requisicionIds, materiaIds, productoIds, startDate, endDate } = req.query;
        
        const where = {}; 

        // 2. Lógica existente para IDs
        if (proveedorIds) where.proveedorId = { [Op.in]: proveedorIds.split(',') };

        // 3. Lógica para filtrar por rango de FECHA (Usando createdAt) 📅
        // ***************************************************************
        if (startDate && endDate) {
            // Filtrar entre las dos fechas (inclusive)
            where.createdAt = {
                [Op.between]: [startDate, endDate]
            };
        } else if (startDate) {
            // Solo fecha de inicio (mayor o igual)
            where.createdAt = {
                [Op.gte]: startDate
            };
        } else if (endDate) {
            // Solo fecha de fin (menor o igual)
            where.createdAt = {
                [Op.lte]: endDate
            };
        }
        // ***************************************************************
        
        const searchAll = await comprasCotizacion.findAll({
            where, // Aplicar el objeto 'where' que ahora incluye 'createdAt'
            include: [
                {
                    model: requisicion,
                    as: 'requisiciones',
                    through: { attributes: [] },
                    ...(requisicionIds && {
                        where: { id: { [Op.in]: requisicionIds.split(',') } },
                    }),
                },
                {
                    model: comprasCotizacionItem,
                    include: [{ model: requisicion }],
                    ...(materiaIds && {
                        where: { materiaId: { [Op.in]: materiaIds.split(',') } },
                    }),
                },
                {
                    model: proveedor,
                    attributes: ['id', 'nombre'],
                },
            ],
            order: [['createdAt', 'DESC'], ['id', 'DESC']],
        });

        if (!searchAll || !searchAll.length) {
            return res.status(404).json({ msg: 'No hemos encontrado resultados' });
        }

        // ===========================
        // 🔹 NUEVOS RESÚMENES (La lógica de resumen permanece igual, pero usará 
        // los resultados ya filtrados por createdAt)
        // ===========================
        const resumenPorProveedor = {};
        const resumenPorEtapa = {}; // agrupado por etapa y mes

        searchAll.forEach((orden) => {
            const totalOrden = orden.comprasCotizacionItems?.reduce((acc, item) => acc + Number(item.precioTotal || 0), 0) || 0;
            const proveedorNombre = orden.proveedor?.nombre || 'Sin proveedor';

            // 1️⃣ Agrupación por proveedor
            if (!resumenPorProveedor[proveedorNombre]) {
                resumenPorProveedor[proveedorNombre] = { total: 0, ordenes: 0 };
            }
            resumenPorProveedor[proveedorNombre].total += totalOrden;
            resumenPorProveedor[proveedorNombre].ordenes += 1;

            // 2️⃣ Agrupación por etapa (según fechas)
            // Aquí puedes considerar usar 'createdAt' si quieres que el resumen 
            // siempre se base en la fecha de creación de la orden, o mantener la lógica
            // original si las otras fechas son importantes para el resumen.
            const etapas = [];
            // Si quieres que el resumen respete el filtro, pero la agrupación por mes
            // se base en alguna de estas fechas:
            if (orden.fecha) etapas.push('preorden');
            if (orden.dayCompras) etapas.push('compras');
            if (orden.daysFinish) etapas.push('finalizadas');

            etapas.forEach((etapa) => {
                const fecha = new Date(orden.fecha || orden.dayCompras || orden.daysFinish);
                const mes = fecha.toLocaleString('es-CO', { month: 'short' });

                const key = `${etapa}_${mes}`;

                if (!resumenPorEtapa[key]) {
                    resumenPorEtapa[key] = { etapa, mes, cantidad: 0, total: 0 };
                }
                resumenPorEtapa[key].cantidad += 1;
                resumenPorEtapa[key].total += totalOrden;
            });
        });

        const resumen = {
            porProveedor: Object.entries(resumenPorProveedor).map(([proveedor, { total, ordenes }]) => ({
                proveedor,
                total,
                ordenes,
            })),
            porEtapa: Object.values(resumenPorEtapa),
        };

        res.status(200).json({ data: searchAll, resumen });
    } catch (err) {
        console.error(err);
        res.status(500).json({ msg: 'Ha ocurrido un error en la principal' });
    }
};


// OBTENEMOS ORDEN DE COMPRA
const getOrdenDeCompra = async (req, res) => {
    try{
        // Recibo dato por params
        const { ordenId } = req.params;
        // Validamos
        if(!ordenId) return res.status(400).json({msg: 'El parámetro no es valido'});
        // Caso contrario avanzamos

        const searchOrden = await comprasCotizacion.findByPk(ordenId,{
            include:[{model:proveedor},{
                model: comprasCotizacionItem,
                include:[{
                    model: itemToProject,
                    include:[{
                        model: requisicion
                    }]
                },{ 
                    model: materia
                }, { 
                    model: producto,
                    include: {
                        model: productoCotizacion,
                        required: false
                    }
                }]
            },{ 
                model: requisicion,
                as: 'requisiciones',
                through: { attributes: [] } 
            }]
        }); 

        if(!searchOrden) return res.status(404).json({msg: 'No hemos encontrado esto'});
        // Caso contrario, avanzamos
        res.status(200).json(searchOrden);
        
    }catch(err){
        console.log(err);
        res.status(500).json({msg: 'Ha ocurrido un error en la principal'})
    }
}
// Obtenemos orden de compra en inventario
const getOrdenDeCompraAlmacen = async (req, res) => {
    try{
        // Recibo dato por params
        const { ordenId } = req.params;
        // Validamos
        if(!ordenId) return res.status(400).json({msg: 'El parámetro no es valido'});
        // Caso contrario avanzamoss

        const searchOrden = await comprasCotizacion.findOne({
            where: {
                id: ordenId,
                estadoPago: { [Op.in]: ['comprado', 'entregado'] },
            },
            include:[{
                model:proveedor
            },{
                model: comprasCotizacionItem,
                include:[{
                    model: requisicion
                }, {
                    model: materia
                }, {
                    model: producto
                }]
            },{
                model: requisicion,
                as: 'requisiciones',
                through: { attributes: [] }
            } ]
        });

        if(!searchOrden) {
            const existe = await comprasCotizacion.findByPk(ordenId, { attributes: ['id', 'estadoPago'] });
            if (existe && !existe.estadoPago) {
                return res.status(400).json({
                    msg: 'La orden existe pero aún no está aprobada para almacén (debe estar en estado comprado).',
                });
            }
            return res.status(404).json({msg: 'No hemos encontrado esto'});
        }
        // Caso contrario, avanzamos
        res.status(200).json(searchOrden);
        
    }catch(err){
        console.log(err);
        res.status(500).json({msg: 'Ha ocurrido un error en la principal'})
    }
}

// Agregar item a una cotización
const addItemToCotizacionProvider = async (req, res) => {
    try{
        // Recibimos datos por body
        const { cantidad, precioUnidad, precioTotal, materiaId, productoId, cotizacionId, medida } = req.body;
        // Validamos
        if(!cantidad || !precioUnidad || !precioTotal || !cotizacionId) return res.status(400).json({msg: 'Los parámetros no son validos.'});
        // Caso contrario, avanzamos
        
        // Buscamos primero, que no exista una cotización con ese nombre y ese proyecto
        const searchItemCotizacion = await comprasCotizacionItem.findOne({
            where: {
                materiaId,
                productoId,
                comprasCotizacionId: cotizacionId,
                medida
            },
        });

        if(searchItemCotizacion) return res.status(200).json({msg: 'Ya existe una cotización con este item'});

        // Caso contrario, avanzamos...
        const addItemCotizacion = await addItemToCotizacion(req.body);

        if(!addItemCotizacion) return res.status(501).json({msg: 'No hemos logrado crear esto.'});
        // Caso contrario, avanzamos...
        res.status(201).json(addItemCotizacion);

    }catch(err){
        console.log(err);
        res.status(500).json({msg: 'Ha ocurrido un error en la principal'});
    }
}

// changeItem On Requisición 
const changeItemOnRequisicionAndNecesidad  = async (req, res) => {
    const t = await db.transaction();
    try{
        // Recibimos datos por body
        const { requisicionId, materiaId, itemId, cotizacionId } = req.body;
        // Validamos
        if(!itemId || !requisicionId || !materiaId || !cotizacionId) {
            await t.rollback();
            return res.status(400).json({msg: 'Los parámetros no son validos.'});
        }
        
        // Validar que el itemId (nueva materia) exista
        const nuevaMateria = await materia.findByPk(itemId, { transaction: t });
        if(!nuevaMateria) {
            await t.rollback();
            return res.status(404).json({msg: 'La materia prima de reemplazo no existe.'});
        }

        // Buscar el item de requisición a actualizar
        const searchItem = await itemRequisicion.findOne({
            where: {
                requisicionId: requisicionId,
                materiumId: materiaId,
            },
            transaction: t
        });
        if(!searchItem) {
            await t.rollback();
            return res.status(404).json({msg: 'No hemos encontrado este item en la requisición.'});
        }

        // Actualizar itemRequisicion
        const [updateItemRows] = await itemRequisicion.update({
            materiumId: itemId,
        }, {
            where: {
                id: searchItem.id,
            },
            transaction: t
        });

        if(updateItemRows === 0) {
            await t.rollback();
            return res.status(500).json({msg: 'No se pudo actualizar el item de requisición.'});
        }

        // Actualizar cotizacion_compromiso
        const [updateCompromisoRows] = await cotizacion_compromiso.update({
            materiaId: itemId,
            materiumId: itemId,
        }, {
            where: {
                cotizacionId: cotizacionId,
                materiumId: materiaId,
            },
            transaction: t
        });

        if(updateCompromisoRows === 0) {
            await t.rollback();
            return res.status(500).json({msg: 'No se pudo actualizar el compromiso de cotización.'});
        }

        // Todo OK, commit de la transacción
        await t.commit();
        res.status(200).json({msg: 'Item actualizado correctamente'});
    }catch(err){
        await t.rollback();
        console.log(err);
        res.status(500).json({msg: 'Ha ocurrido un error en la principal'});
    }
}
// Orden de compra — material / producto
const addItemToOrdenDeCompraProvider = async (req, res) => {
    try{
        const { cantidad, precioUnidad, descuento, precio, precioTotal, materiaId, productoId, cotizacionId, proyectos, medida, tipo } = req.body;

        if(!cantidad || !precioUnidad || !precioTotal || !cotizacionId) {
            return res.status(400).json({msg: 'Los parámetros no son validos.'});
        }

        const tipoItem = inferTipoComprasItem({ tipo, materiaId, productoId });
        if (tipoItem === 'servicio_libre') {
            return res.status(400).json({
                msg: 'Use el endpoint de servicio libre para ítems servicio_libre.',
            });
        }

        if (tipoItem !== 'servicio_libre' && (materiaId || productoId)) {
            const duplicateWhere = {
                comprasCotizacionId: cotizacionId,
                [Op.or]: [
                    { tipo: { [Op.ne]: 'servicio_libre' } },
                    { tipo: null },
                ],
            };

            if (productoId) {
                duplicateWhere.productoId = productoId;
            } else {
                duplicateWhere[Op.and] = [
                    {
                        [Op.or]: [
                            { materiaId },
                            { materiumId: materiaId },
                        ],
                    },
                ];
            }

            if (medida != null && medida !== '') {
                // medida es VARCHAR en BD; comparar número rompe PostgreSQL (varchar = integer)
                duplicateWhere.medida = String(medida);
            }

            const searchItemCotizacion = await comprasCotizacionItem.findOne({
                where: duplicateWhere,
            });

            if (searchItemCotizacion) {
                return res.status(200).json({ msg: 'Ya existe una cotización con este item', item: searchItemCotizacion });
            }
        }

        const addItemCotizacion = await addItemToCotizacion({
            ...req.body,
            tipo: tipoItem,
        });

        if(!addItemCotizacion) return res.status(501).json({msg: 'No hemos logrado crear esto.'});

        if (proyectos && proyectos.length) {
            await attachProyectosToComprasItem(addItemCotizacion.id, proyectos);
        }

        res.status(201).json(addItemCotizacion);

    }catch(err){
        console.log(err);
        res.status(500).json({msg: 'Ha ocurrido un error en la principal'});
    }
}

// Orden de compra — servicio de texto libre
const addServicioLibreToOrdenDeCompraProvider = async (req, res) => {
    try {
        const {
            descripcionLibre,
            cantidad,
            precio,
            descuento,
            precioUnidad,
            precioTotal,
            cotizacionId,
            proyectos,
        } = req.body;

        if (!descripcionLibre || !String(descripcionLibre).trim()) {
            return res.status(400).json({ msg: 'descripcionLibre es requerida.' });
        }
        if (!cantidad || !cotizacionId) {
            return res.status(400).json({ msg: 'cantidad y cotizacionId son requeridos.' });
        }

        const precioBase = precio ?? precioTotal;
        if (precioBase == null || precioBase === '') {
            return res.status(400).json({ msg: 'precio o precioTotal es requerido.' });
        }

        const orden = await comprasCotizacion.findByPk(cotizacionId);
        if (!orden) {
            return res.status(404).json({ msg: 'Orden de compra no encontrada.' });
        }

        const cantidadNum = Number(cantidad);
        const precioNum = Number(precioBase);
        const descuentoNum = descuento != null && descuento !== '' ? Number(descuento) : 0;
        const precioUnidadCalc = precioUnidad != null && precioUnidad !== ''
            ? precioUnidad
            : (cantidadNum > 0 ? String(precioNum / cantidadNum) : String(precioNum));
        const precioTotalCalc = precioTotal != null && precioTotal !== ''
            ? precioTotal
            : String(Math.max(0, precioNum - descuentoNum));

        const addItemCotizacion = await addServicioLibreToCotizacion({
            descripcionLibre: String(descripcionLibre).trim(),
            cantidad,
            precioUnidad: precioUnidadCalc,
            descuento: String(descuentoNum),
            precio: String(precioNum),
            precioTotal: precioTotalCalc,
            cotizacionId,
        });

        if (!addItemCotizacion) {
            return res.status(501).json({ msg: 'No hemos logrado crear el servicio.' });
        }

        if (proyectos && proyectos.length) {
            await attachProyectosToComprasItem(addItemCotizacion.id, proyectos);
        }

        res.status(201).json(addItemCotizacion);
    } catch (err) {
        console.log(err);
        res.status(500).json({ msg: 'Ha ocurrido un error al crear el servicio libre.' });
    }
}

// Crear función, que me reciba varias cotizaciones con sus respectivos elementos dentros
const addSomeMuchCotizacionsProvider = async (req, res) => {
    try{
        // Recibimos datos por body
        /* 
            DESCRIBIMOS LA ESTRUCTURA QUE NOS DEBE LLEGAR 
            [
                {
                    ProveedorId: 1,
                    nombreCotizacion: 'Acá el nombre de la cotización'
                    description: 'Una descripción de la cotización',
                    proyectos: [1,2,3],
                    items: [
                        {
                            materiaPrimaId: 1,
                            productoId: null,
                            precioUnidad: '10000',
                            precioTotal: '50000',
                            cantidad: 5,
                            cotizacionId: Proviene del mapeo ,
                            requisicionId:1 
                        },
                        {
                            materiaPrimaId: 1,
                            productoId: null,
                            precioUnidad: '10000',
                            precioTotal: '40000',
                            cantidad: 4,
                            cotizacionId: Proviene del mapeo ,
                            requisicionId:2 
                        }

                    ]
                }
            ]
        */
        const { datos } = req.body;
        // Validamos que los datos entren
        if(!datos) return res.status(400).json({msg: 'El parámetro no es valido.'});
        // Caso contrario, avanzamos
        let time = dayjs()
        datos.map(async( data) => {
            
            let body = {
                name: data.name,
                description: data.description,
                fecha: time.format("YYYY-MM-DD"),
                proyectos: data.proyectos,
                proveedor: data.proveedorId
            }
            const send = await nuevaCompra(body)
            .then(async (res) => {
                data.items.map(async (item) => {
                    let body = {
                        cantidad: item.cantidad,
                        requisicion: item.requisicion,
                        precioUnidad: item.precioUnidad,
                        precioTotal: item.precioTotal,
                        materiaId: item.materiaId,
                        productoId: item.productoId,
                        cotizacionId: res.id
                    }
                    const addItem = await addItemToCotizacion(body)
                })
            })
        })

        res.status(201).json({msg: 'Misión cumplida'})
    }catch(err){
        console.log(err);
        res.status(500).json({msg: 'Ha ocurrido un error en la principal'});
    }
}

// Obtener tasa de aprobación de proveedores sobre una materia prima
const getProveedoresStats = async (req, res) => {
  try {
    const { materiumId, proveedores } = req.body;

    if (!materiumId || !proveedores?.length) {
      return res.status(400).json({ msg: "Debes enviar materiumId y un array de proveedores." });
    }

    // 1. Últimos precios de esa materia por proveedor
    const precios = await price.findAll({
      where: {
        materiumId,
        proveedorId: { [Op.in]: proveedores }
      },
      include: [
        { model: proveedor, include:[{
            model: price,
            where: {
                state: 'active',
                materiumId: materiumId
            }
        }] }, // 🔹 Devuelve objeto completo
        { model: materia }    // 🔹 Devuelve objeto completo
      ],
      order: [["createdAt", "DESC"]]
    });

    // Evitar repetidos → solo último precio por proveedor
    const vistos = new Set();
    const proveedoresData = [];

    for (const pr of precios) {
      if (!vistos.has(pr.proveedorId)) {
        vistos.add(pr.proveedorId);

        // 2. Buscar comprasCotizacion asociadas a ese proveedor
        const cotizaciones = await comprasCotizacion.findAll({
          where: { proveedorId: pr.proveedorId },
          include: [
            { model: requisicion, as:'requisiciones'} // 🔹 Devuelve objeto completo
          ]
        });

        const totalCotizaciones = cotizaciones.length;
        const aprobadas = cotizaciones.filter(cc => cc.requisicion?.estado === "compras").length;

        proveedoresData.push({
          proveedor: pr.proveedor,              // Objeto completo del proveedor
          materia: pr.materia,                  // Objeto completo de la materia
          precioActual: pr.precio,              // Último precio cargado
          totalCotizaciones,                    // Todas las comprasCotizacion creadas
          aprobadas,                            // De esas, cuántas en estado "compras"
          tasaAprobacion: totalCotizaciones > 0 
            ? (aprobadas / totalCotizaciones) * 100 
            : 0
        });
      }
    }


    return res.json(proveedoresData);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: "Error al obtener estadísticas de proveedores" });
  }
};


// Obtener tasa de aprobación de proveedores sobre una materia prima
const getProveedoresStatsProductos = async (req, res) => {
  try {
    const { productoId, proveedores } = req.body;

    if (!productoId || !proveedores?.length) {
      return res.status(400).json({ msg: "Debes enviar materiumId y un array de proveedores." });
    }

    // 1. Últimos precios de esa materia por proveedor
    const precios = await productPrice.findAll({
      where: {
        productoId,
        proveedorId: { [Op.in]: proveedores }
      },
      include: [
        { model: proveedor, include:[{
            model: productPrice,
            where: {
                state: 'active',
                productoId: productoId
            }
        }] }, // 🔹 Devuelve objeto completo
        { model: producto }    // 🔹 Devuelve objeto completo
      ],
      order: [["createdAt", "DESC"]]
    });

    // Evitar repetidos → solo último precio por proveedor
    const vistos = new Set();
    const proveedoresData = [];

    for (const pr of precios) {
      if (!vistos.has(pr.proveedorId)) {
        vistos.add(pr.proveedorId);

        // 2. Buscar comprasCotizacion asociadas a ese proveedor
        const cotizaciones = await comprasCotizacion.findAll({
          where: { proveedorId: pr.proveedorId },
          include: [
            { model: requisicion, as:'requisiciones'} // 🔹 Devuelve objeto completo
          ]
        });

        const totalCotizaciones = cotizaciones.length;
        const aprobadas = cotizaciones.filter(cc => cc.requisicion?.estado === "compras").length;

        proveedoresData.push({
          proveedor: pr.proveedor,              // Objeto completo del proveedor
          materia: pr.materia,                  // Objeto completo de la materia
          precioActual: pr.precio,              // Último precio cargado
          totalCotizaciones,                    // Todas las comprasCotizacion creadas
          aprobadas,                            // De esas, cuántas en estado "compras"
          tasaAprobacion: totalCotizaciones > 0 
            ? (aprobadas / totalCotizaciones) * 100 
            : 0
        });
      }
    }


    return res.json(proveedoresData);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: "Error al obtener estadísticas de proveedores" });
  }
};

// Creamos la función para ingresar item a una cotización
const addItemToCotizacionController = async(req, res) => {
    try{
        // Recibimos datos del item y la cotizacion
        const { cantidad, requisicion, precioUnidad, precioTotal, materiaId, productoId, cotizacionId } = req.body;
        // Validamos
        if(!cantidad || !requisicion || !precioUnidad || !precioTotal || !materiaId || !productoId || !cotizacionId) return res.status(400).json({msg: 'Ha ocurrido un error en la principal.'});
        // Caso contrario, avanzamos

        const addItem = await addItemToCotizacion(body);
        res.status(201).json({msg: 'Misión cumplida'})
        // Avazamos
    }catch(err){
        console.log(err);
        res.status(500).json({msg: 'ha Ocurrido un error en la principal'}) 
    }
}

// CHATGPT agregamos función para anexar items a cotización
// POST /api/requisicion/post/cotizacion/add-items
const addItemsToCotizacion = async (req, res) => {
  try {
    const { cotizacionId, proyectos, items } = req.body;

    if (!cotizacionId || !items?.length) {
      return res.status(400).json({ msg: "Faltan datos obligatorios" });
    }

    // 🔹 Insertar cada item en CotizacionItems
    for (const it of items) {
      let a = await comprasCotizacionItem.create({
        cantidad: it.cantidad,
        precioUnidad: it.precioUnidad,
        precioTotal: it.precioTotal,
        estado: 'pendiente',
        materiumId: it.materiaId,
        materiaId: it.materiaId,
        productoId: it.productoId,
        requisicionId: it.requisicion,
        comprasCotizacionId: cotizacionId
      });
        console.log(a)

    }

    // 🔹 Si también necesitas guardar proyectos relacionados:
    if (proyectos?.length) {
      for (const proyectoId of proyectos) {
        await ComprasCotizacionProyecto.findOrCreate({
          where: { comprasCotizacionId: cotizacionId, requisicionId: proyectoId }
        });
      } 
    }
    res.status(201).json({ msg: "Items agregados correctamente" });
  } catch (err) {
    console.error(err);
    res.status(500).json({ msg: "Error al agregar items" });
  }
};

const deleteItemOnCotizacion = async(req, res) => {
    try{
        const { comprasCotizacionItemId } = req.params;
        if(!comprasCotizacionItemId) return res.status(400).json({msg: 'Parámetro no es valido.'});

        const pk = Number(comprasCotizacionItemId);
        const existing = await comprasCotizacionItem.findByPk(pk);
        if (!existing) return res.status(404).json({ msg: 'Item no encontrado.' });

        await itemToProject.destroy({
            where: { comprasCotizacionItemId: pk },
        });

        const remove = await comprasCotizacionItem.destroy({
            where: { id: pk },
        });

        if(!remove) return res.status(502).json({msg: 'No hemos logrado eliminar esto.'});
        res.status(200).json({msg: 'Eliminado', comprasCotizacionItemId: pk});
        
    }catch(err){
        console.log(err);
        res.status(500).json({msg: 'ha ocurrido un error en la principal.'});
    }
}

// Obtenemos todas las cotizaciones relacionadas con los proyectos
const getAllCotizacionsCompras = async (req, res) => {
    try{
        // Recibimos datos por body
        const { proyectos } = req.body;

        // Sin proyectos: órdenes independientes (no vinculadas a pedido/requisición)
        if (!proyectos || !proyectos.length) {
            const searchIndependientes = await comprasCotizacion.findAll({
                include: [{
                    model: requisicion,
                    as: 'requisiciones',
                    through: { attributes: [] },
                    required: false,
                }, {
                    model: proveedor,
                }],
                order: [['createdAt', 'DESC']],
            });
            const sinPedido = (searchIndependientes || []).filter(
                (oc) => !Array.isArray(oc.requisiciones) || oc.requisiciones.length === 0
            );
            return res.status(200).json(sinPedido);
        }

        const searchAllCotizacions = await comprasCotizacion.findAll({
            include:[{
                model: requisicion,
                as: 'requisiciones',
                where: {
                    id: { [Op.in]: proyectos }   // <-- filtramos las requisiciones relacionadas
                },
                through: { attributes: [] }     // oculta columnas de la tabla pivote
            },{
                model: proveedor
            }] 
        })  

        if(!searchAllCotizacions) return res.status(404).json({msg: 'No hay resutlados'});
        // Caso contrario
        res.status(200).json(searchAllCotizacions)
    }catch(err){
        console.log(err);
        res.status(500).json({msg: 'Ha ocurrido un error en la principal.'});
    }
} 
const getCotizacionCompras = async (req, res) => {
    try{
        // Recibo dato por params
        const{ comprasCotizacionId } = req.params;
        // Validamos
        if(!comprasCotizacionId) return res.status(400).json({msg: 'Parámetro no valido.'});
        // Caso contrario, avanzamos...
        const searchCoti = await comprasCotizacion.findByPk(comprasCotizacionId, {
            include:[{
                    model: proveedor
                },{  
                model: comprasCotizacionItem,
                include:[{
                    model: requisicion,
                    include:[{
                        model: itemRequisicion,
                    },]
                }, { model: materia }, { model: producto}]
            }, {
                model: proveedor
            }]
        });

        if(!searchCoti) return res.status(404).json({msg: 'No hay resultados'});
        // Caso contrario, avanzamos
        res.status(200).json(searchCoti)
    }catch(err){
        console.log(err);
        res.status(500).json({msg: 'Ha ocurrido un error en la principal.'});
    }
}

// Obtenemos las ordenes de compra para recibir en almacen
const getAllCotizacionsComprasAlmacen = async (req, res) => {
    try{
        // Recibimos datos por body
        // Caso contrario, avanzamos...
        const searchAllCotizacions = await comprasCotizacion.findAll({
            where: {
                estadoPago: { [Op.in]: ['comprado', 'entregado'] },
            },
            include:[{
                model: requisicion,
                as: 'requisiciones',
                through: { attributes: [] },     // oculta columnas de la tabla pivote
                include:[{
                    model: cotizacion,
                    include:[{
                        model: client
                    }]
                }]
            },{
                model: proveedor
            }],
            order: [['createdAt', 'DESC']]
        })  

        if(!searchAllCotizacions) return res.status(404).json({msg: 'No hay resutlados'});
        // Caso contrario
        res.status(200).json(searchAllCotizacions)
    }catch(err){
        console.log(err);
        res.status(500).json({msg: 'Ha ocurrido un error en la principal.'});
    }
} 

const changeItemCotizacionCompras = async (req, res) => {
    try{
        // Recibo dato por params
        const { itemId } = req.params;
        // Validamos
        if(!itemId) return res.status(400).json({msg: 'No hemos encontrado esto'});
        // Caso contrario, avanzamos
        const searchItem = await comprasCotizacionItem.findByPk(itemId, {
            include:[{model: comprasCotizacion},{
                model: requisicion
            }]   
        });

        if(!searchItem) return res.status(404).json({msg: 'No encontrado'})

        const ordenId = searchItem.comprasCotizacionId;
        const ordenHeader = searchItem.comprasCotizacion || (await comprasCotizacion.findByPk(ordenId));
        if (!ordenHeader || ordenHeader.estadoPago === 'remove') {
            return res.status(400).json({ msg: 'La orden de compra no está disponible.' });
        }
        if (ordenHeader.estadoPago === 'entregado') {
            return res.status(200).json({ msg: 'Exito', ordenYaCerrada: true });
        }
        if (ordenHeader.estadoPago !== 'comprado') {
            return res.status(400).json({
                msg: 'La orden debe estar aprobada (comprado) antes de registrar recepción en almacén.',
            });
        }

        searchItem.estado = 'Entregado';
        searchItem.entregado = true;
        await searchItem.save();

        await tryCerrarOrdenCompraSiRecepcionCompleta(ordenId);
        return res.status(200).json({ msg: 'Exito' });
    }catch(err){
        console.log(err);
        res.status(500).json({msg: 'Ha ocurrido un error en la principal'})
    }
}

// Cambiamos la fecha de llega del proyecto y la fecha de entrega
const changeTime = async (req, res) => {
    try{
        // Recibimos datos por body
        const { requisicionId, fecha, necesaria } = req.body;
        // Validamos datos
        if(!requisicionId || !fecha || !necesaria) return res.status(500).json({msg: 'Parámetros no son validos.'});
        // Caso contrario, avanzamos

        if (!Number.isInteger(necesaria)) {
            return res.status(400).json({ msg: 'El valor "necesaria" debe ser un número entero.' });
        }

        const fechaBase = dayjs(fecha).toDate();

        const fechaEntrega = dayjs(fechaBase)
        .add(necesaria, 'day')
        .toDate(); // o format()

        const updateRequisicion = await requisicion.update({
            fecha: fechaBase,
            fechaNecesaria: fechaEntrega
        }, {
            where: {
                id: requisicionId
            }
        })

        if(!updateRequisicion) return res.status(502).json({msg: 'No hemos logrado actualizar esto'});
        // Caso contrario, avanzamos
        res.status(200).json({msg: 'Actualizado'})

    }catch(err){
        console.log(err);
        res.status(500).json({msg: 'Ha ocurrido un error en la principal.'});
    }
}

// Obtenemos datos de proyecto
const getDataProject = async (req, res) => {
    try{
        // Buscamos por params
        const { projectId } = req.params;
        // Validamos
        if(!projectId) return res.status(400).json({msg: 'Parámetro no es valido'});
        // Caso contrario, avanzamos
        const searchReq = await requisicion.findByPk(projectId, 
            {
                include: [{
                    model: necesidadProyecto,
                    include:[{
                        model: kit,
                        include:[{
                            model: priceKit,
                            where: {
                                state: 'active'
                            }
                        },]
                    }, {
                        model: producto,
                        include:[{
                            model: productPrice,
                            where: {
                                state: 'active'
                            }
                        }]
                    }]
                }, {
                    model: cotizacion,
                    include:[{
                        model: areaCotizacion,
                        include:[
                            // 1. Mantenemos la relación belongsToMany para 'kit' como la tenías
                            { 
                                model: kit, // 1. Incluimos el modelo que tiene el precio y los datos de la cotización.
                                attributes: ['id', 'name', 'description', 'state'], // Trae solo los campos que necesites del kit
                                include:[{
                                    model: extension
                                }]
                            },  
                            {
                                model: serviceCotizacion,
                                as: 'serviciosCotizados',
                                include:[{
                                    model: service
                                }]
                            },
                            // 3. Usamos la NUEVA relación hasMany para 'productoCotizacion'
                            {
                                model: productoCotizacion, // Incluimos el modelo de la LÍNEA de ítem
                                include: [ producto ]      // Y DENTRO de la línea, incluimos la información del producto
                            }
                        ]
                    }, {model: client}]
                },
                {
                    model: comprasCotizacion,
                    as: 'compras',
                    include: [{
                        model: comprasCotizacionItem,
                        where: {
                            estado: 'aprobado'
                        },
                        include:[{
                            model: itemToProject,
                            where: {
                                requisicionId: projectId
                            },
                            required: false // por si alguna línea no tiene itemToProjects
                        }],
                        required: false
                    }],
                    required: false
                },
                {
                    model: comprasCotizacionItem,
                    include: [{model: materia}, {model: producto},{
                        model: comprasCotizacion,
                        include:[{
                            model: proveedor
                        }]
                    }],
                    required: false
                } ]
            }
        )

        if(!searchReq) return res.status(404).json({msg: 'no hemos encontrado esto'});

        // --- ADAPTACIÓN: convertir a objeto plano para poder añadir campos sin mutar instancias Sequelize ---
        const plain = (typeof searchReq.toJSON === 'function') ? searchReq.toJSON() : searchReq;

        // Recorremos compras -> comprasCotizacionItems -> itemToProject y prorrateamos
        if (Array.isArray(plain.compras)) {
            plain.compras.forEach(compra => {
                // cada compra tiene comprasCotizacionItems (ya filtradas por estado: aprobado)
                const itemsLinea = compra.comprasCotizacionItems || [];
                itemsLinea.forEach(linea => {
                    // monto disponible en esta línea (puede venir en 'precioTotal' o 'precio')
                    const montoLinea = Number(linea.precioTotal ?? linea.precio ?? 0);

                    // itemToProjects vinculados a esta línea (según include)
                    const usos = Array.isArray(linea.itemToProjects) ? linea.itemToProjects : [];

                    // sumar total consumo (cantidad) - preferimos campo 'cantidad' o 'necesidad'
                    const totalConsumo = usos.reduce((s, it) => {
                        const c = Number(it.cantidad ?? it.necesidad ?? 0);
                        return s + (isNaN(c) ? 0 : c);
                    }, 0);

                    // Añadir resumen opcional a la línea (inofensivo)
                    linea._prorrateoResumen = {
                        montoLinea,
                        totalConsumo
                    };

                    // Calcular y agregar valorAsignado a cada itemToProject
                    linea.itemToProjects = usos.map(it => {
                        const cantidad = Number(it.cantidad ?? it.necesidad ?? 0);
                        const cantidadSafe = isNaN(cantidad) ? 0 : cantidad;

                        const valorAsignado = totalConsumo > 0
                            ? (cantidadSafe / totalConsumo) * montoLinea
                            : 0;

                        // devolvemos el objeto con el nuevo campo (redondeado a 0 decimales)
                        return {
                            ...it,
                            valorAsignado: Math.round(Number(valorAsignado || 0))
                        };
                    });
                });
            });
        }

        // Caso contrario, avanzamos
        res.status(200).json(plain)
    }catch(err){
        console.log(err);
        res.status(500).json({msg: 'Ha ocurrido un error en la principal'});
    }
}




const resolveComprasCotizacionItemPk = async ({ comprasCotizacionItemId, id, itemId, tipo, comprasId }) => {
    const directPk = comprasCotizacionItemId ?? id;
    if (directPk) return Number(directPk);

    // Compatibilidad con clientes legacy (envían materiaId/productoId como itemId)
    if (!itemId || !comprasId || !tipo) return null;

    const where = {
        comprasCotizacionId: comprasId,
        [Op.or]: [
            { tipo: { [Op.ne]: 'servicio_libre' } },
            { tipo: null },
        ],
    };

    if (tipo === 'producto') {
        where.productoId = itemId;
    } else {
        where[Op.and] = [
            {
                [Op.or]: [
                    { materiumId: itemId },
                    { materiaId: itemId },
                ],
            },
        ];
    }

    const found = await comprasCotizacionItem.findOne({ where });
    return found ? found.id : null;
};

// modificar orden de compra items
const removeItemComprasCotizacion = async(req, res) => {
    try{
        const { comprasCotizacionItemId, id, itemId, tipo, comprasId } = req.body;

        const pk = await resolveComprasCotizacionItemPk({
            comprasCotizacionItemId,
            id,
            itemId,
            tipo,
            comprasId,
        });

        if (!pk) {
            return res.status(400).json({ msg: 'Parámetros no son validos. Se requiere comprasCotizacionItemId (PK).' });
        }

        const existing = await comprasCotizacionItem.findByPk(pk);
        if (!existing) {
            return res.status(404).json({ msg: 'Item no encontrado.' });
        }

        await itemToProject.destroy({
            where: { comprasCotizacionItemId: pk },
        });

        const removed = await comprasCotizacionItem.destroy({
            where: { id: pk },
        });

        if (!removed) {
            return res.status(400).json({ msg: 'No hemos logrado eliminar esto' });
        }

        return res.status(200).json({ msg: 'Eliminado con exito', comprasCotizacionItemId: pk });
    }catch(err){
        console.log(err);
        res.status(500).json({msg: 'Ha ocurrido un error en la principal'});
    }
}

// Cambiar precio de un item compras Cotizacion
const changePriceToItemComprasCotizacion = async(req, res) => {
    try{
        // Recibimos los datos por body
        const { itemId, price, desc } = req.body;
        // Validamos la entrada de los parámetros.
        if(!itemId || !price ) return res.status(400).json({msg: 'Los parámetros no son validos'});

        const searchItem = await comprasCotizacionItem.findByPk(itemId);
        if(!searchItem) return res.status(404).json({msg: 'No hemos encontrado esto'});
        // Caso contrario avanzamos
        let descuento = desc;
        let precio = price;
        let precioUnidad = Number(precio) / Number(searchItem.cantidad);
        let precioFinal = Number(precio) - Number(descuento);
        const updatePrice = await comprasCotizacionItem.update({
            precioUnidad,
            precioTotal: precioFinal,
            precio,
            descuento,
        }, {
            where: {
                id: itemId
            }
        })

        if(!updatePrice) return res.status(502).json({msg: 'No hemos logrado actualizar esto'});
        // Caso contrario, avanzamos
        res.status(200).json({msg: 'Actualizado'});

    }catch(err){
        console.log(err);
        res.status(500).json({msg: 'Ha ocurrido un error en la principal'});
    }
}

// Eliminar una orden de compra
const removeOrdenDeCompra = async (req, res) => {
    try{
        // Recibimos datos por query
        const { ordenId } = req.query;
        // Validamos entrada del query
        if(!ordenId) return res.status(400).json({msg: 'Query no valido.'});
        // Caso contrario, avanzamos
        const updateProcess = await comprasCotizacion.update({
            estadoPago: 'remove'
        }, {
            where: {
                id: ordenId
            }
        });

        if(!updateProcess) return res.status(502).json({msg: 'No ha sido posible'});
        // Caso contrario
        res.status(200).json({msg: 'Eliminado con exito.'});
    }catch(err){
        console.log(err);
        res.status(500).json({msg: 'Ha ocurrido un error en la principal.'});
    }
}

module.exports = { 
    getAllRequisiciones, // Obtener todas las requsiciones
    getRequisicion, // Obtener una requisición 
    getMultipleReq, // Multiples requisiciones
    changeStateOfReq, // Cambiar de estado la requisicións
    addProductToReq, // Agregar item a la requisición
    addMateriaReq, // Agregar materia prima a la requisición
    addAllItems, // Anexar todo
    realRequisicion, // Obtenemos la verdadera requisición
    getRealProyectosRequisicion, // Obtenemos multiples requisiciones
    getMateriaByComprar, // Obtenemos materia prima en requisición
    getProductosByComprar, // Obtenemos productos de esa requisición
    getProveedoresComunes, // Obtener proveedores comunes
    getProveedoresComunesPT, // Obtener proveedores comunes

    // COMPRAS
    newCotizacionProvider, // Nueva contización a un proveedor
    giveNoteToOrden, // Dar nota o descripción a una orden de compra
    addItemToCotizacionProvider, // añadir item a una cotización
    addItemToCotizacionController, // Añadir item a una cotización especifica desde afuera.
    addSomeMuchCotizacionsProvider, // Crear cotizaciones necesarias con sus itemComprasCotizaciones
    getAllCotizacionsCompras, // Obtenemos cotizaciones por proyectos
    getAllOrdenesComprasFiltro, // Para filtrar
    getCotizacionCompras, // Obtenemos cotizacion puntual
    changeToCompras, // Cambiamos de estado la cotización
    changeToComprasToComprado, // Actualizar a comprado
    getAllOrdenesCompras, // Obtenemos todas las ordenes de compra.
    getOrdenDeCompra, // Obtenemos orden de compra por params ID
    getOrdenDeCompraAlmacen, // Obtenemos orden de compra en almacen
    getAllCotizacionsComprasAlmacen, // Obtenemos ordenes de compra almacén
    changeItemCotizacionCompras, // Actualizar item u orden de compra

    getProveedoresStats, // Ver proveedores by Materia prima Data
    getProveedoresStatsProductos, // Ver proveedores By Productos Data
    addItemsToCotizacion, // Anexar item to cotización lado...
    deleteItemOnCotizacion, // Eliminar comprasItemCotizacion
    getDataProject, // Obtenemos detalles del projecto

    updateItemCompra, // Actualizamos un item cotizaicon Compras directamente

    // Anexar item 
    addItemToOrdenDeCompraProvider, // Agregar item y repartición a orden de compra.
    addServicioLibreToOrdenDeCompraProvider, // Agregar servicio libre a orden de compra.

    // FILTRO
    buscarPorQueryMateria, // Buscamos materia prima por query
    buscarPorQueryRequisicion, // Buscamos requisicion por query
    buscarPorQueryProveedor, // Buscamos proveedor por query
    buscarPorQueryOrden, // Buscamos orden por query
    buscarPorQueryRequisicionComplete, // Buscar por cliente, nombre, id y cotizacionID
    // Obtener productos y kits para compromisos need Project
    getNecesidadProject,
    getProjectByProduccion, // Obtenemos requisicion para producción
    getKitOProductFromProduction, // Obtenemos kit o producto necesitado en producción por requisición

    removeOrdenDeCompra, // Remover cotización
    changePriceToItemComprasCotizacion, // Cambiar el precio de la orden de compra    
    removeItemComprasCotizacion, // Quitar un item de la orden de compras
    changeTime, // Actualizar fechas de la requisición


    // REESTRUCTURA
    newFunctionToAvanceCotizacion, // Nueva función para avance de cotización
    changeItemOnRequisicionAndNecesidad, // Cambiar item de requisición y necesidad
}