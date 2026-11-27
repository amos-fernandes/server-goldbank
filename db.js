'use strict';
const fs = require('fs');
const path = require('path');

const DB_PATH = path.join(__dirname, 'db.json');

let db = { users: [], transactions: [] };

function load() {
  try {
    if (fs.existsSync(DB_PATH)) {
      db = JSON.parse(fs.readFileSync(DB_PATH, 'utf-8'));
    }
  } catch (e) {
    console.error('[DB] Error loading:', e.message);
  }
}

function save() {
  fs.writeFileSync(DB_PATH, JSON.stringify(db, null, 2), 'utf-8');
}

load();

const dbModule = {
  async query(text, params) {
    const normalized = text.replace(/\s+/g, ' ').trim().toLowerCase();

    // SELECT * FROM users WHERE id = $1
    if (normalized.startsWith('select')) {
      let rows = db.users;
      if (text.includes('WHERE')) {
        if (text.includes('id = $1') && params && params[0]) {
          rows = db.users.filter(u => u.id === params[0]);
        } else if (text.includes('email = $1') && params && params[0]) {
          rows = db.users.filter(u => u.email === params[0]);
        } else if (text.includes('asaas_customer_id = $1') && params && params[0]) {
          rows = db.users.filter(u => u.asaas_customer_id === params[0]);
        }
      }
      if (text.includes('LIMIT') && text.includes('OFFSET')) {
        rows = rows.slice(0, 20);
      }
      return { rows, rowCount: rows.length };
    }

    // INSERT INTO users ...
    if (normalized.startsWith('insert')) {
      // Parse the column names from the INSERT clause
      const insertMatch = text.match(/INSERT\s+INTO\s+\w+\s*\(([^)]+)\)/i);
      const valuesMatch = text.match(/VALUES\s*\(([^)]+)\)/i);
      if (insertMatch && valuesMatch) {
        const cols = insertMatch[1].split(',').map(c => c.trim());
        const vals = valuesMatch[1].split(',').map(v => v.trim());
        const user = {};
        cols.forEach((col, i) => {
          let val = vals[i];
          val = params ? params[i === 0 ? 0 : i] : val;
          if (val === 'NOW()') val = new Date().toISOString();
          user[col] = val;
        });
        db.users.push(user);
        save();
      }
      return { rows: [], rowCount: 1 };
    }

    // UPDATE users SET ...
    if (normalized.startsWith('update')) {
      const idMatch = normalized.match(/where\s+id\s*=\s*\$(\d+)/);
      if (idMatch) {
        const idx = parseInt(idMatch[1]) - 1;
        const userId = params[idx];
        const user = db.users.find(u => u.id === userId);
        if (user) {
          if (text.includes('last_login_at')) {
            user.last_login_at = new Date().toISOString();
          }
          if (text.includes('mb_credentials_data')) {
            const dataIdx = text.indexOf('mb_credentials_data');
            if (dataIdx > -1) {
              user.mb_credentials_data = params[0];
              user.mb_credentials_iv = params[1];
            }
          }
          save();
        }
      }
      return { rows: [], rowCount: 1 };
    }

    return { rows: [], rowCount: 0 };
  },

  async end() {
    save();
  }
};

module.exports = { Pool: function() { return dbModule; } };
