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
