import {randomBytes} from 'node:crypto';
import {act,advance,create,join,nameOf,view} from '../src/game.mjs';
import {playerSession,post,refill,replaceAll,walletKey} from '../server/wallet.mjs';

export const ttl = 86400;
export const key = code => 'game-night:v1:' + code;
const directory = 'game-night:directory:v1';
const publish = "if not redis.call('SET',KEYS[1],ARGV[1],'EX',ARGV[2],'NX') then return 0 end redis.call('ZREMRANGEBYSCORE',KEYS[2],'-inf',ARGV[4]); redis.call('ZADD',KEYS[2],ARGV[5],ARGV[3]); return 1";
async function listRooms(store) {
  const codes=await store(['ZREVRANGEBYSCORE',directory,'+inf',Date.now(),'LIMIT',0,100]);
  if(!codes?.length)return [];
  const rows=await store(['MGET',...codes.map(key)]);
  return rows.flatMap((raw,index)=>{
    if(!raw)return [];
    const room=JSON.parse(raw);
    if(!room.listed||room.phase==='closed')return [];
    return [{code:codes[index],seats:room.players.length,playing:room.phase==='playing'}];
  });
}
export async function redis(command) {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) throw new Error('Room storage is unavailable. Connect Redis to this project.');
  const response = await fetch(url,{
    method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
    body:JSON.stringify(command),signal:AbortSignal.timeout(5000)
  });
  if (!response.ok) throw new Error('Room storage is temporarily unavailable.');
  const data = await response.json();
  if (data.error) throw new Error('Room storage is temporarily unavailable.');
  return data.result;
}
export const swap = "if redis.call('GET',KEYS[1])==ARGV[1] then redis.call('SET',KEYS[1],ARGV[2],'EX',ARGV[3]); return 1 end return 0";
export const json = (data,status=200) => Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
async function loadWallets(room,store){
  if(room.practice)return [];
  const members=room.players.filter(player=>player.account);
  if(!members.length)return [];
  const keys=members.map(player=>walletKey(player.account));
  const values=await store(['MGET',...keys]);
  return members.map((player,index)=>{
    const raw=values[index];
    if(!raw)throw new Error('A player wallet is unavailable.');
    const value=JSON.parse(raw);
    player.balance=value.balance;
    player.name=value.displayName??value.username;
    player.practice=!!value.refill;
    return {key:keys[index],raw,value,player};
  });
}
async function saveRoom(store,code,raw,room,wallets,action){
  const reason=action==='show'||action==='fold'?'Room '+code+' payout':'Room '+code+' bet';
  const changes=wallets.flatMap(({player,key,raw,value})=>{
    const delta=player.balance-value.balance;
    if(!delta)return [];
    post(value,delta,'Teen Patti',reason);
    if(delta<0){refill(value);player.balance=value.balance;}
    return [{key,raw,value}];
  });
  if(changes.length)return replaceAll(store,[{key:key(code),raw,value:room,ttl},...changes]);
  return store(['EVAL',swap,1,key(code),raw,JSON.stringify(room),ttl]);
}
export function roomHandler(store = redis) {
return {async fetch(request) {
  if(request.method!=='POST') return json({error:'Use POST.'},405);
  try {
    if(Number(request.headers.get('content-length'))>4096) return json({error:'Request too large.'},413);
    const body=await request.json();
    const {action,code,token,amount}=body;
    if(action==='list') return json({rooms:await listRooms(store)});
    if(code==='220066') return json({error:'Room 220066 is no longer available.'},410);
    const id=randomBytes(24).toString('hex');
    const account=(await playerSession(request,store))?.username;
    if(action==='create'){
      const name=account??nameOf(body.name);
      for(let attempt=0;attempt<4;attempt++){
        const chosen=body.code;
        if(chosen && (typeof chosen!=='string' || !/^[0-9]{6}$/.test(chosen))) {
          throw new Error('Custom codes must be exactly six digits.');
        }
        const code=chosen || randomBytes(4).toString('hex').toUpperCase();
        const room=create(id,name);
        room.practice=body.practice===true;
        room.listed=!room.practice&&body.listed===true;
        if(account){room.players[0].account=account;await loadWallets(room,store);}
        const now=Date.now();
        const stored=room.listed
          ? await store(['EVAL',publish,2,key(code),directory,JSON.stringify(room),ttl,code,now,now+ttl*1000])
          : await store(['SET',key(code),JSON.stringify(room),'EX',ttl,'NX']);
        if(stored) return json({code,token:id,room:view(room,id)});
        if(chosen) return json({error:'That room code is already in use. Join it or clear the code to create another.'},409);
      }
      throw new Error('Could not create a room. Try again.');
    }
    if(typeof code!=='string' || !/^(?:[A-F0-9]{8}|[0-9]{6})$/.test(code)) throw new Error('Enter the six-digit or eight-character room code.');
    if(action!=='join' && (typeof token!=='string' || !/^[a-f0-9]{48}$/.test(token))) throw new Error('Join the room first.');
    for(let attempt=0;attempt<5;attempt++){
      const raw=await store(['GET',key(code)]);
      if(!raw) return json({error:'Room not found or expired.'},404);
      const room=JSON.parse(raw);
      if(room.phase==='closed')return json({error:'An administrator closed this room.'},410);
      if(action!=='join'){
        const seat=room.players.find(player=>player.id===token);
        if(seat?.account&&seat.account!==account)return json({error:'Sign in to the account that owns this seat.'},403);
      }
      if(action==='join'&&account){
        const existing=room.players.find(player=>player.account===account);
        if(existing){
          await loadWallets(room,store);
          return json({code,token:existing.id,room:view(room,existing.id)});
        }
      }
      if(action==='join'){
        join(room,id,account??nameOf(body.name));
        if(account)room.players.at(-1).account=account;
      }
      const wallets=await loadWallets(room,store);
      if(action==='state') {
        view(room,token);
        if(!advance(room)) return json({room:view(room,token)});
        if(await saveRoom(store,code,raw,room,wallets,action)) {
          return json({room:view(room,token)});
        }
        continue;
      }
      if(room.paused && action!=='join')return json({error:'This room is paused by an administrator.'},409);
      if(action!=='join') act(room,token,action,amount);
      if(await saveRoom(store,code,raw,room,wallets,action)){
        return json(action==='join' ? {code,token:id,room:view(room,id)} : {room:view(room,token)});
      }
    }
    return json({error:'The table changed. Try again.'},409);
  } catch(error) {
    if(error.message==='Join the room first.') return json({error:error.message},403);
    return json({error:error instanceof SyntaxError ? 'Invalid request.' : error.message},400);
  }
}};

}
export default roomHandler();











