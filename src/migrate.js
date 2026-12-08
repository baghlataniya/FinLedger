const fs = require('node:fs/promises');
const path = require('node:path');
const { Pool } = require('pg');

async function migrate() {
  const pool = new Pool();
  try {
    const migration = await fs.readFile(
      path.join(__dirname, '..', 'migrations', '001_initial.sql'),
      'utf8',
    );
    await pool.query(migration);
  } finally {
    await pool.end();
  }
}

migrate().catch((error) => {
  console.error('Database migration failed', error.message);
  process.exitCode = 1;
});
