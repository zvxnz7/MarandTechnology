'use strict';
const net=require('node:net');
const tls=require('node:tls');
const {once}=require('node:events');

function email(value){
 const s=String(value||'').trim();
 return s.length<=254&&/^[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9](?:[A-Z0-9.-]*[A-Z0-9])?\.[A-Z]{2,63}$/i.test(s)?s:'';
}
function config(env=process.env){
 const host=String(env.MARAND_SMTP_HOST||'').trim(),from=email(env.MARAND_SMTP_FROM);
 const port=Number(env.MARAND_SMTP_PORT||587),user=env.MARAND_SMTP_USER||'',password=env.MARAND_SMTP_PASSWORD||'';
 let base;try{base=new URL(env.MARAND_RESET_BASE_URL||'');}catch{return null;}
 if(!host||/[\s/\\]/.test(host)||!from||!Number.isInteger(port)||port<1||port>65535||
  base.protocol!=='https:'||base.username||base.password||base.pathname!=='/'||base.search||base.hash||Boolean(user)!==Boolean(password))return null;
 const servername=env.MARAND_SMTP_SERVERNAME||host;
 if(net.isIP(servername)||!/^[a-z0-9.-]+$/i.test(servername))return null;
 return {host,port,from,user,password,servername,secure:env.MARAND_SMTP_SECURE?env.MARAND_SMTP_SECURE==='1':port===465,base:base.origin};
}

// Read complete SMTP replies, including multiline EHLO responses.
function reader(socket){
 let buffer='',lines=[],code=null,pending=null,failure=null;const replies=[];
 function reject(error){failure=error;if(pending){pending.reject(error);pending=null;}}
 function data(chunk){
  buffer+=chunk.toString('utf8');
  if(buffer.length+lines.join('').length>65536){socket.destroy(Error('SMTP response too large'));return;}
  let end;while((end=buffer.indexOf('\r\n'))!==-1){
   const line=buffer.slice(0,end);buffer=buffer.slice(end+2);
   const m=line.match(/^(\d{3})([ -])(.*)$/);
   if(!m||(code!==null&&code!==Number(m[1]))){socket.destroy(Error('Invalid SMTP response'));return;}
   code=Number(m[1]);lines.push(m[3]);
   if(m[2]===' '){const reply={code,lines};code=null;lines=[];if(pending){pending.resolve(reply);pending=null;}else replies.push(reply);}
  }
 }
 const close=()=>reject(Error('SMTP connection closed'));
 const timeout=()=>socket.destroy(Error('SMTP timeout'));
 socket.on('data',data);socket.on('error',reject);socket.on('close',close);socket.setTimeout(15000,timeout);
 return {
  read(){if(replies.length)return Promise.resolve(replies.shift());if(failure)return Promise.reject(failure);return new Promise((resolve,reject)=>{pending={resolve,reject};});},
  detach(){socket.off('data',data);socket.off('error',reject);socket.off('close',close);socket.off('timeout',timeout);socket.setTimeout(0);}
 };
}
async function sendReset(cfg,to,link,{ca}={}){
 if(!cfg||!email(to)||!email(cfg.from))throw Error('Invalid mail configuration');
 const tlsOptions={servername:cfg.servername,minVersion:'TLSv1.2',rejectUnauthorized:true,...(ca?{ca}:{})};
 let socket=cfg.secure?tls.connect({host:cfg.host,port:cfg.port,...tlsOptions}):net.connect({host:cfg.host,port:cfg.port});
 let replies=reader(socket);
 const expect=async codes=>{const r=await replies.read();if(!codes.includes(r.code))throw Error('SMTP rejected request ('+r.code+')');return r.lines.join('\n');};
 const command=async (line,codes)=>{socket.write(line+'\r\n');return expect(codes);};
 try{
  await expect([220]);let capabilities=await command('EHLO marandtech',[250]);
  if(!cfg.secure){
   if(!/^STARTTLS(?:\s|$)/im.test(capabilities))throw Error('SMTP requires STARTTLS');
   await command('STARTTLS',[220]);replies.detach();
   socket=tls.connect({socket,...tlsOptions});replies=reader(socket);
   await once(socket,'secureConnect');capabilities=await command('EHLO marandtech',[250]);
  }
  if(cfg.user){
   const auth=capabilities.match(/^AUTH(?:=|\s+)([^\n]+)/im)?.[1]?.toUpperCase().split(/\s+/)||[];
   const b64=s=>Buffer.from(s,'utf8').toString('base64');
   if(auth.includes('PLAIN')){await command('AUTH PLAIN',[334]);await command(b64('\0'+cfg.user+'\0'+cfg.password),[235]);}
   else if(auth.includes('LOGIN')){await command('AUTH LOGIN',[334]);await command(b64(cfg.user),[334]);await command(b64(cfg.password),[235]);}
   else throw Error('SMTP authentication method unsupported');
  }
  await command('MAIL FROM:<'+cfg.from+'>',[250]);await command('RCPT TO:<'+to+'>',[250,251]);await command('DATA',[354]);
  const body='Otrzymano prośbę o zmianę hasła administratora MarandTech.\n\n'+link+'\n\nLink jest ważny 20 minut i można go użyć raz. Jeśli to nie Ty, zignoruj wiadomość.';
  const encoded=Buffer.from(body,'utf8').toString('base64').match(/.{1,76}/g).join('\r\n');
  const subject=Buffer.from('Reset hasła administratora MarandTech','utf8').toString('base64');
  socket.write('From: <'+cfg.from+'>\r\nTo: <'+to+'>\r\nSubject: =?UTF-8?B?'+subject+'?=\r\nDate: '+new Date().toUTCString()+
   '\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n'+encoded+'\r\n.\r\n');
  await expect([250]);socket.write('QUIT\r\n');
 }finally{socket.destroy();}
}
module.exports={email,config,sendReset};
