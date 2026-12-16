import {createHash} from 'node:crypto';
import {redis,json} from './room.mjs';
import {accountName,authenticate,closeSession,editWallet,makeAccount,openSession,playerSession,post,refill,walletKey,walletView} from '../server/wallet.mjs';
import {bets,payout,spinNumber} from '../public/roulette-game.mjs';

const attempts="local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],ARGV[1]); end return n";
const sessionResponse=cookie=>Response.json({ok:true},{headers:{'Set-Cookie':cookie,'Cache-Control':'no-store'}});
export function playerHandler(store=redis){
 return {async fetch(request){
  if(request.method!=='POST')return json({error:'Use POST.'},405);
  if(request.headers.get('origin')&&request.headers.get('origin')!==new URL(request.url).origin)return json({error:'Origin not allowed.'},403);
  try{
    const bytes=await request.text();
    if(bytes.length>4096)return json({error:'Request too large.'},413);
    const {action,username,password,wagers,operation}=JSON.parse(bytes);
    if(action==='register'||action==='login'){
      const name=accountName(username);
      const ip=(request.headers.get('x-vercel-forwarded-for')??'unknown').split(',')[0].trim();
      const bucket='game-night:player-attempts:'+createHash('sha256').update(action+':'+name+':'+ip).digest('hex');
      if(await store(['EVAL',attempts,1,bucket,900])>12)return json({error:'Too many attempts. Try again in 15 minutes.'},429);
      if(action==='register'){
        const account=await makeAccount(name,password,username.trim());
        if(!await store(['SET',walletKey(name),JSON.stringify(account),'NX']))return json({error:'Username is already in use.'},409);
      }else{
        const raw=await store(['GET',walletKey(name)]);
        if(!await authenticate(raw?JSON.parse(raw):null,password))return json({error:'Incorrect username or password.'},401);
      }
      return sessionResponse(await openSession(name,store));
    }
    if(action==='logout')return sessionResponse(await closeSession(request,store));
    const session=await playerSession(request,store);
    if(!session?.username)return json({error:'Sign in to your player account.'},401);
    if(action==='wallet'){
      const raw=await store(['GET',walletKey(session.username)]);
      if(!raw)return json({error:'Account unavailable.'},404);
      return json({wallet:walletView(JSON.parse(raw))});
    }
    if(action!=='spin')return json({error:'Unknown action.'},400);
    if(typeof operation!=='string'||!/^[a-f0-9]{32}$/.test(operation)||!wagers||Array.isArray(wagers)||typeof wagers!=='object')return json({error:'Invalid spin.'},400);
    let stake=0;
    for(const [id,amount] of Object.entries(wagers)){
      if(!Object.hasOwn(bets,id)||!Number.isSafeInteger(amount)||amount<1||amount>100000)throw new Error('Invalid roulette bet.');
      stake+=amount;
    }
    if(!stake||stake>100000)throw new Error('Place a roulette bet up to ₹1,00,000.');
    const number=spinNumber();
    return json(await editWallet(store,session.username,account=>{
      const prior=account.spins.find(spin=>spin.operation===operation);
      if(prior)return {spin:prior};
      if(stake>account.balance)throw new Error('Your shared wallet cannot cover that bet.');
      const won=payout(wagers,number);
      post(account,-stake,'Roulette','Spin stake');
      if(won)post(account,won,'Roulette','Payout on '+number);
      if(won<stake)refill(account);
      const spin={operation,number,stake,won};
      account.spins.unshift(spin);
      account.spins=account.spins.slice(0,100);
      return {spin};
    }));
  }catch(error){return json({error:error instanceof SyntaxError?'Invalid request.':error.message},400);}
 }};
}
export default playerHandler();

