'use strict';
function initials(name){
  const parts=String(name||'').trim().split(/\s+/).filter(Boolean);
  return parts.length?(parts.length>1?parts[0][0]+parts.at(-1)[0]:parts[0][0]).toLocaleUpperCase('pl-PL'):'—';
}
function recordCommentAuthor(db,record,value){
  if(!value||!record)return '';
  const visited=new Set();
  while(record&&!visited.has(record.id)){
    visited.add(record.id);
    const rows=db.prepare("SELECT a.detail,u.name FROM audit a LEFT JOIN users u ON u.id=a.user_id WHERE a.record_id=? AND a.action='Zapisano zmiany' ORDER BY a.id DESC").all(record.id);
    for(const row of rows){
      try{
        const detail=JSON.parse(row.detail);
        if(detail.after?.comments===value&&detail.before?.comments!==value)return row.name||'';
      }catch{}
    }
    record=record.base_id?db.prepare('SELECT id,base_id FROM records WHERE id=?').get(record.base_id):null;
  }
  return '';
}
module.exports={initials,recordCommentAuthor};
