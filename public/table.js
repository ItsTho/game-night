import {playerWallet} from './player-api.mjs';
import {act,advance,create,join,nameOf,view} from './game.mjs';
const newSeatId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2,'0')).join('');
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
      localPlayer=newSeatId();
      localRoom=create(localPlayer,nameOf(body.name));
      saveLocal();
      return {code:'LOCAL',token:localPlayer,room:view(localRoom,localPlayer)};
    case 'state':
      if(advance(localRoom)) saveLocal();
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
let listing = false;
let seenNotice;
let renderedPhase;
let animatedHand;
let audio;
let soundOn=false;
function playCue(kind){
  if(!soundOn || audio?.state!=='running')return;
  const notes={deal:[220,280,350],bet:[460,610],win:[392,494,587,784]}[kind];
  if(!notes)return;
  const start=audio.currentTime;
  notes.forEach((frequency,index)=>{
    const oscillator=audio.createOscillator();
    const volume=audio.createGain();
    const time=start+index*(kind==='win'?.075:.04);
    oscillator.type=kind==='deal'?'triangle':'sine';
    oscillator.frequency.setValueAtTime(frequency,time);
    volume.gain.setValueAtTime(0.001,time);
    volume.gain.exponentialRampToValueAtTime(0.045,time+.01);
    volume.gain.exponentialRampToValueAtTime(0.001,time+.13);
    oscillator.connect(volume).connect(audio.destination);
    oscillator.start(time);
    oscillator.stop(time+.14);
    oscillator.onended=()=>{oscillator.disconnect();volume.disconnect();};
  });
}
$('sound').addEventListener('click',async()=>{
  try{
    if(!soundOn){
      const Context=window.AudioContext || window.webkitAudioContext;
      if(!Context){say('Sound is unavailable in this browser.');return;}
      audio??=new Context();
      await audio.resume();
      soundOn=true;
      playCue('bet');
    }else soundOn=false;
    $('sound').textContent=soundOn?'Sound on':'Sound off';
    $('sound').setAttribute('aria-pressed',String(soundOn));
  }catch{say('Sound is unavailable in this browser.');}
});
try { session = localMode ? (localRoom ? {code:'LOCAL',token:localPlayer} : null) : JSON.parse(sessionStorage.getItem('game-night-room')); } catch {}
const invite = new URL(location.href).searchParams.get('room')?.toUpperCase();
if (invite) {
  $('code').value = invite;
  if (session?.code !== invite) session = null;
}
async function api(body) {
  if (localMode) return localAction(body);
  const controller=typeof AbortController==='function' ? new AbortController() : null;
  const timer=controller ? setTimeout(()=>controller.abort(),8000) : null;
  try {
    const response=await fetch('/api/room',{
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),
      ...(controller ? {signal:controller.signal} : {})
    });
    const result=await response.json().catch(()=>({error:'The room service returned an unexpected response. Try again.'}));
    if(!response.ok || result.error) throw Object.assign(new Error(result.error),{status:response.status});
    return result;
  } catch(error) {
    if(error.name==='AbortError') throw new Error('The room timed out. Check your connection and try again.');
    throw error;
  } finally {
    if(timer!==null)clearTimeout(timer);
  }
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
function dealAnimation() {
  if(typeof Element.prototype.animate!=='function' || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const flight=$('deal-motion');
  flight.replaceChildren();
  const bounds=flight.getBoundingClientRect();
  const origin=document.querySelector('.deck').getBoundingClientRect();
  const originX=origin.left+origin.width/2-bounds.left;
  const originY=origin.top+origin.height/2-bounds.top;
  const seats=[...$('seats').children].filter((_,index)=>!room.players[index].folded);
  for(let card=0;card<3;card++){
    seats.forEach((seat,index)=>{
      const target=seat.getBoundingClientRect();
      const piece=document.createElement('i');
      piece.style.left=originX+'px';
      piece.style.top=originY+'px';
      flight.append(piece);
      const dx=target.left+target.width/2-bounds.left-originX+(card-1)*8;
      const dy=target.top+target.height/2-bounds.top-originY;
      piece.animate([
        {transform:'translate(-50%,-50%) rotate(-12deg) scale(.75)',opacity:1},
        {transform:'translate(calc(-50% + '+dx+'px),calc(-50% + '+dy+'px)) rotate('+((card-1)*10)+'deg)',opacity:.94},
        {transform:'translate(calc(-50% + '+dx+'px),calc(-50% + '+dy+'px)) scale(.85)',opacity:0}
      ],{duration:530,delay:(card*seats.length+index)*58,easing:'ease-out'}).finished.then(()=>piece.remove(),()=>piece.remove());
    });
  }
}
function updateCountdown(){
  if(!room)return;
  const remaining=room.nextDealAt?Math.max(0,Math.ceil((room.nextDealAt-Date.now())/1000)):null;
  $('deal-status').textContent=remaining===null?'':remaining?'Next deal in '+remaining+'s':'Dealing…';
}
function updateRaiseQuote(){
  if(!room)return;
  const self=room.players.find(player=>player.self);
  const amount=Number($('amount').value);
  const valid=Number.isInteger(amount)&&amount>0&&amount<=100000;
  const raises=$('raise-quote');
  if(!room.own.active || !valid){
    raises.textContent=room.own.active?'Enter a whole amount from ₹1 to ₹1,00,000.':'';
    return;
  }
  const level=room.level+amount;
  const cost=Math.ceil(Math.max(0,level-self.matched)/(self.seen?1:2));
  raises.textContent=cost>self.balance
    ? 'Costs '+format(cost)+' · Balance '+format(self.balance)
    : 'Costs '+format(cost)+' · New table bet '+format(level)+(self.seen?'':' · Blind');
}
function updateTurnPanel(){
  $('round-label').textContent=room.phase==='lobby'?'Waiting for players':'Hand '+room.handNumber;
  $('wager-label').textContent=room.phase==='playing'
    ? (room.level?'Table bet '+format(room.level):'Betting open')
    : room.phase==='finished'?'Hand complete':'Room open';
  updateRaiseQuote();
}
$('amount').addEventListener('input',updateRaiseQuote);
function renderModeration(){
  const message=$('moderation');
  message.hidden=!room.paused&&!room.notice;
  message.textContent=[room.paused?'Table paused by an administrator.':'',room.notice?'Admin · '+room.notice.message:''].filter(Boolean).join(' ');
  if(room.notice?.id===seenNotice)return;
  seenNotice=room.notice?.id;
  if(!room.notice||matchMedia('(prefers-reduced-motion: reduce)').matches)return;
  const stage=document.querySelector('.stage');
  if(room.notice.kind==='glow'){
    stage.classList.remove('admin-glow');
    requestAnimationFrame(()=>stage.classList.add('admin-glow'));
  }
  if(room.notice.kind==='confetti'){
    const layer=$('deal-motion');
    for(let index=0;index<26;index++){
      const piece=document.createElement('em');
      piece.className='confetti';
      piece.style.left=(index*31%100)+'%';
      piece.style.background=['#e8bd77','#d46762','#83c4a2','#f1dfa2'][index%4];
      piece.style.animationDelay=(index%7)*35+'ms';
      layer.append(piece);
      piece.addEventListener('animationend',()=>piece.remove(),{once:true});
    }
  }
}
function render() {
  $('lobby').hidden=!!room;
  $('game').hidden=!room;
  $('directory').hidden=localMode||!!room;
  if(!room) return;
  $('room-code').textContent=localMode?'Shared device':'Room '+session.code;
  $('connection').textContent=localMode?'Local':connected?'Live':'Reconnecting…';
  $('local-seats').hidden=!localMode;
  if(localMode){
    const picker=$('local-player');
    picker.replaceChildren(...localRoom.players.map(p=>new Option(p.name,p.id,false,p.id===localPlayer)));
  }
  $('seat-count').textContent=room.players.length+' / 8 seats';
  $('wallet-mode').textContent=room.practice?'Practice balance':room.own.wallet?'Shared wallet':'Guest balance';
  $('wallet-mode').hidden=localMode;
  $('practice-room').hidden=!room.practice;
  const nextPot=format(room.pot);
  if($('pot').textContent!==nextPot && room.pot>0 && renderedPhase==='playing'){
    if(typeof document.getElementById("pot").animate==='function' && !matchMedia('(prefers-reduced-motion: reduce)').matches){
      $('pot').animate([{transform:'scale(1.09)'},{transform:'scale(1)'}],{duration:260,easing:'ease-out'});
    }
    playCue('bet');
  }
  $('pot').textContent=nextPot;
  if (room.phase !== renderedPhase) {
    renderedPhase = room.phase;
    const felt = document.querySelector('.felt');
    felt.classList.toggle('dealing', room.phase === 'playing');
    felt.classList.toggle('settled', room.phase === 'finished');
    if(room.phase==='playing')playCue('deal');
    if(room.phase==='finished')playCue('win');
  }
  $('result').hidden=!room.result;
  $('winner-name').textContent=room.result?.names.join(' & ') ?? '';
  $('winner-detail').textContent=room.result ? format(room.result.amount)+(room.result.hand?' · '+room.result.hand:'') : '';
  $('seats').replaceChildren(...room.players.map(player=>{
    const seat=document.createElement('div');
    const winner=room.result?.names.includes(player.name);
    seat.className='seat'+(player.self?' self':'')+(player.folded?' folded':'')+(winner?' winner':'');
    const initial=document.createElement('span');
    initial.className='seat-monogram';
    initial.setAttribute('aria-hidden','true');
    initial.textContent=Array.from(player.name)[0].toUpperCase();
    const name=document.createElement('strong');name.textContent=player.name+(player.self?' · You':'');
    const balance=document.createElement('small');balance.textContent=format(player.balance);
    const status=document.createElement('small');
    status.textContent=(room.phase==='lobby'?'Seated':player.waiting?'Next hand':player.folded?'Folded':player.seen?'Seen':'Blind')+(player.practice?' · Refill':'');
    seat.append(initial,name,balance,status);
    if(player.shown){const hand=document.createElement('div');hand.className='cards';cards(hand,player.shown);seat.append(hand);}
    return seat;
  }));
  updateCountdown();
  updateTurnPanel();
  renderModeration();
  if(room.phase==='playing' && animatedHand!==room.handNumber){
    animatedHand=room.handNumber;
    dealAnimation();
  }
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
    button.disabled=busy || room.paused || (action==='deal' ? (!room.host&&!localMode)||room.phase==='playing'||room.players.filter(p=>p.balance>0).length<2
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
  animatedHand=undefined;
  seenNotice=undefined;
  document.querySelector('.felt').classList.remove('dealing','settled');
  document.getElementById("invite-fallback").hidden=true;
  try {sessionStorage.removeItem(localMode?localKey:'game-night-room');} catch {}
  render();
}
let pressedEntryButton;
for(const id of ['create-room','join-room']){
  $(id).addEventListener('click',()=>{pressedEntryButton=$(id).value;});
}
$('entry').addEventListener('submit',async event=>{
  event.preventDefault();
  if(busy)return;
  busy=true;
  try{
    const action=event.submitter?.value ?? pressedEntryButton ?? (invite && !localMode ? 'join' : 'create');
    pressedEntryButton=undefined;
    const result=await api({action,name:$('name').value,code:$('code').value.trim().toUpperCase(),listed:$('make-listed').checked,practice:$('make-practice').checked});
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
  if(mutation){
    busy=true;
    for(const button of document.querySelectorAll('[data-action]'))button.disabled=true;
    $('auto').disabled=true;
  } else reading=true;
  try {
    const result=await api({...session,action,amount});
    if(current!==revision)return;
    room=result.room;
    connected=true;
    if(action==='peek'||!room.own.cards)privateHand=false;
    if(mutation||$('message').dataset.offline){say('');delete $('message').dataset.offline;}
  }catch(error){
    if(current!==revision)return;
    if([403,404,410].includes(error.status))removeSession();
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
    const amount=Number($('amount').value);
    if(button.dataset.action==='raise' && (!Number.isInteger(amount)||amount<1||amount>100000)){
      say('Enter a whole raise between ₹1 and ₹1,00,000.');
      $('amount').focus();
      return;
    }
    sync(button.dataset.action,amount);
  });
}
$('auto').addEventListener('change',()=>sync('auto'));
$('leave').addEventListener('click',()=>{if(busy)return;removeSession();history.replaceState(null,'',location.pathname);say('');});
$('invite').addEventListener('click',async()=>{
  const url=new URL(location.pathname,location.origin);
  url.searchParams.set('room',session.code);
  document.getElementById("invite-fallback").hidden=false;
  document.getElementById("invite-url").value=url.href;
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
    updateRaiseQuote();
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
      join(localRoom,newSeatId(),nameOf($('local-name').value));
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
}
setInterval(()=>{
  if(document.hidden)return;
  updateCountdown();
  if(localMode && room?.nextDealAt && Date.now()>=room.nextDealAt)sync();
},1000);
if(!localMode)setInterval(()=>{if(!document.hidden)sync();},1800);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)sync();});
render();
sync();
















async function loadRooms(){
  if(localMode||room||listing)return;
  listing=true;
  $('refresh-rooms').disabled=true;
  try {
    const {rooms}=await api({action:'list'});
    const items=rooms.map(entry=>{
      const row=document.createElement('li');
      const description=document.createElement('div');
      const name=document.createElement('strong');
      name.textContent='Room '+entry.code;
      const detail=document.createElement('small');
      detail.textContent=entry.seats+'/8 seats · '+(entry.playing?'Hand in progress':'Waiting for players');
      description.append(name,detail);
      const join=document.createElement('button');
      join.type='button';
      join.textContent=entry.seats>=8?'Full':'Join';
      join.disabled=entry.seats>=8;
      join.setAttribute('aria-label','Join room '+entry.code);
      join.addEventListener('click',()=>{
        $('code').value=entry.code;
        if(!$('name').value.trim()){
          $('name').focus();
          say('Enter your name, then tap Join room.');
          return;
        }
        $('join-room').click();
      });
      row.append(description,join);
      return row;
    });
    $('room-list').replaceChildren(...items);
    $('room-list-status').textContent=rooms.length?rooms.length+' listed '+(rooms.length===1?'room':'rooms'):
      'No listed rooms right now. Create one or join with an invite code.';
  }catch(error){
    $('room-list-status').textContent='Could not refresh the room list. Tap Refresh to try again.';
  }finally{
    listing=false;
    $('refresh-rooms').disabled=false;
  }
}
$('refresh-rooms').addEventListener('click',loadRooms);
window.addEventListener('online',()=>{sync();loadRooms();});
if(!localMode){
  loadRooms();
  setInterval(()=>{if(!document.hidden)loadRooms();},12000);
}


if(!localMode)playerWallet().then(wallet=>{
  if(!wallet)return;
  $('wallet-link').textContent=wallet.username+' · Wallet';
  $('name').value=wallet.username;
  $('name').readOnly=true;
}).catch(()=>{});



$('make-practice').addEventListener('change',()=>{
  $('make-listed').disabled=$('make-practice').checked;
  if($('make-practice').checked)$('make-listed').checked=false;
});

