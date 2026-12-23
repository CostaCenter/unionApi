const express = require('express');
const { materia, producto, user, proveedor, extension, 
    price, kit, requiredKit, adjuntRequired, adjunt, areaKit, itemKit, priceKit, linea, 
    categoria, percentage, Op, db, literal } = require('../db/db');
const { searchPrice, addPriceMt, updatePriceState,  } = require('./services/priceServices');
const { searchKit, createKitServices, addItemToKit, deleteDeleteItemOnKit, changeState, givePercentage, getPromedio, givePriceToKitServices, createKitServicesFromCotizacion } = require('./services/kitServices');
const { addLog } = require('./services/logServices');
const dayjs = require('dayjs');
const sequelize = kit.sequelize; // <-- Aquí obtienes la instancia
const multer = require('multer');
const { sendNotification, sendNotificationFromController } = require('./services/notificationServices');

// Destinatarios de nuevas solicitudes pendientes (provisional)
const NOTIFY_USER_PRODUCTO = 2;
const NOTIFY_USER_KIT = 3;

const getSolicitudNotifyUserId = (tipo) => (tipo === 'producto' ? NOTIFY_USER_PRODUCTO : NOTIFY_USER_KIT);


const cloudinary = require('cloudinary').v2;
const storage = multer.memoryStorage();
const upload = multer({ storage: storage });


// Buscamos kits para cotizar por Query
const searchKitsForCoti = async (req, res) => {
    try{
        // Recibo dato por query
        const { query,  cateriumId, lineaId  } = req.query; // Obtiene el parámetro de búsqueda desde la URL

        if (!query) {
            return res.status(400).json({ message: "Debes proporcionar un término de búsqueda." });
        }

                // 1. Empezamos con la condición que siempre se aplica.
        const whereClause = {
            state: {
                [Op.in]: ['completa']
            }
        };

        // 2. Aplicamos la lógica condicional para la búsqueda.
        if (!isNaN(query) && query.trim() !== '') {
            // SI ES UN NÚMERO, busca solo por ID.
            whereClause.id = query;
        } else {
            // SI ES TEXTO, busca solo por nombre.
            whereClause.name = { [Op.iLike]: `%${query}%` };
        }

         // Si llega un 'cateriumId', se añade al filtro
        if (cateriumId) {
            whereClause.categoriumId = cateriumId; // Ajusta este nombre de campo si es necesario
        }

        // Si llega un 'lineaId', se añade al filtro
        if (lineaId) {
            whereClause.lineaId = lineaId;

        }

        const kits = await kit.findAll({
            where: whereClause, 
            include:[
                {
                    model: priceKit,
                    where: {
                        state: 'active'
                    }
                },
                // ▼▼▼ INICIO DEL BLOQUE MODIFICADO ▼▼▼
                // {
                //     model: itemKit, // 1. La asociación ahora pasa por el modelo intermedio
                //     attributes: { 
                //         // Opcional: Excluye datos de la tabla intermedia para una respuesta más limpia
                //         exclude: ['createdAt', 'updatedAt', 'kitId', 'materiaId', 'areaId'] 
                //     },
                //     include: [
                //         {
                //             model: materia, // 2. Incluimos Materia DENTRO de ItemKit
                //             include:[{
                //                 model: price,
                //                 where: {
                //                     state: 'active'
                //                 },
                //                 required: false // Se recomienda para no excluir kits si una materia no tiene precio activo
                //             }]
                //         },
                //         {
                //             model: areaKit // 3. Incluimos también el Área
                //         }
                //     ]
                // },
                {
                model: categoria
            },
            {
                model: linea,
                include:[{
                    model: percentage,
                    where: {
                        state: 'active'
                    },
                    required:false

                }]
            },{
                model: extension
            }],
            attributes: { exclude: ['createdAt', 'updatedAt'] },
            
        }).catch((err => {
            console.log(err);
            return null; 
        }));

        if(!kits) return res.status(404).json({msg: 'No encontrado'})

        res.status(200).json(kits);
    }catch(err){
        console.log(err);
        res.status(500).json({msg: 'Ha ocurrido un error en la principal'});
    }
}

const searchKitsSimulacionForCoti = async (req, res) => {
    try{
        // Recibo dato por query
        const { query,  cateriumId, lineaId  } = req.query; // Obtiene el parámetro de búsqueda desde la URL

        if (!query) {
            return res.status(400).json({ message: "Debes proporcionar un término de búsqueda." });
        }

                // 1. Empezamos con la condición que siempre se aplica.
        const whereClause = {
            state: {
                [Op.in]: ['simulacion']
            }
        };

        // 2. Aplicamos la lógica condicional para la búsqueda.
        if (!isNaN(query) && query.trim() !== '') {
            // SI ES UN NÚMERO, busca solo por ID.
            whereClause.id = query;
        } else {
            // SI ES TEXTO, busca solo por nombre.
            whereClause.name = { [Op.iLike]: `%${query}%` };
        }

         // Si llega un 'cateriumId', se añade al filtro
        if (cateriumId) {
            whereClause.categoriumId = cateriumId; // Ajusta este nombre de campo si es necesario
        }

        // Si llega un 'lineaId', se añade al filtro
        if (lineaId) {
            whereClause.lineaId = lineaId;

        }

        const kits = await kit.findAll({
            where: whereClause, 
            include:[
                {
                    model: priceKit,
                    where: {
                        state: 'active'
                    }
                },
                // ▼▼▼ INICIO DEL BLOQUE MODIFICADO ▼▼▼
                // {
                //     model: itemKit, // 1. La asociación ahora pasa por el modelo intermedio
                //     attributes: { 
                //         // Opcional: Excluye datos de la tabla intermedia para una respuesta más limpia
                //         exclude: ['createdAt', 'updatedAt', 'kitId', 'materiaId', 'areaId'] 
                //     },
                //     include: [
                //         {
                //             model: materia, // 2. Incluimos Materia DENTRO de ItemKit
                //             include:[{
                //                 model: price,
                //                 where: {
                //                     state: 'active'
                //                 },
                //                 required: false // Se recomienda para no excluir kits si una materia no tiene precio activo
                //             }]
                //         },
                //         {
                //             model: areaKit // 3. Incluimos también el Área
                //         }
                //     ]
                // },
                {
                model: categoria
            },
            {
                model: linea,
                include:[{
                    model: percentage,
                    where: {
                        state: 'active'
                    },
                    required:false

                }]
            },{
                model: extension
            }],
            attributes: { exclude: ['createdAt', 'updatedAt'] },
            
        }).catch((err => {
            console.log(err);
            return null; 
        }));

        if(!kits) return res.status(404).json({msg: 'No encontrado'})

        res.status(200).json(kits);
    }catch(err){
        console.log(err);
        res.status(500).json({msg: 'Ha ocurrido un error en la principal'});
    }
}
// Buscamos kits por Query
const searchKitsQuery = async(req, res) => {
    try {
        const { query } = req.query; // Obtiene el parámetro de búsqueda desde la URL

        if (!query) {
            return res.status(400).json({ message: "Debes proporcionar un término de búsqueda." });
        }

        const kits = await kit.findAll({
            where: {
                [Op.or]: [
                    { name: { [Op.iLike]: `%${query}%` } }, // Búsqueda flexible (ignora mayúsculas/minúsculas)
                ],
                state: 'completa'
            },
            attributes: { exclude: ['createdAt', 'updatedAt'] },
            limit: 10, // Máximo 10 resultados para eficiencia
        }).catch((err => {
            console.log(err);
            return null;
        }));
 
        if(!kits) return res.status(404).json({msg: 'No encontrado'})

        res.status(200).json(kits);
    } catch (error) {
        console.error("Error al buscar productos:", error);
        res.status(500).json({ message: "Error interno del servidor" });
    }
}

// Interpreta búsqueda por ID (#3722, id 3722, 3722) o por texto
const parseCopyRecipeSearchInput = (input) => {
    const rawQuery = String(input).trim().replace(/\s+/g, ' ');

    const hashId = rawQuery.match(/^#\s*(\d+)$/);
    if (hashId) {
        return { mode: 'id', kitId: Number(hashId[1]), text: rawQuery };
    }

    const labeledId = rawQuery.match(/^(?:id|kit)\s*[#:]?\s*(\d+)$/i);
    if (labeledId) {
        return { mode: 'id', kitId: Number(labeledId[1]), text: rawQuery };
    }

    if (/^\d+$/.test(rawQuery)) {
        return { mode: 'id', kitId: Number(rawQuery), text: rawQuery };
    }

    return { mode: 'text', text: rawQuery };
};

const escapeIlikeToken = (value) =>
    String(value).replace(/[%_\\]/g, '\\$&');

/** Cada palabra debe aparecer en name o description (tolera espacios/formato distinto en BD). */
const buildCopyRecipeTextConditions = (text) => {
    const tokens = text.trim().replace(/\s+/g, ' ').split(' ').filter(Boolean);
    if (!tokens.length) return null;

    return tokens.map((token) => ({
        [Op.or]: [
            { name: { [Op.iLike]: `%${escapeIlikeToken(token)}%` } },
            { description: { [Op.iLike]: `%${escapeIlikeToken(token)}%` } },
        ],
    }));
};

// Búsqueda de kits para copiar receta (centro de kit / producción)
const searchKitsForCopyRecipe = async (req, res) => {
    try {
        const { query, excludeKitId } = req.query;

        if (!query || !String(query).trim()) {
            return res.status(400).json({ message: 'Debes proporcionar un término de búsqueda.' });
        }

        const parsed = parseCopyRecipeSearchInput(query);
        const excludeId = excludeKitId != null && excludeKitId !== ''
            ? Number(excludeKitId)
            : null;

        const referenceStates = {
            [Op.in]: ['completa', 'desarrollo'],
        };

        const isIdSearch = parsed.mode === 'id';

        if (isIdSearch && excludeId && parsed.kitId === excludeId) {
            return res.status(200).json([]);
        }

        const whereConditions = { state: referenceStates };

        if (isIdSearch) {
            whereConditions.id = parsed.kitId;
        } else {
            const tokenConditions = buildCopyRecipeTextConditions(parsed.text);
            if (!tokenConditions) {
                return res.status(400).json({ message: 'Debes proporcionar un término de búsqueda.' });
            }
            whereConditions[Op.and] = tokenConditions;
        }

        if (excludeId && !Number.isNaN(excludeId) && !isIdSearch) {
            whereConditions.id = { [Op.ne]: excludeId };
        }

        const kits = await kit.findAll({
            where: whereConditions,
            attributes: { exclude: ['createdAt', 'updatedAt'] },
            include: [
                {
                    model: extension,
                    attributes: ['id', 'name'],
                    required: false,
                },
                {
                    model: linea,
                    attributes: ['id', 'name'],
                    required: false,
                },
                {
                    model: itemKit,
                    attributes: [],
                    required: true,
                },
            ],
            distinct: true,
            subQuery: false,
            limit: 50,
            order: [['id', 'DESC']],
        });

        res.status(200).json(kits);
    } catch (error) {
        console.error('Error al buscar kits para copiar receta:', error);
        res.status(500).json({ message: 'Error interno del servidor' });
    }
};

// Obtener todos los kikts Terminados
// Asegúrate de importar todos los modelos necesarios al inicio del archivo

// Obtenemos producción
const getProduccion = async (req, res) => {
    try{
        // Recibimos datos

        const searchAll = await kit.count({where: { state: 'desarrollo' } });
        const searchCompletos = await kit.count({where: { state: 'completa' } });

        const searchProductos = await producto.count();
        const searchLineas = await linea.count({where: {type: 'comercial'}})
        const searchUsers = await user.count({where: {area: 'produccion'}})

        const produccion = {
            desarrollo: searchAll ? searchAll : 0,
            completos: searchCompletos ? searchCompletos : 0,
            productos: searchProductos ? searchProductos : 0,
            lineas: searchLineas ? searchLineas : 0,
            usuarios: searchUsers ? searchUsers : 0
        }

        res.status(200).json(produccion)
    }catch(err){
        console.log(err);
        res.status(500).json({msg: 'Ha ocurrido un error en la principal.'});
    }
}


// Filtrar y agrupar
const getKitPorFecha = async (req, res) => {
    try {
        const { inicio, fin} = req.params;
        // Define el rango de fechas (por defecto, los últimos 6 meses)
        const fechaFin = fin ? dayjs(fin).endOf('day') : dayjs().endOf('day');
        const fechaInicio = inicio ?  dayjs(inicio).startOf('day')  : dayjs(fin).subtract(6, 'month').startOf('day');

        const { categoriaId, lineaId, extensionId } = req.query;

        // <-- CAMBIO: Se crea un objeto 'where' dinámico
        const whereConditions = {
            createdAt: {
                [Op.between]: [fechaInicio.toDate(), fechaFin.toDate()]
            }
        };
        // Si se proporciona un categoriaId, se añade al filtro
        if (categoriaId) {
            whereConditions.categoriumId = categoriaId;
        }

        if (extensionId) {
            whereConditions.extensionId = extensionId;
        }

        // Si se proporciona un lineaId, se añade al filtro
        if (lineaId) {
            whereConditions.lineaId = lineaId;
        }
        const resultados = await kit.findAll({
            // 1. Selecciona y formatea los campos que necesitas
            attributes: [
                // Extrae solo la fecha (YYYY-MM-DD) de la columna 'createdAt'
                [sequelize.fn('DATE', sequelize.col('createdAt')), 'fecha'],
                // Cuenta cuántos productos hay por cada fecha y lo nombra 'cantidad'
                [sequelize.fn('COUNT', sequelize.col('id')), 'cantidad']
            ],
            // 2. Filtra por el rango de fechas
            where: whereConditions,
            // 3. Agrupa los resultados por la fecha extraída
            group: [sequelize.fn('DATE', sequelize.col('createdAt'))],
            // 4. Ordena los resultados cronológicamente
            order: [[sequelize.fn('DATE', sequelize.col('createdAt')), 'ASC']],
            // Opcional: raw:true devuelve objetos JSON planos, ideal para agregaciones
            raw: true
        });

        
        // 5. Convierte las fechas a objetos Date para MUI X Charts
        const datosParaGrafica = resultados

        res.status(200).json(datosParaGrafica);

    } catch (err) {
        console.error("Error al obtener datos de producción:", err);
        res.status(500).json({ msg: 'Error en el servidor.' });
    }
};


// Filtrar 
const getKitsFiltrados = async (req, res) => {
    try {
        // 1. Obtenemos los filtros desde req.query (o req.body si lo prefieres)
        const { fechaInicio, fechaFin, categoriaId, extensionId, lineaId } = req.query;

        // 2. Construimos el objeto de condiciones 'where' dinámicamente
        const whereConditions = {};

        // --- Filtro por Rango de Fechas ---
        if (fechaInicio && fechaFin) {
            whereConditions.createdAt = {
                [Op.between]: [
                    dayjs(fechaInicio).startOf('day').toDate(),
                    dayjs(fechaFin).endOf('day').toDate()
                ]
            };
        }

        // --- Filtro por Categoría ---
        if (categoriaId) {
            whereConditions.categoriumId = categoriaId;
        }

        if (extensionId) {
            whereConditions.extensionId = extensionId;
        }

        // --- Filtro por Línea ---
        if (lineaId) {
            whereConditions.lineaId = lineaId;
        }
         
        // 3. Hacemos la consulta a la base de datos
        const kitsResults = await kit.findAll({
            where: whereConditions,
            // Incluimos los modelos relacionados para tener la información completa
            include: [
                { model: categoria }, // Asume que tienes un alias 'categoria'
                { model: linea },       // Asume que tienes un alias 'linea'
                { model: extension }
            ],
            order: [['createdAt', 'DESC']] // Ordena los más recientes primero
        });

        if (!kitsResults || kitsResults.length === 0) {
            return res.status(404).json({ msg: 'No se encontraron productos con los filtros aplicados.' });
        }

        res.status(200).json(kitsResults);

    } catch (err) {
        console.error("Error al filtrar productos:", err);
        res.status(500).json({ msg: 'Error en el servidor.' });
    }
};

// Filtrar kits (sin fecha, con id, nombre y estado)
const getKitsFiltradosProduccion = async (req, res) => {
    try {
        const {
            name,
            categoriaId,
            extensionId,
            lineaId,
            asesor,
            state,
            page = 1,
            limit = 50
        } = req.query;

        const whereConditions = {};

        // ------------------------
        // 🔎 Filtro por NAME o ID
        // ------------------------
        if (name) {
            const isNumber = !isNaN(Number(name));

            if (isNumber) {
                // Buscar por ID
                whereConditions.id = Number(name);
            } else {
                // Buscar por nombre (LIKE)
                whereConditions.name = {
                    [Op.iLike]: `%${name}%`
                };
            }
        }

        // ------------------------
        // 📦 Filtros adicionales
        // ------------------------
        if (categoriaId) {
            whereConditions.categoriumId = categoriaId;
        }

        if (extensionId) {
            whereConditions.extensionId = extensionId;
        }

        if (lineaId) {
            whereConditions.lineaId = lineaId;
        }
        if(asesor) {
            whereConditions.userId = asesor;
        }
        if (state) {
            whereConditions.state = state;
        }

        // ------------------------
        // 📡 Paginación
        // ------------------------
        const pageNumber = parseInt(page) || 1;
        const limitNumber = parseInt(limit) || 50;
        const offset = (pageNumber - 1) * limitNumber;

        // ------------------------
        // 📡 Consulta con paginación
        // ------------------------
        const { count, rows: kitsResults } = await kit.findAndCountAll({
            where: whereConditions,
            include: [
                { model: categoria },
                { model: linea },
                { model: extension }
            ],
            order: [['createdAt', 'DESC']],
            limit: limitNumber,
            offset: offset,
        });

        return res.status(200).json({
            kits: kitsResults,
            pagination: {
                total: count,
                page: pageNumber,
                limit: limitNumber,
                totalPages: Math.ceil(count / limitNumber),
                hasMore: pageNumber < Math.ceil(count / limitNumber)
            }
        });

    } catch (err) {
        console.error('Error al filtrar kits:', err);
        res.status(500).json({ msg: 'Error en el servidor.' });
    }
};


// KABO
const getAllKitCompleted = async(req, res) => {
    try{
        // La búsqueda principal no cambia
        const searchAll = await kit.findAll({
            where: {
                state: 'completa'
            },
            include:[
                // =============================================================
                // ▼▼▼ ESTE ES EL BLOQUE MODIFICADO ▼▼▼
                // =============================================================
                {
                    model: itemKit, // 1. Ahora incluimos el modelo intermedio ItemKit
                    attributes: { 
                        // Excluimos los IDs de la tabla intermedia para una respuesta más limpia
                        exclude: ['createdAt', 'updatedAt', 'kitId', 'materiaId', 'areaId'] 
                    },
                    include: [
                        {
                            model: materia, // 2. Anidamos Materia DENTRO de ItemKit
                            attributes: { exclude: ['createdAt', 'updatedAt'] },
                            include: [{
                                model: price,
                                where: { state: 'active' }, 
                                attributes: { exclude: ['createdAt', 'updatedAt'] },
                                required: false // Usar false o left join para no excluir kits si una materia no tiene precio activo
                            }]
                        },
                        {
                            model: Area // 3. También anidamos Area DENTRO de ItemKit
                        }
                    ]
                },
                // =============================================================
                // ▲▲▲ FIN DEL BLOQUE MODIFICADO ▲▲▲
                // =============================================================
                {
                    model: categoria
                },
                {
                    model: linea,
                    include:[{
                        model: percentage,
                        where: {
                            state: 'active'
                        },
                        required:false
                    }]
                },{
                    model: extension
                }
            ] 
        });

        if(!searchAll || searchAll.length === 0) return res.status(404).json({msg: 'No se encontraron kits completados'});

        // Enviamos resultados
        res.status(200).json(searchAll);
    }catch(err){
        console.log(err);
        res.status(500).json({msg: 'Ha ocurrido un error en el servidor'});
    }
}

// Obtener kits sin precio
const getKits = async(req, res) => {
    try{
        // Buscamos todos los elementos dentro de la base de datos
        const searchAll = await kit.findAll({
            include:[{  
                model: categoria,
                attributes: { exclude: ['createdAt', 'updatedAt', 'description', 'type', 'code'] }
            },
            {
                model: linea,
                attributes: { exclude: ['createdAt', 'updatedAt', 'description', 'type', 'code'] }
            },{
                model: extension,
                attributes: { exclude: ['createdAt', 'updatedAt', 'description', 'type'] }
            }], 
            order:[['createdAt', 'DESC']],
        }).catch(err => {
            console.log(err)
            return null
        });

        if(!searchAll) return res.status(404).json({msg: 'No hemos encontrado esto'});

        // caso contrario, enviamos resultados
        res.status(200).json(searchAll)
    }catch(err){
        console.log(err);
        res.status(500).json({msg: 'Ha ocurrido un error en la principal'})
    }
}
// Obtener todos los kikts
const getAllKit = async(req, res) => {
    try{
        const searchAll = await kit.findAll({
            include:[
                // ▼▼▼ INICIO DEL BLOQUE MODIFICADO ▼▼▼
                {
                    model: itemKit, // 1. La asociación ahora pasa por el modelo intermedio
                    attributes: { 
                        // Opcional: Excluye datos de la tabla intermedia para una respuesta más limpia
                        exclude: ['createdAt', 'updatedAt', 'kitId', 'materiaId', 'areaId'] 
                    },
                    include: [
                        {
                            model: materia, // 2. Incluimos Materia DENTRO de ItemKit
                            include:[{
                                model: price,
                                where: {
                                    state: 'active'
                                },
                                required: false // Se recomienda para no excluir kits si una materia no tiene precio activo
                            }]
                        },
                        {
                            model: areaKit // 3. Incluimos también el Área
                        }
                    ]
                },
                // ▲▲▲ FIN DEL BLOQUE MODIFICADO ▲▲▲
                { 
                    model: categoria,
                    attributes: { exclude: ['createdAt', 'updatedAt', 'description', 'type', 'code', 'state'] }
                },{
                    model: linea,
                    include:[{
                        model: percentage,
                        where: {
                            state: 'active'
                        },
                        required:false
                    }],
                    attributes: { exclude: ['createdAt', 'updatedAt', 'description', 'type', 'code', 'state'] }
                },{ 
                    model: extension,
                    attributes: { exclude: ['createdAt', 'updatedAt', 'description', 'type', 'state'] }
                }
            ] ,
            order:[['name', 'ASC']],
        });

        if(!searchAll || searchAll.length === 0) return res.status(404).json({msg: 'No se encontraron kits'});

        res.status(200).json(searchAll);
    }catch(err){
        console.log(err);
        res.status(500).json({msg: 'Ha ocurrido un error en el servidor'})
    }
}


// Obtener todos los kits Versión 2
const getAllKitV2 = async(req, res) => {
    try{
        const { estado = 'completa' } = req.query;
        const searchAll = await kit.findAll({
            where: {
                state: estado || 'completa'  // Completa, simulacion, y desarrollo
            },
            include:[
                // ▼▼▼ INICIO DEL BLOQUE MODIFICADO ▼▼▼
                {
                    model: itemKit, // 1. La asociación ahora pasa por el modelo intermedio
                    attributes: { 
                        // Opcional: Excluye datos de la tabla intermedia para una respuesta más limpia
                        exclude: ['createdAt', 'updatedAt', 'kitId', 'materiaId', 'areaId'] 
                    },
                    include: [
                        {
                            model: materia, // 2. Incluimos Materia DENTRO de ItemKit
                            include:[{
                                model: price,
                                where: {
                                    state: 'active'
                                },
                                required: false // Se recomienda para no excluir kits si una materia no tiene precio activo
                            }]
                        },
                        {
                            model: areaKit // 3. Incluimos también el Área
                        }
                    ]
                },
                // ▲▲▲ FIN DEL BLOQUE MODIFICADO ▲▲▲
                { 
                    model: categoria,
                    attributes: { exclude: ['createdAt', 'updatedAt', 'description', 'type', 'code', 'state'] }
                },{
                    model: linea,
                    include:[{
                        model: percentage,
                        where: {
                            state: 'active'
                        },
                        required:false
                    }],
                    attributes: { exclude: ['createdAt', 'updatedAt', 'description', 'type', 'code', 'state'] }
                },{ 
                    model: extension,
                    attributes: { exclude: ['createdAt', 'updatedAt', 'description', 'type', 'state'] }
                }
            ] ,
            order:[['name', 'ASC']],
            limit: 50,
        });

        if(!searchAll || searchAll.length === 0) return res.status(404).json({msg: 'No se encontraron kits'});

        res.status(200).json(searchAll);
    }catch(err){
        console.log(err);
        res.status(500).json({msg: 'Ha ocurrido un error en el servidor'})
    }
}
// Obtenemos un Kit con precios
const getKit = async (req, res) => {
    try {
        const { kitId } = req.params;
        if (!kitId) return res.status(404).json({ msg: 'Parámetro no es valido.' });

        const searchKit = await kit.findOne({
            where: {
                id: kitId
            },
            include: [
                {
                    model: priceKit,
                    where: {
                        state: 'active'
                    },
                    required: false
                },  
                // ▼▼▼ INICIO DEL BLOQUE CORREGIDO ▼▼▼
                {
                    model: itemKit, // 1. La asociación ahora pasa por aquí
                    attributes: ['id', 'cantidad', 'medida', 'calibre', 'areaId', 'materiaId'], // Atributos de la tabla intermedia que quieres ver
                    include: [
                        {
                            model: materia, // 2. Incluimos materium DENTRO de itemKit
                            attributes: ['id', 'item', 'description', 'medida', 'unidad'], // Tus atributos originales
                            include: [{
                                model: price,
                                where: { state: 'active' },
                                required: false, // Usar false es una buena práctica (LEFT JOIN)
                                attributes: ['id', 'valor', 'iva', 'descuentos', 'state'] // Tus atributos originales
                            }]
                        },
                        {
                            model: areaKit, // 3. También incluimos el área,
                        } 
                    ]
                },
                {
                    model: areaKit,
                    where: {
                        state: true
                    },
                    required:false
                },
                // ▲▲▲ FIN DEL BLOQUE CORREGIDO ▲▲▲
                {
                    model: categoria,
                    attributes: { exclude: ['createdAt', 'updatedAt', 'description', 'type', 'code', 'state'] }
                },
                {
                    model: linea,
                    include: [{
                        model: percentage,
                        where: { state: 'active' },
                        required: false
                    }],
                    attributes: { exclude: ['createdAt', 'updatedAt', 'description', 'type', 'code', 'state'] }
                },
                {
                    model: extension,
                    attributes: { exclude: ['createdAt', 'updatedAt', 'description', 'type', 'state'] }
                }
            ]
        }).catch(err => {
            console.log(err);
            return null;
        });

        if (!searchKit) return res.status(404).json({ msg: 'No hemos encontrado esto.' });
        
        res.status(200).json(searchKit); // Se suele usar 200 para GET exitosos

    } catch (err) {
        console.log(err);
        res.status(500).json({ msg: 'Ha ocurrido un error en la principal.' });
    }
}

// Creamos un kit

const addKit = async (req, res) => {
    try{
        // Recibimos datos por body
        const { code, nombre, description, extension, linea, categoria, userId } = req.body;
        // Validamos que los datos entren correctamente
        if(!nombre || !extension) return res.status(501).json({msg: 'Los parámetros no son validos.'});
        // Caso contrario, avanzamos...
 
        // Validamos que no exista un kit con todos las condiciones
        const searchK = await searchKit(nombre, extension).catch(err => null);

        if(searchK == 404){
            const addKit = await createKitServices(code, nombre, description, extension, linea, categoria)
            .catch(err => {
                console.log(err);
                return null;
            })
            if(addKit == 502) return res.status(500).json({msg: 'No hemos logrado crear este kit'})
            // Entidad, entidadId, accion, detalle, fecha, userId
            const a = await addLog('kits', addKit.id, 'create', 'Creo nuevo kit', userId)
            return res.status(201).json(addKit); 


        }else if(searchK == 200){
            return res.status(200).json({msg: 'Ya existe este kit.'});
        }else{
            return res.status(502).json({msg: 'No hemos logrado crear esto.'});
        }
    }catch(err){
        console.log(err);
        return res.status(500).json({msg: 'Ha ocurrido un error en la principal.'});
    }
}
// Update Basic information about Kit
const updateKitt = async (req, res) => {
    try{
        // Recibimos datos por body
        const { kitId, nombre, description, extensionId, lineaId, categoriumId, userId } = req.body;

        // Validamos
        if(!kitId) return res.status(501).json({msg: 'Parametro invalido.'});
        // Caso contrario, avanzamos
        const updateKit = await kit.update({
            name: nombre,
            description,
            extensionId: extensionId,
            lineaId: lineaId,
            categoriumId: categoriumId
        }, {
            where: {
                id: kitId
            }
        })
        .then(async (res) => {
            // Entidad, entidadId, accion, detalle, fecha, userId
            const a = await addLog('kits', kitId, 'update', 'Actualizó datos generales de este kit', userId)
            return res
        })
        .catch(err => {
            console.log(err);
            return 502;
        });
        if(!updateKit) return res.status(502).json({msg: 'No hemos logrado actualizar esto.'});
        // Caso contrario
        res.status(200).json({msg: 'Actualizado con éxito'});
    }catch(err){
        console.log(err);
        res.status(500).json({msg: 'Ha ocurrido un error en la principal.'});
    }
}

// Crear nuevo segmento para un kit
const addSegmento = async(req, res) => {
    try{
        // Recibimos datos por body
        const { name, kitId, userId } = req.body;
        // Validamos la entrada
        if(!name || !kitId || !userId) return res.status(400).json({msg: 'Parámetros no son validos.'});
        // Caso contrario
        const addSeg = await areaKit.create({
            name,
            kitId,
            state: true
        });
        // Validamos
        if(!addSeg) return res.status(502).json({msg: 'No hemos logrado crear este segmento'});
        // Caso contrario, enviamos respuesta.
        res.status(201).json(addSeg);

    }catch(err){
        console.log(err);
        res.status(500).json({msg: 'Ha ocurrido un error en la principal.'});
    }
}

// Eliminar segmento
const deleteSegmento = async (req, res) => {
    try{
        // Recibimos dato por body
        const { segmentoId } = req.params;
        
        // Validamos
        if(!segmentoId ) return res.status(501).json({msg: 'Los parámetros no son validos'});
        // Caso contrario, avanzamos...
        const deleteKits = await itemKit.destroy({
            where: {
                areaId: segmentoId
            }
        })
        const deleteProducto = await itemKit.destroy({
            where: {
                areaId: segmentoId
            }
        })


        // Caso contrario, avanzamos...
        const deletee = await areaKit.destroy({
            where: {
                id: segmentoId
            }
        })
        if(!deletee) return res.status(502).json({msg: 'Ha ocurrido un error '})
        res.status(200).json({msg: 'Eliminado con exito'})
    }catch(err){
        console.log(err);
        res.status(500).json({msg: 'Ha ocurrido un error en la principal.'});
    }
}
// Crear nuevo segmento para un kit
const updateSegmento = async(req, res) => {
    try{
        // Recibimos datos por body
        const { name, areaId } = req.body;
        // Validamos la entrada
        if(!name || !areaId) return res.status(400).json({msg: 'Parámetros no son validos.'});
        // Caso contrario
        const addSeg = await areaKit.update({
            name,
        }, {
            where: {
                id: areaId
            }
        });
        // Validamos
        if(!addSeg) return res.status(502).json({msg: 'No hemos logrado crear este segmento'});
        // Caso contrario, enviamos respuesta.
        res.status(201).json(addSeg);

    }catch(err){
        console.log(err);
        res.status(500).json({msg: 'Ha ocurrido un error en la principal.'});
    }
}

// Agregamos item al Kit
const addItem = async (req, res) => {
    try{
        // Recibimos datos por body
        const { mtId, kitId, areaKitId,  cantidad, medida, calibre, userId} = req.body;

        //Validamos que entren correctamente.
        if(!mtId || !kitId || !cantidad || !medida) return res.status(501).json({msg: 'Los parámetros no son validos.'});
        
        // Caso contrario, avanzamos...

        const addChoosed = await addItemToKit(mtId, kitId, cantidad, medida, calibre, areaKitId)
        .then(async res => {
            const updateKit = await changeState(kitId, 'desarrollo')
            return res 
        })
        .then(async (res ) => {
            const searchReq = await requiredKit.findOne({
                where: {
                    kitId: kitId,
                    state: 'petition'
                }
            });

            if(searchReq){

                const searchRequerimiento = await requiredKit.findByPk(searchReq.id);
                if(!searchReq) return res.status(404).json({msg: 'No hay resultados'});
                const updateReq = await requiredKit.update({
                    state: 'creando'
                }, {
                    where: {
                        id: searchReq.id
                    }
                });

                if (searchRequerimiento.parentRequerimientoId) {
                    await syncParentState(searchRequerimiento.parentRequerimientoId);
                }

                
                try {
                    console.log(`🚀 Intentando enviar notificación de que el requerimiento se ha empezado a construir, para requerimiento  al usuario ${userId}`);
                    
                    const notificationResult = await sendNotificationFromController({
                        userId: searchReq.userId, // Para la prueba te llegará al mismo que lo crea, luego pones el ID del Admin
                        title: "¡Tu requerimiento casi esta listo!",
                        body: `El requerimiento "${searchRequerimiento.nombre}" ahora esta al 70%. ¡Falta poco!.`,
                        category: "Solicitudes de Kits",
                        actionUrl: `/comercial/solicitudes/`, 
                        targetId: searchRequerimiento.id,
                        groupKey: null // <--- Temporalmente null para evitar el error de tipo
                    }, req);
                    
                    console.log(`✅ Resultado de la notificación:`, notificationResult);
                } catch (notificationError) {
                    // Evitamos que un fallo en la notificación tumbe la creación del requerimiento principal
                    console.error("❌ Error disparando la notificación:", notificationError);
                }
        
            }
            return res;
        })
        .then(async (res) => {
            // Entidad, entidadId, accion, detalle, fecha, userId
            const a = await addLog('kits', kitId, 'add', 'Añadió materia prima al kit', userId, mtId)
            return res
        })
        .catch(err => {
            console.log(err); 
            return null
        });
        if(addChoosed == 500) return res.status(500).json({msg: 'Falló la función.'});
        if(addChoosed == 502) return res.status(502).json({msg: 'No hemos logrado crear esto.'});
        if(addChoosed == 404) return res.status(404).json({msg: 'No hemos encontrado esto.'});
        if(addChoosed == 200) return res.status(404).json({msg: 'Este item ya hace parte del kit'});
        
        res.status(201).json(addChoosed)

    }catch(err){
        console.log(err);
        res.status(500).json({msg: 'Ha ocurrido un error en la principal.'});
    }
} 

const updateItemKitCalibre = async (req, res) => {
    try{
        const { itemKitId, calibreId } = req.body;

        // Validamos
        if(!itemKitId || !calibreId) return res.status(400).json({msg: 'No hemos recibido los datos correctamente.'});
        // Caso contrario, avanzamos
        const updateItemKit = itemKit.update({
            calibre: calibreId
        }, {
            where: {
                id: itemKitId,
            }
        });
        if(!updateItemKit) return res.status(502).json({msg: 'No hemos actualizado esto.'});
        // Avanzamos
        res.status(201).json({msg: 'Actualizado con exito'});

    }catch(err){
        console.log(err);
        res.status(500).json({msg: 'Ha ocurrido un error en la principal'});
    }
}

const updateItemOnKit = async (req, res) => {
    try{
        // Recibimos por body
        const { itemKitId, kitId, materiaId, medida, userId } = req.body;
        // Validamos que los datos entren correctamente
        if(!itemKitId || !kitId || !materiaId || !medida) return res.status(400).json({msg: 'No hemos recibido los datos correctamente.'});
        // Caso contrario, avanzamos

        const updateItemKit = itemKit.update({
            medida
        }, {
            where: {
                id: itemKitId,
            }
        }).then(async (res) => {
            // Entidad, entidadId, accion, detalle, fecha, userId
            const a = await addLog('kits', kitId, 'update', 'Modificó cantidades del kit', userId, materiaId)
            return res
        });

        if(!updateItemKit) return res.status(502).json({msg: 'No hemos encontrado esto.'});
        // Avanzamos
        res.status(201).json({msg: 'Actualizado con exito'});
    }catch(err){
        console.log(err);
        res.status(500).json({msg: 'Ha ocurrido un error en la principal'});
    }
}
// Clonar KIT
const clonarKit = async (req, res) => {
    const transaction = await db.transaction();
    try {
        const { kitId, userId } = req.params;
        if (!kitId) return res.status(400).json({ msg: 'Parámetro inválido' });

        // --- 1. CONSULTA INICIAL ---
        // Traemos el kit original con sus áreas y sus items de una sola vez.
        const kitOriginal = await kit.findByPk(kitId, {
            include: [
                { model: itemKit },
                { model: areaKit }
            ],
            transaction
        });

        if (!kitOriginal) {
            await transaction.rollback();
            return res.status(404).json({ msg: 'No hemos encontrado este kit' });
        }

        // --- 2. CREAR EL KIT CLONADO ---
        const nuevoKit = await kit.create({
            name: `${kitOriginal.name} - Copia`,
            description: kitOriginal.description,
            lineaId: kitOriginal.lineaId,
            categoriumId: kitOriginal.categoriumId,
            extensionId: kitOriginal.extensionId,
            state: 'desarrollo'
        }, { transaction });

        // --- 3. CLONAR LAS ÁREAS Y CREAR UN MAPA DE IDs ---
        const areaIdMap = new Map();

        if (kitOriginal.areaKits && kitOriginal.areaKits.length > 0) {
            // Preparamos los datos de las nuevas áreas
            const nuevasAreasData = kitOriginal.areaKits.map(area => ({
                name: area.name,
                kitId: nuevoKit.id, // ¡Asignadas al nuevo kit!
                state: area.state,
            }));

            // Creamos las nuevas áreas en la base de datos
            // `returning: true` es importante para que nos devuelva los objetos creados con sus nuevos IDs
            const nuevasAreasCreadas = await areaKit.bulkCreate(nuevasAreasData, { transaction, returning: true });

            // Creamos un mapa para saber la correspondencia: { 'ID_viejo': ID_nuevo, ... }
            kitOriginal.areaKits.forEach((areaVieja, index) => {
                areaIdMap.set(areaVieja.id, nuevasAreasCreadas[index].id);
            });
        }

        // --- 4. INSERCIÓN Y COMMIT ---
        if (kitOriginal.itemKits && kitOriginal.itemKits.length > 0) {
            const nuevosItems = kitOriginal.itemKits.map(item => (
                
            console.log(item),
                {
                
                cantidad: item.cantidad,
                medida: item.medida,
                calibre: item.calibre,
                materiaId: item.materiaId,
                areaId: item.areaId ? areaIdMap.get(item.areaId) : null,
                kitId: nuevoKit.id
            }));
            await itemKit.bulkCreate(nuevosItems, { transaction });
        }
        
        // Confirmamos que toda la operación en la base de datos fue exitosa
        await transaction.commit();

        // --- 5. PASO FINAL: BUSCAMOS EL KIT COMPLETO PARA LA RESPUESTA ---
        const kitClonadoCompleto = await kit.findByPk(nuevoKit.id, {
            // Incluimos toda la información que el frontend necesita
            include: [
                {
                    model: itemKit,
                    include: [materia] // AHORA SÍ incluimos la materia prima
                },
                {
                    model: areaKit
                }
            ]
        });

        // Enviamos el objeto completo en la respuesta
        return res.status(201).json({ 
            msg: 'Kit, áreas e items clonados con éxito!', 
            nuevoKit: kitClonadoCompleto // Enviamos la versión completa
        });

    } catch (err) {
        if (transaction) await transaction.rollback();
        console.error('Error en la función clonarKit:', err);
        res.status(500).json({ msg: 'Ha ocurrido un error en el servidor.' });
    }
}


// Clonar KIT
const clonarKitCotizacion = async (req, res) => {
    const transaction = await db.transaction();
    try {
        const { kitId, userId } = req.params;
        if (!kitId) return res.status(400).json({ msg: 'Parámetro inválido' });

        // --- 1. CONSULTA INICIAL ---
        // Traemos el kit original con sus áreas y sus items de una sola vez.
        const kitOriginal = await kit.findByPk(kitId, {
            include: [
                { model: itemKit },
                { model: areaKit }
            ],
            transaction
        });

        if (!kitOriginal) {
            await transaction.rollback();
            return res.status(404).json({ msg: 'No hemos encontrado este kit' });
        } 

        // --- 2. CREAR EL KIT CLONADO ---
        const nuevoKit = await kit.create({
            name: `${kitOriginal.name} - Simulacion`,
            description: kitOriginal.description,
            lineaId: kitOriginal.lineaId,
            categoriumId: kitOriginal.categoriumId,
            extensionId: kitOriginal.extensionId,
            state: 'simulacion',
            referenciaId: kitId,
            userId: userId
        }, { transaction });

        // --- 3. CLONAR LAS ÁREAS Y CREAR UN MAPA DE IDs ---
        const areaIdMap = new Map();

        if (kitOriginal.areaKits && kitOriginal.areaKits.length > 0) {
            // Preparamos los datos de las nuevas áreas
            const nuevasAreasData = kitOriginal.areaKits.map(area => ({
                name: area.name,
                kitId: nuevoKit.id, // ¡Asignadas al nuevo kit!
                state: area.state,
            }));

            // Creamos las nuevas áreas en la base de datos
            // `returning: true` es importante para que nos devuelva los objetos creados con sus nuevos IDs
            const nuevasAreasCreadas = await areaKit.bulkCreate(nuevasAreasData, { transaction, returning: true });

            // Creamos un mapa para saber la correspondencia: { 'ID_viejo': ID_nuevo, ... }
            kitOriginal.areaKits.forEach((areaVieja, index) => {
                areaIdMap.set(areaVieja.id, nuevasAreasCreadas[index].id);
            });
        }

        // --- 4. INSERCIÓN Y COMMIT ---
        if (kitOriginal.itemKits && kitOriginal.itemKits.length > 0) {
            const nuevosItems = kitOriginal.itemKits.map(item => (
                
            console.log(item),
                {
                
                cantidad: item.cantidad,
                medida: item.medida,
                calibre: item.calibre,
                materiaId: item.materiaId,
                areaId: item.areaId ? areaIdMap.get(item.areaId) : null,
                kitId: nuevoKit.id
            }));
            await itemKit.bulkCreate(nuevosItems, { transaction });
        }
        
        // Confirmamos que toda la operación en la base de datos fue exitosa
        await transaction.commit();

        const miniKit = await givePercentage(nuevoKit.id);

        const costo = miniKit.itemKits.map((it) => getPromedio(it));
        
        const getPrice = costo.reduce((acc, costo) => acc + costo, 0);
        
        // ❗ IMPORTANTE: usar número, no string
        const valor = Math.round(getPrice);
        
        // 🔥 CREAR / ACTUALIZAR PRECIO
        await givePriceToKitServices(nuevoKit.id, valor);

        // --- 5. PASO FINAL: BUSCAMOS EL KIT COMPLETO PARA LA RESPUESTA ---
        const kitClonadoCompleto = await kit.findByPk(nuevoKit.id, {
            // Incluimos toda la información que el frontend necesita
            include: [ 
                {
                    model: itemKit,
                    include: [materia] // AHORA SÍ incluimos la materia prima
                },
                {
                    model: areaKit
                }
            ]
        });

        // Enviamos el objeto completo en la respuesta
        return res.status(201).json({ 
            msg: 'Kit, áreas e items clonados con éxito!', 
            nuevoKit: kitClonadoCompleto // Enviamos la versión completa
        });

    } catch (err) {
        if (transaction) await transaction.rollback();
        console.error('Error en la función clonarKit:', err);
        res.status(500).json({ msg: 'Ha ocurrido un error en el servidor.' });
    }
}


// Eliminar elemento del Kit
const deleteItemOnKit = async(req, res) => {
    try{
        // Recibo dos varaibles por body
        const { itemKitId, kitId, itemId, userId} = req.body;
        // Validamos
        if(!itemKitId ) return res.status(501).json({msg: 'Los parámetros no son validos'});
        
        // Caso contrario, avanzamos...
        const sendToDelete = await deleteDeleteItemOnKit(itemKitId, kitId, itemId)
        .then(async res => {
            const updateKit = await changeState(kitId, 'desarrollo')
            return res
        })
        .then(async (res) => {
            // Entidad, entidadId, accion, detalle, fecha, userId
            const a = await addLog('kits', kitId, 'delete', 'Elimino matería prima del kit', userId, itemId)
            return res
        })
        .catch(err => null);

        if(sendToDelete == 502) return res.status(502).json({msg: 'No hemos logrado eliminar esto.'});
        // Caso contrario.
        res.status(200).json({msg: 'Eliminado con éxito'})
    }catch(err){
        console.log(err);
        res.status(500).json({msg: 'Ha ocurrido un error en la principal'});
    }
}

const changeStateToKit = async(req, res) => {
    try{
        // Recibo parámetros por body
        const { kitId, state, userId } = req.body;
        if(!kitId || !state) return res.status(501).json({msg: 'Los parámetros no son validos'});
        // Caso contrario

        const sendPeti = await changeState(kitId, state).catch(err => null)
        if(!sendPeti) return res.status(502).json({msg: 'No hemos logrado actualizar esto'});
        // caso contrario, actualizado con exito.
        const a = await addLog('kits', addKit, 'update', `Cambio el estado del kit a ${state}`, userId)
        
        
        const searchReq = await requiredKit.findOne({
            where: {
                kitId: kitId,
                state: 'creando'
            }
        });

        if(searchReq){
            const updateK = await requiredKit.update({
                state: 'finish'
            }, {
                where: {
                    id: searchReq.id
                }
            })
            console.log('Actualizado')

            if (searchReq.parentRequerimientoId) {
                await syncParentState(searchReq.parentRequerimientoId);
            }
            
            try {
                console.log(`🚀 Intentando enviar notificación de que el requerimiento ha sido terminado, para requerimiento  al usuario ${userId}`);
                
                const notificationResult = await sendNotificationFromController({
                    userId: searchReq.userId, // Para la prueba te llegará al mismo que lo crea, luego pones el ID del Admin
                    title: "¡Tu requerimiento esta listo!",
                    body: `El requerimiento "${searchReq.nombre}" esta listo.`,
                    category: "Solicitudes de Kits",
                    actionUrl: `/comercial/solicitudes/`, 
                    targetId: searchReq.id,
                    groupKey: null // <--- Temporalmente null para evitar el error de tipo
                }, req);
                
                console.log(`✅ Resultado de la notificación:`, notificationResult);
            } catch (notificationError) {
                // Evitamos que un fallo en la notificación tumbe la creación del requerimiento principal
                console.error("❌ Error disparando la notificación:", notificationError);
            }

        }
        res.status(200).json({msg: 'Actualizado con éxito'})
    }catch(err){
        console.log(err);
        res.status(500).json({msg: 'Ha ocurrido un error en la principal.'})
    }
}
// Eliminar Kit
const deleteKit = async(req, res) => {
    try{
        const { kitId, userId } = req.params;

        if(!kitId) return res.status(501).json({msg: 'El parámetro no es valido.'});
        // Caso contrario, avanzamos

        const kitAEliminar = await kit.findByPk(kitId).catch(err => null);
        // Validamos
        if(!kitAEliminar) return res.status(404).json({msg: 'No hemos encontrado este kit.'});
        
        const sendRemove = await kitAEliminar.destroy()
        .then(async (res) => {
            // Entidad, entidadId, accion, detalle, fecha, userId
            const a = await addLog('kits', kitId, 'delete', 'Eliminó kit', userId)
            return res
        }).catch(err => {
            console.log(err);
            return null;
        });

        if(!sendRemove) return res.state(502).json({msg: 'No hemos logrado eliminar esto'});
        // Caso contrario, avanzamos
        res.status(200).json({msg: 'Eliminado con éxito'});

    }catch(err){    
        console.log(err);
        res.status(500).json({msg: 'Ha ocurrido un error en la principal'});
    }
}

// ITERAR SOFTWARE
const givePriceToKit = async (req, res) => { 
    try{
        const searchAllKits = await kit.findAll({ attributes: ['id', 'name'] });

        if(!searchAllKits || searchAllKits.length === 0) {
            return res.status(404).json({ msg: 'No hay kits disponibles' });
        }

        // Responder de inmediato; el procesamiento continúa en segundo plano
        res.status(202).json({ msg: 'Proceso iniciado', total: searchAllKits.length });

        const BATCH_SIZE = 50;

        for (let i = 0; i < searchAllKits.length; i += BATCH_SIZE) {
            const batch = searchAllKits.slice(i, i + BATCH_SIZE);

            await Promise.allSettled(
                batch.map(async (k) => {
                    try {
                        const miniKit = await givePercentage(k.id);
                        if (!miniKit || !miniKit.itemKits || miniKit.itemKits.length === 0) return;

                        const costo = miniKit.itemKits.map((it) => getPromedio(it));
                        const getPrice = costo.reduce((acc, c) => acc + c, 0);
                        const valor = Math.round(getPrice);

                        await givePriceToKitServices(miniKit.id, valor);
                        console.log(`✓ ${miniKit.name} - ${valor} COP`);
                    } catch (kitErr) {
                        console.error(`✗ Error procesando kit ${k.id}:`, kitErr.message);
                    }
                })
            );
        }

        console.log('✅ givePriceToKit: proceso completado');
    }catch(err){
        console.log(err);
        if (!res.headersSent) {
            res.status(500).json({ msg: 'Ha ocurrido un error en la principal.' });
        }
    }
}

// Obtenemos todos los requerimientos de kits
const syncParentState = async (parentId) => {
    if (!parentId) return;

    const hijos = await requiredKit.findAll({
        where: { parentRequerimientoId: parentId },
    });

    if (!hijos.length) return;

    const allFinish = hijos.every((h) => h.state === 'finish');
    const anyCreando = hijos.some((h) => h.state === 'creando');
    const anyLeido = hijos.some((h) => h.leidoProduccion || h.leidoCompras);

    let newState = 'petition';
    if (allFinish) newState = 'finish';
    else if (anyCreando) newState = 'creando';

    const parent = await requiredKit.findByPk(parentId);
    const isProductoParent = parent?.tipo === 'producto';

    const leidoField = isProductoParent
        ? { leidoCompras: anyLeido || allFinish }
        : { leidoProduccion: anyLeido || allFinish };

    await requiredKit.update(
        {
            state: newState,
            ...leidoField,
        },
        { where: { id: parentId } }
    );
};

const buildRequerimientoListWhere = (vista = 'comercial') => {
    const base = {
        state: {
            [Op.in]: ['petition', 'leido', 'creando', 'finish'],
        },
        parentRequerimientoId: null,
    };

    if (vista === 'produccion') {
        return {
            ...base,
            [Op.or]: [{ tipo: 'kit' }, { tipo: null }],
        };
    }

    if (vista === 'compras') {
        return {
            ...base,
            tipo: 'producto',
        };
    }

    return base;
};

const getAllRequerimientos = async(req, res) => {
    try{
        const { vista = 'comercial', userId } = req.query;

        const includes = [
            { model: user, attributes: ['id', 'name', 'lastName'] },
            { model: kit, attributes: ['id', 'name'], required: false },
            { model: producto, attributes: ['id', 'item'], required: false },
            {
                model: requiredKit,
                as: 'hijos',
                attributes: ['id', 'nombre', 'state', 'leidoProduccion', 'leidoCompras', 'tipo', 'extensionId', 'createdAt'],
                required: false,
            },
        ];

        const where = buildRequerimientoListWhere(vista);

        // En vista comercial, si llega userId (asesor), solo sus solicitudes
        if (vista === 'comercial' && userId) {
            where.userId = Number(userId);
        }

        const getAllReq = await requiredKit.findAll({
            where,
            include: includes,
            order: [['createdAt', 'DESC']],
        });

        if(!getAllReq) return res.status(404).json({msg: 'No hay resultados'});
        res.status(200).json(getAllReq);

    }catch(err){
        console.log(err);
        res.status(500).json({msg: 'Ha ocurrido un error en la principal.'})
    }
}


const getRequerimiento = async (req, res) => {
    try {
        const { reqId } = req.params;
        const getOne = await requiredKit.findByPk(reqId, {
            include: [
                { model: kit, required: false },
                { model: producto, required: false },
                { model: extension, required: false },
                { model: user },
                {
                    model: requiredKit,
                    as: 'padre',
                    attributes: ['id', 'nombre', 'esContenedor', 'tipo'],
                },
                {
                    model: requiredKit,
                    as: 'hijos',
                    include: [
                        { model: kit, attributes: ['id', 'name'], required: false },
                        { model: producto, attributes: ['id', 'item'], required: false },
                        { model: extension, required: false },
                        { model: user, attributes: ['id', 'name', 'lastName'] },
                    ],
                },
                {
                    model: adjuntRequired,
                    include: [
                        { model: user },
                        { model: adjunt }
                    ]
                }
            ],
            order: [
                [{ model: adjuntRequired }, 'createdAt', 'ASC'],
                [{ model: requiredKit, as: 'hijos' }, 'createdAt', 'ASC'],
            ]
        });

        if (!getOne) return res.status(404).json({ msg: 'No hay resultados' });

        const io = req.app.get("io");
        io.to(`req:${reqId}`).emit("requerimiento:update", getOne);

        res.status(200).json(getOne);
    } catch (err) {
        console.log(err);
        res.status(500).json({ msg: 'Ha ocurrido un error en la principal.' });
    }
};

// Enviar requerimiento de nuevo kit (legacy - solicitud individual)
const needNewKit = async (req, res) => {
    try{
        const { nombre, description, tipo, userId } = req.body;
        if(!nombre || !description) return res.status(400).json({msg: 'Parámetros no son validos'});

        const solitud = await requiredKit.create({
            nombre, 
            description,
            userId,
            tipo: tipo || 'kit',
            state: 'petition',
            esContenedor: false,
        })

        if(!solitud) return res.status(502).json({msg: 'No hemos logrado crear esto'});
        try {
            await sendNotification({
                userId: getSolicitudNotifyUserId(solitud.tipo || 'kit'),
                title: "💥 Nuevo requerimiento pendiente",
                body: `Se ha creado la solicitud: "${nombre}"`,
                category: "requerimientos",
                actionUrl: `/requerimientos/${solitud.id}`,
                targetId: solitud.id,
                groupKey: "requerimientos_pendientes_global"
            });
        } catch (notificationError) {
            console.error("Error disparando la notificación:", notificationError);
        }

        res.status(201).json(solitud)
    }catch(err){
        console.log(err);
        res.status(500).json({msg: 'Ha ocurrido un error en la principal'})
    }
}

// Crear requerimiento padre (contenedor)
const needNewKitParent = async (req, res) => {
    try {
        const { nombre, description, userId, tipo = 'kit' } = req.body;
        if (!nombre || !description || !userId) {
            return res.status(400).json({ msg: 'Parámetros no son válidos' });
        }
        if (!['kit', 'producto'].includes(tipo)) {
            return res.status(400).json({ msg: 'Tipo de solicitud no válido' });
        }

        const solicitud = await requiredKit.create({
            nombre,
            description,
            userId,
            tipo,
            state: 'petition',
            esContenedor: true,
        });

        if (!solicitud) return res.status(502).json({ msg: 'No hemos logrado crear esto' });

        res.status(201).json(solicitud);
    } catch (err) {
        console.log(err);
        res.status(500).json({ msg: 'Ha ocurrido un error en la principal.' });
    }
};

// Crear requerimiento hijo bajo un padre
const addChildRequerimiento = async (req, res) => {
    try {
        const { parentRequerimientoId, nombre, description, userId, extensionId } = req.body;

        if (!parentRequerimientoId || !nombre || !description || !userId) {
            return res.status(400).json({ msg: 'Parámetros no son válidos' });
        }

        const padre = await requiredKit.findByPk(parentRequerimientoId);
        if (!padre) return res.status(404).json({ msg: 'No se encontró el requerimiento padre' });
        if (!padre.esContenedor) {
            return res.status(400).json({ msg: 'El requerimiento padre no es un contenedor válido' });
        }

        if (padre.tipo === 'kit' && !extensionId) {
            return res.status(400).json({ msg: 'La extensión (color) es obligatoria para kits' });
        }

        const hijo = await requiredKit.create({
            nombre,
            description,
            userId,
            tipo: padre.tipo,
            parentRequerimientoId,
            esContenedor: false,
            state: 'petition',
            extensionId: padre.tipo === 'kit' ? extensionId : null,
        });

        if (!hijo) return res.status(502).json({ msg: 'No hemos logrado crear el requerimiento hijo' });

        try {
            const esProducto = padre.tipo === 'producto';
            await sendNotificationFromController({
                userId: getSolicitudNotifyUserId(padre.tipo),
                title: "Nuevo requerimiento pendiente",
                body: esProducto
                    ? `Nueva solicitud de Producto: "${nombre}"`
                    : `Nueva solicitud de Kit: "${nombre}"`,
                category: esProducto ? "Solicitudes de Productos" : "Solicitudes de Kits",
                actionUrl: esProducto ? `/compras/solicitudes/` : `/produccion/solicitudes/`,
                targetId: hijo.id,
                groupKey: null,
            }, req);
        } catch (notificationError) {
            console.error("Error disparando la notificación:", notificationError);
        }

        res.status(201).json(hijo);
    } catch (err) {
        console.log(err);
        res.status(500).json({ msg: 'Ha ocurrido un error en la principal.' });
    }
};

// Leemos el requerimiento
const readRequerimiento = async(req, res) => {
    try{
        const { reqId, userId } = req.body;
        if(!reqId) return res.status(400).json({msg: 'El parámetro no es validos'});

        const searchReq = await requiredKit.findByPk(reqId);
        if(!searchReq) return res.status(404).json({msg: 'No hay resultados'});

        let isProducto = searchReq.tipo === 'producto';
        if (!isProducto && searchReq.parentRequerimientoId) {
            const padre = await requiredKit.findByPk(searchReq.parentRequerimientoId);
            if (padre?.tipo === 'producto') isProducto = true;
        }

        if (!isProducto && searchReq.leidoProduccion) {
            return res.status(200).json({ msg: 'ya leido' });
        }
        if (isProducto && searchReq.leidoCompras) {
            return res.status(200).json({ msg: 'ya leido' });
        }

        const updateFields = isProducto
            ? { leidoCompras: true }
            : { leidoProduccion: true };

        await requiredKit.update(updateFields, {
            where: { id: reqId },
        });

        if (searchReq.parentRequerimientoId) {
            await syncParentState(searchReq.parentRequerimientoId);
        }

        try {
            await sendNotificationFromController({
                userId,
                title: "¡Requerimiento leído!",
                body: isProducto
                    ? `El requerimiento "${searchReq.nombre}" ha sido revisado en compras.`
                    : `El requerimiento "${searchReq.nombre}" ha sido revisado en producción.`,
                category: isProducto ? "Solicitudes de Productos" : "Solicitudes de Kits",
                actionUrl: `/comercial/solicitudes/`,
                targetId: reqId,
                groupKey: null
            }, req);
        } catch (notificationError) {
            console.error("❌ Error disparando la notificación:", notificationError);
        }

        res.status(200).json({ msg: 'actualizado', leidoCompras: isProducto, leidoProduccion: !isProducto });

    }catch(err){
        console.log(err);
        res.status(500).json({msg: 'Ha ocurrido un error en la principal.'});
    }
}

// Vincular producto terminado a un requerimiento hijo
const giveProductoToRequerimiento = async (req, res) => {
    try {
        const { reqId, productoId } = req.body;
        if (!reqId || !productoId) {
            return res.status(400).json({ msg: 'Parámetros no son válidos' });
        }

        const reqRecord = await requiredKit.findByPk(reqId);
        if (!reqRecord) return res.status(404).json({ msg: 'No se encontró el requerimiento' });
        if (reqRecord.tipo !== 'producto') {
            return res.status(400).json({ msg: 'Este requerimiento no es de producto terminado' });
        }

        await requiredKit.update({
            state: 'creando',
            productoId,
        }, {
            where: { id: reqId },
        });

        if (reqRecord.parentRequerimientoId) {
            await syncParentState(reqRecord.parentRequerimientoId);
        }

        try {
            await sendNotificationFromController({
                userId: reqRecord.userId,
                title: '¡Tu producto está en proceso!',
                body: `El producto "${reqRecord.nombre}" ya fue registrado. Falta asignar proveedor.`,
                category: 'Solicitudes de Productos',
                actionUrl: '/comercial/solicitudes/',
                targetId: reqId,
                groupKey: null,
            }, req);
        } catch (notificationError) {
            console.error('Error disparando la notificación:', notificationError);
        }

        res.status(200).json({ msg: 'Actualizado.' });
    } catch (err) {
        console.log(err);
        res.status(500).json({ msg: 'Ha ocurrido un error en la principal.' });
    }
};

// Completar requerimiento de producto terminado (proveedor asignado)
const finishRequerimientoProducto = async (req, res) => {
    try {
        const { reqId } = req.body;
        if (!reqId) return res.status(400).json({ msg: 'Parámetros no son válidos' });

        const reqRecord = await requiredKit.findByPk(reqId);
        if (!reqRecord) return res.status(404).json({ msg: 'No se encontró el requerimiento' });
        if (reqRecord.tipo !== 'producto') {
            return res.status(400).json({ msg: 'Este requerimiento no es de producto terminado' });
        }
        if (!reqRecord.productoId) {
            return res.status(400).json({ msg: 'Debe registrar el producto antes de completar' });
        }

        await requiredKit.update({ state: 'finish' }, { where: { id: reqId } });

        if (reqRecord.parentRequerimientoId) {
            await syncParentState(reqRecord.parentRequerimientoId);
        }

        try {
            await sendNotificationFromController({
                userId: reqRecord.userId,
                title: '¡Tu producto está listo!',
                body: `El producto "${reqRecord.nombre}" fue completado con proveedor y precio.`,
                category: 'Solicitudes de Productos',
                actionUrl: '/comercial/solicitudes/',
                targetId: reqId,
                groupKey: null,
            }, req);
        } catch (notificationError) {
            console.error('Error disparando la notificación:', notificationError);
        }

        res.status(200).json({ msg: 'Completado con éxito' });
    } catch (err) {
        console.log(err);
        res.status(500).json({ msg: 'Ha ocurrido un error en la principal.' });
    }
};

// Damos kit a un requerimiento
const giveKitToRequerimiento = async(req, res) => {
    try{
        // Recibimos datos por body
        const { reqId, kitId } = req.body;
        // Caso contrario, avanzamos
        const sendUpdate = await requiredKit.update({
            state:'creando',
            kitId
        }, {
            where: {
                id: reqId
            }
        });
        if(!sendUpdate) return res.status(502).json({msg: 'No hemos logrado actualizar esto'});

        const reqRecord = await requiredKit.findByPk(reqId);
        if (reqRecord?.parentRequerimientoId) {
            await syncParentState(reqRecord.parentRequerimientoId);
        }

        res.status(200).json({msg: 'Actualizado.'});
    }catch(err){
        console.log(err);
        res.status(500).json({msg: 'Ha ocurrido un error en la principal.'})
    }
}

// Agregamos mensaje o adjunto al requerimiento
const addMessageToRequerimiento = async (req, res) => {
    try{
        // Recibimos datos por body
        let { message, type, userId, reqId, userToNotify, para } = req.body;
        
        // 🔄 PARSEAR userToNotify SI VIENE COMO STRING JSON
        if (typeof userToNotify === 'string') {
            try {
                userToNotify = JSON.parse(userToNotify);
            } catch (parseError) {
                console.error('❌ Error parseando userToNotify:', parseError);
                userToNotify = [];
            }
        }

        console.log('🎯 DATOS RECIBIDOS EN addMessageToRequerimiento:');
        console.log('- message:', message);
        console.log('- userId:', userId);
        console.log('- reqId:', reqId);
        console.log('- userToNotify (después de parsing):', userToNotify);
        console.log('- para:', para);
        console.log('- archivos:', req.files?.length || 0);
        
        // Validamos que haya userId y reqId, y que haya mensaje O archivos
        if(!userId || !reqId) return res.status(400).json({msg: 'Parámetros no son validos.'});
        if(!message && (!req.files || req.files.length === 0)) {
            return res.status(400).json({msg: 'Debe proporcionar un mensaje o archivos adjuntos.'});
        }
        
        // Caso contrario, avanzamos...
        const addMessage = await adjuntRequired.create({
            mesagge: message || ' ', // Espacio si solo hay archivos
            type,
            requiredKitId: reqId,
            userId
        });
        // 2️⃣ Si vienen archivos (imágenes o documentos), subirlos y guardarlos en tabla aparte
        const archivosSubidos = await Promise.all(
            req.files.map(async (file) => {
                let tipoArchivo = 'documento';

                if (file.mimetype.startsWith('image/')) {
                    tipoArchivo = 'imagen';
                } else if (file.mimetype.includes('pdf')) {
                    tipoArchivo = 'pdf';
                } else if (file.mimetype.includes('word') || file.mimetype.includes('document')) {
                    tipoArchivo = 'word';
                } else if (file.mimetype.includes('excel') || file.mimetype.includes('spreadsheet')) {
                    tipoArchivo = 'excel';
                }

                // resource_type 'auto': Cloudinary detecta el tipo correctamente
                // y preserva el archivo intacto (PDF, XLSX, DOCX, imágenes)
               
                // const result = await cloudinary.uploader.upload(
                //     `data:${file.mimetype};base64,${file.buffer.toString('base64')}`,
                //     { folder: 'requerimientosKits', resource_type: 'auto' }
                // );
                const isPDF = file.mimetype.includes('pdf');
const result = await cloudinary.uploader.upload(
    `data:${file.mimetype};base64,${file.buffer.toString('base64')}`,
    { 
        folder: 'requerimientosKits', 
        resource_type: isPDF ? 'image' : 'auto',
        type: 'upload',
        access_mode: 'public'
    }
);
                
                console.log('URL generada:', result.secure_url); // ← agrega esto
                return {
                    adjuntRequiredId: addMessage.id,
                    adjunt: result.secure_url,
                    type: tipoArchivo,
                    name: file.originalname
                };
            })
        );


        if(!addMessage) return res.status(502).json({msg: 'No hemos logrado crear esto.'});
        // Caso contrario, avanzamos
        await adjunt.bulkCreate(archivosSubidos);

        // 🔔 NOTIFICACIONES AGRUPADAS PREMIUM CON MÚLTIPLES DESTINATARIOS
        try {
            console.log(`🚀 Procesando notificaciones para mensaje en requerimiento #${reqId}`);
            
            // 🎯 DETERMINAR URL SEGÚN EL PARÁMETRO "PARA"
            let notificationUrl = "/produccion/solicitudes/"; // URL por defecto
            
            if (para === "cliente") {
                notificationUrl = "/comercial/solicitudes/";
            } else if (para === "produccion") {
                notificationUrl = "/produccion/solicitudes/";
            } else if (para === "compras") {
                notificationUrl = "/compras/solicitudes/";
            }
            
            console.log(`📍 URL de notificación configurada: ${notificationUrl} (para: ${para})`);
            
            // SOPORTE DE ARRAY: Validamos que userToNotify sea un array con elementos
            if (userToNotify && Array.isArray(userToNotify) && userToNotify.length > 0) {
                console.log(`📋 Array de destinatarios recibido:`, userToNotify);
                
                // Recorremos cada recipientUserId usando un bucle
                for (const recipientUserId of userToNotify) {
                    try {
                        // EXCLUSIÓN DEL EMISOR: Validamos que el recipientUserId no sea igual al userId actual
                        if (recipientUserId === userId) {
                            console.log(`⚠️  Saltando notificación para userId ${recipientUserId} - es el mismo que envía el mensaje`);
                            continue; // Evitamos spam innecesario al emisor
                        }

                        // NOTIFICACIÓN AGRUPADA PREMIUM: Ejecutamos sendNotificationFromController
                        console.log(`📨 Enviando notificación agrupada a usuario ${recipientUserId} para requerimiento #${reqId}`);
                        
                        const notificationResult = await sendNotificationFromController({
                            userId: recipientUserId,
                            title: `💬 Nuevo mensaje en Requerimiento #${reqId}`,
                            body: message || "Ha enviado un archivo adjunto...",
                            category: "requerimientos", // Consistencia con nuestro enrutador del frontend
                            actionUrl: notificationUrl,
                            targetId: reqId,
                            groupKey: `req_chat_${reqId}` // VARCHAR dinámico para agrupar mensajes de este requerimiento
                        }, req);
                        
                        console.log(`✅ Notificación enviada exitosamente a usuario ${recipientUserId}:`, notificationResult);
                        
                    } catch (individualNotificationError) {
                        // Log del error individual sin detener el bucle
                        console.error(`❌ Error enviando notificación individual a usuario ${recipientUserId}:`, individualNotificationError);
                    }
                }
                
                console.log(`🎉 Procesamiento de notificaciones completado para ${userToNotify.length} destinatarios`);
                
            } else {
                console.log(`ℹ️  No se encontraron destinatarios válidos para notificar (userToNotify: ${userToNotify})`);
            }
            
        } catch (notificationError) {
            // Evitamos que un fallo en las notificaciones tumbe la creación del mensaje principal
            console.error("❌ Error general en el sistema de notificaciones:", notificationError);
        }

        res.status(201).json(addMessage)
    }catch(err){
        console.log(err);
        res.status(500).json({msg: 'Ha ocurrido un error en la principal.'})
    }
}

// Necesitan un kit o producto desde la cotización
// Enviar requerimiento de nuevo kit
const needNewKitFromCotizacion = async (req, res) => {
    try{
        // Recibimos datos por body
        const { nombre, description, extension, tipo, userId, cotizacionId, kitId, productoId } = req.body;
        // Validamos
        if(!nombre || !description  ) return res.status(400).json({msg: 'Parámetros no son validos'});
        // Caso contrario, avanzamos

        if(kitId){
            const addKit = await createKitServicesFromCotizacion(null, nombre, description, extension, null, null, userId)

            console.log(addKit)
            if(!addKit || addKit == 501) return res.status(502).json({msg: 'No hemos logrado crear este kit'});
            // Caso contrario, avanzamos
            
            const solitud = await requiredKit.create({
                nombre, 
                description,
                userId,
                tipo: 'kit',
                cotizacionId,
                kitId: addKit.id,
                state: 'petition',
            })
            if(!solitud) return res.status(502).json({msg: 'No hemos logrado crear este requerimiento'});

            try {
                console.log(`🚀 Intentando enviar notificación para requerimiento ${solitud.id} al usuario ${NOTIFY_USER_KIT}`);
                
                const notificationResult = await sendNotificationFromController({
                    userId: NOTIFY_USER_KIT,
                    title: "Nuevo requerimiento pendiente",
                    body: `Nueva solicitud de Kit: "${nombre}"`,
                    category: "Solicitudes de Kits",
                    actionUrl: `/produccion/solicitudes/`,
                    targetId: solitud.id,
                    groupKey: null // <--- Temporalmente null para evitar el error de tipo
                }, req);
                
                console.log(`✅ Resultado de la notificación:`, notificationResult);
            } catch (notificationError) {
                // Evitamos que un fallo en la notificación tumbe la creación del requerimiento principal
                console.error("❌ Error disparando la notificación:", notificationError);
            }
     
            // Caso contrario, avanzamos
            res.status(201).json(solitud)
        }else if(productoId){
            
        }
        
    }catch(err){
        console.log(err);
        res.status(500).json({msg: 'Ha ocurrido un error en la principal'})
    }
}

const purgeAdjuntosForRequerimiento = async (reqId, transaction) => {
    const mensajes = await adjuntRequired.findAll({
        where: { requiredKitId: reqId },
        attributes: ['id'],
        transaction,
    });
    const mensajeIds = mensajes.map((m) => m.id);
    if (!mensajeIds.length) return;

    await adjunt.destroy({
        where: { adjuntRequiredId: mensajeIds },
        transaction,
    });
    await adjuntRequired.destroy({
        where: { id: mensajeIds },
        transaction,
    });
};

const deleteRequerimientoCascade = async (reqId, transaction) => {
    const hijos = await requiredKit.findAll({
        where: { parentRequerimientoId: reqId },
        attributes: ['id'],
        transaction,
    });

    for (const hijo of hijos) {
        await deleteRequerimientoCascade(hijo.id, transaction);
    }

    await purgeAdjuntosForRequerimiento(reqId, transaction);
    await requiredKit.destroy({ where: { id: reqId }, transaction });
};

// Eliminar requerimiento (solo el usuario que lo creó)
const cancelRequired = async (req, res) => {
    const transaction = await db.transaction();
    try {
        const { reqId, userId } = req.params;
        if (!reqId || !userId) {
            await transaction.rollback();
            return res.status(400).json({ msg: 'Parámetros no son válidos' });
        }

        const registro = await requiredKit.findByPk(reqId, { transaction });
        if (!registro) {
            await transaction.rollback();
            return res.status(404).json({ msg: 'No se encontró el requerimiento' });
        }

        if (Number(registro.userId) !== Number(userId)) {
            await transaction.rollback();
            return res.status(403).json({ msg: 'Solo quien creó la solicitud puede eliminarla' });
        }

        await deleteRequerimientoCascade(reqId, transaction);
        await transaction.commit();

        try {
            const io = req.app.get('io');
            io?.to(`req:${reqId}`).emit('requerimiento:update', { deleted: true, id: Number(reqId) });
        } catch (_) { /* socket opcional */ }

        res.status(200).json({ msg: 'Requerimiento eliminado con éxito' });
    } catch (err) {
        await transaction.rollback();
        console.log(err);
        res.status(500).json({ msg: 'No hemos logrado eliminar este requerimiento' });
    }
};

// Copiar receta de un KIT a otro
const copyKitRecipe = async (req, res) => {
    const transaction = await db.transaction();
    try {
        const { sourceKitId, targetKitId, userId } = req.body;
        
        // Validamos los parámetros
        if (!sourceKitId || !targetKitId) {
            await transaction.rollback();
            return res.status(400).json({ msg: 'Parámetros inválidos. Se requiere sourceKitId y targetKitId.' });
        }

        // Validamos que no sean el mismo kit
        if (sourceKitId === targetKitId) {
            await transaction.rollback();
            return res.status(400).json({ msg: 'No puedes copiar la receta del mismo KIT.' });
        }

        // --- 1. OBTENER KIT FUENTE CON SU RECETA ---
        const kitFuente = await kit.findByPk(sourceKitId, {
            include: [
                { 
                    model: itemKit,
                    include: [materia]
                },
                { model: areaKit }
            ],
            transaction
        });

        if (!kitFuente) {
            await transaction.rollback();
            return res.status(404).json({ msg: 'No se encontró el KIT de referencia.' });
        }

        // --- 2. VALIDAR QUE EL KIT OBJETIVO EXISTE ---
        const kitObjetivo = await kit.findByPk(targetKitId, { transaction });

        if (!kitObjetivo) {
            await transaction.rollback();
            return res.status(404).json({ msg: 'No se encontró el KIT objetivo.' });
        }

        // --- 3. ELIMINAR CONTENIDO ACTUAL DEL KIT OBJETIVO ---
        // Eliminamos todos los items actuales
        await itemKit.destroy({
            where: { kitId: targetKitId },
            transaction
        });

        // Eliminamos todas las áreas actuales
        await areaKit.destroy({
            where: { kitId: targetKitId },
            transaction
        });

        // --- 4. COPIAR ÁREAS DEL KIT FUENTE AL KIT OBJETIVO ---
        const areaIdMap = new Map();

        if (kitFuente.areaKits && kitFuente.areaKits.length > 0) {
            // Preparamos los datos de las nuevas áreas
            const nuevasAreasData = kitFuente.areaKits.map(area => ({
                name: area.name,
                kitId: targetKitId, // Asignadas al kit objetivo
                state: area.state
            }));

            // Creamos las nuevas áreas
            const nuevasAreasCreadas = await areaKit.bulkCreate(nuevasAreasData, { 
                transaction, 
                returning: true 
            });

            // Mapeamos IDs viejos con nuevos
            kitFuente.areaKits.forEach((areaVieja, index) => {
                areaIdMap.set(areaVieja.id, nuevasAreasCreadas[index].id);
            });
        }

        // --- 5. COPIAR ITEMS (RECETA) DEL KIT FUENTE AL KIT OBJETIVO ---
        if (kitFuente.itemKits && kitFuente.itemKits.length > 0) {
            const nuevosItems = kitFuente.itemKits.map(item => ({
                cantidad: item.cantidad,
                medida: item.medida,
                calibre: item.calibre,
                materiaId: item.materiaId,
                areaId: item.areaId ? areaIdMap.get(item.areaId) : null,
                kitId: targetKitId // Asignados al kit objetivo
            }));

            await itemKit.bulkCreate(nuevosItems, { transaction });
        }

        // --- 6. ACTUALIZAR ESTADO DEL KIT OBJETIVO A DESARROLLO ---
        await kit.update({
            state: 'desarrollo'
        }, {
            where: { id: targetKitId },
            transaction
        });

        // --- 7. REGISTRAR LOG DE LA ACCIÓN ---
        if (userId) {
            await addLog(
                'kits', 
                targetKitId, 
                'update', 
                `Copió receta desde KIT #${sourceKitId}`, 
                userId
            );
        }

        // Confirmamos la transacción
        await transaction.commit();

        const searchReq = await requiredKit.findOne({
            where: {
                kitId: targetKitId,
                state: 'petition'
            }
        });

        if (searchReq) {
            const searchRequerimiento = await requiredKit.findByPk(searchReq.id);
            await requiredKit.update({
                state: 'creando'
            }, {
                where: {
                    id: searchReq.id
                }
            });

            try {
                console.log(`🚀 Intentando enviar notificación de que el requerimiento se ha empezado a construir, para requerimiento al usuario ${searchReq.userId}`);

                const notificationResult = await sendNotificationFromController({
                    userId: searchReq.userId,
                    title: "¡Tu requerimiento casi esta listo!",
                    body: `El requerimiento "${searchRequerimiento.nombre}" ahora esta al 70%. ¡Falta poco!.`,
                    category: "Solicitudes de Kits",
                    actionUrl: `/comercial/solicitudes/`,
                    targetId: searchRequerimiento.id,
                    groupKey: null
                }, req);

                console.log(`✅ Resultado de la notificación:`, notificationResult);
            } catch (notificationError) {
                console.error("❌ Error disparando la notificación:", notificationError);
            }
        }

        // --- 8. OBTENER EL KIT ACTUALIZADO COMPLETO PARA LA RESPUESTA ---
        const kitActualizado = await kit.findByPk(targetKitId, {
            include: [
                {
                    model: itemKit,
                    include: [
                        {
                            model: materia,
                            include: [{
                                model: price,
                                where: { state: 'active' },
                                required: false
                            }]
                        },
                        { model: areaKit }
                    ]
                },
                { model: areaKit },
                { model: categoria },
                { model: linea },
                { model: extension }
            ]
        });

        return res.status(200).json({ 
            msg: 'Receta copiada exitosamente',
            kit: kitActualizado
        });

    } catch (err) {
        if (transaction) await transaction.rollback();
        console.error('Error en copyKitRecipe:', err);
        res.status(500).json({ msg: 'Ha ocurrido un error al copiar la receta.' });
    }
}


module.exports = { 
    searchKitsQuery, // SearchKits With Query
    searchKitsForCopyRecipe, // Búsqueda kits referencia (copiar receta)
    getKitsFiltradosProduccion, // Search Kits in productions query
    addKit, // Agregamos KIT.
    getProduccion, // Obtenemos todo
    getKitPorFecha, // Obtenemos resultados por fecha
    getKitsFiltrados, // Obtenemos grupo para gráfica
    addSegmento, // Nuevo segmento
    updateSegmento, // Actualizar segmento
    addItem, // Agregar Item
    updateItemKitCalibre, // Actualizar calibre del itemKit
    updateKitt, // Actualizar kit
    clonarKit, // Clonar Kit
    clonarKitCotizacion, // Simulación
    deleteKit, // Eliminar Kit
    getKit, // Obtenemos el KIT
    deleteItemOnKit, // Eliminar item del kit
    getAllKit, // Obtenemos todos los kits 
    getKits, // Obtenemos los kits sin precios
    changeStateToKit, // Actualizar estado del kit
    getAllKitCompleted, // Obtener solo kits completos
    updateItemOnKit, // Update ItemKits
    searchKitsForCoti, // Buscamos kits para cotizar
    searchKitsSimulacionForCoti, // Buscamos kits para simulación
    deleteSegmento, // Eliminar segmento
    copyKitRecipe, // Copiar receta de un KIT a otro


    givePriceToKit, // Obtener precio

    // Solciitar kit
    needNewKit, // Necesitan un nuevo kit
    needNewKitParent, // Crear requerimiento padre (contenedor)
    addChildRequerimiento, // Agregar requerimiento hijo
    getAllRequerimientos, // Get All
    getRequerimiento, // Obtenemos un requerimiento
    addMessageToRequerimiento, // Agregar mensaje al requerimiento
    cancelRequired, // Cancelar requerimiento
    giveKitToRequerimiento, // Dar kit a un requerimiento - para creando
    giveProductoToRequerimiento, // Vincular producto terminado
    finishRequerimientoProducto, // Completar requerimiento producto
    readRequerimiento, // Leer desde producción o compras
    getAllKitV2, // Obtener todos los kits V2
    needNewKitFromCotizacion, // Necesitan un kit o producto desde la cotización
}
