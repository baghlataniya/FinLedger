import {rateLimit} from './distributed.js';
import {operations} from './operations.js';
import express from 'express';
import {existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {validTransfer} from './validate.js';
import {transferFunds} from './services/transfers.js';
export function createApp(pool, { limiter=rateLimit }={}) {
 const app = express();
 app.disable('x-powered-by');
 app.use((req,res,next)=>{res.set({'X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'"});if(req.path.startsWith('/api/'))res.set('Cache-Control','no-store');next();});
 app.use(['/api/wallets','/api/ledger','/api/transfers'],
    (req,res,next)=>{
        if(process.env.NODE_ENV==='production' &&
           process.env.ENABLE_LEGACY_DEMO!=='1'){
            return res.status(403).json({
                error:'Legacy demo endpoints disabled'
            });
        }
        next();
    });
 app.use(['/api/wallets','/api/ledger','/api/transfers'],limiter);
 app.use(express.json({limit:'16kb'}));
 app.get('/health',async(req,res)=>{await pool.query('SELECT 1');res.json({status:'ok'});});
 app.get('/api/wallets',async(req,res)=>res.json((await pool.query("SELECT * FROM wallets WHERE id IN ('alice','bob') ORDER BY id")).rows));
 app.get('/api/ledger',async(req,res)=>res.json((await pool.query("SELECT * FROM ledger WHERE wallet_id IN ('alice','bob') ORDER BY id")).rows));
 app.post('/api/transfers',async(req,res)=>{
  const key=req.get('Idempotency-Key');
  if((key?.startsWith('job:')||key?.startsWith('fund:')))return res.status(400).json({error:'Reserved key'});
  if(!validTransfer(req.body,key)) return res.status(400).json({error:'Invalid transfer or idempotency key'});
  if(!['alice','bob'].includes(req.body.sender)||!['alice','bob'].includes(req.body.recipient))return res.status(403).json({error:'Demo wallets only'});
  const result=await transferFunds(pool,req.body,key);
  res.status(result.status).json(result.body);
 });
 app.use('/api/auth',limiter);
 app.use('/api/operations',limiter);
 app.use('/api/admin',limiter);
 operations(app,pool);
 const dist=fileURLToPath(new URL('../frontend/dist/',import.meta.url));
 if(existsSync(dist)){app.use(express.static(dist));app.get(['/','/login','/signup','/dashboard'],(req,res)=>res.sendFile('index.html',{root:dist}));}
 app.use((req,res)=>res.status(404).json({error:'Not found'}));
 app.use((err,req,res,next)=>{console.error(err);res.status([400,413].includes(err.status)?err.status:500).json({error:'Request failed'});});
 return app;
}
