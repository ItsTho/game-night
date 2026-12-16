import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {roomHandler} from '../api/room.mjs';

export function memoryStore() {
  const rooms = new Map();
  const listed = new Map();
  return async ([command, ...args]) => {
    if (command==='ZREVRANGEBYSCORE') {
      return [...listed].filter(([,expires])=>expires>=Number(args[2]))
        .sort((a,b)=>b[1]-a[1]).slice(0,100).map(([code])=>code);
    }
    if (command==='MGET') return args.map(key=>rooms.get(key)??null);
    if (command==='EVAL' && args[1]===2) {
      const [,,key,,raw,,code,now,expires]=args;
      if(rooms.has(key))return 0;
      rooms.set(key,raw);
      for(const [id,until] of listed)if(until<=now)listed.delete(id);
      listed.set(code,expires);
      return 1;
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
  const api=roomHandler(memoryStore());
  const assets = {'/':'index.html','/table.css':'table.css','/table.js':'table.js','/game.mjs':'game.mjs','/local.html':'local.html','/roulette.html':'roulette.html','/roulette.css':'roulette.css','/roulette.js':'roulette.js','/roulette-game.mjs':'roulette-game.mjs'};
  const types = {html:'text/html',css:'text/css',js:'text/javascript',mjs:'text/javascript'};
  return createServer(async(req,res)=>{
    try{
      const url=new URL(req.url,'http://localhost');
      if(url.pathname==='/api/room'){
        const chunks=[];
        let bytes=0;
        for await(const chunk of req){bytes+=chunk.length;if(bytes>4096){res.writeHead(413).end();return;}chunks.push(chunk);}
        const response=await api.fetch(new Request(url,{method:req.method,body:req.method==='POST'?Buffer.concat(chunks):undefined}));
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




