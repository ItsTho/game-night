export const wheel=[0,32,15,19,4,21,2,25,17,34,6,27,13,36,11,30,8,23,10,5,24,16,33,1,20,14,31,9,22,18,29,7,28,12,35,3,26];
const reds=new Set([1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36]);
export const color=n=>n===0?'green':reds.has(n)?'red':'black';
export const bets={
  red:{label:'Red',pays:2,hit:n=>color(n)==='red'},
  black:{label:'Black',pays:2,hit:n=>color(n)==='black'},
  odd:{label:'Odd',pays:2,hit:n=>n%2===1},
  even:{label:'Even',pays:2,hit:n=>n!==0&&n%2===0},
  low:{label:'1–18',pays:2,hit:n=>n>=1&&n<=18},
  high:{label:'19–36',pays:2,hit:n=>n>=19},
  ...Object.fromEntries([1,2,3].map(i=>['dozen'+i,{label:['1st 12','2nd 12','3rd 12'][i-1],pays:3,hit:n=>n!==0&&Math.ceil(n/12)===i}])),
  ...Object.fromEntries([0,1,2].map(i=>['column'+i,{label:'2 to 1',pays:3,hit:n=>n!==0&&n%3===i}])),
  ...Object.fromEntries(wheel.map(n=>['number'+n,{label:String(n),pays:36,hit:landing=>landing===n}]))
};
export function payout(wagers,number){
  return Object.entries(wagers).reduce((total,[id,stake])=>{
    const bet=bets[id];
    return total+(bet?.hit(number)?stake*bet.pays:0);
  },0);
}
export function spinNumber(){
  const sample=new Uint32Array(1);
  const limit=2**32-(2**32%37);
  do{crypto.getRandomValues(sample);}while(sample[0]>=limit);
  return sample[0]%37;
}
