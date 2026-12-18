'use strict';
const V=require('../views');
const Yarn=require('./yarn');
function render(article,payload,lang,hasApproved,photoId){
  const en=lang==='en',v=payload||{},tech=v.tech||{},target=v.targets||{};
  const labels=en?{
    title:'TECHNICAL DATA SHEET',general:'General information',raw:'Greige Index',composition:'Composition',working:'Working width',
    density:'Knitting density',machine:'Machine type',gauge:'Gauge',finishing:'Finishing parameters',finished:'Finished fabric parameters',
    weight:'Weight',width:'Width',pk:'Wale density',pr:'Course density',thickness:'Thickness / distance',extra:'Additional information'
  }:{
    title:'KARTA TECHNICZNA DZIANINY',general:'Informacje ogólne',raw:'Symbol dzianiny surowej',composition:'Skład',working:'Szerokość robocza',
    density:'Ścisłość dziania',machine:'Typ maszyny',gauge:'Nr uiglenia',finishing:'Parametry wykończenia',finished:'Parametry dzianiny wykończonej',
    weight:'Gramatura',width:'Szerokość',pk:'Gęstość kolumienkowa',pr:'Gęstość rządkowa',thickness:'Grubość / dystans',extra:'Informacje dodatkowe'
  };
  const e=V.esc;
  const unit=(value,suffix)=>{const s=String(value??'').trim();return !s?'':/[a-zA-Z²³°]/.test(s)?s:s+' '+suffix;};
  const field=(label,value)=>`<div class="sheet-row"><strong>${e(label)}</strong><div contenteditable="true" role="textbox" aria-label="${e(label)}" data-placeholder="—">${e(value||'')}</div></div>`;
  const extra=[v.finished_comments,v.raw_comments,v.comments].filter(Boolean).join('\n');
  const composition=V.yarnComposition(v.gb||[]);
  const yarnDetails=[...new Set((v.gb||[]).map(row=>Yarn.compose(Yarn.fields(row))).filter(Boolean))].join(' / ');
  const compositionText=composition==='—'?(yarnDetails||''):[composition,yarnDetails].filter(Boolean).join(' · ');
  const notice=hasApproved?'':`<p class="sheet-warning">${en?'No approved specification. Check and complete the data.':'Brak zatwierdzonej specyfikacji. Sprawdź i uzupełnij dane.'}</p>`;
  return `<!doctype html><html lang="${en?'en':'pl'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${e(labels.title)} · ${e(article.symbol)}</title><link rel="icon" href="/static/favicon.png"><link rel="stylesheet" href="/static/technical-sheet.css"><script src="/static/technical-sheet.js" defer></script></head><body>
    <nav class="sheet-tools"><button type="button" data-sheet-print>Zapisz do PDF / Drukuj</button><span>Edytuj pola bezpośrednio na karcie. Zmiany dotyczą tylko tego wydruku.</span></nav>
    <main class="sheet">${notice}<header><div class="sheet-logo"><img src="/static/technical-sheet-logo.jpeg" alt="Marand"></div><div class="sheet-heading"><h1>${e(labels.title)}</h1><p contenteditable="true" role="textbox" aria-label="Index / symbol">${e(article.symbol)}</p></div></header>
    <section><h2>${e(labels.general)}</h2>
    ${field(labels.raw,article.symbol)}
    ${field(labels.composition,compositionText)}
    ${field(labels.working,unit(v.raw?.width,'cm'))}
    ${field(labels.density,unit(String(tech.density??'').replace(/courses\s*\/\s*cm/gi,en?'courses/cm':'ocz/cm'),en?'courses/cm':'ocz/cm'))}
    ${field(labels.machine,tech.machine_type)}
    ${field(labels.gauge,tech.gauge)}
    </section><section><h2>${e(labels.finishing)}</h2>${Array.from({length:5},()=>`<div class="sheet-blank" contenteditable="true" role="textbox" aria-label="${e(labels.finishing)}"></div>`).join('')}</section>
    <section><h2>${e(labels.finished)}</h2>
    ${field(labels.weight,unit(target.weight,'g/m²'))}
    ${field(labels.width,unit(target.width,'cm'))}
    ${field(labels.pk,unit(target.pk,'ocz/cm'))}
    ${field(labels.pr,unit(target.pr,'ocz/cm'))}
    <div class="sheet-blank" contenteditable="true" role="textbox"></div><div class="sheet-blank" contenteditable="true" role="textbox"></div>
    </section><section><h2>${e(labels.extra)}</h2><div class="sheet-extra" contenteditable="true" role="textbox" aria-label="${e(labels.extra)}">${e(extra)}</div></section>
    ${Number.isSafeInteger(photoId)&&photoId>0?`<figure class="sheet-photo"><img src="/photos/${photoId}" alt="Zdjęcie artykułu"></figure>`:''}</main></body></html>`;
}
module.exports={render};
