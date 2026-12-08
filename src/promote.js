import pg from 'pg';
const pool=new pg.Pool({connectionString:process.env.DATABASE_URL});
try{const r=await pool.query("UPDATE accounts SET role='admin' WHERE id=$1 RETURNING id",[process.argv[2]]);if(!r.rowCount)throw Error('Register a separate administrator account first');console.log('Administrator:',r.rows[0].id);}finally{await pool.end();}
