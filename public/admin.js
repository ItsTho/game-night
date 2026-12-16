const $=id=>document.getElementById(id);
let signedIn=false;
let busy=false;
let selected;
let next='0';
let rows=[];
let accounts=[];
let loadingPlayers=false;
let loadedPlayers=false;
const format=n=>'₹'+n.toLocaleString('en-IN');
const say=text=>{$('admin-status').textContent=text;};
async function api(action,params={}){
  const response=await fetch('/api/admin',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,...params})});
  const data=await response.json();
  if(!response.ok)throw Object.assign(new Error(data.error),{status:response.status});
  return data;
}
function signed(value){
  signedIn=value;
  $('dashboard').hidden=!value;
  $('sign-in').hidden=value;
  if(!value){selected=undefined;rows=[];accounts=[];loadedPlayers=false;$('monitor').hidden=true;}
}
function renderRooms(){
  $('empty-rooms').hidden=rows.length>0;
  $('more').hidden=next==='0';
  $('rooms').replaceChildren(...rows.map(room=>{
    const row=document.createElement('li');
    const label=document.createElement('span');label.textContent=room.code+' · '+room.players.length+' seats';
    const watch=document.createElement('button');watch.textContent='Watch';watch.className='secondary';
    watch.setAttribute('aria-label','Watch room '+room.code);
    watch.setAttribute('aria-current',String(room.code===selected));
    watch.addEventListener('click',()=>{selected=room.code;renderRooms();refreshWatch();});
    row.append(label,watch);
    return row;
  }));
}
function renderWatch(room){
  $('monitor').hidden=false;
  $('watch-title').textContent='Room '+room.code;
  $('watch-summary').textContent=(room.paused?'Paused':room.phase)+' · Hand '+room.hand+' · Pot '+format(room.pot)+' · Table bet '+format(room.level);
  $('players-admin').replaceChildren(...room.players.map(p=>{
    const row=document.createElement('li');
    const name=document.createElement('strong');name.textContent=p.name;
    const detail=document.createElement('span');detail.textContent=format(p.balance)+' · '+(p.folded?'Folded':p.seen?'Seen':'Blind');
    row.append(name,detail);
    return row;
  }));
  $('last-notice').textContent=room.notice?.message??'';
  $('hand-editor').hidden=!room.canEditCards;
  if(room.practice){
    const picker=$('practice-player');
    const previous=picker.value;
    const available=room.players.filter(player=>!player.folded);
    picker.replaceChildren(...available.map(player=>new Option(player.name,player.name)));
    if(available.some(player=>player.name===previous))picker.value=previous;
  }
  for(const button of document.querySelectorAll('[data-admin]')){
    button.disabled=room.phase==='closed'||(button.dataset.admin==='pause'&&room.paused)||(button.dataset.admin==='resume'&&!room.paused);
  }
  $('notice-form').querySelector('button').disabled=room.phase==='closed';
}
async function refreshRooms(more=false){
  const result=await api('rooms',{cursor:more?next:'0'});
  rows=more?[...new Map([...rows,...result.rooms].map(room=>[room.code,room])).values()]:result.rooms;
  next=result.cursor;
  signed(true);
  if(!loadedPlayers)loadPlayers();
  renderRooms();
}
async function refreshWatch(){
  if(!selected)return;
  const code=selected;
  try{
    const result=await api('watch',{code});
    if(selected===code)renderWatch(result.room);
  }catch(error){if(selected===code)say(error.message);}
}
async function run(task,{quiet=false}={}){
  if(busy)return;
  busy=true;
  try{await task();if(!quiet)say('');}
  catch(error){if(error.status===401)signed(false);if(!quiet||error.status!==401)say(error.message);}
  finally{busy=false;}
}
$('login-form').addEventListener('submit',event=>{
  event.preventDefault();
  run(async()=>{
    await api('login',{password:$('password').value});
    $('password').value='';
    await refreshRooms();
  });
});
$('logout').addEventListener('click',()=>run(async()=>{await api('logout');signed(false);}));
$('refresh').addEventListener('click',()=>run(async()=>{await refreshRooms();await refreshWatch();}));
$('more').addEventListener('click',()=>run(()=>refreshRooms(true)));
async function moderate(action,message){
  if(!selected)return;
  const code=selected;
  await run(async()=>{
    const result=await api(action,{code,message});
    if(selected===code)renderWatch(result.room);
    if(action==='close')await refreshRooms();
  });
}
for(const control of document.querySelectorAll('[data-admin]')){
  control.addEventListener('click',()=>{
    const action=control.dataset.admin;
    if(action==='close'&&!confirm('Close this room for everyone?'))return;
    moderate(action);
  });
}
$('notice-form').addEventListener('submit',event=>{
  event.preventDefault();
  moderate('notice',$('notice').value);
});
setInterval(()=>{if(signedIn&&!document.hidden&&selected)run(refreshWatch,{quiet:true});},2500);
run(()=>refreshRooms(),{quiet:true});

$('credit-form').addEventListener('submit',event=>{
  event.preventDefault();
  const form=event.currentTarget;
  const action=event.submitter?.value;
  if(!['credit','debit','refill','topup'].includes(action)){
    say('Choose a wallet action.');
    return;
  }
  const username=$('credit-name').value.trim();
  const amount=Number($('credit-amount').value);
  if(action==='debit'&&!confirm('Remove '+format(amount)+' from '+username+'’s wallet?'))return;
  $('credit-result').textContent='';
  run(async()=>{
    for(const button of form.querySelectorAll('button'))button.disabled=true;
    try{
      const {wallet}=await api(action,{username,amount});
      $('credit-result').textContent=(action==='refill'?(amount?'Practice refill set to '+format(amount)+'. ':'Practice refill off. '):action==='debit'?'Chips removed. ':action==='topup'?'One-time refill complete. ':'Chips added. ')+
        wallet.username+' now has '+format(wallet.balance)+'.';
      $('credit-amount').value='';
      accounts=accounts.map(account=>account.username===wallet.username?wallet:account);
      renderPlayers();
      showStatement(wallet);
    }finally{
      for(const button of form.querySelectorAll('button'))button.disabled=false;
    }
  });
});


function showStatement(wallet){
  $('player-statement').hidden=false;
  $('player-entries').replaceChildren(...wallet.entries.slice(0,12).map(entry=>{
    const row=document.createElement('li');
    const reason=document.createElement('span');
    reason.textContent=entry.game+' · '+entry.reason;
    const amount=document.createElement('strong');
    amount.textContent=(entry.delta>=0?'+':'−')+format(Math.abs(entry.delta));
    row.append(reason,amount);
    return row;
  }));
}
function renderPlayers(){
  const filter=$('player-search').value.trim().toLowerCase();
  const visible=accounts.filter(account=>account.username.includes(filter));
  $('account-list').replaceChildren(...visible.map(account=>{
    const row=document.createElement('li');
    const info=document.createElement('div');
    const name=document.createElement('strong');name.textContent=account.displayName??account.username;
    const balance=document.createElement('small');
    balance.textContent=format(account.balance)+(account.refill?' · Practice refill '+format(account.refill):'');
    info.append(name,balance);
    const button=document.createElement('button');
    button.type='button';button.className='secondary';button.textContent='Manage';
    button.setAttribute('aria-label','Manage '+account.username);
    button.addEventListener('click',()=>run(async()=>{
      const {wallet}=await api('player',{username:account.username});
      $('credit-name').value=wallet.username;
      $('credit-result').textContent=(wallet.displayName??wallet.username)+' has '+format(wallet.balance)+'.';
      showStatement(wallet);
      $('wallet-editor').scrollIntoView({block:'start'});
      $('credit-amount').focus({preventScroll:true});
    }));
    row.append(info,button);return row;
  }));
  $('account-list-status').textContent=visible.length+' of '+accounts.length+' player accounts';
}
async function loadPlayers(){
  if(!signedIn||loadingPlayers)return;
  loadingPlayers=true;
  $('refresh-players').disabled=true;
  $('account-list-status').textContent='Loading players…';
  try{
    const found=new Map();
    let cursor='0';
    do{
      const result=await api('players',{cursor});
      if(!signedIn)return;
      for(const account of result.players)found.set(account.username,account);
      cursor=result.cursor;
    }while(cursor!=='0');
    accounts=[...found.values()].sort((a,b)=>a.username.localeCompare(b.username));
    loadedPlayers=true;
    renderPlayers();
  }catch(error){
    if(error.status===401)signed(false);
    $('account-list-status').textContent=error.message;
  }finally{
    loadingPlayers=false;
    $('refresh-players').disabled=false;
  }
}
$('player-search').addEventListener('input',renderPlayers);
$('refresh-players').addEventListener('click',loadPlayers);

$('hand-editor').addEventListener('submit',event=>{
  event.preventDefault();
  if(!selected)return;
  run(async()=>{
    const result=await api('set-hand',{code:selected,playerName:$('practice-player').value,cards:$('practice-cards').value});
    renderWatch(result.room);
    $('practice-cards').value='';
  });
});

