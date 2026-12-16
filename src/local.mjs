import {previewServer} from './preview.mjs';
previewServer().listen(Number(process.env.PORT || 4173),'127.0.0.1',()=>console.log('Game Night is ready at http://127.0.0.1:'+(process.env.PORT || 4173)));
