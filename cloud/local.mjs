import {server} from './server.mjs';
server.listen(+(process.env.PORT || 3000),process.env.HOST || '127.0.0.1',()=>console.log('Supabase-backed SmartBazar on port '+server.address().port));
