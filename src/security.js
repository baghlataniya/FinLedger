import {randomBytes,scryptSync,timingSafeEqual,createHmac} from 'node:crypto';
export function hashPassword(password){const salt=randomBytes(16).toString('hex');return salt+':'+scryptSync(password,salt,64).toString('hex');}
export function verifyPassword(password,stored){
    try{
        if(typeof stored!=='string') return false;
        const [salt,hash]=stored.split(':');
        if(!/^[a-f0-9]{32}$/.test(salt) ||
           !/^[a-f0-9]{128}$/.test(hash)){
            return false;
        }
        return timingSafeEqual(
            Buffer.from(hash,'hex'),
            scryptSync(password,salt,64)
        );
    }catch{
        return false;
    }
}
const enc=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
function sign(s){return createHmac('sha256',process.env.JWT_SECRET).update(s).digest('base64url');}
export function token(id){const s=enc({alg:'HS256',typ:'JWT'})+'.'+enc({sub:id,exp:Math.floor(Date.now()/1000)+3600});return s+'.'+sign(s);}
export function authenticate(req,res,next){try{const auth=req.get('Authorization');if(!auth?.startsWith('Bearer '))throw Error();const parts=auth.slice(7).split('.');if(parts.length!==3)throw Error();const [a,b,c]=parts;const expected=Buffer.from(sign(a+'.'+b));const actual=Buffer.from(c||'');if(actual.length!==expected.length||!timingSafeEqual(actual,expected))throw Error();const p=JSON.parse(Buffer.from(b,'base64url'));if(JSON.parse(Buffer.from(a,'base64url')).alg!=='HS256'||typeof p.sub!=='string'||!Number.isFinite(p.exp)||p.exp<=Date.now()/1000)throw Error();req.user=p.sub;next();}catch{res.status(401).json({error:'Authentication required'});}}
