import {modes,options,closeWindow,nextEnd,pickCost,settle,drawNumber,numberColors} from './draw-game.mjs';
const $=id=>document.getElementById(id);
const format=n=>n.toLocaleString('en-IN',{maximumFractionDigits:1});
const key='game-night:signal-draw:v1';
const fresh=()=>({mode:30,points:1000,rounds:{},history:[]});
let state=fresh();
try{
  const saved=JSON.parse(localStorage.getItem(key));
  if(saved&&modes.includes(saved.mode)&&Number.isFinite(saved.points)&&saved.points>=0&&Array.isArray(saved.history)){
    state=saved;
  }
}catch{}
let onlyMine=false;
let lastDisplay;
const save=()=>{try{localStorage.setItem(key,JSON.stringify(state));}catch{}};
function current(){
  const seconds=state.mode;
  return state.rounds[seconds]??=( {end:nextEnd(Date.now(),seconds),picks:{},moves:[]} );
}
function settleDue(){
  const now=Date.now();
  current();
  let changed=false;
  for(const [mode,round] of Object.entries(state.rounds)){
    if(round.end>now)continue;
    const seconds=Number(mode);
    const stake=pickCost(round.picks);
    if(stake||seconds===state.mode){
      const number=drawNumber();
      const returned=settle(round.picks,number);
      state.points+=returned;
      state.history.unshift({seconds,end:round.end,number,stake,returned});
      state.history=state.history.slice(0,80);
    }
    state.rounds[mode]={end:nextEnd(now,seconds),picks:{},moves:[]};
    changed=true;
  }
  if(changed){save();render();}
}
function makeButton(id,tone){
  const button=document.createElement('button');
  button.type='button';button.className='pick'+(tone?' '+tone:'');button.dataset.pick=id;
  button.textContent=options[id].label;
  button.addEventListener('click',()=>{
    settleDue();
    const round=current();
    const amount=Number($('stake').value);
    if(round.end-Date.now()<=closeWindow){$('pick-status').textContent='Picks are locked for this draw.';return;}
    if(amount>state.points){$('pick-status').textContent='You don’t have enough points for that pick.';return;}
    state.points-=amount;
    round.picks[id]=(round.picks[id]??0)+amount;
    round.moves.push([id,amount]);
    $('pick-status').textContent=format(amount)+' points on '+options[id].label+'.';
    save();render();
  });
  return button;
}
function renderHistory(){
  const rows=state.history.filter(row=>row.seconds===state.mode&&(!onlyMine||row.stake)).slice(0,15);
  $('history').replaceChildren(...rows.map(row=>{
    const tr=document.createElement('tr');
    const clock=document.createElement('td');
    clock.textContent=new Date(row.end).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit',second:'2-digit'});
    const signal=document.createElement('td');signal.textContent=row.number;
    for(const color of numberColors(row.number)){
      const tag=document.createElement('span');tag.className='tag '+color;tag.textContent=color;signal.append(tag);
    }
    const range=document.createElement('td');range.textContent=row.number<5?'Low':'High';
    const result=document.createElement('td');
    const net=row.returned-row.stake;
    result.textContent=!row.stake?'—':(net>=0?'+':'−')+format(Math.abs(net));
    tr.append(clock,signal,range,result);return tr;
  }));
  if(!rows.length){
    const tr=document.createElement('tr');const cell=document.createElement('td');cell.colSpan=4;
    cell.textContent=onlyMine?'No picks settled in this mode yet.':'The first result will appear here.';
    tr.append(cell);$('history').append(tr);
  }
}
function render(){
  const round=current();
  $('balance').textContent=format(state.points);
  $('committed').textContent=format(pickCost(round.picks))+' points in play';
  for(const button of document.querySelectorAll('[data-pick]')){
    const amount=round.picks[button.dataset.pick];
    if(amount)button.dataset.points=format(amount);else delete button.dataset.points;
  }
  for(const button of $('modes').children)button.setAttribute('aria-pressed',String(Number(button.dataset.seconds)===state.mode));
  const last=state.history.find(row=>row.seconds===state.mode);
  const displayKey=last?last.end+':'+last.seconds:'empty';
  if(displayKey!==lastDisplay){
    lastDisplay=displayKey;
    const reveal=$('reveal');
    reveal.textContent=last?last.number:'–';
    reveal.className='disc';
    if(last){
      reveal.classList.add(numberColors(last.number)[0]);
      requestAnimationFrame(()=>reveal.classList.add('pop'));
    }
    const net=last?last.returned-last.stake:0;
    $('result').textContent=last?(last.stake?(net>=0?'+':'−')+format(Math.abs(net))+' points · Signal '+last.number:'Last signal '+last.number):'Waiting for the first draw.';
  }
  renderHistory();
  countdown();
}
function countdown(){
  const remaining=Math.max(0,current().end-Date.now());
  const seconds=Math.ceil(remaining/1000);
  $('clock').textContent=String(Math.floor(seconds/60)).padStart(2,'0')+':'+String(seconds%60).padStart(2,'0');
  $('progress').value=100-remaining/(state.mode*10);
  const locked=remaining<=closeWindow;
  $('round-state').textContent=locked?'Picks locked':'Picks open';
  $('undo').disabled=locked||!current().moves.length;
  for(const button of document.querySelectorAll('[data-pick]'))button.disabled=locked;
}
for(const seconds of modes){
  const button=document.createElement('button');button.type='button';button.dataset.seconds=seconds;
  button.textContent=seconds<60?seconds+'s':seconds/60+'m';
  button.addEventListener('click',()=>{
    settleDue();state.mode=seconds;current();$('pick-status').textContent='';save();render();
  });
  $('modes').append(button);
}
for(let n=0;n<10;n++)$('numbers').append(makeButton('n'+n,numberColors(n)[0]));
for(const id of ['jade','violet','coral'])$('colors').append(makeButton(id,id));
for(const id of ['low','high'])$('sizes').append(makeButton(id));
$('undo').addEventListener('click',()=>{
  settleDue();
  const round=current();
  if(round.end-Date.now()<=closeWindow||!round.moves.length)return;
  const [id,stake]=round.moves.pop();
  round.picks[id]-=stake;
  if(!round.picks[id])delete round.picks[id];
  state.points+=stake;
  $('pick-status').textContent='Last pick removed.';
  save();render();
});
$('mine').addEventListener('click',()=>{
  onlyMine=!onlyMine;$('mine').setAttribute('aria-pressed',String(onlyMine));renderHistory();
});
setInterval(()=>{settleDue();countdown();},250);
document.addEventListener('visibilitychange',()=>{if(!document.hidden){settleDue();render();}});
window.addEventListener('storage',event=>{
  if(event.key!==key||!event.newValue)return;
  try{state=JSON.parse(event.newValue);render();}catch{}
});
settleDue();render();
