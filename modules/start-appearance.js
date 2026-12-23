'use strict';
const themes=[
 {id:'ocean',label:'Granat i turkus',description:'Ciemne granatowe tło i turkusowa dzianina.',image:'/static/knit-structure.svg'},
 {id:'graphite',label:'Grafit i czerwień',description:'Grafitowa struktura z czerwonym akcentem Marand.',image:'/static/knit-structure-graphite.svg'},
 {id:'steel',label:'Jasna stal',description:'Jasne stalowe tło i grafitowa dzianina.',image:'/static/knit-structure-steel.svg'},
];
const theme=id=>themes.find(t=>t.id===id)||themes.find(t=>t.id==='steel');
function init(db){
 db.exec(`CREATE TABLE IF NOT EXISTS start_appearance (user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, theme TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS start_appearance_default (id INTEGER PRIMARY KEY CHECK(id=1), theme TEXT NOT NULL);`);
 db.exec(`BEGIN IMMEDIATE;
 UPDATE start_appearance SET theme='steel' WHERE NOT EXISTS (SELECT 1 FROM start_appearance_default WHERE id=1);
 INSERT OR IGNORE INTO start_appearance_default(id,theme) VALUES(1,'steel');
 COMMIT;`);
}
function get(db,id){return theme(db.prepare('SELECT theme FROM start_appearance WHERE user_id=?').get(id)?.theme);}
function save(db,id,value){
 if(!themes.some(t=>t.id===value))return false;
 db.prepare('INSERT INTO start_appearance(user_id,theme) VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET theme=excluded.theme').run(id,value);
 return true;
}
function handle(ctx){
 const {p,req,res,db,form,redirect}=ctx;
 if(p!=='/account/start-appearance'||req.method!=='POST')return false;
 const destination=ctx.returnPath||'/';
 if(!save(db,req.user.id,form.theme))return redirect(req,res,destination,'Wybierz prawidłową kolorystykę.','error'),true;
 redirect(req,res,destination,'Zapisano wygląd strony startowej.');return true;
}
module.exports={themes,theme,init,get,save,handle};
