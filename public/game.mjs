function randomInt(limit) {
  const safe = 2 ** 32 - (2 ** 32 % limit);
  const draw = new Uint32Array(1);
  do { crypto.getRandomValues(draw); } while (draw[0] >= safe);
  return draw[0] % limit;
}

export const money = amount => '₹' + amount.toLocaleString('en-IN');
const fail = message => { throw new Error(message); };
export function nameOf(value) {
  const name = typeof value === 'string' ? value.trim() : '';
  if (!name || name.length > 24) fail('Enter a name of 1–24 characters.');
  return name;
}
export function deck() {
  const cards = [];
  for (const suit of ['♠','♥','♣','♦']) {
    for (let rank = 2; rank <= 14; rank++) cards.push({suit, rank});
  }
  for (let i = cards.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [cards[i], cards[j]] = [cards[j], cards[i]];
  }
  return cards;
}
export function rank(cards) {
  const [a,b,c] = cards.map(card => card.rank).sort((x,y) => y-x);
  const suited = cards.every(card => card.suit === cards[0].suit);
  const run = a === 14 && b === 3 && c === 2 ? 13.5 : a-b === 1 && b-c === 1 ? a : 0;
  if (a === c) return ['Trio',5,a];
  if (suited && run) return ['Pure sequence',4,run];
  if (run) return ['Sequence',3,run];
  if (suited) return ['Color',2,a,b,c];
  if (a === b || b === c) return ['Pair',1,b,a === b ? c : a];
  return ['High card',0,a,b,c];
}
function compare(a,b) {
  for (let i=1; i<a.length; i++) if (a[i] !== b[i]) return a[i]-b[i];
  return 0;
}
const seat = (id,name) => ({id,name,balance:1000,auto:false});
export function create(id,name) {
  return {host:id, phase:'lobby', players:[seat(id,name)], level:0, pot:0, result:null, handNumber:0, nextDealAt:null};
}
export function join(room,id,name) {

  if (room.players.length >= 8) fail('This table is full.');
  if (room.players.some(player => player.name.toLowerCase() === name.toLowerCase())) fail('That name is already seated.');
  room.players.push({...seat(id,name), folded:room.phase==='playing'});
  scheduleDeal(room);
}
export const cost = (player,level) => Math.ceil(Math.max(0,level-(player.matched ?? 0))/(player.seen ? 1 : 2));
function pay(room,player,level) {
  const due = cost(player,level);
  if (due > player.balance) fail('Your balance is too low to match.');
  player.balance -= due;
  player.matched = level;
  room.pot += due;
}
function finish(room, survivors, reveal) {
  const best = reveal ? survivors.map(p=>rank(p.hand)).sort((a,b)=>compare(b,a))[0] : null;
  const winners = best ? survivors.filter(p=>compare(rank(p.hand),best)===0) : survivors;
  const amount = room.pot;
  const share = Math.floor(amount/winners.length);
  winners.forEach((p,i)=>{p.balance += share + Number(i < amount % winners.length);});
  room.result = {names:winners.map(p=>p.name),amount,hand:best?.[0] ?? '',reveal};
  room.pot = 0;
  room.phase = 'finished';
  scheduleDeal(room);
}
function scheduleDeal(room) {
  if(room.phase==='playing' || room.players.filter(p=>p.balance>0).length<2) return;
  room.nextDealAt ??= Date.now() + (room.phase==='finished' ? 7500 : 3600);
}
export function advance(room,now=Date.now()) {
  if(room.paused || room.phase==='closed' || room.phase==='playing') return false;
  const previous=room.nextDealAt;
  scheduleDeal(room);
  if(room.nextDealAt && now>=room.nextDealAt) {
    act(room,room.host,'deal');
    return true;
  }
  return previous!==room.nextDealAt;
}
export function act(room,id,action,amount) {
  const player = room.players.find(p=>p.id===id);
  if (!player) fail('Join the room first.');
  if (action==='auto') { player.auto = !player.auto; return; }
  if (action==='deal') {
    if (id!==room.host || room.phase==='playing') fail('The host can deal after the hand ends.');
    const active = room.players.filter(p=>p.balance>0);
    if (active.length<2) fail('At least two players need a balance.');
    const cards=deck();
    room.phase='playing'; room.level=0; room.pot=0; room.result=null;
    room.handNumber=(room.handNumber ?? 0)+1; room.nextDealAt=null;
    for (const p of room.players) {
      p.hand=p.balance>0 ? cards.splice(0,3) : null;
      p.folded=!p.hand; p.seen=false; p.matched=0;
    }
    return;
  }
  if (room.phase!=='playing' || (player.folded && action!=='show')) fail('You need an active hand.');
  const survivors = room.players.filter(p=>!p.folded);
  switch(action) {
    case 'peek': player.seen=true; break;
    case 'call': pay(room,player,room.level); break;
    case 'raise': {
      if (!Number.isSafeInteger(amount) || amount<1 || amount>100000) fail('Enter a raise between 1 and 100,000.');
      const level=room.level+amount;
      pay(room,player,level);
      room.level=level;
      for (const p of survivors) if (p!==player && p.auto && cost(p,level)<=p.balance) pay(room,p,level);
      break;
    }
    case 'fold': {
      player.folded=true;
      const left=survivors.filter(p=>p!==player);
      if (left.length===1) finish(room,left,false);
      break;
    }
    case 'show': {
      if (id!==room.host) fail('Only the host can start showdown.');
      if (survivors.some(p=>cost(p,room.level)>0)) fail('Every active player must call or fold before showdown.');
      finish(room,survivors,true);
      break;
    }
    default: fail('Unknown action.');
  }
}
export function view(room,id) {
  const own=room.players.find(p=>p.id===id);
  if (!own) fail('Join the room first.');
  return {
    host:room.host===id, practice:!!room.practice, paused:!!room.paused, notice:room.notice??null, phase:room.phase, handNumber:room.handNumber??0, nextDealAt:room.nextDealAt??null, level:room.level, pot:room.pot, result:room.result,
    players:room.players.map(p=>({
      name:p.name,balance:p.balance,practice:!!p.practice,self:p===own,waiting:room.phase==='playing' && !p.hand,folded:!!p.folded,seen:!!p.seen,auto:p.auto,matched:p.matched??0,
      ...(room.phase==='finished' && room.result.reveal && !p.folded && p.hand ? {shown:p.hand,rank:rank(p.hand)[0]} : {})
    })),
    own: {
      wallet:!room.practice&&!!own.account,
      active:room.phase==='playing' && !own.folded,
      due:cost(own,room.level),
      cards:own.seen ? own.hand : null,
      rank:own.seen && own.hand ? rank(own.hand)[0] : null
    }
  };
}












