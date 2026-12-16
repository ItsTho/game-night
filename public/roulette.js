import {playerAPI,playerWallet} from './player-api.mjs';
import {wheel,color,bets,payout,spinNumber} from './roulette-game.mjs';
const $=id=>document.getElementById(id);
const format=value=>'₹'+value.toLocaleString('en-IN');
const storageKey='game-night-roulette-v1';
let ledger={balance:1000,history:[]};
try {
  const stored=JSON.parse(localStorage.getItem(storageKey));
  if(Number.isSafeInteger(stored?.balance)&&stored.balance>=0&&Array.isArray(stored.history)){
    ledger={balance:stored.balance,history:stored.history.filter(n=>wheel.includes(n)).slice(0,10)};
  }
} catch {}
let wagers={};
let wallet;
let pending;
let moves=[];
let lastMoves=[];
let selected=10;
let locked=false;
let rotation=0;
let landing=null;
const step=360/wheel.length;
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
const mobile=matchMedia('(max-width:440px)');
const activeStake=()=>Object.values(wagers).reduce((total,value)=>total+value,0);
function save(){
  if(!wallet)try{localStorage.setItem(storageKey,JSON.stringify(ledger));}catch{}
}
function drawWheel(){
  $('wheel').style.background='conic-gradient(from '+(-step/2)+'deg,'+
    wheel.map((n,index)=>({green:'#237552',red:'#ad2e34',black:'#17201e'}[color(n)])+' '+index*step+'deg '+(index+1)*step+'deg').join(',')+')';
  for(const [index,n] of wheel.entries()){
    const label=document.createElement('span');
    const angle=index*step*Math.PI/180;
    label.style.left=50+44*Math.sin(angle)+'%';
    label.style.top=50-44*Math.cos(angle)+'%';
    label.textContent=n;
    $('wheel').append(label);
  }
}
function cell(id){
  const item=document.createElement('button');
  item.className='bet '+(id.startsWith('number')?color(Number(id.slice(6))):['red','black'].includes(id)?id:'');
  item.textContent=bets[id].label;
  item.dataset.bet=id;
  if(id.startsWith('column'))item.setAttribute('aria-label','Column '+({0:3,1:1,2:2}[id.slice(6)])+' · 2 to 1');
  item.addEventListener('click',()=>{
    if(locked||pending)return;
    if(activeStake()+selected>100000){
      $('spin-status').textContent='The table limit is ₹1,00,000 per spin.';
      return;
    }
    if(selected>ledger.balance-activeStake()){
      $('spin-status').textContent='Not enough balance for that chip.';
      return;
    }
    wagers[id]=(wagers[id]??0)+selected;
    moves.push([id,selected]);
    landing=null;
    $('spin-status').textContent=format(selected)+' placed on '+bets[id].label+'.';
    render();
  });
  return item;
}
function drawBoard(){
  const grid=$('numbers');
  grid.replaceChildren();
  for(let n=0;n<=36;n++){
    const item=cell('number'+n);
    if(mobile.matches){
      item.style.gridColumn=n===0?'1 / -1':String(1+(n-1)%6);
      item.style.gridRow=n===0?'1':String(2+Math.floor((n-1)/6));
    }else{
      item.style.gridColumn=n===0?'1':String(2+Math.floor((n-1)/3));
      item.style.gridRow=n===0?'1 / 4':String(3-(n-1)%3);
    }
    grid.append(item);
  }
  for(let i=0;i<3;i++){
    const item=cell('column'+i);
    item.style.gridColumn=mobile.matches?String(1+i*2)+' / span 2':'14';
    item.style.gridRow=mobile.matches?'8':String(i===0?1:4-i);
    grid.append(item);
  }
  render();
}
function render(){
  const stake=activeStake();
  $('balance').textContent=format(Math.max(0,ledger.balance-stake));
  $('stake').textContent=format(stake);
  $('spin').disabled=locked||stake===0;
  $('undo').disabled=locked||!moves.length;
  $('clear').disabled=locked||!moves.length;
  for(const item of document.querySelectorAll('[data-bet]')){
    const id=item.dataset.bet;
    item.disabled=locked||!!pending;
    if(wagers[id])item.dataset.stake=format(wagers[id]);else delete item.dataset.stake;
    item.classList.toggle('hit',landing!==null&&bets[id].hit(landing));
  }
  for(const item of $('chips').children){
    item.setAttribute('aria-pressed',String(Number(item.dataset.amount)===selected));
    item.disabled=locked||!!pending;
  }
  $('repeat').disabled=locked||!!pending||!lastMoves.length||stake!==0;
  const badge=$('winning-number');
  badge.textContent=landing===null?'–':String(landing);
  badge.className=landing===null?'':color(landing);
  const picks=Object.entries(wagers);
  $('slip-count').textContent=picks.length?String(picks.length):'';
  const rows=picks.map(([id,amount])=>{
    const row=document.createElement('li');
    const name=document.createElement('strong');
    name.textContent=id.startsWith('column')?'Column '+({0:3,1:1,2:2}[id.slice(6)]):bets[id].label;
    const stake=document.createElement('span');stake.textContent=format(amount)+' placed';
    const possible=document.createElement('small');possible.textContent=format(amount*bets[id].pays)+' back if it hits';
    row.append(name,stake,possible);
    return row;
  });
  if(!rows.length){
    const empty=document.createElement('li');empty.textContent='Tap the table to add a bet.';
    rows.push(empty);
  }
  $('slip-rows').replaceChildren(...rows);
  $('history').replaceChildren(...ledger.history.map(n=>{
    const result=document.createElement('b');
    result.textContent=n;result.className=color(n);return result;
  }));
}
for(const amount of [5,10,25,50,100,1000,2000,5000,10000]){
  const chip=document.createElement('button');
  chip.className='chip';chip.textContent=amount>=1000?'₹'+amount/1000+'k':format(amount);chip.setAttribute('aria-label',format(amount));chip.dataset.amount=amount;
  chip.addEventListener('click',()=>{selected=amount;render();});
  $('chips').append(chip);
}
for(const id of ['dozen1','dozen2','dozen3'])$('dozens').append(cell(id));
for(const id of ['low','even','red','black','odd','high'])$('outside').append(cell(id));
$('undo').addEventListener('click',()=>{
  if(locked||pending||!moves.length)return;
  const [id,amount]=moves.pop();
  wagers[id]-=amount;
  if(!wagers[id])delete wagers[id];
  $('spin-status').textContent='Last chip removed.';
  render();
});
$('clear').addEventListener('click',()=>{
  if(locked||pending)return;
  wagers={};moves=[];
  $('spin-status').textContent='Betting grid cleared.';
  render();
});
$('repeat').addEventListener('click',()=>{
  if(locked||pending||moves.length||!lastMoves.length)return;
  const cost=lastMoves.reduce((total,[,amount])=>total+amount,0);
  if(cost>ledger.balance){
    $('spin-status').textContent='Not enough balance to repeat those bets.';
    return;
  }
  moves=lastMoves.slice();wagers={};landing=null;
  for(const [id,amount] of moves)wagers[id]=(wagers[id]??0)+amount;
  $('spin-status').textContent='Last bets restored.';
  render();
});
$('spin').addEventListener('click',async()=>{
  const stake=activeStake();
  if(locked||!stake)return;
  locked=true;landing=null;
  $('spin-status').textContent='The wheel is spinning…';
  render();
  let result,won;
  if(wallet){
    pending??=Array.from(crypto.getRandomValues(new Uint8Array(16)),byte=>byte.toString(16).padStart(2,'0')).join('');
    try{
      const data=await playerAPI('spin',{wagers,operation:pending});
      wallet=data.wallet;
      ledger.balance=wallet.balance;
      result=data.spin.number;
      won=data.spin.won;
      pending=null;
    }catch(error){
      if(error.status===400||error.status===401)pending=null;
      locked=false;
      $('spin-status').textContent=pending?'Connection lost. Tap Retry spin to retrieve the same result.':error.message;
      render();
      return;
    }
  }else{
    result=spinNumber();
    won=payout(wagers,result);
  }
  const desired=(360-wheel.indexOf(result)*step)%360;
  const target=rotation+1800+(desired-rotation%360+360)%360;
  const duration=reduced.matches?0:2600;
  const rotor=$('wheel');
  const orbit=$('orbit');
  orbit.classList.add('in-play');
  if(duration&&typeof rotor.animate==='function'){
    try{
      const ball=orbit.animate([
        {transform:'rotate(0)'},
        {transform:'rotate(-1080deg)',offset:.57},
        {transform:'rotate(-1440deg)'}
      ],{duration,easing:'cubic-bezier(.12,.62,.15,1)'});
      await Promise.all([ball.finished,rotor.animate([{transform:'rotate('+rotation+'deg)'},{transform:'rotate('+target+'deg)'}],
        {duration,easing:'cubic-bezier(.12,.65,.08,1)',fill:'forwards'}).finished]);
    }catch{}
  }
  rotation=target%360;
  rotor.getAnimations?.().forEach(animation=>animation.cancel());
  rotor.style.transform='rotate('+rotation+'deg)';
  if(!wallet)ledger.balance+=won-stake;
  ledger.history=[result,...ledger.history].slice(0,10);
  save();
  lastMoves=moves.slice();
  wagers={};moves=[];locked=false;landing=result;
  const net=won-stake;
  $('spin-status').textContent=result+' '+color(result)+' · '+(net>0?'Won '+format(net):net===0?'Broke even':'Lost '+format(-net));
  render();
});
if(mobile.addEventListener)mobile.addEventListener('change',drawBoard);
else mobile.addListener(drawBoard);
async function refreshWallet(initial=false){
  if((locked&&!initial)||pending)return;
  try{
    const current=await playerWallet();
    if((locked&&!initial)||pending||!current)return;
    wallet=current;
    ledger.balance=wallet.balance;
    $('wallet-link').textContent=wallet.username+' · Wallet';
    render();
  }catch(error){
    if(initial){
      $('spin-status').textContent='Could not check your wallet. Refresh before placing a bet.';
      throw error;
    }
  }
}
document.addEventListener('visibilitychange',()=>{if(!document.hidden)refreshWallet();});
drawWheel();
locked=true;
drawBoard();
try{
  await refreshWallet(true);
  locked=false;
  render();
}catch{}






