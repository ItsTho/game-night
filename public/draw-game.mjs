export const modes=[30,60,180,300];
export const options=Object.freeze({
  ...Object.fromEntries(Array.from({length:10},(_,n)=>['n'+n,{label:String(n),returns:9,match:value=>value===n}])),
  jade:{label:'Jade',returns:2,match:n=>n%2===1},
  coral:{label:'Coral',returns:2,match:n=>n%2===0},
  violet:{label:'Violet',returns:4.5,match:n=>n===0||n===5},
  low:{label:'Low · 0–4',returns:2,match:n=>n<5},
  high:{label:'High · 5–9',returns:2,match:n=>n>=5}
});
export const closeWindow=3000;
export function nextEnd(now,seconds){
  return (Math.floor(now/(seconds*1000))+1)*seconds*1000;
}
export function pickCost(picks){
  return Object.values(picks).reduce((sum,stake)=>sum+stake,0);
}
export function settle(picks,number){
  return Object.entries(picks).reduce((sum,[id,stake])=>
    sum+(options[id]?.match(number)?stake*options[id].returns:0),0);
}
export function drawNumber(){
  const sample=new Uint32Array(1);
  const limit=2**32-(2**32%10);
  do{crypto.getRandomValues(sample);}while(sample[0]>=limit);
  return sample[0]%10;
}
export function numberColors(n){
  return [n%2?'jade':'coral',...([0,5].includes(n)?['violet']:[])];
}
