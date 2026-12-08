import {test} from 'node:test';
import assert from 'node:assert/strict';
import {authenticate,token} from '../src/security.js';
import {createApp} from '../src/app.js';
test('reject malformed bearer tokens',()=>{process.env.JWT_SECRET='x'.repeat(32);for(const value of [token('user_test'),`Bearer ${token('user_test')}.extra`]){let status;authenticate({get:()=>value},{status(n){status=n;return this},json(){}},()=>assert.fail());assert.equal(status,401);}});
test('HTTP headers and missing route',async()=>{const server=createApp({},{limiter:(req,res,next)=>next()}).listen(0,'127.0.0.1');try{await new Promise(r=>server.once('listening',r));const r=await fetch(`http://127.0.0.1:${server.address().port}/api/missing`);assert.equal(r.status,404);assert.equal(r.headers.get('x-frame-options'),'DENY');assert.equal(r.headers.get('cache-control'),'no-store');assert.equal(r.headers.get('x-powered-by'),null);}finally{await new Promise(r=>server.close(r));}});
