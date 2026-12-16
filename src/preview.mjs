import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {roomHandler} from '../api/room.mjs';
import {adminHandler} from '../api/admin.mjs';
import {playerHandler} from '../api/player.mjs';

export function memoryStore() {
  const rooms = new Map();
  const listed = new Map();
  const attempts = new Map();
  return async ([command, ...args]) => {
    if (command==='ZREVRANGEBYSCORE') {
      return [...listed].filter(([,expires])=>expires>=Number(args[2]))
        .sort((a,b)=>b[1]-a[1]).slice(0,100).map(([code])=>code);
    }
    if (command==='MGET') return args.map(key=>rooms.get(key)??null);
    if(command==='DEL')return Number(rooms.delete(args[0]));
    if(command==='EVAL' && String(args[0]).includes('ipairs(KEYS)')){
      const count=args[1];
      const keys=args.slice(2,2+count);
      const data=args.slice(2+count);
      if(keys.some((key,i)=>rooms.get(key)!==data[3*i]))return 0;
      keys.forEach((key,i)=>rooms.set(key,data[3*i+1]));
      return 1;
    }
    if (command==='EVAL' && args[1]===2) {
      const [,,key,,raw,,code,now,expires]=args;
      if(rooms.has(key))return 0;
      rooms.set(key,raw);
      for(const [id,until] of listed)if(until<=now)listed.delete(id);
      listed.set(code,expires);
      return 1;
    }
    if(command==='SCAN')return ['0',[...rooms.keys()]];
    if(command==='EVAL' && String(args[0]).includes("redis.call('INCR'")){
      const count=(attempts.get(args[2])??0)+1;
      attempts.set(args[2],count);
      return count;
    }
    if (command==='GET') return rooms.get(args[0]) ?? null;
    if (command==='SET') {
      if(rooms.has(args[0])) return null;
      rooms.set(args[0],args[1]);
      return 'OK';
    }
    if (command==='EVAL') {
      const [, , key, expected, replacement] = args;
      if(rooms.get(key)!==expected)return 0;
      rooms.set(key,replacement);
      return 1;
    }
    throw new Error('Unsupported storage command.');
  };
}
export const previewServer = () => {
  const store=memoryStore();
  const api=roomHandler(store);
  const admin=adminHandler(store);
  const player=playerHandler(store);
  const assets = {'/':'index.html','/table.css':'table.css','/table.js':'table.js','/game.mjs':'game.mjs','/local.html':'local.html','/roulette.html':'roulette.html','/roulette.css':'roulette.css','/roulette.js':'roulette.js','/roulette-game.mjs':'roulette-game.mjs','/admin.html':'admin.html','/admin.js':'admin.js','/admin.css':'admin.css','/draw.html':'draw.html','/draw.css':'draw.css','/draw.js':'draw.js','/draw-game.mjs':'draw-game.mjs','/account.html':'account.html','/account.js':'account.js','/account.css':'account.css','/player-api.mjs':'player-api.mjs'};
  const types = {html:'text/html',css:'text/css',js:'text/javascript',mjs:'text/javascript'};
  return createServer(async(req,res)=>{
    try{
      const url=new URL(req.url,'http://localhost');
      if(url.pathname==='/api/room'||url.pathname==='/api/admin'||url.pathname==='/api/player'){
        const chunks=[];
        let bytes=0;
        for await(const chunk of req){bytes+=chunk.length;if(bytes>4096){res.writeHead(413).end();return;}chunks.push(chunk);}
        const handler=url.pathname==='/api/admin'?admin:url.pathname==='/api/player'?player:api;
        const response=await handler.fetch(new Request(url,{method:req.method,headers:req.headers,body:req.method==='POST'?Buffer.concat(chunks):undefined}));
        res.writeHead(response.status,Object.fromEntries(response.headers));
        res.end(Buffer.from(await response.arrayBuffer()));
        return;
      }
      const file=assets[url.pathname];
      if(!file){res.writeHead(404).end();return;}
      const content=await readFile(new URL('../public/'+file,import.meta.url));
      res.writeHead(200,{'Content-Type':types[file.split('.').pop()]+'; charset=utf-8'}).end(content);
    }catch{res.writeHead(500).end();}
  });
};







