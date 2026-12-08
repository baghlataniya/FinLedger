import net from 'node:net';
// Minimal RESP client for the two commands used by the sandbox.
export function redisCommand(...args){return new Promise((resolve,reject)=>{const s=net.createConnection({host:process.env.REDIS_HOST||'127.0.0.1',port:Number(process.env.REDIS_PORT||6380)});let data='';s.setTimeout(1500);s.on('connect',()=>s.write('*'+args.length+'\r\n'+args.map(a=>'$'+Buffer.byteLength(String(a))+'\r\n'+a+'\r\n').join('')));s.on('data',b=>{data+=b;if(data.includes('\r\n')){s.destroy();data[0]==='-'?reject(Error(data)):resolve(data.slice(1).split('\r\n')[0]);}});s.on('error',reject);s.on('timeout',()=>{s.destroy();reject(Error('Redis timeout'));});});}
export function rateLimit(req, res, next) {
    const auth = req.originalUrl.startsWith('/api/auth/');
    const read = ['GET', 'HEAD'].includes(req.method);

    const category = auth ? 'auth' : read ? 'read' : 'write';
    const limit = auth ? 10 : read ? 300 : 60;

    const minute = Math.floor(Date.now() / 60000);
    const key = 'finledger:rate:' + category + ':' + req.ip + ':' + minute;

    redisCommand(
        'EVAL',
        "local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],120) end; return n",
        1,
        key
    ).then(n => {
        const count = Number(n);

        res.set('X-RateLimit-Limit', String(limit));
        res.set('X-RateLimit-Remaining', String(Math.max(0, limit-count)));

        if(count > limit){
            res.set('Retry-After', String(60-Math.floor(Date.now()/1000)%60));
            return res.status(429).json({error:'Rate limit exceeded'});
        }

        next();
    }).catch(() => {
        res.status(503).json({error:'Rate limiter unavailable'});
    });
}
export function startPublisher(pool){let busy=false;const timer=setInterval(async()=>{if(busy)return;busy=true;let db;try{db=await pool.connect();await db.query('BEGIN');const e=(await db.query('SELECT * FROM payment_events WHERE published_at IS NULL ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED')).rows[0];if(e){const r=await fetch(`${process.env.BROKER_HTTP_URL || 'http://127.0.0.1:8082'}/topics/finledger-events`,{method:'POST',headers:{'Content-Type':'application/vnd.kafka.json.v2+json','Accept':'application/vnd.kafka.v2+json'},body:JSON.stringify({records:[{key:String(e.id),value:e}]}),signal:AbortSignal.timeout(15000)});if(!r.ok)throw Error('Broker HTTP '+r.status);const result=await r.json();if(!result.offsets?.length||result.offsets.some(o=>o.error_code))throw Error('Broker rejected event');await db.query('UPDATE payment_events SET published_at=now() WHERE id=$1',[e.id]);}await db.query('COMMIT');}catch(e){await db?.query('ROLLBACK').catch(()=>{});console.error(JSON.stringify({component:'outbox',error:e.message}));}finally{db?.release();busy=false;}},1500);return ()=>clearInterval(timer);}
