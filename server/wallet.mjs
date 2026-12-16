import {randomBytes,scrypt,timingSafeEqual} from 'node:crypto';
import {promisify} from 'node:util';
const derive=promisify(scrypt);
export const walletKey=name=>'game-night:account:v1:'+name;
const sessionKey=token=>'game-night:player-session:v1:'+token;
const maxBalance=1_000_000_000;
const sessionAge=604800;
export const accountName=name=>{
  const value=typeof name==='string'?name.trim().toLowerCase():'';
  if(!/^[a-z0-9_]{3,24}$/.test(value)) throw new Error('Use 3–24 letters, digits, or underscores for your username.');
  return value;
};
export function post(account,delta,game,reason){
  const balance=account.balance+delta;
  if(!Number.isSafeInteger(balance)||balance<0||balance>maxBalance)throw new Error('This transaction exceeds the wallet balance or limit.');
  account.balance=balance;
  account.entries.unshift({at:Date.now(),delta,game,reason,balance});
  account.entries=account.entries.slice(0,200);
}
export function refill(account){
  if(account.refill&&account.balance<account.refill){
    post(account,account.refill-account.balance,'Wallet','Automatic practice refill');
  }
}
export const walletView=account=>({username:account.username,displayName:account.displayName??account.username,balance:account.balance,refill:account.refill??0,entries:account.entries});
export async function makeAccount(username,password,displayName=username){
  if(typeof password!=='string'||password.length<10||password.length>128)throw new Error('Use a password of 10–128 characters.');
  const salt=randomBytes(16).toString('hex');
  const hash=(await derive(password,salt,64)).toString('hex');
  const account={username,displayName,salt,hash,balance:0,entries:[],spins:[]};
  post(account,1000,'Wallet','Starting chips');
  return account;
}
export async function authenticate(account,password){
  if(typeof password!=='string'||password.length>128)return false;
  const candidate=await derive(password,account?.salt??'game-night-dummy-salt',64);
  return Boolean(account&&timingSafeEqual(candidate,Buffer.from(account.hash,'hex')));
}
export async function playerSession(request,store){
  const token=request.headers.get('cookie')?.match(/(?:^|;\s*)game_night_player=([a-f0-9]{48})(?:;|$)/)?.[1];
  return token?{token,username:await store(['GET',sessionKey(token)])}:null;
}
export async function openSession(username,store){
  const token=randomBytes(24).toString('hex');
  await store(['SET',sessionKey(token),username,'EX',sessionAge]);
  return playerCookie(token,sessionAge);
}
export async function closeSession(request,store){
  const session=await playerSession(request,store);
  if(session)await store(['DEL',sessionKey(session.token)]);
  return playerCookie('',0);
}
function playerCookie(token,age){
  return 'game_night_player='+token+'; Path=/; Max-Age='+age+'; HttpOnly; Secure; SameSite=Strict';
}
// Compare all records before committing any replacements. The room expires, wallets do not.
const transaction="for i,k in ipairs(KEYS) do if redis.call('GET',k)~=ARGV[(i-1)*3+1] then return 0 end end for i,k in ipairs(KEYS) do local offset=(i-1)*3; local ttl=tonumber(ARGV[offset+3]); if ttl>0 then redis.call('SET',k,ARGV[offset+2],'EX',ttl) else redis.call('SET',k,ARGV[offset+2]) end end return 1";
export async function replaceAll(store,records){
  if(!records.length)return true;
  return Boolean(await store(['EVAL',transaction,records.length,...records.map(r=>r.key),...records.flatMap(r=>[r.raw,JSON.stringify(r.value),r.ttl??0])]));
}
export async function editWallet(store,username,update){
  const key=walletKey(username);
  for(let retry=0;retry<8;retry++){
    const raw=await store(['GET',key]);
    if(!raw)throw new Error('Player account not found.');
    const account=JSON.parse(raw);
    const extra=update(account);
    if(await replaceAll(store,[{key,raw,value:account}]))return {wallet:walletView(account),...extra};
  }
  throw new Error('The wallet changed. Try again.');
}

