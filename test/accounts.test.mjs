import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { handleAccounts, digest, randomToken } from '../server/accounts.mjs';
function database() {
  const sqlite=new DatabaseSync(':memory:');
  sqlite.exec(readFileSync(new URL('../migrations/0001_accounts.sql',import.meta.url),'utf8'));
  function statement(sql) {
    let args=[];
    const wrapper={bind(...values){args=values;return wrapper;},async first(){return sqlite.prepare(sql).get(...args)??null;},async all(){return {results:sqlite.prepare(sql).all(...args)};},async run(){const info=sqlite.prepare(sql).run(...args);return {meta:{changes:Number(info.changes)}};}};
    return wrapper;
  }
  return {sqlite,prepare:statement,async batch(statements){sqlite.exec('BEGIN');try{const results=[];for(const s of statements)results.push(await s.run());sqlite.exec('COMMIT');return results;}catch(error){sqlite.exec('ROLLBACK');throw error;}}};
}
const origin='https://test.example';
async function call(db,path,method='GET',body,cookie='') {
  const request=new Request(origin+'/api/'+path,{method,headers:{Origin:origin,'Content-Type':'application/json',Cookie:cookie,'CF-Connecting-IP':'192.0.2.1'},body:body?JSON.stringify(body):undefined});
  const response=await handleAccounts(request,{ACCOUNTS_DB:db});
  return {response,body:await response.json(),cookie:response.headers.get('Set-Cookie')?.split(';')[0]??''};
}
async function invite(db,username) {const token=randomToken();await db.prepare('INSERT INTO invitations(token_hash,username,expires_at) VALUES (?,?,?)').bind(await digest(token),username,Date.now()+3600000).run();return token;}
const favorite={id:'u123',name:'测试商品',code:'123456',price:39,url:'https://www.uniqlo.cn/product-detail.html?productCode=u123',image:'/uniqlo/img/u123@561.webp'};
test('invite activation, login, user isolation, per-item changes, password rotation and logout',async()=>{
 const db=database();
 try {
  const alice=await call(db,'activate','POST',{invite:await invite(db,'alice'),password:'a strong password 123'});
  assert.equal(alice.response.status,200);assert.equal(alice.body.user.username,'alice');
  assert.match(alice.response.headers.get('Set-Cookie'),/HttpOnly; Secure; SameSite=Strict/);
  const stored=db.sqlite.prepare('SELECT * FROM users').get();assert.notEqual(stored.password_hash,'a strong password 123');
  const bob=await call(db,'activate','POST',{invite:await invite(db,'bob'),password:'different password 123'});
  assert.equal(bob.response.status,200);
  assert.equal((await call(db,'favorites','PUT',{favorite})).response.status,401);
  assert.equal((await call(db,'favorites','PUT',{favorite},alice.cookie)).response.status,200);
  assert.equal((await call(db,'favorites','GET',null,alice.cookie)).body.favorites.length,1);
  assert.equal((await call(db,'favorites','GET',null,bob.cookie)).body.favorites.length,0);
  await call(db,'favorites','DELETE',{id:favorite.id},bob.cookie);
  assert.equal((await call(db,'favorites','GET',null,alice.cookie)).body.favorites.length,1);
  assert.equal((await call(db,'favorites','PUT',{favorite:{...favorite,url:'javascript:alert(1)'}},alice.cookie)).response.status,400);
  assert.equal((await call(db,'login','POST',{username:'alice',password:'wrong'})).response.status,401);
  const logged=await call(db,'login','POST',{username:'alice',password:'a strong password 123'});assert.equal(logged.response.status,200);
  const changed=await call(db,'password','POST',{currentPassword:'a strong password 123',password:'a new strong password 456'},logged.cookie);assert.equal(changed.response.status,200);
  assert.equal((await call(db,'session','GET',null,alice.cookie)).body.user,null);
  assert.equal((await call(db,'session','GET',null,changed.cookie)).body.user.username,'alice');
  await call(db,'logout','POST',{},changed.cookie);
  assert.equal((await call(db,'session','GET',null,changed.cookie)).body.user,null);
 } finally {db.sqlite.close();}
});
test('invitations are single-use and expire; registration is unavailable; cross-origin writes denied',async()=>{
 const db=database();
 try {
  const token=await invite(db,'owner');
  assert.equal((await call(db,'activate','POST',{invite:token,password:'password sufficiently long'})).response.status,200);
  assert.equal((await call(db,'activate','POST',{invite:token,password:'password sufficiently long'})).response.status,403);
  const expired=await invite(db,'expired');db.sqlite.exec('UPDATE invitations SET expires_at=0');
  assert.equal((await call(db,'activate','POST',{invite:expired,password:'password sufficiently long'})).response.status,403);
  assert.equal((await call(db,'register','POST',{})).response.status,401);
  const response=await handleAccounts(new Request(origin+'/api/login',{method:'POST',headers:{Origin:'https://other.example','Content-Type':'application/json'},body:'{}'}),{ACCOUNTS_DB:db});assert.equal(response.status,403);
 } finally {db.sqlite.close();}
});
test('login guesses are rate limited without disclosing account existence',async()=>{
 const db=database();
 try {for(let i=0;i<10;i++)assert.equal((await call(db,'login','POST',{username:'unknown',password:'wrong'})).response.status,401);assert.equal((await call(db,'login','POST',{username:'unknown',password:'wrong'})).response.status,429);}finally{db.sqlite.close();}
});

test('six-character passwords work for activation and changes; five characters are rejected',async()=>{
 const db=database();
 try {
  const token=await invite(db,'sixchar');
  assert.equal((await call(db,'activate','POST',{invite:token,password:'abc12'})).response.status,400);
  const activated=await call(db,'activate','POST',{invite:token,password:'abc123'});
  assert.equal(activated.response.status,200);
  assert.equal((await call(db,'login','POST',{username:'sixchar',password:'abc123'})).response.status,200);
  assert.equal((await call(db,'password','POST',{currentPassword:'abc123',password:'xyz45'},activated.cookie)).response.status,400);
  assert.equal((await call(db,'password','POST',{currentPassword:'abc123',password:'xyz456'},activated.cookie)).response.status,200);
  assert.equal((await call(db,'login','POST',{username:'sixchar',password:'xyz456'})).response.status,200);
 } finally {db.sqlite.close();}
});
