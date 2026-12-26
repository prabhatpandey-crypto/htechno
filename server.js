const express = require('express');
const session = require('express-session');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const multer = require('multer');
const db = require('./database');
const { hashPassword, verifyPassword } = require('./auth');

const app = express();
const PORT = process.env.PORT || 3000;
const uploadsDir = path.resolve(__dirname, 'uploads');
fs.mkdirSync(uploadsDir, { recursive: true });

function safeUnlinkUpload(filePath) {
  if (!filePath) return;
  const resolved = path.resolve(__dirname, filePath.replace(/^\/+/, ''));
  if (resolved.startsWith(uploadsDir + path.sep) && fs.existsSync(resolved)) {
    fs.unlinkSync(resolved);
  }
}

const upload = multer({
  storage: multer.diskStorage({
    destination: (_, __, cb) => cb(null, uploadsDir),
    filename: (_, file, cb) =>
      cb(null, `${Date.now()}-${crypto.randomBytes(5).toString('hex')}${path.extname(file.originalname).slice(0, 12)}`)
  }),
  limits: { fileSize: 25 * 1024 * 1024 }
});

app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true }));

if (process.env.NODE_ENV === 'production' && !process.env.SESSION_SECRET) {
  throw new Error('SESSION_SECRET must be set in production. Generate a long random secret before deployment.');
}

app.set('trust proxy', 1);
app.use(session({
  name: 'technoclub.sid',
  secret: process.env.SESSION_SECRET || 'local-development-only-change-this-secret',
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 1000 * 60 * 60 * 8
  }
}));

app.use('/uploads', express.static(uploadsDir));
app.use(express.static(path.join(__dirname, 'public')));

// Additive tables
db.exec(`
CREATE TABLE IF NOT EXISTS chat_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER,
  message TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE SET NULL
);
CREATE TABLE IF NOT EXISTS activity_reviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  activity_id INTEGER,
  user_id INTEGER,
  what_learned TEXT DEFAULT '',
  next_steps TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(activity_id) REFERENCES activities(id) ON DELETE CASCADE,
  FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE SET NULL
);
CREATE TABLE IF NOT EXISTS purchases (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  supplier TEXT NOT NULL,
  invoice_number TEXT DEFAULT '',
  invoice_date TEXT DEFAULT '',
  purchase_date TEXT DEFAULT '',
  total REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending',
  verified INTEGER NOT NULL DEFAULT 0,
  received INTEGER NOT NULL DEFAULT 0,
  invoice_path TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  created_by INTEGER,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(created_by) REFERENCES users(id) ON DELETE SET NULL
);
CREATE TABLE IF NOT EXISTS purchase_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  purchase_id INTEGER NOT NULL,
  item_name TEXT NOT NULL,
  quantity INTEGER NOT NULL DEFAULT 1,
  unit_price REAL NOT NULL DEFAULT 0,
  inventory_item_id INTEGER,
  FOREIGN KEY(purchase_id) REFERENCES purchases(id) ON DELETE CASCADE,
  FOREIGN KEY(inventory_item_id) REFERENCES inventory_items(id) ON DELETE SET NULL
);
CREATE TABLE IF NOT EXISTS borrowings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  item_name TEXT NOT NULL,
  quantity INTEGER NOT NULL DEFAULT 1,
  borrower TEXT NOT NULL,
  borrower_user_id INTEGER,
  due_date TEXT DEFAULT '',
  returned INTEGER NOT NULL DEFAULT 0,
  returned_at TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  created_by INTEGER,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(borrower_user_id) REFERENCES users(id) ON DELETE SET NULL,
  FOREIGN KEY(created_by) REFERENCES users(id) ON DELETE SET NULL
);
CREATE TABLE IF NOT EXISTS maintenance_records (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  item_name TEXT NOT NULL,
  issue TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  assigned_to TEXT DEFAULT '',
  cost REAL NOT NULL DEFAULT 0,
  notes TEXT DEFAULT '',
  created_by INTEGER,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  resolved_at TEXT DEFAULT '',
  FOREIGN KEY(created_by) REFERENCES users(id) ON DELETE SET NULL
);
CREATE TABLE IF NOT EXISTS tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  description TEXT DEFAULT '',
  assigned_to TEXT DEFAULT '',
  due_date TEXT DEFAULT '',
  priority TEXT NOT NULL DEFAULT 'normal',
  status TEXT NOT NULL DEFAULT 'open',
  created_by INTEGER,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  completed_at TEXT DEFAULT '',
  FOREIGN KEY(created_by) REFERENCES users(id) ON DELETE SET NULL
);
`);

const PERMISSIONS = {
  inventory: 'Inventory Manager',
  purchases: 'Purchase Manager',
  activities: 'Activity Coordinator',
  projects: 'Project Manager',
  community: 'Community Moderator',
  learning: 'Learning Coordinator',
  borrowing: 'Borrowing Manager',
  tasks: 'Task Manager',
  maintenance: 'Maintenance Manager'
};

db.exec(`
CREATE TABLE IF NOT EXISTS user_permissions (
  user_id INTEGER NOT NULL,
  permission TEXT NOT NULL,
  granted_by INTEGER,
  granted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, permission),
  FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY(granted_by) REFERENCES users(id) ON DELETE SET NULL
);
CREATE TABLE IF NOT EXISTS app_migrations (
  name TEXT PRIMARY KEY,
  applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
`);

if (!db.prepare("SELECT name FROM app_migrations WHERE name='granular-permissions-v1'").get()) {
  const legacyMemberIds = db.prepare("SELECT id FROM users WHERE role='member'").all();
  const grantLegacy = db.prepare('INSERT OR IGNORE INTO user_permissions(user_id, permission) VALUES(?, ?)');
  for (const member of legacyMemberIds) {
    for (const key of Object.keys(PERMISSIONS)) grantLegacy.run(member.id, key);
  }
  db.prepare("INSERT INTO app_migrations(name) VALUES('granular-permissions-v1')").run();
}

function permissionsForUser(userId) {
  return db.prepare('SELECT permission FROM user_permissions WHERE user_id=? ORDER BY permission').all(userId).map(row => row.permission);
}
function requirePermission(permission) {
  return (req, res, next) => {
    if (req.user.role === 'admin' || permissionsForUser(req.user.id).includes(permission)) return next();
    return res.status(403).json({ error: `Permission required: ${PERMISSIONS[permission] || permission}. Ask an Admin to grant it.` });
  };
}
function requireAnyPermission(permissions) {
  return (req, res, next) => {
    if (req.user.role === 'admin' || permissions.some(p => permissionsForUser(req.user.id).includes(p))) return next();
    return res.status(403).json({ error: 'You do not have permission to perform this action.' });
  };
}
function currentUser(req) {
  if (!req.session.userId) return null;
  return db.prepare('SELECT id, username, role, active FROM users WHERE id=? AND active=1').get(req.session.userId) || null;
}
function requireLogin(req, res, next) {
  const user = currentUser(req);
  if (!user) return res.status(401).json({ error: 'Please sign in again.' });
  req.user = user;
  next();
}
function requireAdmin(req, res, next) {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Admin access required.' });
  next();
}
function numOrNull(v) {
  return v === '' || v === undefined || v === null ? null : Number(v);
}
function insertChange(area, changeText, userId, oldValue = '', newValue = '', reason = '') {
  db.prepare('INSERT INTO changes(area,change_text,old_value,new_value,reason,proposed_by,status) VALUES(?,?,?,?,?,?,?)')
    .run(area, changeText, String(oldValue ?? ''), String(newValue ?? ''), reason, userId, 'approved');
}

async function seedAdmin() {
  const exists = db.prepare("SELECT id FROM users WHERE role='admin' LIMIT 1").get();
  if (!exists) {
    const passwordHash = await hashPassword(process.env.ADMIN_PASSWORD || 'admin123');
    db.prepare('INSERT INTO users(username,password_hash,role) VALUES(?,?,?)').run('admin', passwordHash, 'admin');
    console.log('Initial admin created: username admin / password admin123 (change it after first login).');
  }
}

app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'public', 'login.html')));
app.get('/dashboard.html', (req, res) => res.sendFile(path.join(__dirname, 'public', 'dashboard.html')));

app.post('/api/login', async (req, res) => {
  const username = String(req.body.username || '').trim();
  const password = String(req.body.password || '');
  if (!username || !password) return res.status(400).json({ error: 'Username and password are required.' });
  const user = db.prepare('SELECT * FROM users WHERE username=? AND active=1').get(username);
  if (!user || !(await verifyPassword(password, user.password_hash))) {
    return res.status(401).json({ error: 'Incorrect username or password.' });
  }
  req.session.regenerate(err => {
    if (err) return res.status(500).json({ error: 'Could not start a secure session. Please try again.' });
    req.session.userId = user.id;
    req.session.save(saveErr => {
      if (saveErr) return res.status(500).json({ error: 'Could not save your session. Please try again.' });
      res.json({ success: true, user: { id: user.id, username: user.username, role: user.role } });
    });
  });
});

// PUBLIC SIGN UP: lets anyone create their own ID & password as a 'student'
app.post('/api/register', async (req, res) => {
  const username = String(req.body.username || '').trim();
  const password = String(req.body.password || '');

  if (!username || username.length < 3) {
    return res.status(400).json({ error: 'Username must be at least 3 characters.' });
  }
  if (password.length < 8) {
    return res.status(400).json({ error: 'Password must be at least 8 characters.' });
  }

  try {
    const passwordHash = await hashPassword(password);
    const info = db.prepare('INSERT INTO users(username, password_hash, role, active) VALUES(?, ?, ?, 1)')
      .run(username, passwordHash, 'student');

    req.session.regenerate(err => {
      if (err) return res.status(500).json({ error: 'Account created, but could not start session. Please sign in.' });
      req.session.userId = info.lastInsertRowid;
      req.session.save(saveErr => {
        if (saveErr) return res.status(500).json({ error: 'Account created, please sign in.' });
        res.json({ success: true, user: { id: info.lastInsertRowid, username, role: 'student' } });
      });
    });
  } catch (e) {
    if (e.message && e.message.includes('UNIQUE')) {
      return res.status(409).json({ error: 'That username is already taken. Choose another one.' });
    }
    res.status(500).json({ error: 'Could not create account. Please try again.' });
  }
});

app.get('/api/me', requireLogin, (req, res) => {
  res.json({
    user: {
      id: req.user.id,
      username: req.user.username,
      role: req.user.role,
      permissions: permissionsForUser(req.user.id)
    }
  });
});
app.post('/api/logout', (req, res) => req.session.destroy(() => res.json({ success: true })));

app.get('/api/dashboard', requireLogin, (req, res) => {
  const count = (sql) => db.prepare(sql).get().n;
  res.json({
    projects: count('SELECT COUNT(*) n FROM projects'),
    items: count("SELECT COUNT(*) n FROM inventory_items WHERE TRIM(name)<>''"),
    resources: count('SELECT COUNT(*) n FROM resources'),
    activities: count('SELECT COUNT(*) n FROM activities'),
    requests: count("SELECT COUNT(*) n FROM requests WHERE status IN ('pending','open')"),
    changes: count("SELECT COUNT(*) n FROM changes WHERE status='pending'"),
    recentActivities: db.prepare('SELECT a.*, p.name project_name FROM activities a LEFT JOIN projects p ON p.id=a.project_id ORDER BY a.date DESC, a.id DESC LIMIT 5').all()
  });
});

// Projects
app.get('/api/projects', requireLogin, (req, res) => {
  res.json(db.prepare(`SELECT p.*,
    (SELECT COUNT(*) FROM inventory_items i WHERE i.project_id=p.id) item_count,
    (SELECT COUNT(*) FROM resources r WHERE r.project_id=p.id) resource_count
    FROM projects p ORDER BY p.name`).all());
});

app.post('/api/projects', requireLogin, requirePermission('projects'), (req, res) => {
  const name = String(req.body.name || '').trim();
  if (!name) return res.status(400).json({ error: 'Project name is required.' });
  try {
    const info = db.prepare('INSERT INTO projects(name,description) VALUES(?,?)').run(name, req.body.description || '');
    insertChange('Projects', `Created project: ${name}`, req.user.id);
    res.json({ id: info.lastInsertRowid });
  } catch (e) {
    res.status(400).json({ error: e.message.includes('UNIQUE') ? 'A project with that name already exists.' : 'Could not create project.' });
  }
});

app.get('/api/projects/:id', requireLogin, (req, res) => {
  const project = db.prepare('SELECT * FROM projects WHERE id=?').get(req.params.id);
  if (!project) return res.status(404).json({ error: 'Project not found.' });
  project.items = db.prepare('SELECT * FROM inventory_items WHERE project_id=? ORDER BY name').all(project.id);
  project.resources = db.prepare('SELECT * FROM resources WHERE project_id=? ORDER BY created_at DESC').all(project.id);
  res.json(project);
});

app.put('/api/projects/:id', requireLogin, requirePermission('projects'), (req, res) => {
  const name = String(req.body.name || '').trim();
  if (!name) return res.status(400).json({ error: 'Project name is required.' });
  db.prepare('UPDATE projects SET name=?,description=? WHERE id=?').run(name, req.body.description || '', req.params.id);
  insertChange('Projects', `Updated project: ${name}`, req.user.id);
  res.json({ success: true });
});

app.post('/api/projects/:id/inventory', requireLogin, requirePermission('projects'), requirePermission('inventory'), (req, res) => {
  const projectId = Number(req.params.id);
  const itemId = Number(req.body.item_id);
  if (!db.prepare('SELECT id FROM projects WHERE id=?').get(projectId)) return res.status(404).json({ error: 'Project not found.' });
  if (!db.prepare('SELECT id FROM inventory_items WHERE id=?').get(itemId)) return res.status(404).json({ error: 'Inventory item not found.' });
  db.prepare('UPDATE inventory_items SET project_id=? WHERE id=?').run(projectId, itemId);
  insertChange('Projects', `Linked inventory item #${itemId} to project #${projectId}`, req.user.id);
  res.json({ success: true });
});

app.delete('/api/projects/:id/inventory/:itemId', requireLogin, requirePermission('projects'), requirePermission('inventory'), (req, res) => {
  const projectId = Number(req.params.id);
  const itemId = Number(req.params.itemId);
  const result = db.prepare('UPDATE inventory_items SET project_id=NULL WHERE id=? AND project_id=?').run(itemId, projectId);
  if (!result.changes) return res.status(404).json({ error: 'That inventory item is not linked to this project.' });
  insertChange('Projects', `Unlinked inventory item #${itemId} from project #${projectId}`, req.user.id);
  res.json({ success: true });
});

app.delete('/api/projects/:id', requireLogin, requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const project = db.prepare('SELECT id,name FROM projects WHERE id=?').get(id);
  if (!project) return res.status(404).json({ error: 'Project not found.' });
  const files = db.prepare('SELECT file_path FROM resources WHERE project_id=? AND file_path IS NOT NULL').all(id);
  const tx = db.transaction(() => {
    db.prepare('UPDATE inventory_items SET project_id=NULL WHERE project_id=?').run(id);
    db.prepare('DELETE FROM resources WHERE project_id=?').run(id);
    db.prepare('DELETE FROM projects WHERE id=?').run(id);
  });
  try {
    tx();
    for (const f of files) safeUnlinkUpload(f.file_path);
    insertChange('Projects', `Deleted project: ${project.name}`, req.user.id);
    res.json({ success: true });
  } catch (err) {
    console.error('Project deletion failed:', err);
    res.status(500).json({ error: 'Could not delete project.' });
  }
});

// Inventory
app.get('/api/inventory', requireLogin, (req, res) => {
  if (req.user.role === 'student') return res.status(403).json({ error: 'Students do not have inventory access.' });
  const q = `%${String(req.query.q || '').trim()}%`;
  res.json(db.prepare(`SELECT i.*, p.name project_name FROM inventory_items i LEFT JOIN projects p ON p.id=i.project_id
    WHERE i.name LIKE ? OR i.description LIKE ? OR i.box LIKE ? OR i.location LIKE ? OR COALESCE(p.name,'') LIKE ? ORDER BY i.name`).all(q, q, q, q, q));
});

app.post('/api/inventory', requireLogin, requirePermission('inventory'), (req, res) => {
  const name = String(req.body.name || '').trim();
  if (!name) return res.status(400).json({ error: 'Item name is required.' });
  const info = db.prepare('INSERT INTO inventory_items(name,quantity,required_quantity,description,box,location,project_id) VALUES(?,?,?,?,?,?,?)')
    .run(name, String(req.body.quantity ?? ''), String(req.body.required_quantity ?? ''), req.body.description || '', req.body.box || '', req.body.location || '', numOrNull(req.body.project_id));
  insertChange('Inventory', `Added inventory item: ${name}`, req.user.id);
  res.json({ id: info.lastInsertRowid });
});

app.put('/api/inventory/:id', requireLogin, requirePermission('inventory'), (req, res) => {
  const name = String(req.body.name || '').trim();
  if (!name) return res.status(400).json({ error: 'Item name is required.' });
  db.prepare('UPDATE inventory_items SET name=?,quantity=?,required_quantity=?,description=?,box=?,location=?,project_id=? WHERE id=?')
    .run(name, String(req.body.quantity ?? ''), String(req.body.required_quantity ?? ''), req.body.description || '', req.body.box || '', req.body.location || '', numOrNull(req.body.project_id), req.params.id);
  insertChange('Inventory', `Updated inventory item: ${name}`, req.user.id);
  res.json({ success: true });
});

app.delete('/api/inventory/:id', requireLogin, requirePermission('inventory'), (req, res) => {
  db.prepare('DELETE FROM inventory_items WHERE id=?').run(req.params.id);
  insertChange('Inventory', `Deleted inventory item #${req.params.id}`, req.user.id);
  res.json({ success: true });
});

// Resources
app.get('/api/resources', requireLogin, (req, res) => {
  const projectId = req.query.project_id;
  const rows = projectId
    ? db.prepare('SELECT r.*,p.name project_name,i.name item_name FROM resources r LEFT JOIN projects p ON p.id=r.project_id LEFT JOIN inventory_items i ON i.id=r.inventory_item_id WHERE r.project_id=? ORDER BY r.id DESC').all(projectId)
    : db.prepare('SELECT r.*,p.name project_name,i.name item_name FROM resources r LEFT JOIN projects p ON p.id=r.project_id LEFT JOIN inventory_items i ON i.id=r.inventory_item_id ORDER BY r.id DESC').all();
  res.json(rows);
});

app.post('/api/resources', requireLogin, requirePermission('projects'), upload.single('file'), (req, res) => {
  const b = req.body;
  const name = String(b.name || req.file?.originalname || '').trim();
  if (!name) {
    if (req.file) fs.unlinkSync(req.file.path);
    return res.status(400).json({ error: 'Resource name is required.' });
  }
  const info = db.prepare('INSERT INTO resources(name,part,type,file_name,file_path,url,description,project_id,inventory_item_id) VALUES(?,?,?,?,?,?,?,?,?)')
    .run(name, b.part || 'Other', b.type || (req.file ? 'file' : 'link'), req.file?.originalname || null, req.file ? `/uploads/${path.basename(req.file.path)}` : null, b.url || null, b.description || '', numOrNull(b.project_id), numOrNull(b.inventory_item_id));
  insertChange('Resources', `Added resource: ${name}`, req.user.id);
  res.json({ id: info.lastInsertRowid });
});

app.delete('/api/resources/:id', requireLogin, requirePermission('projects'), (req, res) => {
  const row = db.prepare('SELECT * FROM resources WHERE id=?').get(req.params.id);
  safeUnlinkUpload(row?.file_path);
  db.prepare('DELETE FROM resources WHERE id=?').run(req.params.id);
  insertChange('Resources', `Deleted resource #${req.params.id}`, req.user.id);
  res.json({ success: true });
});

// Activities
app.get('/api/activities', requireLogin, (req, res) => {
  res.json(db.prepare('SELECT a.*,p.name project_name FROM activities a LEFT JOIN projects p ON p.id=a.project_id ORDER BY a.date DESC,a.id DESC').all());
});

app.post('/api/activities', requireLogin, requirePermission('activities'), (req, res) => {
  const b = req.body;
  if (!String(b.topic || '').trim()) return res.status(400).json({ error: 'Activity topic is required.' });
  const info = db.prepare('INSERT INTO activities(type,topic,given_by,student,project_id,date,start_time,end_time,mode,location_details) VALUES(?,?,?,?,?,?,?,?,?,?)')
    .run(b.type || '', b.topic, b.given_by || '', b.student || '', numOrNull(b.project_id), b.date || '', b.start_time || '', b.end_time || '', b.mode || '', b.location_details || '');
  insertChange('Activities', `Added activity: ${b.topic}`, req.user.id);
  res.json({ id: info.lastInsertRowid });
});

app.delete('/api/activities/:id', requireLogin, requirePermission('activities'), (req, res) => {
  db.prepare('DELETE FROM activities WHERE id=?').run(req.params.id);
  insertChange('Activities', `Deleted activity #${req.params.id}`, req.user.id);
  res.json({ success: true });
});

app.post('/api/activities/:id/reviews', requireLogin, (req, res) => {
  db.prepare('INSERT INTO activity_reviews(activity_id,user_id,what_learned,next_steps) VALUES(?,?,?,?)')
    .run(req.params.id, req.user.id, req.body.what_learned || '', req.body.next_steps || '');
  res.json({ success: true });
});

// Requests
app.get('/api/requests', requireLogin, (req, res) => {
  const isStaff = req.user.role === 'admin' || req.user.role === 'member';
  const sql = isStaff
    ? 'SELECT r.*,u.username requested_by_name FROM requests r LEFT JOIN users u ON u.id=r.requested_by ORDER BY r.id DESC'
    : 'SELECT r.*,u.username requested_by_name FROM requests r LEFT JOIN users u ON u.id=r.requested_by WHERE r.requested_by=? ORDER BY r.id DESC';
  res.json(isStaff ? db.prepare(sql).all() : db.prepare(sql).all(req.user.id));
});

app.post('/api/requests', requireLogin, (req, res) => {
  const b = req.body;
  if (!String(b.item_name || '').trim()) return res.status(400).json({ error: 'Item name is required.' });
  const info = db.prepare('INSERT INTO requests(item_name,requested_quantity,reason,requested_by) VALUES(?,?,?,?)')
    .run(b.item_name, String(b.requested_quantity || ''), b.reason || '', req.user.id);
  res.json({ id: info.lastInsertRowid });
});

app.patch('/api/requests/:id', requireLogin, requireAnyPermission(['inventory', 'purchases', 'borrowing']), (req, res) => {
  const status = String(req.body.status || '').toLowerCase();
  if (!['pending', 'approved', 'rejected', 'completed', 'open'].includes(status)) {
    return res.status(400).json({ error: 'Invalid request status.' });
  }
  db.prepare('UPDATE requests SET status=? WHERE id=?').run(status, req.params.id);
  insertChange('Requests', `Request #${req.params.id} marked ${status}`, req.user.id);
  res.json({ success: true });
});

// Locations
app.get('/api/locations', requireLogin, (req, res) => {
  res.json(db.prepare(`SELECT COALESCE(NULLIF(TRIM(location),''),'Unspecified') location,
    COALESCE(NULLIF(TRIM(box),''),'Unspecified') box,
    COUNT(*) item_count, GROUP_CONCAT(name,', ') items
    FROM inventory_items WHERE TRIM(name)<>'' GROUP BY location,box ORDER BY location,box`).all());
});

// Community
app.get('/api/questions', requireLogin, (req, res) => {
  res.json(db.prepare(`SELECT q.*,
    CASE WHEN q.show_name='Hide my name' THEN 'Anonymous' ELSE COALESCE(u.username,'Former user') END display_name
    FROM questions q LEFT JOIN users u ON u.id=q.user_id
    WHERE q.visibility='Public' OR q.user_id=? ORDER BY q.id DESC`).all(req.user.id));
});

app.post('/api/questions', requireLogin, (req, res) => {
  const b = req.body;
  if (!String(b.question || '').trim()) return res.status(400).json({ error: 'Question is required.' });
  const info = db.prepare('INSERT INTO questions(question,ask_mode,person,visibility,show_name,context,user_id) VALUES(?,?,?,?,?,?,?)')
    .run(b.question, b.ask_mode || 'Community', b.person || '', b.visibility || 'Public', b.show_name || 'Show my name', b.context || '', req.user.id);
  res.json({ id: info.lastInsertRowid });
});

// Chat
app.get('/api/chat', requireLogin, (req, res) => {
  res.json(db.prepare('SELECT c.id,c.message,c.created_at,u.username FROM chat_messages c LEFT JOIN users u ON u.id=c.user_id ORDER BY c.id DESC LIMIT 100').all().reverse());
});

app.post('/api/chat', requireLogin, (req, res) => {
  const message = String(req.body.message || '').trim();
  if (!message) return res.status(400).json({ error: 'Message is required.' });
  const info = db.prepare('INSERT INTO chat_messages(user_id,message) VALUES(?,?)').run(req.user.id, message.slice(0, 2000));
  res.json({ id: info.lastInsertRowid });
});

// Changes
app.get('/api/changes', requireLogin, (req, res) => {
  res.json(db.prepare('SELECT c.*,u.username proposed_by_name FROM changes c LEFT JOIN users u ON u.id=c.proposed_by ORDER BY c.id DESC LIMIT 300').all());
});

app.post('/api/changes', requireLogin, (req, res) => {
  const b = req.body;
  if (!String(b.area || '').trim() || !String(b.change_text || '').trim()) {
    return res.status(400).json({ error: 'Area and change description are required.' });
  }
  const info = db.prepare('INSERT INTO changes(area,change_text,old_value,new_value,reason,proposed_by,status) VALUES(?,?,?,?,?,?,?)')
    .run(b.area, b.change_text, b.old_value || '', b.new_value || '', b.reason || '', req.user.id, 'pending');
  res.json({ id: info.lastInsertRowid });
});

app.patch('/api/changes/:id', requireLogin, requireAnyPermission(Object.keys(PERMISSIONS)), (req, res) => {
  const status = String(req.body.status || '').toLowerCase();
  if (!['pending', 'approved', 'rejected'].includes(status)) return res.status(400).json({ error: 'Invalid status.' });
  db.prepare('UPDATE changes SET status=?,reviewed_by=? WHERE id=?').run(status, req.user.id, req.params.id);
  res.json({ success: true });
});

// Settings & Users
app.get('/api/settings', requireLogin, (req, res) => {
  const rows = db.prepare('SELECT key,value FROM settings ORDER BY key').all();
  res.json(Object.fromEntries(rows.map(x => [x.key, x.value])));
});

app.put('/api/settings', requireLogin, requireAdmin, (req, res) => {
  const put = db.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value');
  for (const [k, v] of Object.entries(req.body || {})) {
    put.run(String(k).slice(0, 100), String(v).slice(0, 5000));
  }
  res.json({ success: true });
});

app.get('/api/users', requireLogin, requireAdmin, (req, res) => {
  res.json(db.prepare('SELECT id,username,role,active,created_at FROM users ORDER BY username').all()
    .map(user => ({ ...user, permissions: permissionsForUser(user.id) })));
});

app.post('/api/users', requireLogin, requireAdmin, async (req, res) => {
  const username = String(req.body.username || '').trim();
  const password = String(req.body.password || '');
  const role = String(req.body.role || 'student');
  if (!username || password.length < 8 || !['student', 'member', 'admin'].includes(role)) {
    return res.status(400).json({ error: 'Provide a username, password (at least 8 characters), and valid role.' });
  }
  try {
    const hash = await hashPassword(password);
    const info = db.prepare('INSERT INTO users(username,password_hash,role) VALUES(?,?,?)').run(username, hash, role);
    res.json({ id: info.lastInsertRowid });
  } catch (e) {
    res.status(400).json({ error: e.message.includes('UNIQUE') ? 'Username already exists.' : 'Could not create user.' });
  }
});

app.patch('/api/users/:id', requireLogin, requireAdmin, (req, res) => {
  const active = req.body.active ? 1 : 0;
  db.prepare('UPDATE users SET active=? WHERE id=? AND id<>?').run(active, req.params.id, req.user.id);
  res.json({ success: true });
});

app.patch('/api/users/:id/role', requireLogin, requireAdmin, (req, res) => {
  const role = String(req.body.role || '');
  if (!['student', 'member', 'admin'].includes(role)) return res.status(400).json({ error: 'Role must be student, member, or admin.' });
  const id = Number(req.params.id);
  if (id === Number(req.user.id)) return res.status(400).json({ error: 'You cannot change your own role.' });
  const target = db.prepare('SELECT id,role FROM users WHERE id=?').get(id);
  if (!target) return res.status(404).json({ error: 'User not found.' });
  if (target.role === 'admin' && role !== 'admin' && db.prepare("SELECT COUNT(*) count FROM users WHERE role='admin' AND active=1").get().count <= 1) {
    return res.status(400).json({ error: 'Cannot demote the last active administrator.' });
  }
  db.prepare('UPDATE users SET role=? WHERE id=?').run(role, id);
  if (role === 'student') db.prepare('DELETE FROM user_permissions WHERE user_id=?').run(id);
  res.json({ success: true });
});

app.delete('/api/users/:id', requireLogin, requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  if (id === Number(req.user.id)) return res.status(400).json({ error: 'You cannot delete your own account.' });
  const target = db.prepare('SELECT id,role FROM users WHERE id=?').get(id);
  if (!target) return res.status(404).json({ error: 'User not found.' });
  if (target.role === 'admin' && db.prepare("SELECT COUNT(*) count FROM users WHERE role='admin' AND active=1").get().count <= 1) {
    return res.status(400).json({ error: 'Cannot delete the last active administrator.' });
  }
  const tx = db.transaction(() => {
    for (const table of ['chat_messages', 'activity_reviews', 'questions', 'changes', 'tasks', 'purchases']) {
      try {
        db.prepare(`UPDATE ${table} SET user_id=NULL WHERE user_id=?`).run(id);
      } catch {
        try {
          db.prepare(`UPDATE ${table} SET created_by=NULL WHERE created_by=?`).run(id);
        } catch {}
      }
    }
    try { db.prepare('DELETE FROM user_permissions WHERE user_id=?').run(id); } catch {}
    db.prepare('DELETE FROM users WHERE id=?').run(id);
  });
  try {
    tx();
    res.json({ success: true });
  } catch {
    res.status(400).json({ error: 'Could not delete this user because existing records depend on the account. Disable the account instead.' });
  }
});

app.put('/api/users/:id/permissions', requireLogin, requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) return res.status(400).json({ error: 'Invalid user ID.' });
  const target = db.prepare('SELECT id, username, role FROM users WHERE id=?').get(id);
  if (!target) return res.status(404).json({ error: 'User not found.' });
  if (target.role === 'admin') return res.status(400).json({ error: 'Admins automatically have full access; individual permissions are not needed.' });
  if (!Array.isArray(req.body.permissions)) return res.status(400).json({ error: 'Permissions must be a list.' });
  const requested = [...new Set(req.body.permissions.map(v => String(v)))];
  const invalid = requested.filter(key => !Object.hasOwn(PERMISSIONS, key));
  if (invalid.length) return res.status(400).json({ error: `Unknown permission: ${invalid.join(', ')}` });
  db.transaction(() => {
    db.prepare('DELETE FROM user_permissions WHERE user_id=?').run(id);
    const grant = db.prepare('INSERT INTO user_permissions(user_id, permission, granted_by) VALUES(?,?,?)');
    for (const permission of requested) grant.run(id, permission, req.user.id);
    insertChange('Permissions', `Updated permissions for ${target.username}`, req.user.id, '', requested.join(', '));
  })();
  res.json({ success: true, permissions: requested });
});

// Purchases
app.get('/api/purchases', requireLogin, requirePermission('purchases'), (req, res) => {
  const rows = db.prepare(`SELECT p.*,u.username created_by_name,
    (SELECT COUNT(*) FROM purchase_items pi WHERE pi.purchase_id=p.id) item_count
    FROM purchases p LEFT JOIN users u ON u.id=p.created_by ORDER BY p.id DESC`).all();
  res.json(rows.map(p => ({ ...p, items: db.prepare('SELECT * FROM purchase_items WHERE purchase_id=? ORDER BY id').all(p.id) })));
});

app.post('/api/purchases', requireLogin, requirePermission('purchases'), upload.single('invoice'), (req, res) => {
  const b = req.body;
  let items = [];
  try { items = JSON.parse(b.items || '[]'); } catch { return res.status(400).json({ error: 'Items must be valid JSON.' }); }
  const supplier = String(b.supplier || '').trim();
  if (!supplier || !items.length) return res.status(400).json({ error: 'Supplier and at least one invoice item are required.' });
  if (items.some(i => !String(i.item_name || '').trim() || !(Number(i.quantity) > 0) || Number(i.unit_price) < 0)) {
    return res.status(400).json({ error: 'Each invoice item needs a name, positive quantity and non-negative price.' });
  }
  const total = items.reduce((n, i) => n + Number(i.quantity) * Number(i.unit_price), 0);
  const tx = db.transaction(() => {
    const id = db.prepare('INSERT INTO purchases(supplier,invoice_number,invoice_date,purchase_date,total,invoice_path,notes,created_by) VALUES(?,?,?,?,?,?,?,?)')
      .run(supplier, b.invoice_number || '', b.invoice_date || '', b.purchase_date || '', total, req.file ? '/uploads/' + req.file.filename : '', b.notes || '', req.user.id).lastInsertRowid;
    const add = db.prepare('INSERT INTO purchase_items(purchase_id,item_name,quantity,unit_price,inventory_item_id) VALUES(?,?,?,?,?)');
    for (const i of items) add.run(id, String(i.item_name).trim(), Number(i.quantity), Number(i.unit_price), i.inventory_item_id ? Number(i.inventory_item_id) : null);
    insertChange('Purchases', `Purchase #${id} created`, req.user.id, '', total, 'Invoice awaiting review');
    return id;
  });
  res.json({ id: tx(), total });
});

app.patch('/api/purchases/:id', requireLogin, requirePermission('purchases'), (req, res) => {
  const id = Number(req.params.id);
  const p = db.prepare('SELECT * FROM purchases WHERE id=?').get(id);
  if (!p) return res.status(404).json({ error: 'Purchase not found.' });
  const b = req.body;
  if (b.status !== undefined) {
    if (!['pending', 'approved', 'rejected'].includes(b.status)) return res.status(400).json({ error: 'Invalid approval status.' });
    db.prepare('UPDATE purchases SET status=? WHERE id=?').run(b.status, id);
  }
  if (b.verified !== undefined) db.prepare('UPDATE purchases SET verified=? WHERE id=?').run(b.verified ? 1 : 0, id);
  insertChange('Purchases', `Purchase #${id} updated`, req.user.id, p.status, b.status || p.status, 'Purchase workflow update');
  res.json({ success: true });
});

app.post('/api/purchases/:id/receive', requireLogin, requirePermission('purchases'), (req, res) => {
  const id = Number(req.params.id);
  const p = db.prepare('SELECT * FROM purchases WHERE id=?').get(id);
  if (!p) return res.status(404).json({ error: 'Purchase not found.' });
  if (p.received) return res.status(409).json({ error: 'This purchase was already marked received; stock was not changed again.' });
  if (p.status !== 'approved' || !p.verified) return res.status(400).json({ error: 'Approve and verify the invoice before marking goods received.' });
  const items = db.prepare('SELECT * FROM purchase_items WHERE purchase_id=?').all(id);
  const tx = db.transaction(() => {
    for (const i of items) {
      const inv = i.inventory_item_id
        ? db.prepare('SELECT id, quantity FROM inventory_items WHERE id=?').get(i.inventory_item_id)
        : db.prepare('SELECT id, quantity FROM inventory_items WHERE lower(name)=lower(?)').get(i.item_name);
      if (inv) {
        const currentQty = Number(inv.quantity);
        const updatedQty = Number.isFinite(currentQty) ? String(currentQty + Number(i.quantity)) : `${inv.quantity}+${i.quantity}`;
        db.prepare('UPDATE inventory_items SET quantity=? WHERE id=?').run(updatedQty, inv.id);
      } else {
        db.prepare("INSERT INTO inventory_items(name,quantity,required_quantity,box,location,description) VALUES(?,?, '0', '', '', ?)")
          .run(i.item_name, String(i.quantity), `Added from purchase #${id}`);
      }
    }
    db.prepare('UPDATE purchases SET received=1 WHERE id=?').run(id);
    insertChange('Inventory', `Stock received for purchase #${id}`, req.user.id);
  });
  tx();
  res.json({ success: true });
});

// Borrowing
app.get('/api/borrowings', requireLogin, requirePermission('borrowing'), (req, res) => {
  res.json(db.prepare('SELECT b.*,u.username created_by_name FROM borrowings b LEFT JOIN users u ON u.id=b.created_by ORDER BY b.returned,b.id DESC').all());
});

app.post('/api/borrowings', requireLogin, requirePermission('borrowing'), (req, res) => {
  const b = req.body;
  if (!String(b.item_name || '').trim() || !String(b.borrower || '').trim() || !(Number(b.quantity) > 0)) {
    return res.status(400).json({ error: 'Item, borrower and positive quantity are required.' });
  }
  const id = db.prepare('INSERT INTO borrowings(item_name,quantity,borrower,due_date,notes,created_by) VALUES(?,?,?,?,?,?)')
    .run(b.item_name, Number(b.quantity), b.borrower, b.due_date || '', b.notes || '', req.user.id).lastInsertRowid;
  insertChange('Borrowing', `Borrowing #${id} recorded`, req.user.id);
  res.json({ id });
});

app.patch('/api/borrowings/:id/return', requireLogin, requirePermission('borrowing'), (req, res) => {
  const b = db.prepare('SELECT * FROM borrowings WHERE id=?').get(req.params.id);
  if (!b) return res.status(404).json({ error: 'Borrowing not found.' });
  if (!b.returned) db.prepare('UPDATE borrowings SET returned=1,returned_at=CURRENT_TIMESTAMP WHERE id=?').run(b.id);
  insertChange('Borrowing', `Borrowing #${b.id} marked returned`, req.user.id);
  res.json({ success: true });
});

// Maintenance
app.get('/api/maintenance', requireLogin, requirePermission('maintenance'), (req, res) => {
  res.json(db.prepare('SELECT m.*,u.username created_by_name FROM maintenance_records m LEFT JOIN users u ON u.id=m.created_by ORDER BY m.id DESC').all());
});

app.post('/api/maintenance', requireLogin, requirePermission('maintenance'), (req, res) => {
  const b = req.body;
  if (!String(b.item_name || '').trim() || !String(b.issue || '').trim()) {
    return res.status(400).json({ error: 'Item and issue are required.' });
  }
  const id = db.prepare('INSERT INTO maintenance_records(item_name,issue,assigned_to,cost,notes,created_by) VALUES(?,?,?,?,?,?)')
    .run(b.item_name, b.issue, b.assigned_to || '', Math.max(0, Number(b.cost) || 0), b.notes || '', req.user.id).lastInsertRowid;
  insertChange('Maintenance', `Maintenance record #${id} created`, req.user.id);
  res.json({ id });
});

app.patch('/api/maintenance/:id', requireLogin, requirePermission('maintenance'), (req, res) => {
  const status = String(req.body.status || 'open');
  if (!['open', 'in_progress', 'resolved'].includes(status)) return res.status(400).json({ error: 'Invalid maintenance status.' });
  db.prepare("UPDATE maintenance_records SET status=?,resolved_at=CASE WHEN ?='resolved' THEN CURRENT_TIMESTAMP ELSE '' END WHERE id=?").run(status, status, req.params.id);
  res.json({ success: true });
});

// Tasks
app.get('/api/tasks', requireLogin, requirePermission('tasks'), (req, res) => {
  res.json(db.prepare("SELECT t.*,u.username created_by_name FROM tasks t LEFT JOIN users u ON u.id=t.created_by ORDER BY CASE priority WHEN 'high' THEN 0 WHEN 'normal' THEN 1 ELSE 2 END,t.id DESC").all());
});

app.post('/api/tasks', requireLogin, requirePermission('tasks'), (req, res) => {
  const b = req.body;
  if (!String(b.title || '').trim()) return res.status(400).json({ error: 'Task title is required.' });
  const id = db.prepare('INSERT INTO tasks(title,description,assigned_to,due_date,priority,created_by) VALUES(?,?,?,?,?,?)')
    .run(b.title, b.description || '', b.assigned_to || '', b.due_date || '', ['low', 'normal', 'high'].includes(b.priority) ? b.priority : 'normal', req.user.id).lastInsertRowid;
  insertChange('Tasks', `Task #${id} created`, req.user.id);
  res.json({ id });
});

app.patch('/api/tasks/:id', requireLogin, requirePermission('tasks'), (req, res) => {
  const status = String(req.body.status || 'open');
  if (!['open', 'in_progress', 'completed'].includes(status)) return res.status(400).json({ error: 'Invalid task status.' });
  db.prepare("UPDATE tasks SET status=?,completed_at=CASE WHEN ?='completed' THEN CURRENT_TIMESTAMP ELSE '' END WHERE id=?").run(status, status, req.params.id);
  res.json({ success: true });
});

// Assistant
app.post('/api/assistant', requireLogin, (req, res) => {
  const prompt = String(req.body.message || '').trim();
  if (!prompt) return res.status(400).json({ error: 'Write a question first.' });
  const key = process.env.OPENAI_API_KEY;
  if (!key) {
    const low = prompt.toLowerCase();
    let answer = 'I can help with Technoclub projects, components, activities and learning. Add an OPENAI_API_KEY to the server environment to enable AI-powered replies.';
    if (/low stock|stock|inventory/.test(low)) {
      const rows = db.prepare("SELECT name,quantity,required_quantity FROM inventory_items WHERE CAST(quantity AS REAL) < CAST(required_quantity AS REAL) AND TRIM(required_quantity) <> '' ORDER BY name LIMIT 15").all();
      answer = rows.length
        ? 'Low-stock items:\n' + rows.map(x => `• ${x.name}: ${x.quantity} available; ${x.required_quantity} required`).join('\n')
        : 'No items are currently below their required quantity.';
    } else if (/activity|learn|recommend/.test(low)) {
      const rows = db.prepare('SELECT topic,type,date FROM activities ORDER BY date DESC LIMIT 5').all();
      answer = rows.length
        ? 'Recent activities to review:\n' + rows.map(x => `• ${x.topic} (${x.type || 'activity'}, ${x.date || 'date not set'})`).join('\n')
        : 'No activities recorded yet. Ask a coordinator to add workshops or practical sessions.';
    }
    return res.json({ answer, mode: 'local' });
  }
  fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: process.env.OPENAI_MODEL || 'gpt-4o-mini',
      messages: [
        { role: 'system', content: 'You are the Technoclub learning and project assistant. Be helpful, safe, concise, and do not claim access to records unless included in the prompt.' },
        { role: 'user', content: prompt }
      ],
      temperature: 0.4
    })
  })
    .then(async r => {
      const d = await r.json();
      if (!r.ok) return res.status(502).json({ error: d.error?.message || 'AI provider request failed.' });
      res.json({ answer: d.choices?.[0]?.message?.content || 'No answer returned.', mode: 'ai' });
    })
    .catch(() => res.status(502).json({ error: 'Could not reach the AI provider.' }));
});

app.get('/api/learning/recommendations', requireLogin, (req, res) => {
  const reviews = db.prepare('SELECT COUNT(*) count FROM activity_reviews WHERE user_id=?').get(req.user.id).count;
  const activities = db.prepare('SELECT topic,type,date FROM activities ORDER BY date DESC LIMIT 5').all();
  res.json({
    reviews,
    recommendations: activities.map(a => ({
      title: a.topic,
      reason: `Review this ${a.type || 'activity'} and record what you learned.`,
      date: a.date || ''
    }))
  });
});

app.post('/api/change-password', requireLogin, async (req, res) => {
  const old = String(req.body.old_password || '');
  const next = String(req.body.new_password || '');
  const user = db.prepare('SELECT password_hash FROM users WHERE id=?').get(req.user.id);
  if (!(await verifyPassword(old, user.password_hash))) return res.status(400).json({ error: 'Current password is incorrect.' });
  if (next.length < 8) return res.status(400).json({ error: 'New password must be at least 8 characters.' });
  db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(await hashPassword(next), req.user.id);
  res.json({ success: true });
});

app.use((err, req, res, next) => {
  console.error(err);
  if (err instanceof multer.MulterError) {
    return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'File exceeds the 25 MB limit.' : err.message });
  }
  res.status(500).json({ error: 'Unexpected server error. Check the terminal for details.' });
});

seedAdmin()
  .then(() => app.listen(PORT, () => console.log(`Technoclub Inventory App running at http://localhost:${PORT}`)))
  .catch(err => {
    console.error('Startup failed:', err);
    process.exit(1);
  });
