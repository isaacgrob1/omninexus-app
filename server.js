const express = require('express');
const mysql = require('mysql2');
const session = require('express-session');
const bodyParser = require('body-parser');
const path = require('path');

const app = express();

// 1. CONFIGURACIÓN DEL PUERTO (Dinámico para la Nube)
// Si está en la nube usa el puerto que le den, si no, usa el 3000
const PORT = process.env.PORT || 3000;

// 2. CONFIGURACIÓN MIDDLEWARE
app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, '.'))); 

// 3. SESIONES
app.use(session({
    secret: process.env.SESSION_SECRET || 'omninexus_secret_key_final', 
    resave: false,
    saveUninitialized: false,
    cookie: { secure: false } // Dejar en false para que funcione sin SSL al principio
}));

// 4. CONEXIÓN BASE DE DATOS (Inteligente: Nube o Local)
// Busca las variables de entorno de Railway/Hosting, si no las halla, usa las locales.
const db = mysql.createConnection({
    host: process.env.MYSQLHOST || 'localhost',
    user: process.env.MYSQLUSER || 'root',
    password: process.env.MYSQLPASSWORD || 'Grob$123',
    database: process.env.MYSQLDATABASE || 'omninexus',
    port: process.env.MYSQLPORT || 3306,
    charset: 'utf8mb4' // CRUCIAL PARA EMOJIS
});

db.connect(err => {
    if (err) {
        console.error('❌ Error fatal conectando a MySQL:', err.message);
        return;
    }
    console.log('✅ Base de Datos OMNINEXUS Conectada y Lista');
});

// --- RUTAS DEL SISTEMA ---

// LOGIN
app.post('/api/login', (req, res) => {
    const { email, password } = req.body;
    const sql = 'SELECT * FROM usuarios WHERE email = ? AND password = ?';
    
    db.query(sql, [email, password], (err, results) => {
        if (err) return res.status(500).json({ error: err.message });

        if (results.length > 0) {
            const user = results[0];
            req.session.user = user;

            // Log de acceso
            db.query('INSERT INTO logs (usuario_id, accion) VALUES (?, ?)', [user.id, 'Inicio de Sesión']);

            // Enviar respuesta con preferencias
            res.json({ 
                success: true, 
                role: user.rol,
                prefs: {
                    theme: user.tema_color || 'default',
                    bg: user.tema_fondo || 'bg-nebula',
                    space: user.config_densidad || '16px',
                    radius: user.config_bordes || '12px',
                    font: user.config_fuente || 'Plus Jakarta Sans'
                }
            });
        } else {
            res.json({ success: false, message: 'Credenciales incorrectas' });
        }
    });
});

// LOGOUT
app.post('/api/logout', (req, res) => {
    req.session.destroy();
    res.json({ success: true });
});

// SESIÓN
app.get('/api/session', (req, res) => {
    if (req.session.user) {
        db.query('SELECT * FROM usuarios WHERE id = ?', [req.session.user.id], (err, r) => {
            if (!err && r.length > 0) {
                req.session.user = r[0];
                const u = r[0];
                
                const prefs = {
                    theme: u.tema_color || 'default',
                    bg: u.tema_fondo || 'bg-nebula',
                    space: u.config_densidad || '16px',
                    radius: u.config_bordes || '12px',
                    font: u.config_fuente || 'Plus Jakarta Sans'
                };
                
                const userObj = { ...u, prefs };
                res.json({ loggedIn: true, user: userObj });
            } else {
                res.status(401).json({ loggedIn: false });
            }
        });
    } else {
        res.status(401).json({ loggedIn: false });
    }
});

// GUARDAR PREFERENCIAS
app.post('/api/preferences', (req, res) => {
    if (!req.session.user) return res.status(403).json({ error: 'No autorizado' });

    const { theme, bg, space, radius, font } = req.body;
    let updates = [];
    let params = [];

    if(theme) { updates.push('tema_color=?'); params.push(theme); }
    if(bg)    { updates.push('tema_fondo=?'); params.push(bg); }
    if(space) { updates.push('config_densidad=?'); params.push(space); }
    if(radius){ updates.push('config_bordes=?'); params.push(radius); }
    if(font)  { updates.push('config_fuente=?'); params.push(font); }

    if (updates.length === 0) return res.json({ success: true });

    params.push(req.session.user.id);
    const sql = `UPDATE usuarios SET ${updates.join(', ')} WHERE id = ?`;

    db.query(sql, params, (err) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ success: true });
    });
});

// --- API TICKETS ---

// OBTENER TODOS
app.get('/api/tickets', (req, res) => {
    if (!req.session.user) return res.status(403).json({ error: 'No autorizado' });

    let sql = `SELECT t.*, u.nombre as autor FROM tickets t 
               JOIN usuarios u ON t.usuario_id = u.id `;
    let params = [];

    if (req.session.user.rol !== 'admin') {
        sql += ` WHERE t.usuario_id = ? `;
        params.push(req.session.user.id);
    }
    
    sql += ` ORDER BY t.fecha_creacion DESC`;

    db.query(sql, params, (err, results) => {
        if (err) return res.status(500).send(err.message);
        res.json(results);
    });
});

// CREAR TICKET
app.post('/api/tickets', (req, res) => {
    if (!req.session.user) return res.status(403).json({ error: 'No autorizado' });

    const { asunto, descripcion, prioridad, categoria, emocion } = req.body;
    
    const cat = categoria || 'tecnico';
    const emo = emocion || '😐'; 
    const prio = prioridad || 'Baja';

    const sql = 'INSERT INTO tickets (usuario_id, asunto, descripcion, prioridad, categoria, emocion) VALUES (?, ?, ?, ?, ?, ?)';
    
    db.query(sql, [req.session.user.id, asunto, descripcion, prio, cat, emo], (err, result) => {
        if (err) {
            console.error('Error al crear ticket:', err);
            return res.status(500).json({ success: false, error: err.message });
        }
        
        db.query('INSERT INTO logs (usuario_id, accion) VALUES (?, ?)', 
            [req.session.user.id, `Creó ticket #${result.insertId} (${emo})`]);
            
        res.json({ success: true, id: result.insertId });
    });
});

// DETALLE TICKET
app.get('/api/tickets/:id', (req, res) => {
    const sql = `SELECT t.*, u.nombre as autor FROM tickets t 
                 JOIN usuarios u ON t.usuario_id = u.id 
                 WHERE t.id = ?`;
    db.query(sql, [req.params.id], (err, result) => {
        if (err) return res.status(500).send(err.message);
        res.json(result[0]);
    });
});

// --- API CHAT ---

// OBTENER RESPUESTAS
app.get('/api/tickets/:id/respuestas', (req, res) => {
    if (!req.session.user) return res.status(403).send('No auth');

    let sql = `SELECT r.*, u.nombre, u.rol FROM respuestas r 
               JOIN usuarios u ON r.usuario_id = u.id 
               WHERE r.ticket_id = ? `;
    
    if (req.session.user.rol !== 'admin') {
        sql += ` AND r.es_interna = 0 `;
    }
    sql += ` ORDER BY r.fecha ASC`;

    db.query(sql, [req.params.id], (err, results) => {
        if (err) return res.status(500).send(err.message);
        res.json(results);
    });
});

// ENVIAR RESPUESTA
app.post('/api/tickets/:id/respuestas', (req, res) => {
    if (!req.session.user) return res.status(403).json({ error: 'No autorizado' });

    let { mensaje } = req.body;
    let esInterna = false;

    if (mensaje.startsWith('[INTERNAL]')) {
        if (req.session.user.rol === 'admin') {
            esInterna = true;
        } else {
            return res.status(403).json({ error: 'Sin permisos para notas internas' });
        }
    }

    const sql = 'INSERT INTO respuestas (ticket_id, usuario_id, mensaje, es_interna) VALUES (?, ?, ?, ?)';
    db.query(sql, [req.params.id, req.session.user.id, mensaje, esInterna], (err) => {
        if (err) return res.status(500).send(err.message);
        res.json({ success: true });
    });
});

// ACTUALIZAR ESTADO (Admin)
app.put('/api/tickets/:id', (req, res) => {
    if (!req.session.user || req.session.user.rol !== 'admin') return res.status(403).json({error:'Denegado'});

    const { estado, prioridad } = req.body;
    const sql = 'UPDATE tickets SET estado = ?, prioridad = ? WHERE id = ?';
    db.query(sql, [estado, prioridad, req.params.id], (err) => {
        if(err) return res.status(500).send(err.message);
        
        db.query('INSERT INTO logs (usuario_id, accion) VALUES (?, ?)', 
            [req.session.user.id, `Actualizó Ticket #${req.params.id} -> ${estado}`]);

        res.json({ success: true });
    });
});

// API LOGS
app.get('/api/logs', (req, res) => {
    if (!req.session.user || req.session.user.rol !== 'admin') return res.status(403).send('Denegado');
    
    const sql = `SELECT l.*, u.nombre FROM logs l 
                 LEFT JOIN usuarios u ON l.usuario_id = u.id 
                 ORDER BY l.fecha DESC LIMIT 50`;
    db.query(sql, (err, r) => {
        if(err) return res.status(500).send(err.message);
        res.json(r);
    });
});

// API SEGURIDAD (Active Users)
app.get('/api/security/active', (req, res) => {
    if (!req.session.user || req.session.user.rol !== 'admin') return res.status(403).send('Denegado');
    
    const sql = `SELECT u.nombre, u.email, MAX(l.fecha) as ultima_actividad
                 FROM logs l 
                 JOIN usuarios u ON l.usuario_id = u.id 
                 GROUP BY u.id, u.nombre, u.email
                 ORDER BY ultima_actividad DESC LIMIT 10`;
    db.query(sql, (err, r) => {
        if(err) return res.status(500).send(err.message);
        res.json(r);
    });
});

// INICIAR SERVIDOR
// Escucha en 0.0.0.0 para que sea visible desde la red o internet
app.listen(PORT, '0.0.0.0', () => {
    console.log(`>>> 🚀 OMNINEXUS CORRIENDO EN PUERTO: ${PORT}`);
});