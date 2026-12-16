import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {previewServer} from './preview.mjs';

test('two browser sessions can play one hand without leaking cards',async t=>{
  const server=previewServer().listen(0,'127.0.0.1');
  t.after(()=>server.close());
  await once(server,'listening');
  const origin='http://127.0.0.1:'+server.address().port;
  assert.match(await (await fetch(origin)).text(),/Game Night/);
  async function api(action,fields={},status=200){
    const response=await fetch(origin+'/api/room',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,...fields})});
    const data=await response.json();
    assert.equal(response.status,status,JSON.stringify(data));
    return data;
  }
  await api('create',{name:'Host',code:'220066'},410);
  await api('join',{name:'Guest',code:'220066'},410);
  const host=await api('create',{name:'Host',code:'561037',listed:true});
  assert.equal(host.code,'561037');
  await api('create',{name:'Private Host'});
  const directory=await api('list');
  assert.deepEqual(directory.rooms,[{code:'561037',seats:1,playing:false}]);
  await api('create',{name:'Second Host',code:'561037'},409);
  await api('create',{name:'Second Host',code:'12345'},400);
  const guest=await api('join',{code:host.code,name:'Friend'});
  const H={code:host.code,token:host.token};
  const G={code:host.code,token:guest.token};
  await api('state',{...H,token:'a'.repeat(48)},403);
  const dealt=(await api('deal',H)).room;
  const late=await api('join',{code:host.code,name:'Late'});
  assert.equal(late.room.own.active,false);
  assert.equal((await api('state',H)).room.players.find(p=>p.name==='Late').waiting,true);
  assert.equal(dealt.own.cards,null);
  const peek=(await api('peek',H)).room;
  assert.equal(peek.own.cards.length,3);
  const hidden=(await api('state',G)).room;
  assert.equal(hidden.own.cards,null);
  assert.ok(hidden.players.every(p=>!('shown' in p) && !('id' in p)));
  assert.equal((await api('raise',{...H,amount:51})).room.pot,51);
  assert.equal((await api('state',G)).room.own.due,26);
  await api('show',H,400);
  assert.equal((await api('call',G)).room.pot,77);
  const settled=(await api('show',H)).room;
  assert.equal(settled.pot,0);
  assert.equal(settled.result.amount,77);
  assert.equal(settled.players.reduce((sum,p)=>sum+p.balance,0),3000);
  assert.equal(new Set(settled.players.flatMap(p=>p.shown??[]).map(c=>c.rank+c.suit)).size,6);
  await api('deal',H);
  await api('auto',G);
  assert.equal((await api('raise',{...H,amount:20})).room.pot,20);
  await api('fold',{code:late.code,token:late.token});
  const folded=(await api('fold',G)).room;
  assert.deepEqual(folded.result.names,['Host']);
  assert.equal(folded.result.reveal,false);
});






test('automatic deals wait for two seats and leave time for the result',async()=>{
  const {act,advance,create,join,rank,view}=await import('./game.mjs');
  const room=create('a','A');
  assert.equal(advance(room),false);
  join(room,'b','B');
  assert.equal(advance(room,room.nextDealAt-1),false);
  assert.equal(advance(room,room.nextDealAt),true);
  assert.equal(room.handNumber,1);
  assert.equal(view(room,'b').own.cards,null);
  act(room,'b','fold');
  assert.equal(room.phase,'finished');
  assert.equal(advance(room,room.nextDealAt-1),false);
  assert.equal(advance(room,room.nextDealAt),true);
  assert.equal(room.handNumber,2);
  const trio=[{rank:14,suit:'♠'},{rank:14,suit:'♥'},{rank:14,suit:'♦'}];
  assert.equal(rank(trio)[0],'Trio');
});



test('European roulette covers all pockets and pays zero only straight up',async()=>{
  const {wheel,color,payout,spinNumber}=await import('../public/roulette-game.mjs');
  assert.equal(new Set(wheel).size,37);
  assert.equal(wheel.filter(n=>color(n)==='red').length,18);
  assert.equal(wheel.filter(n=>color(n)==='black').length,18);
  assert.equal(payout({number0:10,red:10,black:10,even:10,low:10,dozen1:10,column0:10},0),360);
  assert.equal(payout({number32:10,red:10,even:10,high:10,dozen3:10,column2:10},32),480);
  for(let i=0;i<37;i++)assert.ok(wheel.includes(spinNumber()));
});

test('admin commands require credentials and never return private cards',async()=>{
  const {adminHandler}=await import('../api/admin.mjs');
  const {roomHandler}=await import('../api/room.mjs');
  const {memoryStore}=await import('./preview.mjs');
  const store=memoryStore();
  const admin=adminHandler(store,()=> 'test-only-password-at-least-twenty');
  const room=roomHandler(store);
  function send(handler,body,cookie=''){
    return handler.fetch(new Request('https://example.com/api/admin',{
      method:'POST',headers:{'content-type':'application/json',cookie},body:JSON.stringify(body)
    }));
  }
  assert.equal((await send(admin,{action:'rooms'})).status,401);
  assert.equal((await send(admin,{action:'login',password:'incorrect'})).status,401);
  const login=await send(admin,{action:'login',password:'test-only-password-at-least-twenty'});
  assert.equal(login.status,200);
  const cookie=login.headers.get('set-cookie').split(';')[0];
  const created=await (await send(room,{action:'create',name:'Host'})).json();
  const {code,token}=created;
  await send(room,{action:'join',code,name:'Friend'});
  await send(room,{action:'deal',code,token});
  assert.equal((await send(admin,{action:'set-hand',code,playerName:'Host',cards:'AS KH 10D'},cookie)).status,400);
  await send(room,{action:'peek',code,token});
  const list=await (await send(admin,{action:'rooms'},cookie)).json();
  assert.equal(list.rooms[0].code,code);
  assert.equal(list.rooms[0].players[0].seen,true);
  assert.equal(list.rooms[0].players[0].hand,undefined);
  assert.equal(list.rooms[0].players[0].id,undefined);
  assert.equal((await send(admin,{action:'pause',code},cookie)).status,200);
  assert.equal((await send(room,{action:'raise',amount:20,code,token})).status,409);
  await send(admin,{action:'notice',code,message:'Need help? Ask the admin.'},cookie);
  const paused=await (await send(room,{action:'state',code,token})).json();
  assert.equal(paused.room.notice.message,'Need help? Ask the admin.');
  await send(admin,{action:'resume',code},cookie);
  assert.equal((await send(room,{action:'raise',amount:20,code,token})).status,200);
  await send(admin,{action:'close',code},cookie);
  assert.equal((await send(room,{action:'state',code,token})).status,410);
  const practice=await (await send(room,{action:'create',name:'Tester',practice:true,listed:true})).json();
  await send(room,{action:'join',code:practice.code,name:'Practice guest'});
  await send(room,{action:'deal',code:practice.code,token:practice.token});
  const stored=JSON.parse(await store(['GET','game-night:v1:'+practice.code]));
  const suits={'♠':'S','♥':'H','♦':'D','♣':'C'};
  const faces={14:'A',13:'K',12:'Q',11:'J'};
  const codes=stored.players[0].hand.map(card=>(faces[card.rank]??card.rank)+suits[card.suit]).reverse().join(' ');
  const setup={action:'set-hand',code:practice.code,playerName:'Tester',cards:codes};
  assert.equal((await send(admin,setup,cookie)).status,200);
  const revealed=await (await send(room,{action:'peek',code:practice.code,token:practice.token})).json();
  assert.equal(revealed.room.practice,true);
  assert.deepEqual(revealed.room.own.cards,stored.players[0].hand.slice().reverse());
  assert.equal((await send(admin,setup,cookie)).status,400);
});

test('one player wallet follows Teen Patti and roulette and records admin credit',async()=>{
  const {playerHandler}=await import('../api/player.mjs');
  const {roomHandler}=await import('../api/room.mjs');
  const {adminHandler}=await import('../api/admin.mjs');
  const {memoryStore}=await import('./preview.mjs');
  const store=memoryStore();
  const player=playerHandler(store);
  const room=roomHandler(store);
  const admin=adminHandler(store,()=> 'test-only-password-at-least-twenty');
  const send=(handler,body,cookie='')=>handler.fetch(new Request('https://game.example/api/',{
    method:'POST',headers:{'Content-Type':'application/json',cookie},body:JSON.stringify(body)
  }));
  const registration=await send(player,{action:'register',username:'test_seat',password:'test-password-not-real'});
  assert.equal(registration.status,200);
  const playerCookie=registration.headers.get('set-cookie').split(';')[0];
  assert.equal((await send(player,{action:'login',username:'test_seat',password:'incorrect'})).status,401);
  const adminLogin=await send(admin,{action:'login',password:'test-only-password-at-least-twenty'});
  const adminCookie=adminLogin.headers.get('set-cookie').split(';')[0];
  const credit=await send(admin,{action:'credit',username:'test_seat',amount:5000},adminCookie);
  assert.equal((await credit.json()).wallet.balance,6000);
  const {code,token}=await (await send(room,{action:'create'},playerCookie)).json();
  const guest=await (await send(room,{action:'join',code,name:'Friend'})).json();
  assert.equal((await send(room,{action:'deal',code,token})).status,403);
  assert.equal((await send(room,{action:'deal',code,token},playerCookie)).status,200);
  const raised=await (await send(room,{action:'raise',code,token,amount:1000},playerCookie)).json();
  assert.equal(raised.room.players.find(p=>p.self).balance,5500);
  const spin={action:'spin',operation:'a'.repeat(32),wagers:{red:50}};
  const played=await send(player,spin,playerCookie);
  assert.equal(played.status,200);
  const {wallet,spin:result}=await played.json();
  assert.equal(wallet.balance,5500-50+result.won);
  assert.ok(wallet.entries.some(e=>e.game==='Teen Patti'&&e.delta===-500));
  assert.ok(wallet.entries.some(e=>e.game==='Roulette'&&e.delta===-50));
  assert.ok(wallet.entries.some(e=>e.game==='Admin'&&e.delta===5000));
  const retry=await (await send(player,spin,playerCookie)).json();
  assert.equal(retry.wallet.balance,wallet.balance);
  assert.equal(retry.spin.number,result.number);
  const overdraw=await send(admin,{action:'debit',username:'test_seat',amount:wallet.balance+1},adminCookie);
  assert.equal(overdraw.status,400);
  const debit=await send(admin,{action:'debit',username:'test_seat',amount:50},adminCookie);
  assert.equal(debit.status,200);
  const removed=(await debit.json()).wallet;
  assert.equal(removed.balance,wallet.balance-50);
  assert.equal(removed.entries[0].reason,'Chips removed');
  assert.equal(removed.entries[0].delta,-50);
  const configured=await send(admin,{action:'refill',username:'test_seat',amount:50000},adminCookie);
  assert.equal((await configured.json()).wallet.balance,50000);
  const directory=await send(admin,{action:'players'},adminCookie).then(response=>response.json());
  assert.deepEqual(directory.players,[{username:'test_seat',displayName:'test_seat',balance:50000,refill:50000}]);
  const detail=await send(admin,{action:'player',username:'test_seat'},adminCookie).then(response=>response.json());
  assert.equal(detail.wallet.hash,undefined);
  const oneTime=await send(admin,{action:'topup',username:'test_seat',amount:50025},adminCookie).then(response=>response.json());
  assert.equal(oneTime.wallet.balance,50025);
  assert.equal(oneTime.wallet.entries[0].reason,'One-time refill');
  await send(room,{action:'raise',code,token,amount:100},playerCookie);
  const topped=await (await send(player,{action:'wallet'},playerCookie)).json();
  assert.equal(topped.wallet.balance,50000);
  assert.equal(topped.wallet.entries[0].reason,'Automatic practice refill');
  assert.equal((await send(room,{action:'call',code,token:guest.token})).status,200);
});





