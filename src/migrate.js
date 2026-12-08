import pg from 'pg';
import {readFile} from 'node:fs/promises';
const pool=new pg.Pool({connectionString:process.env.DATABASE_URL});
const db=await pool.connect();
try {
 await db.query('BEGIN');
 await db.query('SELECT pg_advisory_xact_lock(721042)');
 await db.query('CREATE TABLE IF NOT EXISTS schema_migrations (version text PRIMARY KEY)');
 for(const version of ['001_ledger_integrity','002_operations','003_admin','004_indexes']){
 if(!(await db.query('SELECT 1 FROM schema_migrations WHERE version=$1',[version])).rowCount){
  await db.query(await readFile(new URL(`../migrations/${version}.sql`,import.meta.url),'utf8'));
  await db.query('INSERT INTO schema_migrations VALUES ($1)',[version]);
 }
 }
 await db.query('COMMIT');
 console.log('Database migrations up to date');
} catch(err){await db.query('ROLLBACK');throw err;} finally{db.release();await pool.end();}
