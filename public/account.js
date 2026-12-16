import {playerAPI,playerWallet} from './player-api.mjs';
const $=id=>document.getElementById(id);
const format=n=>'₹'+n.toLocaleString('en-IN');
let busy=false;
const entries=$('transactions');
function render(wallet){
  $('access').hidden=!!wallet;
  $('statement').hidden=!wallet;
  if(!wallet)return;
  $('player').textContent=wallet.displayName??wallet.username;
  $('refill-note').hidden=!wallet.refill;
  $('refill-note').textContent=wallet.refill?'Practice refill · '+format(wallet.refill):'';
  $('wallet-balance').textContent=format(wallet.balance);
  entries.replaceChildren(...wallet.entries.map(entry=>{
    const row=document.createElement('li');
    const left=document.createElement('div');
    const detail=document.createElement('strong');detail.textContent=entry.game+' · '+entry.reason;
    const when=document.createElement('small');when.textContent=new Date(entry.at).toLocaleString();
    left.append(detail,when);
    const right=document.createElement('div');
    const amount=document.createElement('strong');
    amount.className=entry.delta>=0?'credit':'debit';
    amount.textContent=(entry.delta>=0?'+':'−')+format(Math.abs(entry.delta));
    const balance=document.createElement('small');balance.textContent='Balance '+format(entry.balance);
    right.append(amount,balance);row.append(left,right);return row;
  }));
}
async function run(action){
  if(busy)return;
  busy=true;
  try{await action();$('account-status').textContent='';}
  catch(error){$('account-status').textContent=error.message;}
  finally{busy=false;}
}
$('account-form').addEventListener('submit',event=>{
  event.preventDefault();
  run(async()=>{
    await playerAPI(event.submitter?.value??'login',{username:$('username').value,password:$('player-password').value});
    $('player-password').value='';
    render(await playerWallet());
  });
});
$('reload-wallet').addEventListener('click',()=>run(async()=>render(await playerWallet())));
$('sign-out').addEventListener('click',()=>run(async()=>{await playerAPI('logout');render(null);}));
run(async()=>render(await playerWallet()));

