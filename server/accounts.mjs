import { scrypt } from 'node:crypto';
const encoder = new TextEncoder();
const COOKIE = '__Host-deals-session';
const AGE = 30 * 86400;
const hex = (bytes) => [...new Uint8Array(bytes)].map((v) => v.toString(16).padStart(2, '0')).join('');
export const digest = async (text) => hex(await crypto.subtle.digest('SHA-256', encoder.encode(text)));
export const randomToken = () => hex(crypto.getRandomValues(new Uint8Array(32)));
export async function hashPassword(password, salt) {
  return new Promise((resolve,reject) => scrypt(password,salt,32,{N:32768,r:8,p:3,maxmem:64*1024*1024},(error,key)=>error?reject(error):resolve(hex(key))));
}
function equal(a, b) { if (a.length !== b.length) return false; let result = 0; for (let i = 0; i < a.length; i++) result |= a.charCodeAt(i) ^ b.charCodeAt(i); return result === 0; }
const json = (body, status = 200, headers = {}) => Response.json(body, {status, headers: {'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers}});
const fail = (message, status = 400) => { throw Object.assign(new Error(message), {status}); };
function cookie(token, age = AGE) { return `${COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${age}`; }
function passwordValid(value) { return typeof value === 'string' && value.length >= 6 && value.length <= 128; }
async function limit(db, key, maximum) {
  const now = Date.now();
  await db.prepare('INSERT INTO login_limits(key,count,expires_at) VALUES (?,1,?) ON CONFLICT(key) DO UPDATE SET count=CASE WHEN expires_at<? THEN 1 ELSE count+1 END, expires_at=CASE WHEN expires_at<? THEN excluded.expires_at ELSE expires_at END').bind(key,now+900000,now,now).run();
  const row = await db.prepare('SELECT count FROM login_limits WHERE key=?').bind(key).first();
  if (row.count > maximum) fail('尝试次数过多，请在 15 分钟后重试',429);
}
const publicUser = (user) => user ? {id:user.id,username:user.username,isAdmin:user.username==='lxy'} : null;
async function session(request, db) {
  const token = request.headers.get('Cookie')?.split(';').map((x)=>x.trim()).find((x)=>x.startsWith(COOKIE+'='))?.slice(COOKIE.length+1);
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  return db.prepare('SELECT users.id, users.username FROM sessions JOIN users ON users.id=sessions.user_id WHERE token_hash=? AND expires_at>?').bind(await digest(token),Date.now()).first();
}
async function startSession(db, user) {
  const token = randomToken();
  await db.prepare('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES (?,?,?)').bind(await digest(token),user.id,Date.now()+AGE*1000).run();
  return json({user:publicUser(user)},200,{'Set-Cookie':cookie(token)});
}
async function favorites(db, user) {
  const rows = await db.prepare('SELECT data FROM favorites WHERE user_id=? ORDER BY updated_at DESC').bind(user.id).all();
  return rows.results.map((row)=>JSON.parse(row.data));
}
export function cleanFavorite(value) {
  if (!value || typeof value.id !== 'string' || !/^[a-zA-Z0-9_-]{1,100}$/.test(value.id)) fail('商品编号无效');
  const safe = {id:value.id,site:'uniqlo',prefix:'uniql',currency:'¥',savedAt:Date.now()};
  for (const key of ['name','code']) safe[key] = String(value[key] ?? '').slice(0,300);
  if (!Number.isFinite(value.price) || value.price < 0) fail('价格无效');
  safe.price=value.price;
  try { const url=new URL(value.url); if(url.protocol!=='https:' || !['www.uniqlo.cn','uniqlo.cn'].includes(url.hostname)) fail('商品链接无效'); safe.url=url.href; } catch { fail('商品链接无效'); }
  if (!/^\/uniqlo\/img\/[a-zA-Z0-9_@.-]+\.(webp|jpg|png)$/.test(value.image)) fail('商品图片无效');
  safe.image=value.image;
  return safe;
}
export async function handleAccounts(request, env) {
  try {
    const path=new URL(request.url).pathname.replace(/\/$/,'');
    if (!env.ACCOUNTS_DB) return json({error:'账号服务暂未配置'},503);
    const db=env.ACCOUNTS_DB;
    const write=request.method!=='GET';
    if (write && (request.headers.get('Origin')!==new URL(request.url).origin || request.headers.get('Sec-Fetch-Site')==='cross-site')) fail('请求来源无效',403);
    if (!['GET','POST','PUT','DELETE'].includes(request.method)) fail('不支持的操作',405);
    let body={};
    if(write) {
      if(!request.headers.get('Content-Type')?.startsWith('application/json')) fail('请使用 JSON 请求',415);
      const reader=request.body?.getReader(); let text='',bytes=0;
      if(reader) { const decoder=new TextDecoder(); while(true) {const {value,done}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>8192){await reader.cancel();fail('请求过大',413);}text+=decoder.decode(value,{stream:true});}text+=decoder.decode(); }
      try {body=JSON.parse(text);} catch {fail('请求格式无效');}
    }
    const user=await session(request,db);
    if(path==='/api/session' && request.method==='GET') return json({user:publicUser(user)});
    if(path==='/api/login' && request.method==='POST') {
      const username=String(body.username??'').toLowerCase().trim();
      await limit(db,'ip:'+await digest(request.headers.get('CF-Connecting-IP')??'local'),30);
      await limit(db,'user:'+await digest(username),10);
      if(typeof body.password!=='string' || body.password.length>128) fail('账号或密码不正确',401);
      const row=await db.prepare('SELECT * FROM users WHERE username=?').bind(username).first();
      const hash=await hashPassword(body.password,row?.salt??'00000000000000000000000000000000');
      if(!row || !equal(hash,row.password_hash)) fail('账号或密码不正确',401);
      return startSession(db,row);
    }
    if(path==='/api/activate' && request.method==='POST') {
      await limit(db,'activate:'+await digest(request.headers.get('CF-Connecting-IP')??'local'),10);
      if(body.acceptAdminVisibility!==true) fail('请先确认超级管理员可查看收藏的说明');
      if(!passwordValid(body.password)) fail('密码需要 6–128 个字符');
      if(typeof body.invite!=='string' || !/^[a-f0-9]{64}$/.test(body.invite)) fail('邀请链接无效或已过期',403);
      const hash=await digest(body.invite);
      const invite=await db.prepare('SELECT * FROM invitations WHERE token_hash=? AND used_at IS NULL AND expires_at>?').bind(hash,Date.now()).first();
      if(!invite) fail('邀请链接无效或已过期',403);
      const id=crypto.randomUUID(),salt=randomToken();
      const passwordHash=await hashPassword(body.password,salt);
      // Atomic batch: invite use and account insertion either both commit or both roll back.
      const result=await db.batch([
        db.prepare('UPDATE invitations SET used_at=? WHERE token_hash=? AND used_at IS NULL AND expires_at>?').bind(Date.now(),hash,Date.now()),
        db.prepare('INSERT INTO users(id,username,password_hash,salt,created_at) SELECT ?,?,?,?,? WHERE changes()=1').bind(id,invite.username,passwordHash,salt,Date.now()),
      ]);
      if(!result[1].meta.changes) fail('邀请链接已使用',403);
      return startSession(db,{id,username:invite.username});
    }
    if(path==='/api/logout' && request.method==='POST') {
      const raw=request.headers.get('Cookie')?.split(';').map(x=>x.trim()).find(x=>x.startsWith(COOKIE+'='))?.slice(COOKIE.length+1);
      if(raw) await db.prepare('DELETE FROM sessions WHERE token_hash=?').bind(await digest(raw)).run();
      return json({ok:true},200,{'Set-Cookie':cookie('',0)});
    }
    if(!user) fail('请先登录',401);
    if(path.startsWith('/api/admin/')) {
      if(user.username!=='lxy') fail('仅超级管理员可以使用此功能',403);
      if(path==='/api/admin/users' && request.method==='GET') {
        const result=await db.prepare('SELECT users.id,users.username,users.created_at,COUNT(favorites.product_id) AS favorite_count FROM users LEFT JOIN favorites ON favorites.user_id=users.id GROUP BY users.id ORDER BY users.created_at DESC').all();
        return json({users:result.results.map(row=>({...row,isAdmin:row.username==='lxy'}))});
      }
      if(path==='/api/admin/favorites' && request.method==='GET') {
        const targetId=new URL(request.url).searchParams.get('userId');
        const target=await db.prepare('SELECT id,username FROM users WHERE id=?').bind(targetId??'').first();
        if(!target) fail('用户不存在',404);
        await db.prepare('INSERT INTO admin_audit(admin_id,action,target,created_at) VALUES (?,?,?,?)').bind(user.id,'view_favorites',target.id,Date.now()).run();
        return json({user:publicUser(target),favorites:await favorites(db,target)});
      }
      if(path==='/api/admin/invites' && request.method==='GET') {
        const result=await db.prepare('SELECT token_hash AS id,username,expires_at,used_at FROM invitations ORDER BY expires_at DESC LIMIT 200').all();
        return json({invitations:result.results});
      }
      if(path==='/api/admin/invites' && request.method==='POST') {
        await limit(db,'invite:'+user.id,100);
        const username=String(body.username??'').trim().toLowerCase();
        if(!/^[a-z0-9_-]{3,32}$/.test(username) || username==='lxy') fail('用户名需为 3–32 位字母、数字、下划线或连字符，且不能使用 lxy');
        if(await db.prepare('SELECT id FROM users WHERE username=?').bind(username).first()) fail('该用户名已注册',409);
        const token=randomToken(),hash=await digest(token),expires=Date.now()+7*86400000;
        await db.batch([
          db.prepare('UPDATE invitations SET expires_at=0 WHERE username=? AND used_at IS NULL').bind(username),
          db.prepare('INSERT INTO invitations(token_hash,username,expires_at) VALUES (?,?,?)').bind(hash,username,expires),
          db.prepare('INSERT INTO admin_audit(admin_id,action,target,created_at) VALUES (?,?,?,?)').bind(user.id,'create_invitation',username,Date.now()),
        ]);
        return json({username,expiresAt:expires,url:new URL(request.url).origin+'/uniqlo/#invite='+token},201);
      }
      if(path==='/api/admin/invites/revoke' && request.method==='POST') {
        if(typeof body.id!=='string' || !/^[a-f0-9]{64}$/.test(body.id)) fail('邀请编号无效');
        const invite=await db.prepare('SELECT username,used_at FROM invitations WHERE token_hash=?').bind(body.id).first();
        if(!invite) fail('邀请不存在',404);
        if(invite.used_at) fail('该邀请已被使用',409);
        await db.batch([
          db.prepare('UPDATE invitations SET expires_at=0 WHERE token_hash=?').bind(body.id),
          db.prepare('INSERT INTO admin_audit(admin_id,action,target,created_at) VALUES (?,?,?,?)').bind(user.id,'revoke_invitation',invite.username,Date.now()),
        ]);
        return json({ok:true});
      }
      return json({error:'接口不存在'},404);
    }
    if(path==='/api/password' && request.method==='POST') {
      await limit(db,'password:'+user.id,10);
      if(!passwordValid(body.password) || typeof body.currentPassword!=='string' || body.currentPassword.length>128) fail('新密码需要 6–128 个字符');
      const row=await db.prepare('SELECT * FROM users WHERE id=?').bind(user.id).first();
      if(!equal(await hashPassword(body.currentPassword,row.salt),row.password_hash)) fail('当前密码不正确',403);
      const salt=randomToken(),hash=await hashPassword(body.password,salt);
      await db.batch([db.prepare('UPDATE users SET password_hash=?,salt=? WHERE id=?').bind(hash,salt,user.id),db.prepare('DELETE FROM sessions WHERE user_id=?').bind(user.id)]);
      return startSession(db,user);
    }
    if(path==='/api/favorites') {
      if(request.method==='GET') return json({favorites:await favorites(db,user)});
      await limit(db,'favorites:'+user.id,300);
      if(request.method==='PUT') {
        const favorite=cleanFavorite(body.favorite);
        const count=await db.prepare('SELECT COUNT(*) AS count FROM favorites WHERE user_id=?').bind(user.id).first();
        const exists=await db.prepare('SELECT product_id FROM favorites WHERE user_id=? AND product_id=?').bind(user.id,favorite.id).first();
        if(count.count>=2000 && !exists) fail('收藏已达 2000 件上限');
        await db.prepare('INSERT INTO favorites(user_id,product_id,data,updated_at) VALUES (?,?,?,?) ON CONFLICT(user_id,product_id) DO UPDATE SET data=excluded.data,updated_at=excluded.updated_at').bind(user.id,favorite.id,JSON.stringify(favorite),Date.now()).run();
      } else if(request.method==='DELETE') {
        if(typeof body.id!=='string') fail('商品编号无效');
        await db.prepare('DELETE FROM favorites WHERE user_id=? AND product_id=?').bind(user.id,body.id).run();
      } else fail('不支持的操作',405);
      return json({favorites:await favorites(db,user)});
    }
    return json({error:'接口不存在'},404);
  } catch(error) {
    if(error.status) return json({error:error.message},error.status);
    console.error('Account operation failed');
    return json({error:'服务暂时不可用，请稍后再试'},500);
  }
}
