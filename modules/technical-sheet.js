'use strict';
const V=require('../views');
const Yarn=require('./yarn');
function render(article,payload,lang,hasApproved,photoId,metadata={}){
  const en=lang==='en',v=payload||{},tech=v.tech||{},target=v.targets||{};
  const labels=en?{
    title:'TECHNICAL DATA SHEET',general:'General information',raw:'Greige Index',composition:'Composition',working:'Working width [cm]',
    density:'Knitting density',machine:'Machine type',gauge:'Gauge',finishing:'Finishing parameters',finished:'Finished fabric parameters',
    weight:'Weight [g/m²]',width:'Width [cm]',pk:'Wale density [wales/cm]',pr:'Course density [courses/cm]',thickness:'Thickness / distance [mm]',extra:'Additional information'
  }:{
    title:'KARTA TECHNICZNA DZIANINY',general:'Informacje ogólne',raw:'Symbol dzianiny surowej',composition:'Skład',working:'Szerokość robocza [cm]',
    density:'Ścisłość dziania',machine:'Typ maszyny',gauge:'Nr uiglenia',finishing:'Parametry wykończenia',finished:'Parametry dzianiny wykończonej',
    weight:'Gramatura [g/m²]',width:'Szerokość [cm]',pk:'Ścisłość kolumienkowa [kol/cm]',pr:'Ścisłość rządkowa [rz/cm]',thickness:'Grubość / dystans [mm]',extra:'Informacje dodatkowe'
  };
  const e=V.esc;
  const unit=(value,suffix)=>{
    const raw=String(value??'').trim();if(!raw)return '';
    // Imported values may already contain units on both sides of a tolerance.
    const cleaned=raw.replace(/(?<![a-z])(?:g\s*\/\s*m(?:\^?2|²)|(?:courses|wales|stitches|ocz|kol|rz|rz[aą]dk[oó]w)\s*\/\s*cm|cm|mm|g)(?![a-z0-9²])/gi,'').replace(/\s+/g,' ').trim();
    return cleaned ? cleaned+' '+suffix : '';
  };
  const field=(label,value)=>`<div class="sheet-row"><strong>${e(label)}</strong><div contenteditable="true" role="textbox" aria-label="${e(label)}" data-placeholder="—">${e(value||'')}</div></div>`;
  const metricHeader=()=>`<div class="sheet-metric sheet-metric-head"><strong>${en?'Parameter':'Parametr'}</strong><strong>${en?'Value':'Wartość'}</strong><strong>${en?'Tolerance':'Tolerancja'}</strong></div>`;
  const metric=(label,value,suffix)=>{
    const formatted=unit(value,suffix),body=formatted.endsWith(' '+suffix)?formatted.slice(0,-suffix.length-1):formatted;
    const match=body.match(/\s*\(?\s*(?:\+\/-|±|\+\s*\d+(?:[.,]\d+)?\s*\/\s*-)/);
    const base=match?body.slice(0,match.index).trim():body;
    const tolerance=match?body.slice(match.index).trim().replace(/^\(/,'').replace(/\)$/,'').trim():'';
    const withUnit=s=>s?(label.includes('[')?s:s+' '+suffix):'';
    return `<div class="sheet-metric"><strong>${e(label)}</strong><div contenteditable="true" role="textbox" aria-label="${e(label)}">${e(withUnit(base))}</div><div contenteditable="true" role="textbox" aria-label="${en?'Tolerance':'Tolerancja'}: ${e(label)}">${e(withUnit(tolerance))}</div></div>`;
  };
  const raw=v.raw||{};
  const extra=[v.finished_comments,v.raw_comments,v.comments].filter(Boolean).join('\n');
  const composition=V.yarnComposition(v.gb||[]);
  const yarnDetails=[...new Set((v.gb||[]).map(row=>Yarn.compose(Yarn.fields(row))).filter(Boolean))].join(' / ');
  const compositionText=composition==='—'?(yarnDetails||''):[composition,yarnDetails].filter(Boolean).join(' · ');
  const notice=hasApproved?'':`<p class="sheet-warning">${en?'No approved specification. Check and complete the data.':'Brak zatwierdzonej specyfikacji. Sprawdź i uzupełnij dane.'}</p>`;
  return `<!doctype html><html lang="${en?'en':'pl'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${e(labels.title)} · ${e(article.symbol)}</title><link rel="icon" href="/static/favicon.png"><link rel="stylesheet" href="/static/technical-sheet.css"><script src="/static/technical-sheet.js" defer></script></head><body>
    <nav class="sheet-tools"><button type="button" data-sheet-print>Zapisz do PDF / Drukuj</button><button type="button" data-sheet-add>${en?'Add parameter':'Dodaj parametr'}</button><label><input type="checkbox" data-sheet-show-empty> ${en?'Print empty fields too':'Drukuj również puste pola'}</label><span>Edytuj pola bezpośrednio na karcie. Zmiany dotyczą tylko tego wydruku.</span></nav>
    <main class="sheet">${notice}<header><div class="sheet-logo"><img src="/static/technical-sheet-logo.jpeg" alt="Marand"></div><div class="sheet-heading"><h1>${e(labels.title)}</h1><p contenteditable="true" role="textbox" aria-label="Index / symbol">${e(article.symbol)}</p></div></header>
    <section><h2>${e(labels.general)}</h2>
    ${field(labels.raw,article.symbol)}
    ${field(labels.composition,compositionText)}
    ${field(labels.working,unit(v.raw?.width,'cm').replace(/\s+cm$/,''))}
    ${field(labels.density,unit(tech.density,en?'courses/cm':'ocz/cm'))}
    ${field(labels.machine,tech.machine_type)}
    ${field(labels.gauge,tech.gauge)}
    </section><section><h2>${en?'Greige fabric parameters':'Parametry dzianiny surowej'}</h2>${metricHeader()}
    ${metric(labels.weight,raw.weight,'g/m²')}${metric(labels.width,raw.width,'cm')}
    ${metric(en?'Width on roll [cm]':'Szerokość na tulei [cm]',raw.roll_width,'cm')}
    ${metric(labels.pk,raw.pk,en?'wales/cm':'ocz/cm')}${metric(labels.pr,raw.pr,en?'courses/cm':'ocz/cm')}
    ${metric(labels.thickness,raw.thickness,'mm')}
    </section><section><h2>${e(labels.finishing)}</h2>${Array.from({length:5},()=>`<div class="sheet-blank" contenteditable="true" role="textbox" aria-label="${e(labels.finishing)}"></div>`).join('')}</section>
    <section><h2>${e(labels.finished)}</h2>${metricHeader()}
    ${metric(labels.weight,target.weight,'g/m²')}
    ${metric(labels.width,target.width,'cm')}
    ${metric(labels.pk,target.pk,en?'wales/cm':'ocz/cm')}
    ${metric(labels.pr,target.pr,en?'courses/cm':'ocz/cm')}
    ${metric(labels.thickness,target.thickness,'mm')}
    </section><section data-sheet-custom hidden><h2>${en?'Additional parameters':'Dodatkowe parametry'}</h2><div class="sheet-metric sheet-metric-head"><strong>${en?'Parameter':'Parametr'}</strong><strong>${en?'Value':'Wartość'}</strong><strong>${en?'Tolerance':'Tolerancja'}</strong></div><div data-sheet-custom-rows></div></section>
    <section><h2>${e(labels.extra)}</h2><div class="sheet-extra" contenteditable="true" role="textbox" aria-label="${e(labels.extra)}">${e(extra)}</div></section>
    ${Number.isSafeInteger(photoId)&&photoId>0?`<figure class="sheet-photo"><img src="/photos/${photoId}" alt="Zdjęcie artykułu"></figure>`:''}
    ${metadata.author?`<footer class="sheet-generated">${en?'Generated':'Wygenerowano'} ${en?'with':'w'} MarandTech® · ${e(new Intl.DateTimeFormat(en?'en-GB':'pl-PL',{timeZone:'Europe/Warsaw',day:'2-digit',month:'2-digit',year:'numeric'}).format(new Date(metadata.at||Date.now())))} · ${e(metadata.author)} · © Marand</footer>`:''}</main></body></html>`;
}
module.exports={render};
