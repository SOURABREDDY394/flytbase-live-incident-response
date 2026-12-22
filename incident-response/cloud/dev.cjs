const path=require('node:path');
process.env.STATIC_DIR=path.resolve(__dirname,'../vercel-dist');
const server=require('./server.cjs');
server.listen(Number(process.env.PORT||4190),'127.0.0.1',()=>console.log('Cloud room test server on port '+(process.env.PORT||4190)));
