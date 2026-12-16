const $=id=>document.getElementById(id);
let signedIn=false;
let busy=false;
let selected;
let next='0';
let rows=[];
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
  if(!value){selected=undefined;rows=[];$('monitor').hidden=true;}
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
  if(!['credit','debit','refill'].includes(action)){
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
      $('credit-result').textContent=(action==='refill'?(amount?'Practice refill set to '+format(amount)+'. ':'Practice refill off. '):action==='debit'?'Chips removed. ':'Chips added. ')+
        wallet.username+' now has '+format(wallet.balance)+'.';
      $('credit-amount').value='';
    }finally{
      for(const button of form.querySelectorAll('button'))button.disabled=false;
    }
  });
});

