'use strict';
const mysql = require('mysql2/promise');
const { config } = require('./config');

let pool;

async function init() {
  // Create the database if it does not exist (RDS only creates the one given at launch).
  const bootstrap = await mysql.createConnection({
    host: config.db.host, port: config.db.port,
    user: config.db.user, password: config.db.password,
  });
  await bootstrap.query(`CREATE DATABASE IF NOT EXISTS \`${config.db.name}\``);
  await bootstrap.end();

  pool = mysql.createPool({
    host: config.db.host,
    port: config.db.port,
    user: config.db.user,
    password: config.db.password,
    database: config.db.name,
    connectionLimit: 10,
    waitForConnections: true,
    enableKeepAlive: true,
    dateStrings: true,
  });

  await pool.query(`
    CREATE TABLE IF NOT EXISTS tasks (
      id              INT AUTO_INCREMENT PRIMARY KEY,
      title           VARCHAR(200)  NOT NULL,
      description     TEXT          NULL,
      status          ENUM('todo','in_progress','done') NOT NULL DEFAULT 'todo',
      priority        ENUM('low','medium','high')       NOT NULL DEFAULT 'medium',
      due_date        DATE          NULL,
      attachment_key  VARCHAR(512)  NULL,
      attachment_name VARCHAR(255)  NULL,
      created_at      TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at      TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      INDEX idx_status (status)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  return pool;
}

function getPool() {
  if (!pool) throw new Error('Database not initialised');
  return pool;
}

// Allows tests to inject a fake pool.
function setPool(p) { pool = p; }

module.exports = { init, getPool, setPool };
