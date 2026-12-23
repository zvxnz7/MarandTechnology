'use strict';
const themes=[
 {id:'ocean',label:'Granat i turkus',description:'Ciemne granatowe tło i turkusowa dzianina.',image:'/static/knit-structure.svg'},
 {id:'graphite',label:'Grafit i czerwień',description:'Grafitowa struktura z czerwonym akcentem Marand.',image:'/static/knit-structure-graphite.svg'},
 {id:'steel',label:'Jasna stal',description:'Jasne stalowe tło i grafitowa dzianina.',image:'/static/knit-structure-steel.svg'},
];
const theme=id=>themes.find(t=>t.id===id)||themes[0];
function init(db){db.exec('CREATE TABLE IF NOT EXISTS start_appearance (user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, theme TEXT NOT NULL)');}
function get(db,id){return theme(db.prepare('SELECT theme FROM start_appearance WHERE user_id=?').get(id)?.theme);}
function save(db,id,value){
 if(!themes.some(t=>t.id===value))return false;
 db.prepare('INSERT INTO start_appearance(user_id,theme) VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET theme=excluded.theme').run(id,value);
 return true;
}
function handle(ctx){
 const {p,req,res,db,form,send,redirect,getFlashes}=ctx;
 if(p!=='/settings/start-appearance')return false;
 if(req.method==='GET'){
  const V=require('../views'),selected=get(db,req.user.id).id,esc=V.esc;
  const options=themes.map(t=>`<label class="appearance-option"><input type="radio" name="theme" value="${t.id}" ${selected===t.id?'checked':''}><span class="appearance-preview start-hero--${t.id}"><img src="${t.image}" alt=""></span><strong>${esc(t.label)}</strong><small>${esc(t.description)}</small></label>`).join('');
  const body=`<div class="pagehead"><div><span class="eyebrow">USTAWIENIA</span><h1>Wygląd strony startowej</h1><p class="muted">Wybierz kolorystykę centrum operacyjnego dla swojego konta.</p></div></div><form method="post" action="/settings/start-appearance"><input type="hidden" name="csrf" value="${esc(req.session.csrf)}"><div class="appearance-options">${options}</div><div class="actions"><button class="primary">Zapisz wygląd</button></div></form>`;
  send(req,res,200,V.layout({user:req.user,csrf:req.session.csrf,flashes:getFlashes(req),title:'Wygląd strony startowej · Marand',body}));return true;
 }
 if(req.method==='POST'){
  if(!save(db,req.user.id,form.theme))return redirect(req,res,p,'Wybierz prawidłową kolorystykę.','error'),true;
  redirect(req,res,p,'Zapisano wygląd strony startowej.');return true;
 }
 return false;
}
module.exports={themes,theme,init,get,save,handle};
