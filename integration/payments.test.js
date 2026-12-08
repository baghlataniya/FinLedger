import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import pg from 'pg';
import {createApp} from '../src/app.js';

test('payment reliability in isolated database schema', async t=>{
 const schema='test_'+randomUUID().replaceAll('-','');
 const admin=new pg.Pool({connectionString:process.env.DATABASE_URL});
 let pool,server;
 try {
  await admin.query(`CREATE SCHEMA ${schema}`);
  pool=new pg.Pool({connectionString:process.env.DATABASE_URL,options:`-c search_path=${schema}`});
  await pool.query(await readFile(new URL('../schema.sql',import.meta.url),'utf8'));
  await pool.query(await readFile(new URL('../migrations/001_ledger_integrity.sql',import.meta.url),'utf8'));
  server=createApp(pool,{limiter:(req,res,next)=>next()}).listen(0,'127.0.0.1');
  await new Promise((resolve,reject)=>{server.once('listening',resolve);server.once('error',reject);});
  const base=`http://127.0.0.1:${server.address().port}`;
  const pay=async(key,amount,recipient='bob')=>{const r=await fetch(base+'/api/transfers',{method:'POST',headers:{'Content-Type':'application/json','Idempotency-Key':key},body:JSON.stringify({sender:'alice',recipient,amount})});return {status:r.status,body:await r.json()};};
  const snapshot=async()=>({wallets:(await pool.query('SELECT * FROM wallets ORDER BY id')).rows,transfers:(await pool.query('SELECT * FROM transfers ORDER BY id')).rows,ledger:(await pool.query('SELECT * FROM ledger ORDER BY id')).rows});
  await t.test('concurrent overspending: exactly one succeeds',async()=>{
   const results=await Promise.all([pay('a',80000),pay('b',80000)]);
   assert.deepEqual(results.map(r=>r.status).sort(),[201,409]);
   const s=await snapshot();assert.deepEqual(s.wallets.map(w=>w.balance),['20000','80000']);assert.equal(s.ledger.length,2);
  });
  await t.test('concurrent identical key: exactly one transfer',async()=>{
   const results=await Promise.all(Array.from({length:5},()=>pay('same',1000)));
   assert.equal(results.filter(r=>r.status===201).length,1);assert.equal(results.filter(r=>r.status===200).length,4);
   assert.equal(new Set(results.map(r=>r.body.id)).size,1);
   assert.equal((await snapshot()).transfers.length,2);
   assert.equal((await pay('same',2000)).status,409);
  });
  await t.test('failed requests leave records unchanged',async()=>{
   const before=await snapshot();assert.equal((await pay('poor',999999)).status,409);const denied=await pay('missing',1,'unknown');
   assert.equal(denied.status,403);
   assert.equal(denied.body.error,'Demo wallets only');
   assert.equal((await pay('restricted',1,'user_test')).status,403);assert.deepEqual(await snapshot(),before);
  });
  await t.test('database failure rolls back all payment changes',async()=>{
   const before=await snapshot();await pool.query('ALTER TABLE ledger ADD CONSTRAINT injected_failure CHECK (delta <> 123)');
   try{assert.equal((await pay('rollback',123)).status,500);assert.deepEqual(await snapshot(),before);}finally{await pool.query('ALTER TABLE ledger DROP CONSTRAINT injected_failure');}
   assert.equal((await pay('rollback',123)).status,201);
  });
  await t.test('database rejects unbalanced ledger',async()=>{
   const before=await snapshot();await assert.rejects(pool.query('DELETE FROM ledger WHERE id=(SELECT min(id) FROM ledger)'),{code:'23514'});assert.deepEqual(await snapshot(),before);
   assert.equal((await pool.query('SELECT sum(delta) AS total FROM ledger')).rows[0].total,'0');
  });
 } finally {
  if(server) await new Promise(resolve=>server.close(resolve));
  if(pool) await pool.end();
  try{await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);}finally{await admin.end();}
 }
});
