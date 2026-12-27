'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const net=require('node:net');
const tls=require('node:tls');
const {once}=require('node:events');
const Mail=require('../modules/reset-mail');
// Generate an ephemeral localhost certificate for the test SMTP server.
function testCertificate(){
 const der=(tag,...parts)=>{
  const body=Buffer.concat(parts),n=body.length;
  const size=n<128?Buffer.from([n]):(()=>{const b=[];for(let v=n;v;v>>>=8)b.unshift(v&255);return Buffer.from([128|b.length,...b]);})();
  return Buffer.concat([Buffer.from([tag]),size,body]);
 };
 const seq=(...p)=>der(0x30,...p),oid=hex=>der(0x06,Buffer.from(hex,'hex'));
 const alg=seq(oid('2a864886f70d01010b'),der(0x05));
 const name=seq(der(0x31,seq(oid('550403'),der(0x0c,Buffer.from('localhost')))));
 const {privateKey,publicKey}=crypto.generateKeyPairSync('rsa',{modulusLength:2048});
 const time=d=>der(0x17,Buffer.from(d.toISOString().slice(2,19).replace(/[-:T]/g,'')+'Z'));
 const now=Date.now(),valid=seq(time(new Date(now-86400000)),time(new Date(now+86400000)));
 const extensions=seq(
  seq(oid('551d13'),der(0x01,Buffer.from([255])),der(0x04,seq(der(0x01,Buffer.from([255]))))),
  seq(oid('551d11'),der(0x04,seq(der(0x82,Buffer.from('localhost')))))
 );
 const serial=crypto.randomBytes(16);serial[0]&=0x7f;serial[0]|=1;
 const tbs=seq(der(0xa0,der(0x02,Buffer.from([2]))),der(0x02,serial),alg,name,valid,name,
  publicKey.export({type:'spki',format:'der'}),der(0xa3,extensions));
 const cert=seq(tbs,alg,der(0x03,Buffer.from([0]),crypto.sign('sha256',tbs,privateKey)));
 return {cert: new crypto.X509Certificate(cert).toString(),key:privateKey.export({type:'pkcs8',format:'pem'})};
}
const {cert,key}=testCertificate();

for(const secure of [true,false])test('wysyłka SMTP z TLS '+(secure?'bezpośrednim':'STARTTLS'),async()=>{
 const context=tls.createSecureContext({key,cert});let message='',authenticated=false;
 function protocol(socket,encrypted){
  let buffer='',data=false,auth=false;
  const receive=chunk=>{
   buffer+=chunk.toString();let i;
   while((i=buffer.indexOf('\r\n'))!==-1){
    const line=buffer.slice(0,i);buffer=buffer.slice(i+2);
    if(data){if(line==='.'){data=false;socket.write('250 accepted\r\n');}else message+=line+'\n';continue;}
    if(line.startsWith('EHLO '))socket.write(encrypted?'250-localhost\r\n250 AUTH PLAIN\r\n':'250-localhost\r\n250 STARTTLS\r\n');
    else if(line==='STARTTLS'&&!encrypted){socket.off('data',receive);socket.write('220 ready\r\n');const upgraded=new tls.TLSSocket(socket,{isServer:true,secureContext:context});upgraded.on('error',()=>{});protocol(upgraded,true);return;}
    else if(line==='AUTH PLAIN'&&encrypted){auth=true;socket.write('334 \r\n');}
    else if(auth&&encrypted){authenticated=Buffer.from(line,'base64').toString()==='\0user\0password';auth=false;socket.write('235 authenticated\r\n');}
    else if(line.startsWith('MAIL FROM:')||line.startsWith('RCPT TO:'))socket.write('250 ok\r\n');
    else if(line==='DATA'){data=true;socket.write('354 go\r\n');}
    else if(line==='QUIT')socket.end('221 bye\r\n');
    else socket.write('500 unexpected\r\n');
   }
  };
  socket.on('data',receive);socket.on('error',()=>{});
 }
 const server=secure?tls.createServer({key,cert},s=>{protocol(s,true);s.write('220 localhost\r\n');})
  :net.createServer(s=>{protocol(s,false);s.write('220 localhost\r\n');});
 server.listen(0,'127.0.0.1');await once(server,'listening');
 try{
  await Mail.sendReset({host:'127.0.0.1',port:server.address().port,servername:'localhost',secure,from:'app@example.com',user:'user',password:'password'},
   'admin@example.com','https://marand.example.com/password-reset#test',{ca:cert});
  assert.equal(authenticated,true);
  const body=message.split('\n\n')[1].replace(/\s/g,'');
  assert.match(Buffer.from(body,'base64').toString(),/https:\/\/marand\.example\.com\/password-reset#test/);
 }finally{await new Promise(resolve=>server.close(resolve));}
});
