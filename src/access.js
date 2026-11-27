import {randomBytes,createHash,scryptSync,timingSafeEqual} from 'node:crypto';
import {DomainError} from './store.js';

const digest = value => createHash('sha256').update(value).digest('hex');
const cookie = (req,name) => (req.headers.cookie || '').split(';').map(s=>s.trim()).find(s=>s.startsWith(name+'='))?.slice(name.length+1);
export class AccessError extends Error { constructor(message,status=403){super(message);this.status=status;} }
export class Access {
  constructor(store){
    this.store=store;this.attempts=new Map();
    store.db.exec(`CREATE TABLE IF NOT EXISTS app_settings(key TEXT PRIMARY KEY,value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS browser_sessions(token_hash TEXT PRIMARY KEY,role TEXT NOT NULL,expires INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS conversation_owners(session_id TEXT PRIMARY KEY,customer_hash TEXT NOT NULL);`);
  }
  configured(){return !!this.store.db.prepare("SELECT value FROM app_settings WHERE key='seller_password'").get();}
  identity(req,role){
    const token=cookie(req,role==='seller'?'ec_seller':'ec_customer');
    if(!token || !/^[a-f0-9]{64}$/.test(token))return null;
    return this.store.db.prepare('SELECT token_hash FROM browser_sessions WHERE token_hash=? AND role=? AND expires>?').get(digest(token),role,Date.now())?.token_hash || null;
  }
  issue(req,res,role){
    const token=randomBytes(32).toString('hex');const ttl=role==='seller'?8*3600:30*86400;
    this.store.db.prepare('INSERT INTO browser_sessions VALUES(?,?,?)').run(digest(token),role,Date.now()+ttl*1000);
    const name=role==='seller'?'ec_seller':'ec_customer';
    const secure=req.socket.encrypted?'; Secure':'';
    res.setHeader('Set-Cookie',`${name}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${ttl}${secure}`);
    return digest(token);
  }
  seller(req){if(!this.identity(req,'seller'))throw new AccessError('Seller login required.',401);}
  customer(req,res){return this.identity(req,'customer') || this.issue(req,res,'customer');}
  owns(customerHash,id){return !!this.store.db.prepare('SELECT 1 FROM conversation_owners WHERE session_id=? AND customer_hash=?').get(id,customerHash);}
  requireOwner(req,id){const hash=this.identity(req,'customer');if(!hash || !this.owns(hash,id))throw new AccessError('This conversation does not belong to this customer.');return hash;}
  registerConversation(hash,id){this.store.db.prepare('INSERT INTO conversation_owners VALUES(?,?)').run(id,hash);}
  customerOrders(req){const hash=this.identity(req,'customer');return hash?this.store.orders().filter(o=>this.owns(hash,o.session_id)):[];}
  setup(req,password){
    if(this.configured())throw new AccessError('Seller account is already configured.');
    if(!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress))throw new AccessError('Initial seller setup must be performed locally.');
    if(typeof password!=='string'||password.length<12||password.length>200)throw new DomainError('Choose a seller password of 12–200 characters.');
    const salt=randomBytes(16).toString('hex');
    this.store.db.prepare("INSERT INTO app_settings VALUES('seller_password',?)").run(salt+':'+scryptSync(password,salt,64).toString('hex'));
  }
  login(req,password){
    const ip=req.socket.remoteAddress;let attempts=this.attempts.get(ip);
    if(!attempts||attempts.until<Date.now()){attempts={count:0,until:Date.now()+60000};this.attempts.set(ip,attempts);}
    if(attempts.count>=5)throw new AccessError('Too many login attempts. Try again in one minute.',429);
    attempts.count++;
    const saved=this.store.db.prepare("SELECT value FROM app_settings WHERE key='seller_password'").get()?.value;
    if(!saved||typeof password!=='string'||password.length>200)throw new AccessError('Incorrect seller password.',401);
    const [salt,hash]=saved.split(':');
    if(!timingSafeEqual(Buffer.from(hash,'hex'),scryptSync(password,salt,64)))throw new AccessError('Incorrect seller password.',401);
    this.attempts.delete(ip);
  }
  logout(req,res){
    const hash=this.identity(req,'seller');if(hash)this.store.db.prepare('DELETE FROM browser_sessions WHERE token_hash=?').run(hash);
    res.setHeader('Set-Cookie','ec_seller=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');
  }
}
