export async function playerAPI(action,data={}){
  const response=await fetch('/api/player',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,...data})});
  const result=await response.json();
  if(!response.ok)throw Object.assign(new Error(result.error),{status:response.status});
  return result;
}
export async function playerWallet(){
  try{return (await playerAPI('wallet')).wallet;}
  catch(error){if(error.status===401)return null;throw error;}
}
