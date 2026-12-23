'use strict';
const MODULES=[
  ['articles','Artykuły'],['projects','Projekty / próby'],['warehouse','Magazyn surowej'],
  ['yarn_warehouse','Magazyn przędzy'],['finishing','Wykańczanie'],['sample_shipments','Wysyłki próbek'],['ai','MARANDTECH AI'],['settings','Biblioteki i archiwum'],
  ['local_connection','Połączenie z panelem lokalnym']
];
function init(db){
  db.exec(`CREATE TABLE IF NOT EXISTS user_access (
    user_id INTEGER PRIMARY KEY REFERENCES users(id), denied TEXT NOT NULL DEFAULT '[]',
    auth_version INTEGER NOT NULL DEFAULT 0);
  `);
}
function state(db,id){
  const row=db.prepare('SELECT * FROM user_access WHERE user_id=?').get(id);
  let denied=[];try{denied=JSON.parse(row?.denied||'[]');}catch{}
  return {denied:Array.isArray(denied)?denied:[],version:Number(row?.auth_version||0)};
}
function decorate(db,user){
  if(!user)return null;
  const s=state(db,user.id),admin=user.role==='admin';
  return {...user,storedRole:user.role,role:admin?'admin':'approver',
    moduleAccess:MODULES.filter(([key])=>admin||!s.denied.includes(key)).map(([key])=>key),authVersion:s.version};
}
function save(db,id,denied){
  db.prepare('INSERT INTO user_access(user_id,denied) VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET denied=excluded.denied')
    .run(id,JSON.stringify(denied.filter(k=>MODULES.some(([key])=>key===k))));
}
function revoke(db,id){
  db.prepare('INSERT INTO user_access(user_id,denied,auth_version) VALUES(?,\'[]\',1) ON CONFLICT(user_id) DO UPDATE SET auth_version=auth_version+1').run(id);
}
function required(path){
  if(path==='/')return ['articles'];
  if(/^\/production\/(connection|token)(\/|$)/.test(path))return ['local_connection'];
  if(/^\/(articles|sources)(\/|$)/.test(path))return ['articles'];
  if(/^\/projects(\/|$)/.test(path))return ['projects'];
  if(/^\/(records|cards)(\/|$)/.test(path))return ['articles','projects'];
  if(/^\/(production|warehouse|shipments)(\/|$)/.test(path))return ['warehouse'];
  if(/^\/magazyn-przedzy(\/|$)/.test(path))return ['yarn_warehouse'];
  if(/^\/finishing(\/|$)/.test(path))return ['finishing'];
  if(/^\/sales\/quotes(\/|$)/.test(path))return ['sample_shipments'];
  if(/^\/sample-shipments(\/|$)/.test(path))return ['sample_shipments'];
  if(/^\/ai(\/|$)/.test(path))return ['ai'];
  if(/^\/(settings\/libraries|archive)(\/|$)/.test(path))return ['settings'];
  return null;
}
function permits(user,keys){return !keys||user?.role==='admin'||keys.some(k=>user?.moduleAccess?.includes(k));}
function recordKeys(db,id){
  const r=db.prepare('SELECT article_id,project_id FROM records WHERE id=?').get(id);
  if(!r)return ['articles','projects'];
  const keys=[];
  if(r.article_id)keys.push('articles');
  if(r.project_id||r.article_id&&db.prepare('SELECT 1 FROM project_articles WHERE article_id=? LIMIT 1').get(r.article_id))keys.push('projects');
  return keys.length?keys:['articles'];
}
function home(user){
  const paths={yarn_warehouse:'/magazyn-przedzy',articles:'/articles',projects:'/projects',warehouse:'/warehouse',finishing:'/finishing/orders',sample_shipments:'/sample-shipments',ai:'/ai',settings:'/settings/libraries',local_connection:'/production/connection'};
  return paths[user?.moduleAccess?.[0]]||'/account';
}
function navKey(href){return required(href||'')?.[0]||null;}
module.exports={MODULES,init,state,decorate,save,revoke,required,permits,home,navKey,recordKeys};
