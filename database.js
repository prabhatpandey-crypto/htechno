const Database = require("better-sqlite3");

const db = new Database("project_inventory.db");
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

db.exec(`
CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('student','member','admin')),
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS projects (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    description TEXT DEFAULT '',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS inventory_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    quantity TEXT DEFAULT '',
    required_quantity TEXT DEFAULT '',
    description TEXT DEFAULT '',
    box TEXT DEFAULT '',
    location TEXT DEFAULT '',
    project_id INTEGER,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS resources (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    part TEXT NOT NULL DEFAULT 'Other',
    type TEXT NOT NULL DEFAULT 'other',
    file_name TEXT,
    file_path TEXT,
    url TEXT,
    description TEXT DEFAULT '',
    project_id INTEGER,
    inventory_item_id INTEGER,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE CASCADE,
    FOREIGN KEY(inventory_item_id) REFERENCES inventory_items(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS activities (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    type TEXT DEFAULT '',
    topic TEXT DEFAULT '',
    given_by TEXT DEFAULT '',
    student TEXT DEFAULT '',
    project_id INTEGER,
    date TEXT DEFAULT '',
    start_time TEXT DEFAULT '',
    end_time TEXT DEFAULT '',
    mode TEXT DEFAULT '',
    location_details TEXT DEFAULT '',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(project_id) REFERENCES projects(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    item_name TEXT NOT NULL,
    requested_quantity TEXT DEFAULT '',
    reason TEXT DEFAULT '',
    requested_by INTEGER,
    status TEXT NOT NULL DEFAULT 'pending',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(requested_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS changes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    area TEXT NOT NULL,
    change_text TEXT NOT NULL,
    old_value TEXT DEFAULT '',
    new_value TEXT DEFAULT '',
    reason TEXT DEFAULT '',
    proposed_by INTEGER,
    status TEXT NOT NULL DEFAULT 'pending',
    reviewed_by INTEGER,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(proposed_by) REFERENCES users(id) ON DELETE SET NULL,
    FOREIGN KEY(reviewed_by) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS questions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    question TEXT NOT NULL,
    ask_mode TEXT DEFAULT 'Community',
    person TEXT DEFAULT '',
    visibility TEXT DEFAULT 'Public',
    show_name TEXT DEFAULT 'Show my name',
    context TEXT DEFAULT '',
    user_id INTEGER,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
`);

const projectNames = [
    "Operating LED and making patterns using multiple LED",
    "Measuring distance using ultrasonic sensor",
    "Making thermometer and humidity meter using DHT11",
    "How to operate LCD display",
    "Use pressure sensor and monitor pressure",
    "Use of PIR motion sensor"
];
const insertProject = db.prepare("INSERT OR IGNORE INTO projects(name) VALUES(?)");
for (const name of projectNames) insertProject.run(name);

const existingInventory = db.prepare("SELECT COUNT(*) AS n FROM inventory_items").get().n;
if (existingInventory === 0) {
    const rows = [
        {"Item": "Raspberry pi(bt pi 3)", "Quanitiy": 6, "Description": "", "Box": 1, "Location": "CASEST"},
        {"Item": "Raspberry pi (I extender)", "Quanitiy": 6, "Description": "", "Box": 1, "Location": "CASEST"},
        {"Item": "Raspberry pi( connecter)", "Quanitiy": 6, "Description": "", "Box": 1, "Location": "CASEST"},
        {"Item": "Raspberry pi( T extender)", "Quanitiy": 1, "Description": "", "Box": 1, "Location": "CASEST"},
        {"Item": "32gb sd card", "Quanitiy": 1, "Description": "", "Box": 1, "Location": "CASEST"},
        {"Item": "Sd card extender ", "Quanitiy": 2, "Description": "", "Box": 1, "Location": "CASEST"},
        {"Item": "Aurdino uno(original)", "Quanitiy": 1, "Description": "", "Box": 2, "Location": "CASEST"},
        {"Item": "Data cable", "Quanitiy": 2, "Description": "", "Box": 2, "Location": "CASEST"},
        {"Item": "Breadboard", "Quanitiy": 5, "Description": "", "Box": 2, "Location": "CASEST"},
        {"Item": "Temp and humitity (DHT11)", "Quanitiy": 8, "Description": "", "Box": 2, "Location": "CASEST"},
        {"Item": "Joystick senser", "Quanitiy": 1, "Description": "", "Box": 2, "Location": "CASEST"},
        {"Item": "8bit PCF8591( DI - AN)", "Quanitiy": 1, "Description": "", "Box": 2, "Location": "CASEST"},
        {"Item": "Male header ", "Quanitiy": 4, "Description": "", "Box": 2, "Location": "CASEST"},
        {"Item": "Female header ", "Quanitiy": 1, "Description": "", "Box": 2, "Location": "CASEST"},
        {"Item": "Ultrasonic senser", "Quanitiy": 1, "Description": "", "Box": 2, "Location": "CASEST"},
        {"Item": "RF senser", "Quanitiy": 1, "Description": "", "Box": 2, "Location": "CASEST"},
        {"Item": "Resistor box", "Quanitiy": 1, "Description": "", "Box": 2, "Location": "CASEST"},
        {"Item": "ESP 32", "Quanitiy": 2, "Description": "", "Box": 2, "Location": "CASEST"},
        {"Item": "GY 521 (6 axis acco- 3 axis gyro)", "Quanitiy": 1, "Description": "", "Box": 2, "Location": "CASEST"},
        {"Item": "Piy motion senser ", "Quanitiy": 1, "Description": "", "Box": 2, "Location": "CASEST"},
        {"Item": "Cmos HDCS-1020 8bit A-D 30 fps", "Quanitiy": 1, "Description": "", "Box": 2, "Location": "CASEST"},
        {"Item": "HW131MB102 breadboard powersupply", "Quanitiy": 1, "Description": "", "Box": 2, "Location": "CASEST"},
        {"Item": "Servo motor header set", "Quanitiy": 1, "Description": "", "Box": 2, "Location": "CASEST"},
        {"Item": "Display (LCD)", "Quanitiy": 7, "Description": "", "Box": 3, "Location": "CASEST"},
        {"Item": "Display (LCD)  with module", "Quanitiy": 1, "Description": "", "Box": 3, "Location": "CASEST"},
        {"Item": "Datrix display", "Quanitiy": 11, "Description": "", "Box": 3, "Location": "CASEST"},
        {"Item": "Copper Clad Single Side", "Quanitiy": 2, "Description": "", "Box": 3, "Location": "CASEST"},
        {"Item": "8x8 matrix display", "Quanitiy": 1, "Description": "", "Box": 3, "Location": "CASEST"},
        {"Item": "Pulse senser", "Quanitiy": "6+1*", "Description": "", "Box": 3, "Location": "CASEST"},
        {"Item": "Button connector", "Quanitiy": 3, "Description": "", "Box": 3, "Location": "CASEST"},
        {"Item": "ECG AD8232 heart module", "Quanitiy": 5, "Description": "", "Box": 3, "Location": "CASEST"},
        {"Item": "RGB switch", "Quanitiy": 3, "Description": "", "Box": 3, "Location": "CASEST"},
        {"Item": "Stepper motor", "Quanitiy": 1, "Description": "", "Box": 3, "Location": "CASEST"},
        {"Item": "Stepper motor with module", "Quanitiy": 1, "Description": "", "Box": 3, "Location": "CASEST"},
        {"Item": "Buzzer KY012", "Quanitiy": 1, "Description": "", "Box": 3, "Location": "CASEST"},
        {"Item": "Buzzer", "Quanitiy": 2, "Description": "", "Box": 3, "Location": "CASEST"},
        {"Item": "Gear motor module", "Quanitiy": 1, "Description": "", "Box": 3, "Location": "CASEST"},
        {"Item": "Magnet set ", "Quanitiy": 1, "Description": "", "Box": 3, "Location": "CASEST"},
        {"Item": "Potentiometer", "Quanitiy": 1, "Description": "", "Box": 3, "Location": "CASEST"},
        {"Item": "Vibration senser ", "Quanitiy": 1, "Description": "", "Box": 3, "Location": "CASEST"},
        {"Item": "Power supply cable ", "Quanitiy": "------", "Description": "", "Box": 4, "Location": "CASEST"},
        {"Item": "Jumper wire , led box ", "Quanitiy": "------", "Description": "", "Box": 5, "Location": "CASEST"},
        {"Item": "Breadboard", "Quanitiy": 3, "Description": "", "Box": "NIL", "Location": "NANOTECHNOLOGY"},
        {"Item": "Aurdino uno", "Quanitiy": 2, "Description": "", "Box": "NIL", "Location": "NANOTECHNOLOGY"},
        {"Item": "Copper Clad Single Side", "Quanitiy": 4, "Description": "", "Box": "NIL", "Location": "NANOTECHNOLOGY"},
        {"Item": "display module ", "Quanitiy": 1, "Description": "", "Box": "NIL", "Location": "NANOTECHNOLOGY"},
        {"Item": "touch pad ", "Quanitiy": 2, "Description": "", "Box": "NIL", "Location": "NANOTECHNOLOGY"},
        {"Item": "Buzzer KY012", "Quanitiy": 2, "Description": "", "Box": "NIL", "Location": "NANOTECHNOLOGY"},
        {"Item": "vibration senser ", "Quanitiy": 2, "Description": "", "Box": "NIL", "Location": "NANOTECHNOLOGY"},
        {"Item": "ir senser (reflective type) ", "Quanitiy": 2, "Description": "", "Box": "NIL", "Location": "NANOTECHNOLOGY"},
        {"Item": "Tilt senser ", "Quanitiy": 2, "Description": "", "Box": "NIL", "Location": "NANOTECHNOLOGY"},
        {"Item": "air pressure module ", "Quanitiy": 2, "Description": "", "Box": "NIL", "Location": "NANOTECHNOLOGY"},
        {"Item": "Piy motion senser ", "Quanitiy": 2, "Description": "", "Box": "NIL", "Location": "NANOTECHNOLOGY"},
        {"Item": "Ultrasonic senser", "Quanitiy": 2, "Description": "", "Box": "NIL", "Location": "NANOTECHNOLOGY"},
        {"Item": "Temp and humitity (DHT11)", "Quanitiy": 2, "Description": "", "Box": "NIL", "Location": "NANOTECHNOLOGY"},
        {"Item": "gas senser module", "Quanitiy": 3, "Description": "", "Box": "NIL", "Location": "NANOTECHNOLOGY"},
        {"Item": "relay module ", "Quanitiy": 3, "Description": "", "Box": "NIL", "Location": "NANOTECHNOLOGY"},
        {"Item": "alcohol senser ", "Quanitiy": 2, "Description": "", "Box": "NIL", "Location": "NANOTECHNOLOGY"},
        {"Item": "IREZ44 with heat shink ", "Quanitiy": 5, "Description": "", "Box": "NIL", "Location": "NANOTECHNOLOGY"},
        {"Item": "temperture senser ", "Quanitiy": 2, "Description": "", "Box": "NIL", "Location": "NANOTECHNOLOGY"},
        {"Item": "aurdino  uno ", "Quanitiy": 1, "Description": "", "Box": "NIL", "Location": "NANOTECHNOLOGY"},
        {"Item": "aurdino uno cable ", "Quanitiy": 2, "Description": "", "Box": "NIL", "Location": "NANOTECHNOLOGY"},
        {"Item": "buzzer ", "Quanitiy": 1, "Description": "", "Box": "NIL", "Location": "NANOTECHNOLOGY"}
    ];
    const insert = db.prepare(`
        INSERT INTO inventory_items
        (name, quantity, description, box, location, project_id)
        VALUES (?, ?, ?, ?, ?, NULL)
    `);
    const tx = db.transaction(() => {
        for (const r of rows) {
            const name = String(r["Item"] ?? "").trim();
            if (!name) continue;
            insert.run(
                name,
                String(r["Quanitiy"] ?? ""),
                String(r["Description"] ?? ""),
                String(r["Box"] ?? ""),
                String(r["Location"] ?? "")
            );
        }
    });
    tx();
}

module.exports = db;
