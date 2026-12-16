import {act,create,join,nameOf,view} from './game.mjs';
const localMode = new URLSearchParams(location.search).get('mode') === 'local';
let localRoom;
let localPlayer;
const localKey = 'game-night-shared-screen-v1';
try {
  if (localMode) ({room:localRoom,player:localPlayer} = JSON.parse(sessionStorage.getItem(localKey)) ?? {});
} catch {}
function saveLocal() {
  if (localMode) try { sessionStorage.setItem(localKey,JSON.stringify({room:localRoom,player:localPlayer})); } catch {}
}
function localAction(body) {
  switch (body.action) {
    case 'create':
      localPlayer=crypto.randomUUID();
      localRoom=create(localPlayer,nameOf(body.name));
      saveLocal();
      return {code:'LOCAL',token:localPlayer,room:view(localRoom,localPlayer)};
    case 'state':
      return {room:view(localRoom,localPlayer)};
    default:
      act(localRoom,body.action==='deal'||body.action==='show' ? localRoom.host : localPlayer,body.action,body.amount);
      saveLocal();
      return {room:view(localRoom,localPlayer)};
  }
}
const $ = id => document.getElementById(id);
const format = value => '₹' + value.toLocaleString('en-IN');
const say = message => {
  $('message').textContent = room ? '' : message;
  $('game-status').textContent = room ? message : '';
};
let session;
let room;
let busy = false;
let privateHand = false;
let connected = true;
let revision = 0;
let reading = false;
let renderedPhase;
try { session = localMode ? (localRoom ? {code:'LOCAL',token:localPlayer} : null) : JSON.parse(sessionStorage.getItem('game-night-room')); } catch {}
const invite = new URL(location.href).searchParams.get('room')?.toUpperCase();
if (invite) {
  $('code').value = invite;
  if (session?.code !== invite) session = null;
}
async function api(body) {
  if (localMode) return localAction(body);
  const response = await fetch('/api/room',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(8000)});
  const result = await response.json();
  if (!response.ok) throw Object.assign(new Error(result.error),{status:response.status});
  return result;
}
function cards(container, hand, backs=false) {
  container.replaceChildren();
  for (const card of hand) {
    const face=document.createElement('span');
    face.className='card';
    if(backs){face.classList.add('back');face.textContent='◆';face.setAttribute('aria-label','Face-down card');}
    else {
      face.classList.add('face-up');
      face.textContent=({11:'J',12:'Q',13:'K',14:'A'}[card.rank] ?? card.rank)+card.suit;
      if(card.suit==='♥'||card.suit==='♦') face.classList.add('red');
    }
    container.append(face);
  }
}
const ruleText='Room 220066 house rule: Burhaan has a 20% chance per deal of a pair of Jacks or higher.';
function updateRule(id,code) {
  const notice=$(id);
  notice.hidden=localMode || code!=='220066';
  notice.textContent=notice.hidden?'':ruleText;
}
$('code').addEventListener('input',()=>updateRule('join-rule',$('code').value.trim()));
function render() {
  updateRule('join-rule',$('code').value.trim());
  $('lobby').hidden=!!room;
  $('game').hidden=!room;
  if(!room) return;
  updateRule('table-rule',session.code);
  $('room-code').textContent=localMode?'Shared device':'Room '+session.code;
  $('connection').textContent=localMode?'Local':connected?'Live':'Reconnecting…';
  $('local-seats').hidden=!localMode;
  if(localMode){
    const picker=$('local-player');
    picker.replaceChildren(...localRoom.players.map(p=>new Option(p.name,p.id,false,p.id===localPlayer)));
  }
  $('pot').textContent=format(room.pot);
  if (room.phase !== renderedPhase) {
    renderedPhase = room.phase;
    const felt = document.querySelector('.felt');
    felt.classList.toggle('dealing', room.phase === 'playing');
    felt.classList.toggle('settled', room.phase === 'finished');
  }
  $('result').hidden=!room.result;
  $('result').textContent=room.result ? room.result.names.join(' & ')+' · '+format(room.result.amount)+(room.result.hand ? ' · '+room.result.hand : '') : '';
  $('seats').replaceChildren(...room.players.map(player=>{
    const seat=document.createElement('div');
    seat.className='seat'+(player.self?' self':'')+(player.folded?' folded':'');
    const initial=document.createElement('span');
    initial.className='seat-monogram';
    initial.setAttribute('aria-hidden','true');
    initial.textContent=Array.from(player.name)[0].toUpperCase();
    const name=document.createElement('strong');name.textContent=player.name+(player.self?' · You':'');
    const balance=document.createElement('small');balance.textContent=format(player.balance);
    const status=document.createElement('small');
    status.textContent=room.phase==='lobby'?'Seated':player.waiting?'Next hand':player.folded?'Folded':player.seen?'Seen':'Blind';
    seat.append(initial,name,balance,status);
    if(player.shown){const hand=document.createElement('div');hand.className='cards';cards(hand,player.shown);seat.append(hand);}
    return seat;
  }));
  const visible=privateHand ? null : room.own.cards;
  const hand=$('hand');
  const signature=visible ? visible.map(card=>card.rank+card.suit).join('/') : room.own.active ? 'blind' : '';
  if(hand.dataset.signature!==signature){
    hand.dataset.signature=signature;
    cards(hand,visible ?? (room.own.active?[0,0,0]:[]),!visible);
  }
  $('privacy').hidden=!room.own.cards;
  $('privacy').textContent=privateHand?'Show cards':'Hide cards';
  $('rank').textContent=privateHand&&room.own.cards?'Hand hidden':room.own.rank ??
    (room.own.active?'Only you can view this hand.':room.phase==='playing'?'Waiting for the next hand.':
    room.players.length<2?'Add or invite another player to deal.':room.host||localMode?'Deal cards to start betting.':'Waiting for the host to deal.');
  $('auto').checked=room.players.find(player=>player.self).auto;
  $('auto').disabled=busy;
  for(const button of document.querySelectorAll('[data-action]')){
    const action=button.dataset.action;
    button.disabled=busy || (action==='deal' ? (!room.host&&!localMode)||room.phase==='playing'||room.players.filter(p=>p.balance>0).length<2
      : action==='show' ? (!room.host&&!localMode) || room.phase!=='playing' : !room.own.active || (action==='peek' && !!room.own.cards)
      || (action==='call' && (!room.own.due || room.own.due>room.players.find(p=>p.self).balance)));
    if(action==='call') button.textContent='Call '+format(room.own.due);
  }
}
function removeSession() {
  revision++;
  session=null;
  room=null;
  renderedPhase=undefined;
  document.querySelector('.felt').classList.remove('dealing','settled');
  try {sessionStorage.removeItem(localMode?localKey:'game-night-room');} catch {}
  render();
}
$('entry').addEventListener('submit',async event=>{
  event.preventDefault();
  if(busy)return;
  busy=true;
  try{
    const result=await api({action:event.submitter?.value ?? 'join',name:$('name').value,code:$('code').value.trim().toUpperCase()});
    session={code:result.code,token:result.token};
    if(!localMode)try{sessionStorage.setItem('game-night-room',JSON.stringify(session));}catch{}
    room=result.room;say('');
  }catch(error){say(error.message);}
  finally{busy=false;render();}
});
async function sync(action='state',amount) {
  if(!session || busy || (action==='state' && reading))return;
  const current=++revision;
  const mutation=action!=='state';
  if(mutation){busy=true;render();} else reading=true;
  try {
    const result=await api({...session,action,amount});
    if(current!==revision)return;
    room=result.room;
    connected=true;
    if(action==='peek'||!room.own.cards)privateHand=false;
    if(mutation||$('message').dataset.offline){say('');delete $('message').dataset.offline;}
  }catch(error){
    if(current!==revision)return;
    if(error.status===404)removeSession();
    if(!error.status||error.status>=500){
      connected=false;
      $('message').dataset.offline='true';
    }
    say(error.message);
  }finally{
    if(mutation)busy=false; else reading=false;
    render();
  }
}
for(const button of document.querySelectorAll('[data-action]')){
  button.addEventListener('click',()=>{
    if(button.dataset.action==='raise'&&!$('amount').reportValidity())return;
    sync(button.dataset.action,$('amount').valueAsNumber);
  });
}
$('auto').addEventListener('change',()=>sync('auto'));
$('leave').addEventListener('click',()=>{if(busy)return;removeSession();history.replaceState(null,'',location.pathname);say('');});
$('invite').addEventListener('click',async()=>{
  const url=new URL(location.pathname,location.origin);
  url.searchParams.set('room',session.code);
  try{
    if(navigator.share)await navigator.share({title:'Join my Teen Patti table',url:url.href});
    else {await navigator.clipboard.writeText(url.href);say('Invite link copied.');}
  }
  catch(error){if(error.name!=='AbortError')say('Share room code '+session.code+'.');}
});
$('privacy').addEventListener('click',()=>{privateHand=!privateHand;render();});
for (const button of document.querySelectorAll('[data-add]')) {
  button.addEventListener('click',()=>{
    const amount=$('amount');
    amount.value=Math.min(Number(amount.max),Math.max(0,Math.floor(amount.valueAsNumber||0))+Number(button.dataset.add));
  });
}
if(localMode){
  $('mode-link').textContent='Online rooms';
  $('mode-link').href='/';
  $('lobby-title').textContent='Play on one screen.';
  $('lobby-copy').textContent='Add each player, deal, then pass the device between seats.';
  $('code-field').hidden=true;
  $('join-room').hidden=true;
  $('invite').hidden=true;
  $('create-room').textContent='Start local table';
  $('local-seats').addEventListener('submit',event=>{
    event.preventDefault();
    try{
      join(localRoom,crypto.randomUUID(),nameOf($('local-name').value));
      $('local-name').value='';
      saveLocal();
      sync();
      say('');
    }catch(error){say(error.message);}
  });
  $('local-player').addEventListener('change',()=>{
    localPlayer=$('local-player').value;
    privateHand=true;
    saveLocal();
    sync();
  });
} else {
  setInterval(()=>{if(!document.hidden)sync();},1800);
}
document.addEventListener('visibilitychange',()=>{if(!document.hidden)sync();});
render();
sync();








