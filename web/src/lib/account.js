import { reactive } from 'vue';
export const account = reactive({user:null, favorites:[], ready:false, busy:false, error:'', syncing:false, pending:0});
let queue=[], flushing=false, initialized=false, refreshPromise=null;
const queueKey=()=>`deals.pending.${account.user?.id}`;
function saveQueue() { account.pending=queue.length; if(account.user) localStorage.setItem(queueKey(),JSON.stringify(queue)); }
export async function api(path,method='GET',body) {
  const response=await fetch('/api/'+path,{method,credentials:'same-origin',cache:'no-store',headers:body?{'Content-Type':'application/json'}:{},body:body?JSON.stringify(body):undefined});
  const value=await response.json();
  if(!response.ok) throw Object.assign(new Error(value.error || '请求失败'),{status:response.status});
  return value;
}
function applyOperation(list,operation) {
  const next=list.filter(x=>x.id!==operation.id);
  if(operation.favorite) next.unshift(operation.favorite);
  return next;
}
export async function refreshFavorites() {
  if(!account.user || flushing || queue.length) return;
  const owner=account.user.id;
  try { const value=await api('favorites'); if(account.user?.id===owner && !queue.length) account.favorites=value.favorites; }
  catch(error) { account.error=error.message; }
}
export async function flush() {
  if(flushing || !account.user || !queue.length) return;
  flushing=true; account.syncing=true; const owner=account.user.id;
  try {
    while(queue.length && account.user?.id===owner) {
      const op=queue[0];
      const result=await api('favorites',op.favorite?'PUT':'DELETE',op.favorite?{favorite:op.favorite}:{id:op.id});
      if(account.user?.id!==owner) break;
      queue.shift(); saveQueue();
      account.favorites=queue.reduce(applyOperation,result.favorites);
    }
    account.error='';
  } catch(error) { account.error=error.status===401?'登录已过期，请重新登录；未同步操作已保留。':'暂未同步：'+error.message; if(error.status===401){account.user=null;account.favorites=[];queue=[];account.pending=0;} }
  finally { flushing=false; account.syncing=false; }
}
export function setCloudFavorite(favorite,on,id=favorite?.id) {
  if(!account.user) return;
  const op={id,favorite:on?favorite:null};
  queue.push(op); account.favorites=applyOperation(account.favorites,op); saveQueue(); void flush();
}
async function enter(user) {
  account.user=user; account.favorites=[]; account.error='';
  try { queue=JSON.parse(localStorage.getItem(queueKey())||'[]'); if(!Array.isArray(queue)) queue=[]; } catch { queue=[]; }
  account.pending=queue.length;
  const result=await api('favorites'); account.favorites=queue.reduce(applyOperation,result.favorites);
  await flush();
}
export async function login(username,password,invite='') {
  account.busy=true; account.error='';
  try { const result=await api(invite?'activate':'login','POST',invite?{invite,password,acceptAdminVisibility:true}:{username,password}); await enter(result.user); }
  catch(error) { account.error=error.message; throw error; }
  finally { account.busy=false; }
}
export async function logout() {
  if(account.syncing || queue.length) throw new Error('还有未同步的收藏，请先重试同步后退出。');
  await api('logout','POST',{}); account.user=null; account.favorites=[]; queue=[]; account.pending=0; account.error='';
}
export async function importLocalFavorites() {
  let list; try {list=JSON.parse(localStorage.getItem('deals.favorites')||'[]');} catch {list=[];}
  if(!Array.isArray(list)) return;
  for(const favorite of list) if(!account.favorites.some(x=>x.id===favorite.id)) setCloudFavorite(favorite,true);
  await flush();
}
export function initializeAccount() {
  if(initialized || location.protocol==='file:') return;
  initialized=true;
  refreshPromise=(async()=>{try {const {user}=await api('session'); if(user) await enter(user);} catch { /* browsing remains available */ } finally {account.ready=true;} })();
  const refresh=()=>{if(document.visibilityState==='visible' && account.user) void (queue.length?flush():refreshFavorites());};
  window.addEventListener('focus',refresh); window.addEventListener('online',refresh);
  document.addEventListener('visibilitychange',refresh);
  setInterval(refresh,30000);
  return refreshPromise;
}
