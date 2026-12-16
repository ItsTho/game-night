import {createHash,createHmac,randomBytes,timingSafeEqual} from 'node:crypto';
import {json,key,redis,swap,ttl} from './room.mjs';
import {accountName,editWallet,post,refill,walletKey,walletView} from '../server/wallet.mjs';

const sessionAge=4*60*60;
const matchCode=/^(?:[0-9]{6}|[A-F0-9]{8})$/;
const rateLimit="local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],ARGV[1]); end return n";
const digest=value=>createHash('sha256').update(value).digest();
const same=(a,b)=>timingSafeEqual(digest(a),digest(b));
const sign=(payload,secret)=>createHmac('sha256',secret).update('game-night-admin:'+payload).digest('hex');
function issue(secret){
  const payload=Date.now()+'.'+randomBytes(24).toString('hex');
  return payload+'.'+sign(payload,secret);
}
function validSession(request,secret){
  const cookie=request.headers.get('cookie')?.match(/(?:^|;\s*)game_night_admin=([^;]+)/)?.[1]??'';
  const [issued,nonce,signature]=cookie.split('.');
  if(!/^\d{13}$/.test(issued??'')||!/^([a-f0-9]{48})$/.test(nonce??'')||!/^([a-f0-9]{64})$/.test(signature??''))return false;
  const age=Date.now()-Number(issued);
  return age>=0&&age<sessionAge*1000&&same(signature,sign(issued+'.'+nonce,secret));
}
function cookieResponse(value,age){
  return Response.json({ok:true},{headers:{
    'Cache-Control':'no-store',
    'Set-Cookie':'game_night_admin='+value+'; Path=/api/admin; Max-Age='+age+'; HttpOnly; Secure; SameSite=Strict'
  }});
}
function summary(code,room){
  return {
    code,phase:room.phase,listed:!!room.listed,practice:!!room.practice,paused:!!room.paused,pot:room.pot,
    hand:room.handNumber??0,level:room.level,notice:room.notice??null,result:room.result??null,
    canEditCards:room.practice&&room.phase==='playing'&&!room.pot&&!room.level&&!room.players.some(player=>player.seen),
    players:room.players.map(p=>({name:p.name,balance:p.balance,folded:!!p.folded,seen:!!p.seen,matched:p.matched??0}))
  };
}
function setPracticeHand(room,playerName,cards){
  if(!room.practice)throw new Error('Card setup is available only in practice rooms.');
  if(room.phase!=='playing'||room.pot||room.players.some(player=>player.seen||player.matched)){
    throw new Error('Set cards after dealing and before anyone views or bets.');
  }
  const player=room.players.find(entry=>entry.name===playerName&&entry.hand&&!entry.folded);
  if(!player)throw new Error('Select a seated player with an active hand.');
  if(typeof cards!=='string')throw new Error('Enter three cards, such as AS KH 10D.');
  const suits={S:'♠',H:'♥',D:'♦',C:'♣'};
  const faces={A:14,K:13,Q:12,J:11};
  const parsed=cards.trim().toUpperCase().split(/\s+/).map(card=>{
    const match=card.match(/^(10|[2-9AJQK])([SHDC])$/);
    if(!match)throw new Error('Use rank and suit letters, such as AS KH 10D.');
    return {rank:faces[match[1]]??Number(match[1]),suit:suits[match[2]]};
  });
  const cardId=card=>card.rank+card.suit;
  const occupied=new Set(room.players.filter(entry=>entry!==player).flatMap(entry=>(entry.hand??[]).map(cardId)));
  if(parsed.length!==3||new Set(parsed.map(cardId)).size!==3||parsed.some(card=>occupied.has(cardId(card)))){
    throw new Error('Choose three different cards that are not in another hand.');
  }
  player.hand=parsed;
}
function moderate(room,action,message,playerName,cards){
  if(room.phase==='closed')throw new Error('This room is already closed.');
  if(action==='set-hand'){setPracticeHand(room,playerName,cards);return;}
  if(action==='close'){
    room.phase='closed';room.paused=false;room.nextDealAt=null;return;
  }
  if(action==='pause'){room.paused=true;return;}
  if(action==='resume'){
    room.paused=false;
    if(room.nextDealAt)room.nextDealAt=Date.now()+3000;
    return;
  }
  const id=randomBytes(8).toString('hex');
  if(action==='confetti'){room.notice={id,kind:'confetti',message:'The admin sent confetti!'};return;}
  if(action==='glow'){room.notice={id,kind:'glow',message:'The admin switched on the table spotlight!'};return;}
  if(action==='clear'){room.notice=null;return;}
  if(action==='notice'){
    const text=typeof message==='string'?message.trim():'';
    if(!text||text.length>180)throw new Error('Write a message of 1–180 characters.');
    room.notice={id,kind:'help',message:text};return;
  }
  throw new Error('Unknown administrative action.');
}
export function adminHandler(store=redis,getSecret=()=>process.env.GAME_NIGHT_ADMIN_PASSWORD){
  return {async fetch(request){
    if(request.method!=='POST')return json({error:'Use POST.'},405);
    const origin=request.headers.get('origin');
    if(origin&&origin!==new URL(request.url).origin)return json({error:'Origin not allowed.'},403);
    const secret=getSecret();
    if(!secret||secret.length<20)return json({error:'Admin login has not been configured.'},503);
    try{
      if(Number(request.headers.get('content-length'))>4096)return json({error:'Request too large.'},413);
      const {action,password,code,message,username,amount,playerName,cards,cursor='0'}=await request.json();
      if(action==='login'){
        const ip=(request.headers.get('x-vercel-forwarded-for')??request.headers.get('x-forwarded-for')??'unknown').split(',')[0].trim();
        const bucket='game-night:admin-attempts:'+digest(ip).toString('hex');
        if(await store(['EVAL',rateLimit,1,bucket,900])>12)return json({error:'Too many attempts. Try again in 15 minutes.'},429);
        if(typeof password!=='string'||password.length>512||!same(password,secret))return json({error:'Incorrect admin password.'},401);
        return cookieResponse(issue(secret),sessionAge);
      }
      if(!validSession(request,secret))return json({error:'Sign in as an administrator.'},401);
      if(action==='logout')return cookieResponse('',0);
      if(action==='players'){
        if(typeof cursor!=='string'||!/^\d{1,24}$/.test(cursor))return json({error:'Invalid player cursor.'},400);
        const prefix=walletKey('');
        const [next,keys]=await store(['SCAN',cursor,'MATCH',prefix+'*','COUNT',100]);
        const accounts=keys.filter(key=>key.startsWith(prefix));
        const rows=accounts.length?await store(['MGET',...accounts]):[];
        return json({cursor:String(next),players:rows.flatMap(raw=>{
          if(!raw)return [];
          const {username,displayName,balance,refill}=JSON.parse(raw);
          return [{username,displayName:displayName??username,balance,refill:refill??0}];
        })});
      }
      if(action==='player'){
        const raw=await store(['GET',walletKey(accountName(username))]);
        if(!raw)return json({error:'Player account not found.'},404);
        return json({wallet:walletView(JSON.parse(raw))});
      }
      if(action==='topup'){
        if(!Number.isSafeInteger(amount)||amount<1||amount>1000000)return json({error:'Enter a target from ₹1 to ₹10,00,000.'},400);
        return json(await editWallet(store,accountName(username),account=>{
          if(account.balance<amount)post(account,amount-account.balance,'Admin','One-time refill');
        }));
      }
      if(action==='refill'){
        if(!Number.isSafeInteger(amount)||amount<0||amount>1000000)return json({error:'Enter a refill floor from ₹0 to ₹10,00,000.'},400);
        return json(await editWallet(store,accountName(username),account=>{
          account.refill=amount;
          refill(account);
        }));
      }
      if(action==='credit'||action==='debit'){
        if(!Number.isSafeInteger(amount)||amount<1||amount>1000000)return json({error:'Enter a chip adjustment from ₹1 to ₹10,00,000.'},400);
        const name=accountName(username);
        const removing=action==='debit';
        return json(await editWallet(store,name,account=>{
          if(removing&&amount>account.balance)throw new Error('Cannot remove more chips than the player has.');
          post(account,removing?-amount:amount,'Admin',removing?'Chips removed':'Chip credit');
        }));
      }
      if(action==='rooms'){
        if(typeof cursor!=='string'||!/^\d{1,24}$/.test(cursor))return json({error:'Invalid room cursor.'},400);
        const [next,keys]=await store(['SCAN',cursor,'MATCH','game-night:v1:*','COUNT',100]);
        const roomKeys=keys.filter(k=>matchCode.test(k.slice(key('').length)));
        const raw=roomKeys.length?await store(['MGET',...roomKeys]):[];
        return json({cursor:String(next),rooms:raw.flatMap((value,index)=>{
          if(!value)return [];
          const room=JSON.parse(value);
          return room.phase==='closed'?[]:[summary(roomKeys[index].slice(key('').length),room)];
        })});
      }
      if(typeof code!=='string'||!matchCode.test(code))return json({error:'Invalid room code.'},400);
      for(let attempt=0;attempt<5;attempt++){
        const raw=await store(['GET',key(code)]);
        if(!raw)return json({error:'Room expired or does not exist.'},404);
        const room=JSON.parse(raw);
        if(action==='watch')return json({room:summary(code,room)});
        moderate(room,action,message,playerName,cards);
        if(await store(['EVAL',swap,1,key(code),raw,JSON.stringify(room),ttl]))return json({room:summary(code,room)});
      }
      return json({error:'Room changed. Try again.'},409);
    }catch(error){
      return json({error:error instanceof SyntaxError?'Invalid request.':error.message},400);
    }
  }};
}
export default adminHandler();





