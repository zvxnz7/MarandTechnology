'use strict';
let dirty=false,submitting=false;
const correctionParentUrl=document.body?.dataset.correctionParentUrl;
if(correctionParentUrl&&window.opener&&!window.opener.closed){try{window.opener.location.replace(correctionParentUrl);}catch{}}
const finishingBatchDeleteDialog=document.createElement('dialog');
finishingBatchDeleteDialog.className='form-dialog delete-confirm-dialog finishing-batch-delete-dialog';
finishingBatchDeleteDialog.innerHTML='<div class="dialog-head"><strong>Usuń dodatkowe zlecenie barwiarskie</strong><button type="button" class="dialog-close" data-close-dialog aria-label="Zamknij">×</button></div><div class="dialog-body"><p data-finishing-delete-description></p><p class="muted">Można usunąć tylko nieprzyjęte dodatkowe zlecenie. Jeśli zostało przyjęte, najpierw cofnij jego przyjęcie.</p><div class="actions"><button type="button" data-finishing-delete-cancel>Wróć</button><button type="button" class="danger" data-finishing-delete-confirm>Usuń zlecenie</button></div></div>';
document.body.append(finishingBatchDeleteDialog);
let pendingFinishingBatchDelete=null;
finishingBatchDeleteDialog.querySelector('[data-finishing-delete-cancel]')?.addEventListener('click',()=>finishingBatchDeleteDialog.close());
finishingBatchDeleteDialog.querySelector('[data-finishing-delete-confirm]')?.addEventListener('click',()=>{
 if(!pendingFinishingBatchDelete)return;
 const form=pendingFinishingBatchDelete;pendingFinishingBatchDelete=null;
 HTMLFormElement.prototype.submit.call(form);
});
finishingBatchDeleteDialog.addEventListener('close',()=>{pendingFinishingBatchDelete=null;});
document.querySelectorAll('[data-finishing-batch-delete]').forEach(form=>form.addEventListener('submit',event=>{
 event.preventDefault();pendingFinishingBatchDelete=form;
 const description=finishingBatchDeleteDialog.querySelector('[data-finishing-delete-description]');
 if(description)description.textContent=`Czy usunąć partię „${form.dataset.batchLabel||'bez numeru'}”?`;
 finishingBatchDeleteDialog.showModal();
}));
const finishingReceiptUndoDialog=document.createElement('dialog');
finishingReceiptUndoDialog.className='form-dialog delete-confirm-dialog finishing-receipt-undo-dialog';
finishingReceiptUndoDialog.innerHTML='<div class="dialog-head"><strong>Cofnij przyjęcie</strong><button type="button" class="dialog-close" data-undo-receipt-cancel aria-label="Zamknij">×</button></div><div class="dialog-body"><p data-undo-receipt-description></p><p class="muted">Cofnięte zostanie tylko ostatnie przyjęcie tego zlecenia barwiarskiego. Inne zlecenia PM pozostaną bez zmian.</p><div class="actions"><button type="button" data-undo-receipt-cancel>Wróć</button><button type="button" class="danger" data-undo-receipt-confirm>Cofnij przyjęcie</button></div></div>';
document.body.append(finishingReceiptUndoDialog);
let pendingFinishingReceiptUndo=null;
finishingReceiptUndoDialog.querySelectorAll('[data-undo-receipt-cancel]').forEach(button=>button.addEventListener('click',()=>finishingReceiptUndoDialog.close()));
finishingReceiptUndoDialog.querySelector('[data-undo-receipt-confirm]')?.addEventListener('click',()=>{
 if(!pendingFinishingReceiptUndo)return;
 const form=pendingFinishingReceiptUndo;pendingFinishingReceiptUndo=null;
 HTMLFormElement.prototype.submit.call(form);
});
finishingReceiptUndoDialog.addEventListener('close',()=>{pendingFinishingReceiptUndo=null;});
document.querySelectorAll('[data-finishing-receipt-undo]').forEach(form=>form.addEventListener('submit',event=>{
 event.preventDefault();pendingFinishingReceiptUndo=form;
 const description=finishingReceiptUndoDialog.querySelector('[data-undo-receipt-description]');
 if(description)description.textContent=`Czy cofnąć ostatnie przyjęcie zlecenia barwiarskiego „${form.dataset.batchLabel||''}”?`;
 finishingReceiptUndoDialog.showModal();
}));
document.querySelectorAll('[data-finishing-lot-autosave]').forEach(form=>{
 const input=form.elements.finishing_lot;let timer=null,saving=false,queued=false,lastSaved=input.value.trim();
 const matchingRemoveForm=()=>[...form.closest('tr')?.querySelectorAll('[data-finishing-batch-delete]')||[]].find(removeForm=>removeForm.elements.remove_batch_id?.value===form.elements.batch_id?.value);
 const updateRemoveForm=()=>{const removeForm=matchingRemoveForm();if(!removeForm)return;removeForm.hidden=false;const button=removeForm.querySelector('button');if(button)button.disabled=saving||input.value.trim()!==lastSaved;};
 const updateReceiveButton=(savedValue,displayValue=savedValue)=>{
  const batchId=String(form.elements.batch_id?.value||''),button=[...document.querySelectorAll('[data-batch-receive]')].find(item=>item.dataset.batchReceive===batchId);
  if(!button||input.value.trim()!==savedValue)return;
  if(!savedValue){button.disabled=true;button.title='Najpierw wpisz nr zlecenia barwiarskiego';button.setAttribute('aria-label','Najpierw wpisz nr zlecenia barwiarskiego');return;}
  const receiveDialogId=`finishing-receive-${batchId}`,dialog=document.getElementById(receiveDialogId);if(!dialog)return;
  const orderNumber=dialog.querySelector('[data-receipt-order-number]');if(orderNumber)orderNumber.textContent=displayValue;
  button.disabled=false;button.dataset.openDialog=button.dataset.correctionBatch==='1'?`finishing-correction-info-${batchId}`:receiveDialogId;button.title='Przyjmij sztuki';button.setAttribute('aria-label',`Przyjmij sztuki · nr zlecenia ${displayValue}`);
 };
 const save=async()=>{
  const value=input.value.trim();if(value===lastSaved)return;if(saving){queued=true;return;}saving=true;
  try{
   const payload=new URLSearchParams(new FormData(form)),send=()=>fetch(form.action,{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/x-www-form-urlencoded;charset=UTF-8','Accept':'application/json'},body:payload});
   let response=await send(),result=await response.json();
   if(result.duplicate){if(!window.confirm(result.message)){form.dataset.saveState='duplicate';input.title=result.message;return;}payload.set('confirm_duplicate','1');response=await send();result=await response.json();}
   if(!response.ok||!result.ok)throw new Error(result.message||'Nie udało się zapisać numeru LOT.');
   lastSaved=value;form.dataset.saveState='saved';input.title='Nr zlecenia zapisany';updateRemoveForm();updateReceiveButton(value,result.display_order_number||value);
   const orderRow=form.closest('tr'),batchStatusRow=orderRow?.querySelector(`td:nth-child(8) [data-batch-status="${form.elements.batch_id?.value||''}"]`),statusBadge=batchStatusRow?.querySelector('.badge');
   if(statusBadge&&result.batch_status_label){statusBadge.textContent=result.batch_status_label;statusBadge.className=`badge ${result.batch_status_class||'submitted'}`;}
   if(result.parent_correction_batch_id){const parentStatusBadge=orderRow?.querySelector(`td:nth-child(8) [data-batch-status="${result.parent_correction_batch_id}"] .badge`);if(parentStatusBadge){parentStatusBadge.textContent=`Poprawa spec.${result.display_order_number?`: ${result.display_order_number}`:''}`;parentStatusBadge.className='badge finishing-correction-sent';}}
  }catch{form.dataset.saveState='error';input.title='Nie udało się zapisać numeru LOT. Sprawdź połączenie i spróbuj ponownie.';}
  finally{saving=false;updateRemoveForm();if(queued){queued=false;timer=setTimeout(save,150);}}
 };
 const schedule=()=>{clearTimeout(timer);updateRemoveForm();if(input.value.trim()===lastSaved){form.dataset.saveState='';return;}form.dataset.saveState='pending';timer=setTimeout(save,350);};
 input.addEventListener('input',schedule);input.addEventListener('change',()=>{clearTimeout(timer);save();});
 form.addEventListener('submit',event=>{event.preventDefault();clearTimeout(timer);save();});
});
document.querySelectorAll('[data-finishing-lot-confirm]').forEach(form=>form.addEventListener('submit',async event=>{
 event.preventDefault();const button=form.querySelector('[type="submit"]');if(button)button.disabled=true;
 try{
  const payload=new URLSearchParams(new FormData(form)),send=()=>fetch(form.action,{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/x-www-form-urlencoded;charset=UTF-8','Accept':'application/json'},body:payload});
  let response=await send(),result=await response.json();
  if(result.duplicate){if(!window.confirm(result.message)){if(button)button.disabled=false;return;}payload.set('confirm_duplicate','1');response=await send();result=await response.json();}
  if(!response.ok||!result.ok)throw new Error(result.message||'Nie udało się zapisać numeru.');
  location.reload();
 }catch(error){window.alert(error.message||'Nie udało się zapisać numeru.');if(button)button.disabled=false;}
}));
document.querySelectorAll('[data-print-page]').forEach(button=>button.addEventListener('click',()=>{
 const timestamp=document.querySelector('[data-print-timestamp]');
 if(timestamp)timestamp.textContent=new Intl.DateTimeFormat('pl-PL',{timeZone:'Europe/Warsaw',day:'2-digit',month:'2-digit',year:'numeric'}).format(new Date());
 window.print();
}));
if(document.body?.dataset.autoPrint==='1')window.addEventListener('load',()=>setTimeout(()=>window.print(),250));
document.querySelectorAll('[data-finishing-order-form]').forEach(form=>{
 const orderTypeInputs=[...form.querySelectorAll('[name="order_type"]')],plant=form.querySelector('[data-finishing-plant]'),recipe=form.querySelector('[data-finishing-recipe]'),recipeSearch=form.querySelector('[data-finishing-recipe-search]'),recipeResults=form.querySelector('[data-finishing-recipe-results]'),recipeSelected=form.querySelector('[data-finishing-recipe-selected]'),recipeEditShortcut=form.querySelector('[data-finishing-recipe-edit-shortcut]'),selectedRecipeDetails=form.querySelector('[data-finishing-selected-recipe]'),selectedRecipeText=form.querySelector('[data-finishing-selected-recipe-text]'),source=form.querySelector('[data-finishing-source]'),sourceDetails=form.querySelector('[data-finishing-source-details]'),lastProductionNote=form.querySelector('[data-finishing-last-production-note]'),clientField=form.querySelector('[data-finishing-client-field]'),rawSaleClientSlot=form.querySelector('[data-finishing-raw-sale-client-slot]');
 const clientHome=clientField?document.createElement('span'):null;if(clientHome){clientHome.hidden=true;clientField.after(clientHome);}
 const checkDialog=document.querySelector('[data-finishing-production-check]'),checkContent=checkDialog?.querySelector('[data-finishing-production-check-content]'),checkConfirm=checkDialog?.querySelector('[data-finishing-production-check-confirm]'),confirmValue=form.elements.namedItem('confirm_last_production'),submitButton=form.querySelector('[type="submit"]');
 let recipeTimer=null,recipeController=null,sourceController=null,activeRecipeIndex=-1;
 const recipeOptions=()=>[...recipeResults.querySelectorAll('[data-finishing-recipe-option]')];
 const setActiveRecipe=index=>{
  const options=recipeOptions();activeRecipeIndex=options.length?Math.max(0,Math.min(index,options.length-1)):-1;
  options.forEach((option,i)=>option.setAttribute('aria-selected',String(i===activeRecipeIndex)));
  const active=options[activeRecipeIndex];
  if(active){recipeSearch.setAttribute('aria-activedescendant',active.id);active.scrollIntoView({block:'nearest'});}
  else recipeSearch.removeAttribute('aria-activedescendant');
 };
 const closeRecipeResults=()=>{recipeResults.replaceChildren();recipeSearch.setAttribute('aria-expanded','false');recipeSearch.removeAttribute('aria-activedescendant');activeRecipeIndex=-1;};
 const clearRecipe=()=>{recipe.value='';delete recipe.dataset.selectedLabel;delete recipe.dataset.plant;recipeSelected.textContent='';recipeEditShortcut.href='/finishing/recipes?return_to_order=1';recipeEditShortcut.setAttribute('aria-label','Otwórz bibliotekę receptur do edycji');recipeEditShortcut.title='Otwórz bibliotekę receptur do edycji';selectedRecipeDetails.hidden=true;selectedRecipeDetails.open=false;selectedRecipeText.textContent='';form.elements.trade_symbol.value='';};
 const sync=()=>{const raw=orderTypeInputs.find(input=>input.checked)?.value==='raw_sale';plant.required=!raw;recipeSearch.required=!raw;if(clientField&&clientHome&&rawSaleClientSlot){rawSaleClientSlot.hidden=!raw;if(raw)rawSaleClientSlot.append(clientField);else clientHome.before(clientField);if(clientField.firstChild?.nodeType===Node.TEXT_NODE)clientField.firstChild.textContent=raw?'Klient sprzedaży surowej':'Klient (opcjonalnie)';}};
 const applyRecipe=button=>{
  const label=button.dataset.recipeLabel||button.querySelector('strong')?.textContent||'';
  recipe.value=button.dataset.recipeId||'';recipe.dataset.selectedLabel=label;recipe.dataset.plant=button.dataset.plant||'';recipeSearch.value=label;recipeSearch.setCustomValidity('');
  recipeEditShortcut.href=`/finishing/recipes/${recipe.value}/edit?return_to_order=1`;recipeEditShortcut.setAttribute('aria-label','Edytuj wybraną recepturę');recipeEditShortcut.title='Edytuj wybraną recepturę';
  recipeSelected.textContent=`Wybrano recepturę: ${label}`;
  selectedRecipeText.textContent=button.dataset.recipeText||'Brak tekstowego opisu receptury.';selectedRecipeDetails.hidden=false;selectedRecipeDetails.open=false;
  for(const [field,key] of [['target_color','color'],['target_stiffening','stiffening'],['target_width_cm','width'],['target_grammage','grammage']]){const input=form.elements[field],value=button.dataset[key];if(input)input.value=value||'';}
  if(form.elements.trade_symbol)form.elements.trade_symbol.value=button.dataset.tradeSymbol||'';
  if(form.elements.trade_color_symbol)form.elements.trade_color_symbol.value=button.dataset.tradeColorSymbol||'';
  if(button.dataset.plant)plant.value=button.dataset.plant;
  closeRecipeResults();
 };
 window.addEventListener('message',event=>{
  const updated=event.data?.type==='finishing-recipe-updated'&&event.data.recipe;
  if(event.origin!==location.origin||!updated)return;
  const option=document.createElement('button');option.dataset.recipeId=String(updated.id);option.dataset.recipeLabel=`${updated.name}${updated.rawSymbol?` · ${updated.rawSymbol}`:''}`;option.dataset.recipeText=updated.recipeText||'';option.dataset.plant=String(updated.plant||'');option.dataset.color=updated.color||'';option.dataset.stiffening=updated.stiffening||'';option.dataset.width=updated.width??'';option.dataset.grammage=updated.grammage??'';option.dataset.tradeSymbol=updated.tradeSymbol||'';option.dataset.tradeColorSymbol=updated.tradeColorSymbol||'';applyRecipe(option);
 });
 const searchRecipes=async()=>{
  const query=recipeSearch.value.trim();recipeController?.abort();recipeController=null;
  if(query.length<1){recipeResults.replaceChildren();recipeSearch.setAttribute('aria-expanded','false');return;}
  recipeController=new AbortController();const params=new URLSearchParams({q:query,plant_id:plant.value||''});
  try{const response=await fetch(`${recipeSearch.dataset.searchUrl}&${params}`,{headers:{'X-Requested-With':'fetch'},signal:recipeController.signal});if(!response.ok)throw new Error();recipeResults.innerHTML=await response.text();activeRecipeIndex=-1;recipeSearch.removeAttribute('aria-activedescendant');recipeSearch.setAttribute('aria-expanded',String(Boolean(recipeResults.querySelector('[data-finishing-recipe-option]'))));}
  catch(error){if(error.name!=='AbortError'){recipeResults.textContent='Nie udało się wyszukać receptur.';recipeSearch.setAttribute('aria-expanded','false');}}
 };
 const loadSource=async()=>{
  sourceController?.abort();sourceController=null;
  const option=source.selectedOptions[0];plant.value=option?.dataset.plant||'';
  if(recipe.value&&recipe.dataset.plant&&recipe.dataset.plant!==plant.value){clearRecipe();recipeSearch.value='';}
  if(!source.value){sourceDetails.innerHTML='<p class="muted finishing-source-placeholder">Po wybraniu specyfikacji zostaną załadowane sztuki z tej wysyłki.</p>';return;}
  sourceDetails.innerHTML='<p class="muted">Ładowanie sztuk ze specyfikacji…</p>';sourceController=new AbortController();
  const params=new URLSearchParams({partial:'source',shipment_article_id:source.value});
  try{const response=await fetch(`${form.dataset.sourceUrl.split('?')[0]}?${params}`,{headers:{'X-Requested-With':'fetch'},signal:sourceController.signal});sourceDetails.innerHTML=await response.text();if(!response.ok)source.value='';}
  catch(error){if(error.name!=='AbortError')sourceDetails.innerHTML='<p class="notice warning">Nie udało się załadować sztuk ze specyfikacji.</p>';}
 };
 recipeSearch.addEventListener('input',()=>{recipeSearch.setCustomValidity('');if(recipe.value&&recipeSearch.value!==recipe.dataset.selectedLabel)clearRecipe();closeRecipeResults();clearTimeout(recipeTimer);recipeTimer=setTimeout(searchRecipes,180);});
 recipeSearch.addEventListener('keydown',event=>{
  const options=recipeOptions();
  if(event.key==='ArrowDown'&&options.length){event.preventDefault();setActiveRecipe(activeRecipeIndex<0?0:activeRecipeIndex+1);}
  else if(event.key==='ArrowUp'&&options.length){event.preventDefault();setActiveRecipe(activeRecipeIndex<0?options.length-1:activeRecipeIndex-1);}
  else if(event.key==='Enter'&&activeRecipeIndex>=0&&options[activeRecipeIndex]){event.preventDefault();applyRecipe(options[activeRecipeIndex]);}
  else if(event.key==='Escape'&&recipeResults.childElementCount){event.preventDefault();closeRecipeResults();}
 });
 recipeResults.addEventListener('click',event=>{const option=event.target.closest('[data-finishing-recipe-option]');if(option)applyRecipe(option);});
 plant.addEventListener('change',()=>{if(recipe.value&&recipe.dataset.plant&&recipe.dataset.plant!==plant.value){clearRecipe();recipeSearch.value='';}clearTimeout(recipeTimer);recipeTimer=setTimeout(searchRecipes,120);});
 source.addEventListener('change',loadSource);orderTypeInputs.forEach(input=>input.addEventListener('change',sync));
 const addCheckRow=(label,value,highlight='')=>{const row=document.createElement('div');row.className=`finishing-production-check-row${highlight?` ${highlight}`:''}`;const title=document.createElement('strong'),text=document.createElement('span');title.textContent=label;text.textContent=value||'—';row.append(title,text);checkContent.appendChild(row);};
 const addCheckIssues=issues=>{const panel=document.createElement('section');panel.className=`finishing-production-check-issues${issues?.length?' has-issues':' is-clear'}`;const title=document.createElement('strong');title.textContent=issues?.length?'Wykryte niezgodności i braki danych':'Nie wykryto niezgodności';panel.appendChild(title);if(issues?.length){const list=document.createElement('ul');issues.forEach(issue=>{const item=document.createElement('li');item.textContent=issue;list.appendChild(item);});panel.appendChild(list);}else{const text=document.createElement('p');text.textContent='Dane z PM, receptury i ostatniej produkcji są zgodne w sprawdzonych punktach.';panel.appendChild(text);}checkContent.appendChild(panel);};
 const showCheck=async()=>{
  checkConfirm.disabled=true;checkContent.replaceChildren();const loading=document.createElement('p');loading.textContent='Sprawdzam dane ostatniej produkcji…';checkContent.appendChild(loading);checkDialog.showModal();
  const params=new URLSearchParams({partial:'last-production',shipment_article_id:source.value,recipe_id:recipe.value||''});
  try{
   const response=await fetch(`${form.dataset.productionCheckUrl.split('?')[0]}?${params}`,{headers:{'X-Requested-With':'fetch'}}),data=await response.json();checkContent.replaceChildren();
   if(!response.ok)throw new Error(data.error||'Nie udało się pobrać informacji o ostatniej produkcji.');
   addCheckIssues(data.issues||[]);
   addCheckRow('Receptura wykańczania',data.recipeName||'Brak nazwy receptury');
   if(!data.found){const note=document.createElement('p');note.className='finishing-production-check-empty';note.textContent='Nie ma zapisanej wcześniejszej produkcji tej receptury. Poniżej sprawdź LOT z wybranego PM.';checkContent.appendChild(note);}
   else{
    const lastOrder=[data.pm,data.finishingOrder?`zlecenie farbiarskie ${data.finishingOrder}`:''].filter(Boolean).join(' · ');
    addCheckRow('Ostatnie zlecenie',lastOrder||'Brak danych');
    addCheckRow('Data',data.date);
    if(data.colorResult==='Kolor różni się od receptury')addCheckRow('Kolor niezgodny',data.color||'NOK','is-warning');
    addCheckRow('Komentarze',data.comments);
    addCheckRow('LOT z poprzedniej produkcji',data.previousLot||'Brak');
   }
   addCheckRow('LOT z wybranego PM',data.currentLot);
   addCheckRow('Porównanie LOT-u',data.lotComparison,data.lotComparison==='Ten sam LOT'?'is-ok':data.lotComparison==='LOT się zmienił'?'is-warning':'');
   const noteLabel=document.createElement('label');noteLabel.className='finishing-production-check-note';noteLabel.textContent='Notatka dla wykańczalni';
   const noteInput=document.createElement('textarea');noteInput.rows=3;noteInput.maxLength=3000;noteInput.placeholder='Wpisz dodatkową informację dla wykańczalni';noteInput.dataset.finishingLastProductionNoteInput='';noteLabel.appendChild(noteInput);checkContent.appendChild(noteLabel);checkConfirm.disabled=false;
  }catch(error){checkContent.replaceChildren();const note=document.createElement('p');note.className='notice warning';note.textContent=error.message;checkContent.appendChild(note);}
 };
 form.addEventListener('submit',event=>{
  const raw=orderTypeInputs.find(input=>input.checked)?.value==='raw_sale';
  if(!raw&&!recipe.value){event.preventDefault();recipeSearch.setCustomValidity('Wybierz recepturę z wyników wyszukiwania.');recipeSearch.reportValidity();return;}
  recipeSearch.setCustomValidity('');
  if(confirmValue?.value==='1')return;
  event.preventDefault();showCheck();
 });
 checkConfirm?.addEventListener('click',()=>{if(checkConfirm.disabled)return;lastProductionNote.value=checkContent.querySelector('[data-finishing-last-production-note-input]')?.value.trim()||'';confirmValue.value='1';form.requestSubmit(submitButton);});
 checkDialog?.querySelectorAll('[data-finishing-production-check-close],[data-finishing-production-check-cancel]').forEach(button=>button.addEventListener('click',()=>checkDialog.close()));
 document.addEventListener('click',event=>{if(!form.contains(event.target))closeRecipeResults();});
 sync();
});
document.querySelectorAll('[data-finishing-manual-recipe-picker]').forEach(picker=>{
 const search=picker.querySelector('[data-finishing-manual-recipe-search]'),recipe=picker.querySelector('[data-finishing-manual-recipe]'),results=picker.querySelector('[data-finishing-manual-recipe-results]'),selected=picker.querySelector('[data-finishing-manual-recipe-selected]');
 if(!search||!recipe||!results)return;
 let timer=null,controller=null,selectedLabel=search.value;
 const close=()=>{results.replaceChildren();search.setAttribute('aria-expanded','false');};
 const lookup=async()=>{
  const query=search.value.trim();controller?.abort();controller=null;
  if(!query){results.replaceChildren();search.setAttribute('aria-expanded','false');return;}
  controller=new AbortController();const params=new URLSearchParams({q:query});
  try{const response=await fetch(`${picker.dataset.searchUrl}&${params}`,{headers:{'X-Requested-With':'fetch'},signal:controller.signal});if(!response.ok)throw new Error();results.innerHTML=await response.text();search.setAttribute('aria-expanded',String(Boolean(results.querySelector('[data-finishing-recipe-option]'))));}
  catch(error){if(error.name!=='AbortError'){results.textContent='Nie udało się wyszukać receptur.';search.setAttribute('aria-expanded','false');}}
 };
 search.addEventListener('input',()=>{if(search.value!==selectedLabel){recipe.value='';selectedLabel='';if(selected){selected.textContent=search.value?'Wybierz recepturę z listy wyników.':'Nie wybrano receptury';selected.className=search.value?'finishing-manual-recipe-selected':'muted';}}close();clearTimeout(timer);timer=setTimeout(lookup,180);});
 search.addEventListener('keydown',event=>{
  const options=[...results.querySelectorAll('[data-finishing-recipe-option]')];
  if(event.key==='ArrowDown'&&options.length){event.preventDefault();options[0].focus();}
  else if(event.key==='Enter'&&results.contains(document.activeElement)){event.preventDefault();document.activeElement.click();}
  else if(event.key==='Escape'&&results.childElementCount){event.preventDefault();close();}
 });
 results.addEventListener('click',event=>{
  const option=event.target.closest('[data-finishing-recipe-option]');if(!option)return;
  const form=picker.closest('form'),label=option.dataset.recipeLabel||option.querySelector('strong')?.textContent||'';
  recipe.value=option.dataset.recipeId||'';selectedLabel=label;search.value=label;
  const values={recipe_name:option.dataset.recipeName||option.querySelector('strong')?.textContent||'',recipe_text:option.dataset.recipeInstruction||'',raw_symbol:option.dataset.rawSymbol||'',trade_symbol:option.dataset.tradeSymbol||'',target_color:option.dataset.color||'',target_stiffening:option.dataset.stiffening||'',target_width_cm:option.dataset.width||'',target_grammage:option.dataset.grammage||'',finishing_plant_id:option.dataset.plant||''};
  for(const [name,value] of Object.entries(values)){const field=form?.elements.namedItem(name);if(field&&'value'in field){field.value=value;field.dispatchEvent(new Event('input',{bubbles:true}));field.dispatchEvent(new Event('change',{bubbles:true}));}}
  const recipeNotes=form?.querySelector('[data-finishing-notes-editor] [data-finishing-notes-value][name="recipe_notes"]');
  if(recipeNotes){let noteText=option.dataset.recipeNotes||'';try{const data=JSON.parse(noteText);if(Array.isArray(data.runs))noteText=data.runs.map(run=>run.text||'').join('');}catch{}const editor=recipeNotes.closest('[data-finishing-notes-editor]')?.querySelector('[data-finishing-notes-content]');if(editor){editor.textContent=noteText;editor.dispatchEvent(new Event('input',{bubbles:true}));}else recipeNotes.value=option.dataset.recipeNotes||'';}
  if(selected){selected.textContent=`Wybrano: ${label} · uzupełniono dane receptury`;selected.className='finishing-manual-recipe-selected';}close();
 });
 document.addEventListener('click',event=>{if(!picker.contains(event.target))close();});
});
document.querySelectorAll('[data-finishing-recipe-copy-button]').forEach(button=>{
 const form=button.form,search=form.querySelector('[data-finishing-recipe-copy-search]'),status=form.querySelector('[data-finishing-recipe-copy-status]');
 let sources=[];try{sources=JSON.parse(form.querySelector('[data-finishing-recipe-copy-data]')?.textContent||'[]');}catch{}
 const selected=()=>sources.find(source=>source.label===search.value);
 const update=()=>{const source=selected();button.disabled=!source;if(source)status.textContent=`Wybrano: ${source.label}`;else if(search.value)status.textContent='Wybierz recepturę z listy podpowiedzi.';else status.textContent=sources.length?'Wybierz recepturę z listy podpowiedzi.':'Brak receptur do skopiowania.';};
 search.addEventListener('input',update);search.addEventListener('change',update);
 button.addEventListener('click',()=>{
  const source=selected();if(!source)return;
  for(const [name,value] of Object.entries(source.values)){
   const checkbox=form.querySelector(`input[type="checkbox"][name="${name}"]`);
   if(checkbox){checkbox.checked=Boolean(value);checkbox.dispatchEvent(new Event('change',{bubbles:true}));continue;}
   const field=form.elements.namedItem(name);if(field&&'value'in field){field.value=value??'';field.dispatchEvent(new Event('input',{bubbles:true}));field.dispatchEvent(new Event('change',{bubbles:true}));}
  }
  status.textContent=`Skopiowano parametry receptury: ${source.label}`;
 });
 update();
});
const recipeReturn=document.querySelector('[data-return-recipe-to-order]');
if(recipeReturn&&window.opener&&!window.opener.closed){
 try{const recipe=JSON.parse(recipeReturn.textContent);window.opener.postMessage({type:'finishing-recipe-updated',recipe},location.origin);window.close();}catch{}
}
document.querySelectorAll('.finishing-recipe-form').forEach(form=>{
 const symbol=form.querySelector('[data-article-symbol]'),composition=form.querySelector('[data-article-composition]');
 const logoFile=form.querySelector('[data-label-client-logo-file]'),logoData=form.querySelector('[data-label-client-logo-data]'),logoPreview=form.querySelector('[data-label-client-logo-preview]'),logoClear=form.querySelector('[data-label-client-logo-clear]'),logoStatus=form.querySelector('[data-label-client-logo-status]'),clientLogoBrand=form.elements.namedItem('label_brand_client_logo');
 const brandChoices=['label_brand_logo','label_brand_text','label_brand_client_logo'].map(name=>form.elements.namedItem(name)).filter(Boolean);
 brandChoices.forEach(choice=>choice.addEventListener('change',()=>{if(choice.checked)brandChoices.forEach(other=>{if(other!==choice)other.checked=false;});}));
 const recipeLabelPreview=form.querySelector('[data-recipe-label-preview]');
 if(recipeLabelPreview){
  recipeLabelPreview.classList.add('label');
  const previewValue=name=>String(form.elements.namedItem(name)?.value||'').trim();
  const updateRecipeLabelPreview=()=>{
   const language=form.querySelector('[data-label-language]:checked')?.value==='en'?'en':'pl',text=previewValue('label_brand_text_value'),logo=logoData?.value||'',brandMode=clientLogoBrand?.checked&&logo?'client-logo':form.elements.namedItem('label_brand_text')?.checked?'text':form.elements.namedItem('label_brand_logo')?.checked?'logo':'none';
   const labels=language==='en'?{symbol:'INDEX',raw:'GREIGE INDEX',color:'COLOR',lot:'BATCH NO.',width:'WIDTH',grammage:'WEIGHT',distance:'DISTANCE',client:'CLIENT',weight:'WEIGHT [kg]',meters:'QUANTITY [m]',kg:'QUANTITY [kg]',extraMeters:'LENGTH [m]'}:{symbol:'SYMBOL',raw:'SYMBOL SUROWY',color:'KOLOR',lot:'NR PARTII',width:'SZEROKOŚĆ',grammage:'GRAMATURA',distance:'DYSTANS',client:'KLIENT',weight:'WAGA [kg]',meters:'ILOŚĆ [mb]',kg:'ILOŚĆ [kg]',extraMeters:'DŁUGOŚĆ [m]'};
   const symbol=previewValue('trade_symbol')||'SZYF',color=previewValue('label_color_text')||previewValue('trade_color_symbol')||'INNE – GRANAT',raw=previewValue('raw_symbol')||'WT 56-21 (5)',width=previewValue('target_width_cm')||'175',grammage=previewValue('target_grammage')||'135',distance=previewValue('label_distance')||'5',extra=previewValue('label_extra_text'),selected=new Set([...form.querySelectorAll('[data-label-field]:checked')].map(input=>input.dataset.labelField));
   const defs=[['symbol',labels.symbol,symbol,''],['raw-symbol',labels.raw,raw,''],['color',labels.color,color,''],['lot',labels.lot,'3/11',''],['width',labels.width,width,' cm'],['grammage',labels.grammage,grammage,' g/m²'],['distance',labels.distance,distance,' mm'],['client',labels.client,'Przykładowy klient',''],['weight',labels.weight,'25,8',' kg'],['extra-text','',extra,'']];
   const fields=defs.filter(([key])=>selected.has(key)).map(([key,label,value,unit])=>({key,label,value,unit,show:key==='extra-text'?Boolean(extra):true}));
   const quantity=form.querySelector('[data-label-quantity-unit]:checked')?.value||'meters',includeMeters=form.querySelector('[data-label-secondary-meters]')?.checked;
   const markup=window.MarandLabelRenderer.render({language,brandMode,brandText:text,clientLogo:logo,fields,quantity:{label:quantity==='weight'?labels.kg:labels.meters,value:quantity==='weight'?'25,8':'89',secondaryLabel:quantity==='weight'?labels.extraMeters:labels.weight,secondaryValue:includeMeters?(quantity==='weight'?'89':'25,8'):''},rootClass:'finishing-label-preview'});
   const template=document.createElement('template');template.innerHTML=markup;const rendered=template.content.firstElementChild;recipeLabelPreview.innerHTML=rendered?.innerHTML||'';
   requestAnimationFrame(()=>window.MarandLabelRenderer.fit(recipeLabelPreview));
  };
  form.addEventListener('input',updateRecipeLabelPreview);form.addEventListener('change',updateRecipeLabelPreview);updateRecipeLabelPreview();
 }
 logoFile?.addEventListener('change',()=>{
  const file=logoFile.files?.[0];if(!file)return;
  if(!['image/jpeg','image/png'].includes(file.type)||file.size>350*1024){logoFile.value='';if(logoStatus)logoStatus.textContent='Wybierz plik JPG lub PNG do 350 KB.';return;}
  const reader=new FileReader();reader.onload=()=>{const data=String(reader.result||'');if(!data.startsWith(`data:${file.type};base64,`)){if(logoStatus)logoStatus.textContent='Nie udało się odczytać logo.';return;}logoData.value=data;if(logoPreview){logoPreview.src=data;logoPreview.hidden=false;}if(logoClear)logoClear.hidden=false;if(clientLogoBrand){clientLogoBrand.disabled=false;clientLogoBrand.checked=true;clientLogoBrand.dispatchEvent(new Event('change',{bubbles:true}));}if(logoStatus)logoStatus.textContent=`Wczytano logo: ${file.name}`;form.dispatchEvent(new Event('input',{bubbles:true}));};reader.onerror=()=>{if(logoStatus)logoStatus.textContent='Nie udało się odczytać logo.';};reader.readAsDataURL(file);
 });
 logoClear?.addEventListener('click',()=>{if(logoData)logoData.value='';if(logoFile)logoFile.value='';if(logoPreview){logoPreview.removeAttribute('src');logoPreview.hidden=true;}logoClear.hidden=true;if(clientLogoBrand){clientLogoBrand.checked=false;clientLogoBrand.disabled=true;}if(logoStatus)logoStatus.textContent='Logo klienta usunięte. Wybierz nowy plik, aby wczytać inne.';form.dispatchEvent(new Event('input',{bubbles:true}));});
 let map={};try{map=JSON.parse(form.querySelector('[data-article-composition-map]')?.textContent||'{}');}catch{}
 if(!symbol||!composition)return;
 let lastAuto=composition.value;
 const fill=()=>{
  const value=map[symbol.value.trim()];
  if(value&&(composition.value.trim()===''||composition.value===lastAuto)){composition.value=value;lastAuto=value;composition.dispatchEvent(new Event('input',{bubbles:true}));}
  else if(!value&&composition.value===lastAuto){composition.value='';lastAuto='';composition.dispatchEvent(new Event('input',{bubbles:true}));}
 };
 symbol.addEventListener('input',fill);symbol.addEventListener('change',fill);fill();
});
document.querySelectorAll('[data-update-refresh]').forEach(marker=>{
 const target=marker.dataset.updateVersion;
 const poll=async()=>{
  try{
   const response=await fetch('/admin/update/status',{cache:'no-store',headers:{'X-Requested-With':'fetch'}});
   if(response.ok){const result=await response.json();if(result.status?.pending!==true||result.version===target){location.reload();return;}}
  }catch{}
  setTimeout(poll,1000);
 };
 setTimeout(poll,1000);
});
document.querySelectorAll('form[data-dirty]').forEach(f=>{f.addEventListener('input',()=>dirty=true);f.addEventListener('submit',()=>{submitting=true;});});
document.querySelectorAll('select[data-auto-submit]').forEach(select=>select.addEventListener('change',()=>select.form?.requestSubmit()));
document.querySelectorAll('.nav-group').forEach(group=>{
 const links=[...group.querySelectorAll('.nav-link')];
 const samePath=link=>location.pathname===link.pathname||link.pathname!=='/'&&location.pathname.startsWith(`${link.pathname}/`);
 const matchesQuery=link=>{const params=new URL(link.href).searchParams;return [...params].every(([k,v])=>new URLSearchParams(location.search).get(k)===v);};
 const active=links.find(link=>samePath(link)&&link.search&&matchesQuery(link))
  ||links.find(link=>samePath(link)&&!link.search)
  ||(!new URLSearchParams(location.search).has('tab')?links.find(link=>samePath(link)&&new URL(link.href).searchParams.get('tab')==='stock'):null);
 if(active){active.classList.add('nav-current');active.setAttribute('aria-current','page');}
 if(active||links.some(samePath))group.open=true;
});
document.querySelectorAll('.shipment-article-actions a').forEach(link=>link.addEventListener('click',event=>event.stopPropagation()));
document.querySelectorAll('[data-range-selection]').forEach(form=>{
 const boxes=[...form.querySelectorAll('[data-range-select]')],hidden=form.querySelector('[data-range-values]'),all=form.querySelector('[data-range-all]'),pickedRows=form.querySelector('[data-range-picked-rows]'),selectedCount=form.querySelector('[data-range-selected-count]');let last=null;
 const save=()=>{
  const selected=boxes.filter(box=>box.checked);
  hidden.value=selected.map(box=>box.value).join(',');
  if(all)all.checked=boxes.length>0&&selected.length===boxes.length;
  if(selectedCount)selectedCount.textContent=String(selected.length);
  if(pickedRows){
   pickedRows.replaceChildren();
   if(!selected.length){const row=document.createElement('tr'),cell=document.createElement('td');cell.colSpan=9;cell.textContent='Zaznacz belki z tabeli po lewej.';row.append(cell);pickedRows.append(row);}
   selected.forEach((box,index)=>{
    const row=document.createElement('tr');
    [String(index+1),box.dataset.baleNumber||'',box.dataset.weight||'',box.dataset.meters||'',box.dataset.errors||'0',box.dataset.stops||'0',box.dataset.lot||'',box.dataset.date||''].forEach((value,column)=>{
     const cell=document.createElement('td');
     if(column===1){const link=document.createElement('a');link.href=box.dataset.detailUrl||'#';link.target='_blank';link.rel='noopener';link.textContent=value;cell.append(link);}
     else cell.textContent=value;
     row.append(cell);
    });
    const removeCell=document.createElement('td'),removeButton=document.createElement('button');removeButton.type='button';removeButton.className='shipment-picked-remove';removeButton.dataset.rangeRemove=box.value;removeButton.textContent='Usuń';removeCell.append(removeButton);row.append(removeCell);
    pickedRows.append(row);
   });
  }
 };
 boxes.forEach(box=>box.addEventListener('click',event=>{if(event.shiftKey&&last){const from=boxes.indexOf(last),to=boxes.indexOf(box),checked=box.checked;for(let i=Math.min(from,to);i<=Math.max(from,to);i++)boxes[i].checked=checked;}last=box;save();}));
 form.querySelectorAll('[data-range-row]').forEach(row=>row.addEventListener('click',event=>{if(event.target.closest('a,button,input,select,textarea,label'))return;const box=row.querySelector('[data-range-select]');if(!box)return;const checked=!box.checked;if(event.shiftKey&&last){const from=boxes.indexOf(last),to=boxes.indexOf(box);for(let i=Math.min(from,to);i<=Math.max(from,to);i++)boxes[i].checked=checked;}else box.checked=checked;last=box;save();}));
 if(all)all.addEventListener('change',()=>{boxes.forEach(box=>box.checked=all.checked);save();});
 form.addEventListener('click',event=>{const remove=event.target.closest('[data-range-remove]');if(!remove)return;const box=boxes.find(item=>item.value===remove.dataset.rangeRemove);if(box){box.checked=false;save();}});
 form.addEventListener('submit',event=>{save();if(!hidden.value&&!form.hasAttribute('data-allow-empty-selection')){event.preventDefault();alert('Zaznacz przynajmniej jedną belkę.');}});
});
document.querySelectorAll('[data-shipment-correction-form]').forEach(form=>{
 const preview=form.querySelector('[data-correction-specification-preview]'),stockPreview=form.querySelector('[data-correction-stock-preview]'),count=form.querySelector('[data-correction-spec-count]');
 const updatePreview=()=>{
  const removed=[...form.querySelectorAll('[data-correction-remove]')].filter(box=>box.checked);
  form.querySelectorAll('[data-correction-current-row]').forEach(row=>{const selected=Boolean(row.querySelector('[data-correction-remove]')?.checked),status=row.querySelector('[data-correction-disposition]');row.classList.toggle('shipment-correction-removed',selected);if(status){status.hidden=!selected;status.disabled=!selected;}});
  form.querySelectorAll('.shipment-correction-preview-added').forEach(row=>row.remove());
  stockPreview?.querySelectorAll('.shipment-correction-stock-return').forEach(row=>row.remove());
  const added=[...form.querySelectorAll('[data-correction-add]:checked')];
  const returning=removed.filter(box=>box.closest('tr')?.querySelector('[data-correction-disposition]')?.value==='returned');
  if(stockPreview){
   if(returning.length)stockPreview.querySelector('[data-correction-stock-empty]')?.remove();
   const firstAvailableRow=stockPreview.querySelector('[data-correction-add]')?.closest('tr')||null;
   returning.forEach(box=>{
    const sourceRow=box.closest('tr'),row=document.createElement('tr');row.className='shipment-correction-stock-return';
    const values=['↩','—',sourceRow?.cells[2]?.textContent?.trim()||'',sourceRow?.cells[3]?.textContent?.trim()||'',sourceRow?.cells[4]?.textContent?.trim()||'',sourceRow?.cells[5]?.textContent?.trim()||'—',box.dataset.productionDate||'—'];
    values.forEach((value,index)=>{const cell=document.createElement('td');cell.textContent=value;if(index===0){cell.title='Potencjalnie wraca do stanu';cell.setAttribute('aria-label','Potencjalnie wraca do stanu');}if(index===6){const note=document.createElement('small');note.className='shipment-correction-return-note';note.textContent='Potencjalnie wraca do stanu';cell.append(note);}row.append(cell);});stockPreview.insertBefore(row,firstAvailableRow);
   });
   if(!stockPreview.querySelector('[data-correction-add]')&&!stockPreview.querySelector('.shipment-correction-stock-return')&&!stockPreview.querySelector('[data-correction-stock-empty]')){const row=document.createElement('tr');row.dataset.correctionStockEmpty='';const cell=document.createElement('td');cell.colSpan=7;cell.textContent='Brak dostępnych belek tego artykułu.';row.append(cell);stockPreview.append(row);}
  }
  if(preview){
   added.forEach((box,index)=>{
    const row=document.createElement('tr');row.className='shipment-correction-preview-added';
    const values=['Dodana',String(Math.max(0,preview.querySelectorAll('[data-correction-current-row]').length-removed.length)+index+1),box.dataset.baleNumber||'',box.dataset.weight||'',box.dataset.meters||'',box.dataset.lot||'—','Wybrana do dodania do specyfikacji wysyłkowej'];
    values.forEach(value=>{const cell=document.createElement('td');cell.textContent=value;row.append(cell);});preview.append(row);
   });
  }
  if(count)count.textContent=String(Math.max(0,(preview?.querySelectorAll('[data-correction-current-row]').length||0)-removed.length+added.length));
 };
 form.addEventListener('change',event=>{if(event.target.matches('[data-correction-remove],[data-correction-add],[data-correction-disposition]'))updatePreview();});
 form.addEventListener('submit',event=>{
  const removed=[...form.querySelectorAll('[data-correction-remove]:checked')].map(box=>({id:box.value,disposition:box.closest('tr')?.querySelector('[data-correction-disposition]')?.value||'returned'}));
  const added=[...form.querySelectorAll('[data-correction-add]:checked')].map(box=>box.value);
  if(!removed.length&&!added.length){event.preventDefault();alert('Zaznacz przynajmniej jedną belkę do usunięcia lub dodania.');return;}
  form.querySelector('[name="removed_items"]').value=JSON.stringify(removed);
  form.querySelector('[data-correction-added-values]').value=added.join(',');
  const popupName=form.target,width=Math.min(1180,Math.max(800,screen.availWidth-80)),height=Math.min(820,Math.max(600,screen.availHeight-80));
  const left=Math.max(0,Math.round((screen.availWidth-width)/2)),top=Math.max(0,Math.round((screen.availHeight-height)/2));
  const popup=window.open('about:blank',popupName,`popup=yes,width=${width},height=${height},left=${left},top=${top},resizable=yes,scrollbars=yes`);
  if(popup)popup.focus();
 });
 updatePreview();
});
const warehouseBulkStatus=document.querySelector('#warehouse-bulk-status');
if(warehouseBulkStatus){const selected=warehouseBulkStatus.querySelector('[data-warehouse-selected]');warehouseBulkStatus.addEventListener('submit',event=>{selected.value=[...document.querySelectorAll('[data-warehouse-check]:checked')].map(box=>box.value).join(',');if(!selected.value){event.preventDefault();alert('Zaznacz przynajmniej jedną belkę.');}});}
document.querySelectorAll('[data-warehouse-live-search]').forEach(form=>{
 const input=form.querySelector('input[name="q"]'),results=form.querySelector('[data-warehouse-search-results]');let timer=null,controller=null,activeIndex=-1;
 const options=()=>[...results.querySelectorAll('[role="option"]')];
 const setActive=index=>{
  const items=options();if(!items.length){activeIndex=-1;input.removeAttribute('aria-activedescendant');input.setAttribute('aria-expanded','false');return;}
  activeIndex=(index+items.length)%items.length;
  items.forEach((item,i)=>{const active=i===activeIndex;item.setAttribute('aria-selected',String(active));item.classList.toggle('selected',active);});
  input.setAttribute('aria-activedescendant',items[activeIndex].id);input.setAttribute('aria-expanded','true');items[activeIndex].scrollIntoView({block:'nearest'});
 };
 const search=async()=>{
  const q=input.value.trim();controller?.abort();controller=null;
  if(!q)activeIndex=-1;
  controller=new AbortController();
  try{
   const response=await fetch(`/warehouse?partial=search&q=${encodeURIComponent(q)}`,{headers:{'X-Requested-With':'fetch'},signal:controller.signal});
   if(!response.ok)throw new Error('Nie udało się wyszukać artykułów.');
   results.innerHTML=await response.text();activeIndex=-1;input.removeAttribute('aria-activedescendant');input.setAttribute('aria-expanded',String(Boolean(options().length)));
  }catch(error){if(error.name!=='AbortError'){results.textContent='Nie udało się wyszukać artykułów.';input.removeAttribute('aria-activedescendant');input.setAttribute('aria-expanded','false');}}
 };
 input.addEventListener('focus',()=>{clearTimeout(timer);search();});
 input.addEventListener('input',()=>{activeIndex=-1;controller?.abort();results.replaceChildren();input.removeAttribute('aria-activedescendant');input.setAttribute('aria-expanded','false');clearTimeout(timer);timer=setTimeout(search,180);});
 input.addEventListener('keydown',event=>{
  const items=options();
  if(event.key==='ArrowDown'&&items.length){event.preventDefault();setActive(activeIndex<0?0:activeIndex+1);}
  else if(event.key==='ArrowUp'&&items.length){event.preventDefault();setActive(activeIndex<0?items.length-1:activeIndex-1);}
  else if(event.key==='Enter'&&activeIndex>=0&&items[activeIndex]){event.preventDefault();items[activeIndex].click();}
  else if(event.key==='Escape'){event.preventDefault();results.replaceChildren();activeIndex=-1;input.removeAttribute('aria-activedescendant');input.setAttribute('aria-expanded','false');}
 });
 form.addEventListener('submit',event=>{event.preventDefault();clearTimeout(timer);search();});
 document.addEventListener('click',event=>{if(!form.contains(event.target)){clearTimeout(timer);controller?.abort();results.replaceChildren();activeIndex=-1;input.removeAttribute('aria-activedescendant');input.setAttribute('aria-expanded','false');}});
});
document.querySelectorAll('[data-shipment-live-search]').forEach(form=>{
 const input=form.querySelector('input[name="q"]'),results=form.querySelector('[data-shipment-search-results]');let timer=null,controller=null,activeIndex=-1;
 const options=()=>[...results.querySelectorAll('[role="option"]')];
 const setActive=index=>{
  const items=options();if(!items.length){activeIndex=-1;input.removeAttribute('aria-activedescendant');input.setAttribute('aria-expanded','false');return;}
  activeIndex=(index+items.length)%items.length;
  items.forEach((item,i)=>{const active=i===activeIndex;item.setAttribute('aria-selected',String(active));item.classList.toggle('selected',active);});
  input.setAttribute('aria-activedescendant',items[activeIndex].id);input.setAttribute('aria-expanded','true');items[activeIndex].scrollIntoView({block:'nearest'});
 };
 const search=async()=>{
  const q=input.value.trim();controller?.abort();controller=null;
  if(!q){results.replaceChildren();activeIndex=-1;input.removeAttribute('aria-activedescendant');input.setAttribute('aria-expanded','false');return;}
  controller=new AbortController();
  try{const spec=form.querySelector('input[name="specification_id"]')?.value||'',article=form.querySelector('input[name="article_id"]')?.value||'',plant=form.querySelector('select[name="plant_id"]')?.value||'',status=form.querySelector('input[name="status"]')?.value||'';const response=await fetch(`${form.action}?partial=search&q=${encodeURIComponent(q)}${spec?`&specification_id=${encodeURIComponent(spec)}`:''}${article?`&article_id=${encodeURIComponent(article)}`:''}${plant&&plant!=='0'?`&plant_id=${encodeURIComponent(plant)}`:''}${status?`&status=${encodeURIComponent(status)}`:''}`,{headers:{'X-Requested-With':'fetch'},signal:controller.signal});if(!response.ok)throw new Error();results.innerHTML=await response.text();activeIndex=-1;input.removeAttribute('aria-activedescendant');input.setAttribute('aria-expanded',String(Boolean(options().length)));}
  catch(error){if(error.name!=='AbortError'){results.textContent='Nie udało się wyszukać artykułów.';input.removeAttribute('aria-activedescendant');input.setAttribute('aria-expanded','false');}}
 };
 input.addEventListener('input',()=>{activeIndex=-1;controller?.abort();results.replaceChildren();input.removeAttribute('aria-activedescendant');input.setAttribute('aria-expanded','false');clearTimeout(timer);timer=setTimeout(search,180);});
 input.addEventListener('keydown',event=>{
  const items=options();
  if(event.key==='ArrowDown'&&items.length){event.preventDefault();setActive(activeIndex<0?0:activeIndex+1);}
  else if(event.key==='ArrowUp'&&items.length){event.preventDefault();setActive(activeIndex<0?items.length-1:activeIndex-1);}
  else if(event.key==='Enter'&&activeIndex>=0&&items[activeIndex]){event.preventDefault();items[activeIndex].click();}
  else if(event.key==='Escape'){event.preventDefault();results.replaceChildren();activeIndex=-1;input.removeAttribute('aria-activedescendant');input.setAttribute('aria-expanded','false');}
 });
 form.querySelector('select[name="plant_id"]')?.addEventListener('change',()=>{activeIndex=-1;clearTimeout(timer);search();});
 form.addEventListener('submit',event=>{event.preventDefault();clearTimeout(timer);search();});
 document.addEventListener('click',event=>{if(!form.contains(event.target)){clearTimeout(timer);controller?.abort();results.replaceChildren();activeIndex=-1;input.removeAttribute('aria-activedescendant');input.setAttribute('aria-expanded','false');}});
});
document.querySelectorAll('[data-finishing-recipe-library]').forEach(library=>{
 const searchInput=document.querySelector('#finishing-recipe-search'),rows=[...library.querySelectorAll('[data-finishing-recipe-row]')],empty=library.querySelector('[data-finishing-recipe-empty]');
 if(!searchInput)return;
 const normalize=value=>String(value||'').toLocaleLowerCase('pl-PL').replace(/ł/g,'l').normalize('NFD').replace(/[\u0300-\u036f]/g,'');
 const filter=()=>{
  const terms=normalize(searchInput.value).trim().split(/\s+/).filter(Boolean);let visible=0;
  for(const row of rows){const haystack=normalize(row.dataset.recipeSearch);const matches=terms.every(term=>haystack.includes(term));row.hidden=!matches;if(matches)visible++;}
  empty.hidden=visible>0;
 };
 searchInput.addEventListener('input',filter);filter();
});
document.querySelectorAll('[data-warehouse-note-form]').forEach(form=>{
 const input=form.querySelector('[data-warehouse-note]'),status=form.querySelector('.warehouse-note-status');let saved=input.value,timer=null,busy=false,pending=false;
 const persist=async()=>{
  clearTimeout(timer);if(busy){pending=true;return;}if(input.value===saved){status.textContent='';return;}
  busy=true;
  do{
   pending=false;const value=input.value;status.textContent='Zapisywanie…';
   try{
    const body=new URLSearchParams(new FormData(form));
    const response=await fetch(form.action,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded;charset=UTF-8','X-Requested-With':'fetch'},body});
    const result=await response.json();if(!response.ok||!result.ok)throw new Error(result.error||'Błąd zapisu.');
    saved=value;if(input.value!==saved)pending=true;else status.textContent='Zapisano';
   }catch{status.textContent='Błąd zapisu';break;}
  }while(pending);
  busy=false;
 };
 input.addEventListener('input',()=>{status.textContent='Niezapisane zmiany';clearTimeout(timer);timer=setTimeout(persist,500);});
 input.addEventListener('change',persist);input.addEventListener('blur',persist);
 form.addEventListener('submit',event=>{event.preventDefault();persist();});
});
const sourceImportUpload=document.querySelector('form[data-source-import-upload]');
if(sourceImportUpload){
 const fileInput=sourceImportUpload.querySelector('[data-source-import-file]'),status=sourceImportUpload.querySelector('[data-source-import-status]'),uploadButton=sourceImportUpload.querySelector('[data-import-upload-button]');
 const preview=document.querySelector('[data-source-import-preview]'),applyForm=document.querySelector('[data-source-import-apply]');
 const list=(selector,values)=>{const target=document.querySelector(selector);if(!target)return;target.replaceChildren();for(const value of values){const item=document.createElement('li');item.textContent=value;target.appendChild(item);}};
 sourceImportUpload.addEventListener('submit',async event=>{
  event.preventDefault();const file=fileInput.files[0];if(!file)return;
  if(file.size>25*1024*1024){status.textContent='Plik przekracza limit 25 MB.';return;}
  uploadButton.disabled=true;status.textContent='Sprawdzanie pliku i porównywanie z bazą…';preview.hidden=true;
  try{
   const response=await fetch('/admin/import/preview',{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':sourceImportUpload.dataset.csrf},body:await file.text()});
   const result=await response.json();if(!response.ok||!result.ok)throw new Error(result.error||'Nie udało się sprawdzić paczki.');
   const report=result.preview,existing=report.existing,incoming=report.incoming,archive=report.will_archive;
   document.querySelector('[data-import-summary]').textContent=report.package_type==='finishing'
    ? `Paczka wykańczania · okresy ${report.periods.join(', ')} · SHA-256 ${report.package_sha256.slice(0,16)}…`
    : report.package_type==='stock'
    ? `Stan magazynowy na ${report.as_of_date} · SHA-256 ${report.package_sha256.slice(0,16)}…`
    : `Plik ${file.name} · ${report.package_sha256.slice(0,16)}…`;
   const archiveSection=document.querySelector('[data-import-archive-section]'),confirmation=document.querySelector('[data-import-confirmation]');
   if(report.package_type==='stock'){
    list('[data-import-existing]',[`Artykuły: ${existing.articles}`,`Sztuki w magazynie: ${existing.production_bales}`,`Zapisane podsumowania stanów: ${existing.stock_snapshots}`,`Wysyłki: ${existing.shipments}`,`Zlecenia wykańczania: ${existing.finishing_orders}`,...(report.will_clear||[]).map(row=>`Do wyczyszczenia · ${row.table}: ${row.count} rekordów`)]);
    list('[data-import-incoming]',[`Artykuły: ${incoming.articles} (${incoming.matched_articles} dopasowane, ${incoming.new_articles} nowe)`,`Sztuki: ${incoming.pieces}`,`Masa z podanych kg: ${incoming.weight_kg.toLocaleString('pl-PL')} kg`,`Metry z podanych wartości: ${incoming.meters.toLocaleString('pl-PL')} m`,`Bez kg: ${incoming.missing_weight} szt. · bez metrów: ${incoming.missing_meters} szt.`,`Błędy: ${incoming.errors} · stopy: ${incoming.stops}`,...(report.excluded||[]).map(row=>`Pominięto ${row.symbol}: ${row.pieces} szt. · ${row.weight_kg.toLocaleString('pl-PL')} kg — ${row.reason}`)]);
    list('[data-import-archive]',[]);list('[data-import-preserved]',[...report.preserved,`Historia podsumowań magazynu zostanie zastąpiona stanem na ${report.as_of_date}.`]);archiveSection.hidden=true;
    document.querySelector('[data-import-ai-notice]').textContent=report.ai_notice;
    const conflictBox=document.querySelector('[data-import-conflict-box]'),conflicts=document.querySelector('[data-import-conflicts]');conflicts.replaceChildren();for(const conflict of report.conflicts){const item=document.createElement('li');item.textContent=[conflict.symbol,conflict.message].filter(Boolean).join(': ');conflicts.appendChild(item);}conflictBox.hidden=report.conflicts.length===0;
    const details=document.querySelector('[data-import-info]');details.replaceChildren();const heading=document.createElement('strong');heading.textContent='Podsumowanie według symbolu';details.appendChild(heading);const table=document.createElement('div');table.className='import-stock-symbols';for(const row of report.by_symbol){const line=document.createElement('div');line.textContent=`${row.symbol}: ${row.pieces} szt. · ${row.kg.toLocaleString('pl-PL')} kg${row.missingKg?` (+ ${row.missingKg} bez kg)`:''} · ${row.meters.toLocaleString('pl-PL')} m${row.missingMeters?` (+ ${row.missingMeters} bez metrów)`:''}`;table.appendChild(line);}details.appendChild(table);
    confirmation.textContent=report.will_clear?.length
     ? 'Potwierdzam wyczyszczenie pokazanych danych magazynu, wysyłek i wykańczania oraz import stanu otwarcia. Program utworzy kopię bazy przed zmianą.'
     : 'Rozumiem, że paczka zostanie dodana jako stan otwarcia magazynu na podaną datę. Przed zapisem program wykona kopię bazy.';
    applyForm.elements.token.value=result.token;applyForm.hidden=report.conflicts.length>0;preview.hidden=false;status.textContent=report.conflicts.length?'Paczka nie może być zaimportowana. Sprawdź konflikty powyżej.':'Podgląd gotowy. Baza pozostaje bez zmian do chwili potwierdzenia.';preview.scrollIntoView({behavior:'smooth',block:'start'});return;
   }
   if(report.package_type==='finishing'){
    list('[data-import-existing]',[`Receptury wykańczania: ${existing.finishing_recipes}`,`Zlecenia wykańczania: ${existing.finishing_orders}`,`Partie: ${existing.finishing_batches}`,`Przyjęcia: ${existing.finishing_receipts}`]);
    list('[data-import-incoming]',[`Receptury: ${incoming.finishing_recipes}`,`Zlecenia wykańczania: ${incoming.finishing_orders}`,`Partie wykańczalnicze: ${incoming.finishing_batches}`,`Przyjęcia: ${incoming.finishing_receipts}`,`Wiersze belek z indywidualnymi metrami i kg: ${incoming.returned_bales}`]);
    list('[data-import-archive]',[]);list('[data-import-preserved]',report.preserved);archiveSection.hidden=true;
    document.querySelector('[data-import-ai-notice]').textContent=report.ai_notice;
    const conflictBox=document.querySelector('[data-import-conflict-box]'),conflicts=document.querySelector('[data-import-conflicts]');conflicts.replaceChildren();for(const conflict of report.conflicts){const item=document.createElement('li');item.textContent=[conflict.symbol,conflict.message].filter(Boolean).join(': ');conflicts.appendChild(item);}conflictBox.hidden=report.conflicts.length===0;
    document.querySelector('[data-import-info]').textContent='Import nie dopisze kosztów ani powiązań zwróconych belek z konkretnymi belkami surowymi. Sumy metrów i kg pozostają sumami; bez danych kg dla każdej belki nie powstaną etykiety z wymyśloną wagą.';
    confirmation.textContent='Rozumiem, że import doda wskazane receptury i historyczne zlecenia wykańczania. Program zrobi kopię bazy przed zapisem.';
    applyForm.elements.token.value=result.token;applyForm.hidden=report.conflicts.length>0;preview.hidden=false;status.textContent=report.conflicts.length?'Paczka nie może być zaimportowana. Sprawdź konflikty powyżej.':'Podgląd gotowy. Baza pozostaje bez zmian do chwili potwierdzenia.';preview.scrollIntoView({behavior:'smooth',block:'start'});return;
   }
   archiveSection.hidden=false;confirmation.textContent='Rozumiem, że niepasujące artykuły, projekty i robocze wpisy bez wydanej karty zostaną przeniesione do archiwum na 30 dni. Zatwierdzone specyfikacje i wydane karty pozostaną bez zmian.';
   list('[data-import-existing]',[
    `Artykuły: ${existing.active_articles}`,
    `Projekty/próby: ${existing.active_projects}`,
    `Użytkownicy: ${existing.users}`,
    `Zatwierdzone specyfikacje: ${existing.approved_records}`,
    `Wydane karty: ${existing.issued_cards}`
   ]);
   list('[data-import-incoming]',[
    `Artykuły: ${incoming.articles}`,
    `Specyfikacje robocze: ${incoming.specifications}`,
    `Projekty/próby: ${incoming.projects}`,
    `Wpisy prób: ${incoming.trial_records}`,
    `Dopasowane artykuły z obecnej kartoteki: ${report.article_matches_to_existing}`,
    `Opisy dopasowanych artykułów zaktualizowane z paczki: ${report.article_descriptions_updated}`,
    'Automatyczna numeracja prób: ' + incoming.projects + ' · przykłady: ' + report.trial_number_examples.map(item=>item.from + ' → ' + item.to).join(', '),
    'Powtórzone oznaczenia źródłowe prób: ' + report.duplicate_source_trial_numbers + ' · każda próba dostanie unikalny numer programu.',
    `Nazwy prób wymagające dopisku: ${report.project_names_that_need_a_unique_import_label}`
   ]);
   list('[data-import-archive]',[
    `Aktywne projekty/próby: ${archive.active_projects}`,
    `Robocze wpisy bez wydanej karty: ${archive.unapproved_records_without_issued_cards}`,
    'Niepasujące artykuły: '+archive.unmatched_articles
   ]);
   list('[data-import-preserved]',report.preserved);
   document.querySelector('[data-import-ai-notice]').textContent=report.ai_notice;
   const conflictBox=document.querySelector('[data-import-conflict-box]'),conflicts=document.querySelector('[data-import-conflicts]');
   conflicts.replaceChildren();for(const conflict of report.conflicts){const item=document.createElement('li');item.textContent=[conflict.symbol,conflict.message].filter(Boolean).join(': ');conflicts.appendChild(item);}
   conflictBox.hidden=report.conflicts.length===0;
   const info=document.querySelector('[data-import-info]');
   info.textContent=`Wczytane specyfikacje pozostaną robocze i nie zastąpią obowiązującej technologii. ${incoming.review_flags} oznaczeń wymaga sprawdzenia ze starym katalogiem.`;
   applyForm.elements.token.value=result.token;applyForm.hidden=report.conflicts.length>0;
   preview.hidden=false;status.textContent=report.conflicts.length?'Wykryto niezgodności. Import jest zablokowany do czasu ich wyjaśnienia.':'Podgląd gotowy. Baza pozostaje bez zmian do chwili potwierdzenia.';
   preview.scrollIntoView({behavior:'smooth',block:'start'});
  }catch(error){status.textContent=error.message;}
  finally{uploadButton.disabled=false;}
 });
 applyForm?.addEventListener('submit',()=>{const button=applyForm.querySelector('button[type="submit"],button:not([type])');if(button){button.disabled=true;button.textContent='Tworzenie kopii i import danych…';}});
}
const finishingCalculationUpload=document.querySelector('form[data-finishing-calculation-upload]');
if(finishingCalculationUpload){
 const fileInput=finishingCalculationUpload.querySelector('[data-finishing-calculation-file]'),status=finishingCalculationUpload.querySelector('[data-finishing-calculation-upload-status]'),button=finishingCalculationUpload.querySelector('[data-finishing-calculation-upload-button]');
 finishingCalculationUpload.addEventListener('submit',async event=>{
  event.preventDefault();const file=fileInput.files?.[0];if(!file)return;
  if(file.size>25*1024*1024){status.textContent='Plik przekracza limit 25 MB.';return;}
  button.disabled=true;status.textContent='Wczytuję ceny i sprawdzam arkusz…';
  try{
   const bytes=new Uint8Array(await file.arrayBuffer());let binary='';for(let offset=0;offset<bytes.length;offset+=32768)binary+=String.fromCharCode(...bytes.subarray(offset,Math.min(offset+32768,bytes.length)));
   const response=await fetch('/finishing/calculations/import',{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':finishingCalculationUpload.dataset.csrf},body:JSON.stringify({name:file.name,calculation_date:finishingCalculationUpload.elements.calculation_date?.value||'',file_base64:btoa(binary)})});
   const result=await response.json();if(!response.ok||!result.ok)throw new Error(result.error||'Nie udało się wczytać kalkulacji.');
   status.textContent=`Wczytano ${result.imported.item_count} symboli z arkusza ${result.imported.sheet}.`;location.reload();
  }catch(error){status.textContent=error.message;}
  finally{button.disabled=false;}
 });
}
const settlementFormFor=element=>element?.closest('[data-finishing-settlement-form]')||document.getElementById(element?.getAttribute?.('form')||'');
document.addEventListener('click',async event=>{
 const button=event.target.closest('[data-toggle-price-average]');if(!button)return;
 button.disabled=true;
 try{
  const row=button.closest('[data-settlement-row]');if(row){queueSettlementAutosave(row,0);await new Promise(resolve=>setTimeout(resolve,0));await (settlementAutosaveQueues.get(row)||Promise.resolve());const autosaveStatus=row.querySelector('[data-finishing-autosave-status]');if(autosaveStatus?.classList.contains('is-error'))throw new Error(autosaveStatus.textContent||'Nie udało się zapisać zmian.');}
  const body=new URLSearchParams({csrf:button.dataset.csrf||'',exclude_from_price_average:button.classList.contains('is-excluded')?'0':'1'});
  const response=await fetch(`/finishing/settlements/${encodeURIComponent(button.dataset.batchId||'')}/toggle-average`,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded;charset=UTF-8','Accept':'application/json'},body});
  const result=await response.json();if(!response.ok||!result.ok)throw new Error(result.error||'Nie udało się zmienić ustawienia średniej.');
  location.reload();
 }catch(error){button.disabled=false;button.title=error.message||'Błąd zapisu';button.setAttribute('aria-label',button.title);}
});
const updateSettlementSelection=form=>{
 if(!form)return;const all=document.querySelector('[data-finishing-settlement-all]'),hiddenIds=form.querySelector('[data-finishing-settlement-ids]'),selection=form.querySelector('[data-finishing-settlement-selection]'),checks=[...document.querySelectorAll('[data-finishing-settlement-select]:not(:disabled)')],selected=checks.filter(input=>input.checked);
 if(hiddenIds)hiddenIds.value=selected.map(input=>input.value).join(',');if(selection)selection.textContent=selected.length?`Wybrano ${selected.length} zleceń barwiarskich.`:'Wybierz zlecenia barwiarskie.';if(all){all.checked=checks.length>0&&selected.length===checks.length;all.indeterminate=selected.length>0&&selected.length<checks.length;}
};
const settlementAutosaveTimers=new WeakMap(),settlementAutosaveQueues=new WeakMap();
const queueSettlementAutosave=(row,delay=450)=>{
 const status=row.querySelector('[data-finishing-autosave-status]'),form=document.getElementById('finishing-settlement-form'),batchId=row.querySelector('[data-finishing-settlement-select]')?.value;
 if(!form||!batchId||!status)return;
 status.hidden=false;status.className='finishing-autosave-status';status.textContent='Zapisywanie…';
 clearTimeout(settlementAutosaveTimers.get(row));
 const timer=setTimeout(()=>{
  const body=new URLSearchParams();body.set('csrf',form.querySelector('input[name="csrf"]')?.value||'');body.set('batch_ids',batchId);body.set('settlement_action','save');
  row.querySelectorAll('input[name]').forEach(input=>body.set(input.name,input.value));
  const prior=settlementAutosaveQueues.get(row)||Promise.resolve();
  const save=prior.catch(()=>{}).then(async()=>{
   const response=await fetch(form.action,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded;charset=UTF-8','Accept':'application/json'},body});
   const result=await response.json();if(!response.ok||!result.ok)throw new Error(result.error||'Nie udało się zapisać zmian.');
   status.className='finishing-autosave-status is-saved';status.textContent='Zapisano';setTimeout(()=>{if(status.textContent==='Zapisano')status.hidden=true;},1400);
  }).catch(error=>{status.className='finishing-autosave-status is-error';status.textContent=error.message||'Błąd zapisu';});
  settlementAutosaveQueues.set(row,save);
 },delay);
 settlementAutosaveTimers.set(row,timer);
};
document.addEventListener('change',event=>{
 if(event.target.matches('[data-finishing-settlement-all]')){const form=settlementFormFor(event.target);document.querySelectorAll('[data-finishing-settlement-select]:not(:disabled)').forEach(input=>input.checked=event.target.checked);updateSettlementSelection(form);}
 else if(event.target.matches('[data-finishing-settlement-select]'))updateSettlementSelection(settlementFormFor(event.target));
 else if(event.target.closest('[data-settlement-row]')&&event.target.matches('input[name^="price_"],input[name^="theoretical_"],input[name^="finishing_"],input[name^="invoice_"],input[name^="pz_"],input[name^="date_"]'))queueSettlementAutosave(event.target.closest('[data-settlement-row]'),0);
});
document.addEventListener('submit',event=>{
 const form=event.target.closest('[data-finishing-settlement-form]');if(!form)return;updateSettlementSelection(form);
 if(!form.querySelector('[data-finishing-settlement-ids]')?.value){event.preventDefault();const selection=form.querySelector('[data-finishing-settlement-selection]');selection?.classList.add('is-error');selection?.focus?.();}
});
const recalculateSettlementRow=row=>{
 const controls={used:row.querySelector('input[name^="used_"]'),price:row.querySelector('input[name^="price_"]'),finishing:row.querySelector('input[name^="finishing_"]')},actual=row.querySelector('[data-live-actual]'),qty=Number(row.dataset.outputQuantity),unit=row.dataset.outputUnit;
 if(!actual)return;
 const format=value=>new Intl.NumberFormat('pl-PL',{minimumFractionDigits:2,maximumFractionDigits:2}).format(value);
 const paintPrice=(cost)=>{
  if(actual.classList.contains('finishing-pms-price')){actual.style.backgroundColor='#e8efff';actual.style.color='#314f90';actual.title='PMS — cena za kg';return;}
  const reference=Number(row.dataset.costReference),label=row.dataset.costReferenceLabel||'ceny odniesienia';
  const average=Number(row.dataset.costAveragePrice),last=Number(row.dataset.costLastPrice),hasAverage=average>0&&Number.isFinite(average),hasLast=last>0&&Number.isFinite(last),diffReference=hasAverage?average:hasLast?last:null,diffLabel=hasAverage?'Śr. 12 m':'Ost. PZ';
  if(reference>0&&Number.isFinite(reference)){
   const difference=(cost-reference)/reference,progress=Math.max(0,Math.min(difference/.1,1)),green=[35,132,71],red=[190,45,43],rgb=green.map((channel,index)=>Math.round(channel+(red[index]-channel)*progress));
   actual.style.backgroundColor=`rgb(${rgb.join(',')})`;
  }else actual.style.backgroundColor='#000';
  const details=[`Ost. PZ: ${hasLast?`${format(last)} zł/${unit}`:'brak danych'}`,`Śr. 12 m: ${hasAverage?`${format(average)} zł/${unit}`:'brak danych'}`];
  if(diffReference!==null){const delta=cost-diffReference,percent=delta/diffReference;details.push(`Bieżąca cena: ${format(cost)} zł/${unit}`,`Różnica do ${diffLabel}: ${delta>0?'+':''}${format(delta)} zł/${unit} (${percent>0?'+':''}${format(percent*100)}%)`);}
  actual.title=details.join('\n');
 };
 const recalculate=()=>{
  const values=Object.fromEntries(Object.entries(controls).map(([key,input])=>[key,input?.value.trim()===''?null:Number(String(input?.value||'').replace(',','.'))]));
  if(!controls.used)values.used=Number(row.dataset.usedWeightKg||0);
  if(!controls.price)values.price=row.dataset.rawPrice?.trim()===''?null:Number(String(row.dataset.rawPrice||'').replace(',','.'));
  if(!(qty>0)||Object.values(values).some(value=>value===null||!Number.isFinite(value))){actual.textContent='—';actual.style.backgroundColor='#000';actual.removeAttribute('title');return;}
  const actualCost=(values.used*(values.price+values.finishing))/qty;
  actual.textContent=`${format(actualCost)} zł/${unit}`;paintPrice(actualCost);
 };
 recalculate();
};
const PRICE_ANALYSIS_MONTHS_KEY='marand.finishing.price-analysis.months.v1';
const refreshPriceAnalysis=dialog=>{
 const field=dialog?.querySelector('[data-price-analysis-months]');if(!field)return;
 const parsed=Number.parseInt(field.value,10),months=Math.max(1,Math.min(120,Number.isFinite(parsed)?parsed:12));field.value=String(months);
 try{localStorage.setItem(PRICE_ANALYSIS_MONTHS_KEY,String(months));}catch{}
 const cutoff=new Date();cutoff.setMonth(cutoff.getMonth()-months);const cutoffTime=cutoff.getTime(),historyRows=[...dialog.querySelectorAll('[data-price-history-row]')],visible=[];
 for(const row of historyRows){const time=Date.parse(`${row.dataset.date}T23:59:59`),show=Number.isFinite(time)&&time>=cutoffTime;row.hidden=!show;if(show)visible.push(row);}
 const allPoints=visible.map(row=>({raw:Number(row.dataset.rawPrice),rawWeight:Number(row.dataset.rawWeight),cost:Number(row.dataset.cost),quantity:Number(row.dataset.quantity)})),points=visible.filter(row=>row.dataset.excluded!=='1').map(row=>({raw:Number(row.dataset.rawPrice),rawWeight:Number(row.dataset.rawWeight),cost:Number(row.dataset.cost),quantity:Number(row.dataset.quantity)}));
 const average=(value,weight)=>{const valid=points.filter(point=>Number.isFinite(point[value])&&Number.isFinite(point[weight])&&point[weight]>0),total=valid.reduce((sum,point)=>sum+point[weight],0);return total?valid.reduce((sum,point)=>sum+point[value]*point[weight],0)/total:null;};
 const median=value=>{const values=allPoints.map(point=>point[value]).filter(Number.isFinite).sort((a,b)=>a-b);if(!values.length)return null;const middle=Math.floor(values.length/2);return values.length%2?values[middle]:(values[middle-1]+values[middle])/2;};
 const format=value=>Number.isFinite(value)?new Intl.NumberFormat('pl-PL',{minimumFractionDigits:2,maximumFractionDigits:2}).format(value):'—';
 const setMetric=(key,value)=>{const metric=dialog.querySelector(`[data-analysis-metric="${key}"] strong`);if(!metric)return;const unit=metric.parentElement.dataset.metricUnit;metric.textContent=value===null?'—':`${format(value)}${unit?` zł/${unit}`:''}`;};
 setMetric('raw-average',average('raw','rawWeight'));setMetric('raw-median',median('raw'));setMetric('cost-average',average('cost','quantity'));setMetric('cost-median',median('cost'));
 const count=dialog.querySelector('[data-analysis-metric="count"] strong');if(count)count.textContent=String(points.length);
 const dateLabel=value=>value?new Intl.DateTimeFormat('pl-PL',{day:'2-digit',month:'2-digit',year:'numeric'}).format(new Date(`${value}T12:00:00`)):'—';
 for(const svg of dialog.querySelectorAll('[data-price-trend-svg]')){
  const circles=[...svg.querySelectorAll('[data-price-trend-point]')],selected=circles.filter(circle=>{const time=Date.parse(`${circle.dataset.date}T23:59:59`);return Number.isFinite(time)&&time>=cutoffTime;});
  const times=selected.map(circle=>Date.parse(`${circle.dataset.date}T12:00:00`)),first=Math.min(...times),last=Math.max(...times),span=last-first,width=Number(svg.dataset.chartWidth),left=Number(svg.dataset.chartLeft),right=Number(svg.dataset.chartRight);
  for(const circle of circles)circle.style.display=selected.includes(circle)?'':'none';
  selected.forEach((circle,index)=>{const time=times[index],x=left+(span?(time-first)/span:selected.length>1?index/(selected.length-1):.5)*(width-left-right);circle.setAttribute('cx',x.toFixed(1));});
  const line=svg.querySelector('[data-price-trend-line]');if(line)line.setAttribute('d',selected.length>1?selected.map((circle,index)=>`${index?'L':'M'}${circle.getAttribute('cx')},${circle.getAttribute('cy')}`).join(' '):'');
  const start=svg.querySelector('[data-price-trend-start]'),end=svg.querySelector('[data-price-trend-end]');if(start)start.textContent=dateLabel(selected[0]?.dataset.date);if(end)end.textContent=dateLabel(selected.at(-1)?.dataset.date);
 }
};
document.querySelectorAll('[data-settlement-row]').forEach(recalculateSettlementRow);
document.addEventListener('input',event=>{const analysis=event.target.closest('[data-price-analysis-months]');if(analysis){refreshPriceAnalysis(analysis.closest('dialog'));return;}const row=event.target.closest('[data-settlement-row]');if(row&&event.target.matches('input[name^="used_"],input[name^="price_"],input[name^="theoretical_"],input[name^="finishing_"]'))recalculateSettlementRow(row);if(row&&event.target.matches('input[name^="price_"],input[name^="theoretical_"],input[name^="finishing_"],input[name^="invoice_"],input[name^="pz_"],input[name^="date_"]'))queueSettlementAutosave(row);});
document.addEventListener('keydown',event=>{if(event.target.matches('input[type="number"]')&&(event.key==='ArrowUp'||event.key==='ArrowDown'))event.preventDefault();});
document.addEventListener('wheel',event=>{if(event.target.matches('input[type="number"]')&&document.activeElement===event.target)event.target.blur();},{passive:true});
document.querySelectorAll('form[data-inherited-values]').forEach(form=>form.querySelectorAll('input:not([type=hidden]),textarea').forEach(control=>{
  if(control.value.trim())control.classList.add('inherited-value');
  control.addEventListener('input',()=>control.classList.remove('inherited-value'));
}));
window.addEventListener('beforeunload',e=>{if(dirty&&!submitting){e.preventDefault();e.returnValue='';}});
document.querySelectorAll('[data-project-article-mode]').forEach(select=>{
  const update=()=>select.form.querySelectorAll('[data-project-article-panel]').forEach(panel=>{
    const active=panel.dataset.projectArticlePanel===select.value;panel.hidden=!active;
    panel.querySelectorAll('input,select').forEach(control=>{control.required=active;});
  });
  select.addEventListener('change',update);update();
});
document.addEventListener('click',event=>{
 const button=event.target.closest('[data-open-dialog]');if(!button)return;
 const dialog=document.getElementById(button.dataset.openDialog);
 if(!dialog)return;
 if(dialog.classList.contains('finishing-receive-dialog')){
  ['position','inset','margin','left','top'].forEach(property=>dialog.style.removeProperty(property));
 }
 if(typeof dialog.showModal==='function')dialog.showModal();else dialog.setAttribute('open','');
 if(dialog.classList.contains('finishing-cost-analysis-dialog')){try{const savedMonths=localStorage.getItem(PRICE_ANALYSIS_MONTHS_KEY);if(savedMonths!==null&&/^\d{1,3}$/.test(savedMonths))dialog.querySelector('[data-price-analysis-months]').value=savedMonths;}catch{}refreshPriceAnalysis(dialog);}
 if(dialog.classList.contains('finishing-receive-dialog'))requestAnimationFrame(()=>{
  const body=dialog.querySelector('.dialog-body');if(body)body.scrollTop=0;
  dialog.querySelector('[data-receipt-entry-input]')?.focus({preventScroll:true});
 });
});
document.querySelectorAll('dialog[data-draggable-dialog]').forEach(dialog=>{
 const handle=dialog.querySelector('[data-dialog-drag-handle]');if(!handle)return;
 let drag=null;
 handle.tabIndex=0;handle.setAttribute('aria-label','Przesuń okno strzałkami lub przeciągnij nagłówek');
 const move=(left,top)=>{
  const width=dialog.offsetWidth;
  const x=Math.max(Math.min(0,100-width),Math.min(Math.max(0,window.innerWidth-100),left));
  const y=Math.max(0,Math.min(Math.max(0,window.innerHeight-48),top));
  dialog.style.position='fixed';dialog.style.inset='auto';dialog.style.margin='0';
  dialog.style.left=x+'px';dialog.style.top=y+'px';
 };
 handle.addEventListener('pointerdown',event=>{
  if(event.button!==0||event.target.closest('button,input,a,label'))return;
  const rect=dialog.getBoundingClientRect();
  move(rect.left,rect.top);
  drag={id:event.pointerId,x:event.clientX,y:event.clientY,left:rect.left,top:rect.top};
  try{handle.setPointerCapture(event.pointerId)}catch{}
 });
 handle.addEventListener('pointermove',event=>{
  if(!drag||drag.id!==event.pointerId)return;
  move(drag.left+event.clientX-drag.x,drag.top+event.clientY-drag.y);
 });
 const stop=()=>{drag=null;};handle.addEventListener('pointerup',stop);handle.addEventListener('pointercancel',stop);handle.addEventListener('lostpointercapture',stop);
 handle.addEventListener('keydown',event=>{
  if(event.target!==handle)return;
  const delta={ArrowLeft:[-20,0],ArrowRight:[20,0],ArrowUp:[0,-20],ArrowDown:[0,20]}[event.key];if(!delta)return;
  event.preventDefault();const rect=dialog.getBoundingClientRect();move(rect.left+delta[0],rect.top+delta[1]);
 });
 dialog.addEventListener('close',()=>{
  drag=null;for(const prop of ['position','inset','margin','left','top'])dialog.style.removeProperty(prop);
 });
});
document.addEventListener('click',event=>{
 const button=event.target.closest('[data-close-dialog]');if(!button)return;
 event.preventDefault();button.closest('dialog')?.close();
});
document.querySelectorAll('[data-open-correction-form]').forEach(button=>button.addEventListener('click',()=>{
 const area=button.closest('.dialog-body'),form=document.getElementById(button.dataset.openCorrectionForm),save=area?.querySelector('[data-receipt-save-button]');
 if(!form)return;form.hidden=false;button.hidden=true;if(save)save.hidden=true;form.querySelector('textarea')?.focus();
}));
document.querySelectorAll('[data-cancel-correction]').forEach(button=>button.addEventListener('click',()=>{
 const form=button.closest('.finishing-correction-form'),area=form?.closest('.dialog-body'),open=area?.querySelector('[data-open-correction-form]'),save=area?.querySelector('[data-receipt-save-button]');
 if(form)form.hidden=true;if(open)open.hidden=false;if(save)save.hidden=false;
}));
document.querySelectorAll('[data-finishing-receive-form]').forEach(form=>{
 const entryInput=form.querySelector('[data-receipt-entry-input]'),entryPrompt=form.querySelector('[data-receipt-entry-prompt]'),entryUnit=form.querySelector('[data-receipt-entry-unit]'),entryCount=form.querySelector('[data-receipt-entry-count]'),entryStatus=form.querySelector('[data-receipt-entry-status]'),completion=form.querySelector('[data-receipt-completion]'),modeInputs=[...form.querySelectorAll('[data-receipt-mode]')],baleList=form.querySelector('[data-receipt-bale-list]'),printLabelsButton=form.querySelector('[data-receipt-print-labels]'),measureMeters=form.querySelector('[data-receipt-measure-meters]'),measureWeight=form.querySelector('[data-receipt-measure-weight]'),metersList=form.querySelector('[data-receipt-meters-list]'),weightsList=form.querySelector('[data-receipt-weights-list]'),rawPieces=form.elements.raw_pieces_received,usedWeightInput=form.elements.used_weight_kg,closeIncompleteInput=form.elements.close_incomplete,incompleteChoice=form.querySelector('[data-receipt-incomplete-choice]'),incompleteMessage=form.querySelector('[data-receipt-incomplete-message]');
 const acceptWholeAdditionalBatch=form.dataset.acceptWholeAdditionalBatch==='1';
 form.querySelectorAll('input[type="number"]').forEach(input=>{
  input.addEventListener('keydown',event=>{if(event.key==='ArrowUp'||event.key==='ArrowDown')event.preventDefault();});
  input.addEventListener('wheel',()=>{if(document.activeElement===input)input.blur();},{passive:true});
 });
 const bales=[];let pendingMeters=null,pendingCount=1;
 const parsePositive=value=>{const normalized=String(value??'').trim().replace(',','.');if(!/^\d+(?:\.\d+)?$/.test(normalized))return null;const parsed=Number(normalized);return Number.isFinite(parsed)&&parsed>0?parsed:null;};
 const parseCount=value=>{const normalized=String(value??'').trim();if(!/^\d{1,3}$/.test(normalized))return null;const parsed=Number(normalized);return Number.isInteger(parsed)&&parsed>0&&parsed<=999?parsed:null;};
 const fmt=value=>new Intl.NumberFormat('pl-PL',{maximumFractionDigits:2}).format(value);
 const mode=()=>form.querySelector('[data-receipt-mode]:checked')?.value||'meters';
 const usesMeters=()=>mode()!=='weight',usesWeight=()=>mode()!=='meters';
 const escapeHtml=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
 const updateEntryPrompt=()=>{const isKg=mode()==='weight'||mode()==='both'&&pendingMeters!==null,unit=isKg?'kg':'metry (mb)';entryPrompt.textContent=`Sztuka ${bales.length+1} — ${unit}`;if(entryUnit)entryUnit.textContent=isKg?'KG':'MB';};
 const updateModeLock=()=>modeInputs.forEach(input=>{input.disabled=bales.length>0||pendingMeters!==null;});
 const rowHtml=(bale,index)=>`<div class="finishing-receive-bale-row" data-receipt-bale-row><span class="finishing-receive-bale-index">${index+1}</span>${usesMeters()?`<label><span>mb</span><input type="text" inputmode="decimal" maxlength="5" autocomplete="off" data-receipt-meter aria-label="Metry sztuki ${index+1}" value="${escapeHtml(bale.meters)}"></label>`:''}${usesWeight()?`<label><span>kg</span><input type="text" inputmode="decimal" maxlength="5" autocomplete="off" data-receipt-weight aria-label="Masa sztuki ${index+1}" value="${escapeHtml(bale.weight)}"></label>`:''}<button type="button" class="finishing-receive-remove" data-receipt-remove aria-label="Usuń sztukę ${index+1}" title="Usuń sztukę">×</button></div>`;
 const renderBales=()=>{baleList.innerHTML=bales.map(rowHtml).join('');baleList.querySelectorAll('[data-receipt-meter],[data-receipt-weight]').forEach(input=>{input.addEventListener('input',()=>{const row=input.closest('[data-receipt-bale-row]'),index=[...baleList.children].indexOf(row),key=input.hasAttribute('data-receipt-meter')?'meters':'weight';bales[index][key]=input.value.slice(0,5);if(input.value.length>5)input.value=input.value.slice(0,5);refresh();});input.addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();entryInput.focus();}});});baleList.querySelectorAll('[data-receipt-remove]').forEach(button=>button.addEventListener('click',()=>{const index=[...baleList.children].indexOf(button.closest('[data-receipt-bale-row]'));bales.splice(index,1);renderBales();refresh();}));updateModeLock();updateEntryPrompt();};
 const paramRows=[...form.querySelectorAll('[data-finishing-param-row]')];
 const refreshParamRows=()=>paramRows.forEach(row=>{
  const input=row.querySelector('input'),status=row.querySelector('[data-param-status]'),actual=Number(String(input.value||'').trim().replace(',','.')),target=Number(row.dataset.paramTarget),minusRaw=row.dataset.paramMinus,plusRaw=row.dataset.paramPlus;
  status.className='finishing-receive-param-status';status.textContent='';
  if(!input.value.trim()||!Number.isFinite(actual)||actual<=0||!Number.isFinite(target)||target<=0)return;
  const minus=minusRaw===''?0:Number(minusRaw),plus=plusRaw===''?0:Number(plusRaw),min=target-minus,max=target+plus;
  if(actual>=min&&actual<=max){status.textContent='W tolerancji';status.classList.add('is-ok');return;}
  const excess=actual<min?min-actual:actual-max,percentage=excess/target*100;
  status.textContent='Poza wymaganą tolerancją · '+fmt(percentage)+'%';
  status.classList.add('is-danger');
 });
 paramRows.forEach(row=>row.querySelector('input')?.addEventListener('input',refreshParamRows));
 const refresh=()=>{
  const useMeters=usesMeters(),useWeight=usesWeight();
  form.dataset.measureMeters=String(useMeters);form.dataset.measureWeight=String(useWeight);
  measureMeters.value=useMeters?'1':'0';measureWeight.value=useWeight?'1':'0';
  const meterValues=bales.map(bale=>parsePositive(bale.meters)),weightValues=bales.map(bale=>parsePositive(bale.weight));
  metersList.value=meterValues.map(value=>value===null?'':String(value)).join('+');
  weightsList.value=weightValues.map(value=>value===null?'':String(value)).join('+');
  const measuredMeterTotal=meterValues.reduce((sum,value)=>sum+(value||0),0),outputWeightTotal=weightValues.reduce((sum,value)=>sum+(value||0),0),actualGrammage=Number(String(form.elements.actual_grammage?.value||'').trim().replace(',','.'))||Number(form.dataset.planGrammage),actualWidth=Number(String(form.elements.actual_width_cm?.value||'').trim().replace(',','.'))||Number(form.dataset.planWidth),estimatedMeterTotal=actualGrammage>0&&actualWidth>0?outputWeightTotal*100000/(actualGrammage*actualWidth):0,hasMeasuredMeters=useMeters&&meterValues.some(value=>value!==null),hasEstimatedMeters=!useMeters&&useWeight&&weightValues.some(value=>value!==null)&&estimatedMeterTotal>0,meterTotal=useMeters?measuredMeterTotal:estimatedMeterTotal;
  form.querySelector('[data-receipt-total-meters]').textContent=hasMeasuredMeters?fmt(meterTotal)+' mb':hasEstimatedMeters?'~'+fmt(meterTotal)+' mb':'—';
  const planGrammage=Number(form.dataset.planGrammage),planWidth=Number(form.dataset.planWidth),rawWeight=Number(form.dataset.rawWeight),sentPieces=Number(form.dataset.sentPieces),returned=Number(rawPieces.value),previousReceivedPieces=Number(form.dataset.previousReceivedPieces)||0,previousReceivedWeight=Number(form.dataset.previousReceivedWeight)||0,pmPreviousPieces=Number(form.dataset.pmPreviousReceivedPieces)||0,pmPreviousWeight=Number(form.dataset.pmPreviousReceivedWeight)||0,pmTotalPieces=Number(form.dataset.pmTotalPieces)||0,pmTotalWeight=Number(form.dataset.pmTotalWeight)||0,otherBatchReceipts=(()=>{try{return JSON.parse(form.dataset.otherBatchReceipts||'[]')}catch{return []}})(),usedKgText=String(usedWeightInput?.value||'').trim().replace(',','.'),usedKg=usedKgText!==''&&Number.isFinite(Number(usedKgText))?Number(usedKgText):null;
  const expected=planGrammage>0&&planWidth>0&&usedKg!==null&&usedKg>0?usedKg*100000/(planGrammage*planWidth):0;
  const theory=form.querySelector('[data-receipt-theoretical]'),loss=form.querySelector('[data-receipt-loss]'),note=form.querySelector('[data-receipt-calculation-note]');
  theory.textContent=expected?new Intl.NumberFormat('pl-PL',{maximumFractionDigits:0}).format(Math.round(expected))+' mb':'—';
  if(!expected){loss.textContent='—';note.textContent='Wpisz rozliczane kg oraz planowaną gramaturę i szerokość, aby wyliczyć teorię.';}
  else if(!hasMeasuredMeters&&!hasEstimatedMeters){loss.textContent='—';note.textContent='Wpisz metry belek albo kg belek, aby porównać wynik z teorią.';}
  else{const percentage=(expected-meterTotal)/expected*100;loss.textContent=percentage>0.005?'Strata '+fmt(percentage)+'%':percentage< -0.005?'Zysk '+fmt(Math.abs(percentage))+'%':'0% · bez straty';note.textContent=hasMeasuredMeters?'Porównanie wpisanych metrów z teorią wyliczoną z kg rozliczanych ze zleconych.':'Szacunkowe metry i strata wyliczone z kg belek oraz gramatury i szerokości.';}
  if(completion){
   completion.className='finishing-receive-completion';
   const returnedCount=Number.isFinite(returned)?Math.max(0,Math.floor(returned)):0,totalReturnedCount=previousReceivedPieces+returnedCount,totalReceivedKg=usedKg===null?null:Math.round((previousReceivedWeight+usedKg)*100)/100,pmReceivedAfter=pmPreviousPieces+returnedCount,pmWeightAfter=usedKg===null?null:Math.round((pmPreviousWeight+usedKg)*100)/100,missingPieces=Math.max(0,Math.floor(sentPieces)-totalReturnedCount),missingWeight=totalReceivedKg===null?null:Math.max(0,Math.round((rawWeight-totalReceivedKg)*100)/100);
   if(!rawPieces.value.trim()){completion.classList.add('is-pending');completion.textContent='Wpisz liczbę sztuk przyjętych z farbiarni.';}
   else if(acceptWholeAdditionalBatch){completion.classList.add('is-complete');completion.textContent='Dodatkowe zlecenie zostanie przyjęte w ilości wpisanej tutaj. Ewentualne różnice rozliczysz na głównym zleceniu PM.';}
   else if(sentPieces>0&&totalReturnedCount<sentPieces){completion.classList.add('is-pending');const otherBatchText=otherBatchReceipts.map(item=>`${item.order_no}: ${Number(item.pieces||0)} szt. · ${fmt(item.kg)} kg`).join('; '),currentPreviously=previousReceivedPieces?`W tej partii wcześniej przyjęto ${previousReceivedPieces} szt. · ${fmt(previousReceivedWeight)} kg. `:'',otherPreviously=otherBatchText?`W innych partiach przyjęto: ${otherBatchText}. `:'',pmSummary=pmTotalPieces>0?` Po tym przyjęciu łącznie dla PM: ${pmReceivedAfter} / ${pmTotalPieces} szt.${pmWeightAfter===null?'':` · ${fmt(pmWeightAfter)} / ${fmt(pmTotalWeight)} kg`}.`:'';completion.textContent=`Przyjęcie będzie częściowe. W partii ${form.dataset.orderNumber||'bieżącej'} wysłano: ${sentPieces} szt. · ${fmt(rawWeight)} kg. ${otherPreviously}${currentPreviously}Teraz przyjmujesz: ${returnedCount} szt. · ${usedKg===null?'—':fmt(usedKg)} kg. Brak w tej partii ${missingPieces} szt.${missingWeight===null?'':` · ${fmt(missingWeight)} kg`}.${pmSummary} Wybierz, czy partia ma pozostać otwarta, czy zamknąć ją z brakami.`;}
   else if(sentPieces>0&&totalReturnedCount>sentPieces){completion.classList.add('is-over');completion.textContent=`Liczba przyjętych sztuk (${totalReturnedCount}) jest większa niż wysłanych (${sentPieces}). Sprawdź ilości przed zamknięciem partii.`;}
  else if(sentPieces>0&&totalReceivedKg!==null&&Math.abs(rawWeight-totalReceivedKg)<=0.01){completion.classList.add('is-complete');completion.textContent=`Rozliczenie ze zleconych się zgadza: ${sentPieces} / ${totalReturnedCount} szt. oraz ${fmt(rawWeight)} / ${fmt(totalReceivedKg)} kg. Waga belek wykończonych jest liczona osobno. Zapis zamknie partię.`;}
  else if(sentPieces>0){const delta=totalReceivedKg===null?null:Math.round((rawWeight-totalReceivedKg)*100)/100;completion.classList.add('is-pending');completion.textContent=`Sztuki rozliczane ze zleconych: ${totalReturnedCount} / ${sentPieces}. Rozliczana masa: ${totalReceivedKg===null?'—':fmt(totalReceivedKg)+' / '+fmt(rawWeight)+' kg'}${delta===null?'':`; różnica ${fmt(Math.abs(delta))} kg`}. Waga fizycznie przyjętych belek jest osobna. Zapis zamknie partię, jeśli zgadza się liczba rozliczanych sztuk.`;}
   else{completion.classList.add('is-pending');completion.textContent=`Wysłanych sztuk nie podano. Łącznie przyjęto ${totalReturnedCount} szt. · ${totalReceivedKg===null?'—':fmt(totalReceivedKg)+' kg'}. Nie można automatycznie wyliczyć zagubionych sztuk.`;}
  }
  const incomplete=bales.some(bale=>(useMeters&&parsePositive(bale.meters)===null)||(useWeight&&parsePositive(bale.weight)===null));
  const missingChecks=[...form.querySelectorAll('.finishing-receive-check')].filter(fieldset=>fieldset.querySelector('input[type="radio"][required]')&&!fieldset.querySelector('input[type="radio"]:checked'));
  const missingMeasurements=[...form.querySelectorAll('[data-recipe-parameter] input[required]')].filter(input=>!input.value.trim());
  const missingParameterLabels=[...missingChecks.map(fieldset=>fieldset.querySelector('legend')?.textContent.trim()),...missingMeasurements.map(input=>input.closest('label')?.firstChild?.textContent.trim())].filter(Boolean);
  const saveButton=document.querySelector(`[form="${form.id}"][data-receipt-save-button]`);
  if(saveButton)saveButton.disabled=false;
  if(missingParameterLabels.length&&completion)completion.textContent=`Przed zapisem uzupełnij ocenę parametrów: ${missingParameterLabels.join(', ')}.`;
  printLabelsButton.disabled=bales.length===0||pendingMeters!==null||incomplete;updateLabelPreview?.();
 };
 entryCount.addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();entryInput.focus();}});
 const rawGrammage=form.elements.actual_grammage,rawWidth=form.elements.actual_width_cm;
 rawGrammage?.addEventListener('input',refresh);
 rawWidth?.addEventListener('input',refresh);
 usedWeightInput?.addEventListener('input',refresh);
 usedWeightInput?.addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();rawPieces.focus();}});
 rawPieces.addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();rawGrammage?.focus();}});
 rawPieces.addEventListener('input',refresh);
 form.querySelectorAll('.finishing-receive-check input').forEach(input=>input.addEventListener('change',refresh));
 rawGrammage?.addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();rawWidth?.focus();}});
 rawWidth?.addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();entryInput.focus();}});
 entryCount.addEventListener('focus',()=>entryCount.select());
 modeInputs.forEach(input=>input.addEventListener('change',()=>{bales.splice(0,bales.length);pendingMeters=null;pendingCount=1;entryInput.value='';entryCount.value='1';entryCount.disabled=false;entryStatus.textContent='';renderBales();refresh();entryInput.focus();}));
 entryInput.addEventListener('input',()=>{entryStatus.textContent='';});
 entryInput.addEventListener('keydown',event=>{
  if(event.key!=='Enter')return;
  event.preventDefault();
  const value=parsePositive(entryInput.value);
  if(value===null){entryStatus.textContent='Wpisz liczbę większą od zera.';entryInput.focus();return;}
  const count=parseCount(entryCount.value);
  if(count===null){entryStatus.textContent='Wpisz liczbę jednakowych sztuk od 1 do 999.';entryCount.focus();return;}
  entryInput.value='';
  if(mode()==='both'&&pendingMeters===null){pendingMeters=value;pendingCount=count;entryCount.disabled=true;entryStatus.textContent=`Metry zapisane. Teraz wpisz kg dla ${count} ${count===1?'sztuki':'sztuk'}.`;updateEntryPrompt();entryInput.focus();return;}
  const repeat=mode()==='both'?pendingCount:count;
  for(let index=0;index<repeat;index++){
   if(mode()==='both')bales.push({meters:pendingMeters,weight:value});
   else if(mode()==='meters')bales.push({meters:value,weight:null});
   else bales.push({meters:null,weight:value});
  }
  pendingMeters=null;pendingCount=1;entryCount.value='1';entryCount.disabled=false;
  entryStatus.textContent=`Dodano ${repeat} ${repeat===1?'sztukę':'sztuk'} o tej samej wartości.`;renderBales();refresh();entryInput.focus();
 });
 const labelConfig=form.closest('.dialog-body')?.querySelector('.finishing-label-config-dialog');
 const labelPreview=labelConfig?.querySelector('[data-label-preview]');
 labelPreview?.classList.add('label');
 const labelWords=language=>language==='en'?{symbol:'INDEX',raw:'GREIGE INDEX',color:'COLOR',lot:'BATCH NO.',width:'WIDTH',grammage:'WEIGHT',distance:'DISTANCE',quantityMeters:'QUANTITY [m]',quantityWeight:'QUANTITY [kg]',client:'CLIENT',weight:'WEIGHT [kg]',extraMeters:'LENGTH [m]'}:{symbol:'SYMBOL',raw:'SYMBOL SUROWY',color:'KOLOR',lot:'NR PARTII',width:'SZEROKOŚĆ',grammage:'GRAMATURA',distance:'DYSTANS',quantityMeters:'ILOŚĆ [mb]',quantityWeight:'ILOŚĆ [kg]',client:'KLIENT',weight:'WAGA [kg]',extraMeters:'METRY [mb]'};
 const labelData=()=>{
  const tradeSymbol=String(form.dataset.tradeSymbol||'').trim()||'—',tradeParts=tradeSymbol.split('/'),colorMatch=tradeParts.length>1?String(tradeParts.slice(1).join('/')).match(/^\s*(\d{2}-\d{2})(.*)$/):null;
  const symbol=colorMatch?`${tradeParts[0].trim()}${colorMatch[2]||''}`.trim():tradeSymbol;
  return {language:labelConfig?.querySelector('[data-label-language]:checked')?.value==='en'?'en':'pl',symbol,color:labelConfig?.querySelector('[data-label-color]')?.value.trim()||form.dataset.tradeColorSymbol||colorMatch?.[1]||'—',rawSymbol:form.dataset.rawSymbol||'—',orderNumber:String(form.dataset.orderNumber||'—').replace(/^(.*\/.*)\/(?:\d{2}|\d{4})$/,'$1'),width:String(form.dataset.planWidth||'—'),grammage:String(form.dataset.planGrammage||'—'),distance:labelConfig?.querySelector('[data-label-distance]')?.value.trim()||'—',client:labelConfig?.querySelector('[data-label-client]')?.value.trim()||'',extraText:labelConfig?.querySelector('[data-label-extra-text]')?.value.trim()||'',brandMode:labelConfig?.querySelector('[data-label-brand-mode]:checked')?.value||'none',brandText:labelConfig?.querySelector('[data-label-brand-text]')?.value.trim()||'',clientLogo:labelConfig?.querySelector('[data-label-client-logo]')?.value||'',quantityUnit:labelConfig?.querySelector('[data-label-quantity-unit]:checked')?.value||'meters',includeMeters:Boolean(labelConfig?.querySelector('[data-label-secondary-meters]')?.checked),fields:new Set([...labelConfig?.querySelectorAll('[data-label-field]:checked')||[]].map(input=>input.dataset.labelField))};
 };
 const renderLabel=(data,bale)=>{
  const words=labelWords(data.language),definitions=[['symbol',words.symbol,data.symbol,''],['raw-symbol',words.raw,data.rawSymbol,''],['color',words.color,data.color,''],['lot',words.lot,data.orderNumber,''],['width',words.width,data.width,' cm'],['grammage',words.grammage,data.grammage,' g/m²'],['distance',words.distance,data.distance,' mm'],['client',words.client,data.client,''],['weight',words.weight,bale?.weight==null?'—':fmt(bale.weight),' kg'],['extra-text','',data.extraText,'']];
  const fields=definitions.filter(([key])=>data.fields.has(key)).map(([key,label,value,unit])=>({key,label,value,unit,show:key==='extra-text'?Boolean(value):true}));
  const isWeight=data.quantityUnit==='weight',main=isWeight?bale?.weight:bale?.meters;
  return window.MarandLabelRenderer.render({language:data.language,brandMode:data.brandMode,brandText:data.brandText,clientLogo:data.clientLogo,fields,quantity:{label:isWeight?words.quantityWeight:words.quantityMeters,value:main==null?'—':fmt(main),meters:bale?.meters==null?'—':fmt(bale.meters),kg:bale?.weight==null?'—':fmt(bale.weight),secondaryLabel:words.extraMeters,secondaryValue:isWeight&&data.includeMeters&&bale?.meters!=null?fmt(bale.meters):''}});
 };
 const fitLabel=label=>window.MarandLabelRenderer.fit(label);
 const updateLabelPreview=()=>{
  if(!labelConfig)return;
  const data=labelData(),textField=labelConfig.querySelector('[data-label-brand-text-field]'),clientField=labelConfig.querySelector('[data-label-client-field]');
  if(textField)textField.style.visibility=data.brandMode==='text'?'visible':'hidden';if(clientField)clientField.style.visibility=data.fields.has('client')?'visible':'hidden';
  if(labelPreview){const template=document.createElement('template');template.innerHTML=renderLabel(data,bales[0]||{meters:null,weight:null});labelPreview.innerHTML=template.content.firstElementChild?.innerHTML||'';requestAnimationFrame(()=>fitLabel(labelPreview));}
 };
 labelConfig?.querySelectorAll('[data-label-brand-mode]').forEach(input=>input.addEventListener('change',()=>{if(input.checked)labelConfig.querySelectorAll('[data-label-brand-mode]').forEach(other=>{if(other!==input)other.checked=false;});updateLabelPreview();}));
 document.addEventListener('click',event=>{const opener=event.target.closest('[data-open-dialog]');if(labelConfig&&opener?.dataset.openDialog===labelConfig.id)requestAnimationFrame(()=>fitLabel(labelPreview));});
 labelConfig?.addEventListener('input',updateLabelPreview);labelConfig?.addEventListener('change',updateLabelPreview);updateLabelPreview();
 labelConfig?.querySelector('[data-label-print]')?.addEventListener('click',()=>{
  if(!bales.length)return;
  const data=labelData(),labels=bales.map(bale=>renderLabel(data,bale)).join(''),printWindow=window.open('','_blank','width=700,height=900');
  if(!printWindow){alert('Przeglądarka zablokowała okno etykiet. Zezwól na wyskakujące okna i spróbuj ponownie.');return;}
  printWindow.onload=()=>{const sharedStyle=printWindow.document.createElement('link');sharedStyle.rel='stylesheet';sharedStyle.href='/static/finishing-labels.css';sharedStyle.onload=()=>{window.MarandLabelRenderer?.fitAll(printWindow.document);printWindow.focus();setTimeout(()=>printWindow.print(),100);};printWindow.document.head.append(sharedStyle);};
  printWindow.document.open();
  printWindow.document.write(`<!doctype html><html lang="${data.language}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Etykiety ${escapeHtml(data.orderNumber)}</title><link rel="icon" type="image/png" href="/static/favicon.png"><style>*{box-sizing:border-box}html,body{margin:0;padding:0}</style></head><body>${labels}</body></html>`);
  printWindow.document.close();labelConfig?.close();
 });
 form.addEventListener('submit',event=>{
  refresh();
  if(pendingMeters!==null){event.preventDefault();entryStatus.textContent='Wpisz kg dla rozpoczętej sztuki.';entryInput.focus();return;}
  const useMeters=usesMeters(),useWeight=usesWeight(),incompleteIndex=bales.findIndex(bale=>(useMeters&&parsePositive(bale.meters)===null)||(useWeight&&parsePositive(bale.weight)===null));
  const receivedRawPieces=Number(rawPieces.value),sentRawPieces=Number(form.dataset.sentPieces),previousRawPieces=Number(form.dataset.previousReceivedPieces)||0;
  if(!rawPieces.value.trim()||!Number.isInteger(receivedRawPieces)||receivedRawPieces<1){event.preventDefault();completion?.classList.add('is-pending');if(completion)completion.textContent='Wpisz co najmniej jedną sztukę rozliczaną ze zleconych.';rawPieces.focus();return;}
  if(sentRawPieces>0&&previousRawPieces+receivedRawPieces>sentRawPieces){event.preventDefault();completion?.classList.add('is-over');if(completion)completion.textContent=`Rozliczenie przekracza ilość wysłaną: ${previousRawPieces+receivedRawPieces} z ${sentRawPieces} szt. Popraw liczbę sztuk.`;rawPieces.focus();return;}
  if(!bales.length||incompleteIndex!==-1){event.preventDefault();entryStatus.textContent=!bales.length?'Dodaj zwróconą sztukę.':'Uzupełnij brakującą wartość sztuki '+(incompleteIndex+1)+'.';entryInput.focus();return;}
  const missingChecks=[...form.querySelectorAll('.finishing-receive-check')].filter(fieldset=>fieldset.querySelector('input[type="radio"][required]')&&!fieldset.querySelector('input[type="radio"]:checked'));
  const missingMeasurements=[...form.querySelectorAll('[data-recipe-parameter] input[required]')].filter(input=>!input.value.trim());
  if(missingChecks.length||missingMeasurements.length){
   event.preventDefault();
   const missingLabels=[...missingChecks.map(fieldset=>fieldset.querySelector('legend')?.textContent.trim()),...missingMeasurements.map(input=>input.closest('label')?.firstChild?.textContent.trim())].filter(Boolean);
   const firstMissing=missingChecks[0]||missingMeasurements[0];
   const validationDialog=document.createElement('dialog');
   validationDialog.className='form-dialog finishing-receive-validation-dialog';
   validationDialog.setAttribute('aria-labelledby',`${form.id}-validation-title`);
   validationDialog.innerHTML=`<div class="dialog-head"><strong id="${form.id}-validation-title">Uzupełnij parametry przed zapisem</strong><button type="button" class="dialog-close" data-validation-close aria-label="Zamknij">×</button></div><div class="dialog-body"><p>Przed przyjęciem oceń wymagane parametry:</p><ul data-validation-list></ul><div class="actions"><button type="button" class="primary" data-validation-close>Wróć do przyjęcia</button></div></div>`;
   const list=validationDialog.querySelector('[data-validation-list]');
   missingLabels.forEach(label=>{const item=document.createElement('li');item.textContent=label;list.append(item);});
   validationDialog.querySelectorAll('[data-validation-close]').forEach(button=>button.addEventListener('click',()=>validationDialog.close()));
   validationDialog.addEventListener('close',()=>{const firstInput=firstMissing?.matches('input')?firstMissing:firstMissing?.querySelector('input');validationDialog.remove();firstMissing?.scrollIntoView({behavior:'smooth',block:'center'});firstInput?.focus();});
   document.body.append(validationDialog);
   validationDialog.showModal();
   return;
  }
  const projectedReceived=previousRawPieces+receivedRawPieces,leavesUnaccounted=sentRawPieces>0&&projectedReceived<sentRawPieces;
  if(leavesUnaccounted&&form.dataset.allowIncompleteChoice==='1'&&closeIncompleteInput?.value===''){event.preventDefault();const missingCount=Math.max(0,sentRawPieces-projectedReceived);if(incompleteMessage)incompleteMessage.textContent=`Po tym przyjęciu pozostanie ${missingCount} szt. nieprzyjętych. Jeśli reszta nadal jest w wykańczalni, zostaw partię otwartą. Jeśli już nie wróci, zamknij ją z brakami.`;if(incompleteChoice){incompleteChoice.hidden=false;incompleteChoice.scrollIntoView({behavior:'smooth',block:'center'});}return;}
  if(!leavesUnaccounted&&closeIncompleteInput)closeIncompleteInput.value='';
 });
 incompleteChoice?.querySelectorAll('[data-receipt-incomplete-option]').forEach(button=>button.addEventListener('click',()=>{closeIncompleteInput.value=button.dataset.receiptIncompleteOption;form.requestSubmit();}));
 form.closest('dialog')?.addEventListener('close',()=>{
  form.reset();bales.splice(0,bales.length);pendingMeters=null;pendingCount=1;entryCount.disabled=false;entryStatus.textContent='';
  renderBales();refreshParamRows();refresh();
 });
 renderBales();refresh();refreshParamRows();
});document.querySelectorAll('[data-show-modal]').forEach(dialog=>{
 dialog.addEventListener('cancel',event=>{
  const cancelUrl=dialog.dataset.cancelUrl;
  if(cancelUrl){event.preventDefault();location.assign(cancelUrl);}
 });
 if(typeof dialog.showModal==='function')dialog.showModal();else dialog.setAttribute('open','');
});
document.querySelectorAll('[data-stage-select]').forEach(button=>button.addEventListener('click',()=>{
 const selected=document.getElementById(button.getAttribute('aria-controls'));
 if(!selected)return;
 document.querySelectorAll('details.stage-card').forEach(stage=>{stage.open=stage===selected;});
 document.querySelectorAll('[data-stage-select]').forEach(item=>{
  const active=item===button;item.classList.toggle('selected',active);item.setAttribute('aria-pressed',String(active));
 });
 selected.scrollIntoView({behavior:'smooth',block:'start'});
}));
document.querySelectorAll('[data-stage-description-input]').forEach(input=>input.addEventListener('input',()=>{
 const heading=document.querySelector(`[data-stage-description-label="${input.dataset.stageDescriptionInput}"]`);
 if(heading)heading.textContent=input.value.trim()||'Etap bez opisu';
}));
document.querySelectorAll('[data-print]').forEach(b=>b.addEventListener('click',()=>{
  const alert=document.querySelector('[data-update-alert]');
  if(alert && !window.confirm(alert.innerText+'\n\nCzy zapoznano się ze zmianami i kontynuować drukowanie?'))return;
  window.print();
}));
document.querySelectorAll('[data-instruction-editor]').forEach(editor=>{
 const content=editor.querySelector('[data-instruction-content]'),value=editor.querySelector('[data-instruction-value]'),form=editor.closest('form'),bold=editor.querySelector('[data-instruction-bold]'),size=editor.querySelector('[data-instruction-size]');
 if(!content||!value)return;
 let savedRange=null;
 const captureSelection=()=>{const selection=window.getSelection();if(selection?.rangeCount&&content.contains(selection.anchorNode))savedRange=selection.getRangeAt(0).cloneRange();};
 const restoreSelection=()=>{content.focus();if(savedRange){const selection=window.getSelection();selection.removeAllRanges();selection.addRange(savedRange);}};
 const runs=[];
 const append=(text,state)=>{if(!text)return;const last=runs[runs.length-1];if(last&&last.bold===state.bold&&last.size===state.size)last.text+=text;else runs.push({text,bold:state.bold,size:state.size});};
 const walk=(node,state)=>{
  if(node.nodeType===Node.TEXT_NODE){append(node.nodeValue,{...state});return;}
  if(node.nodeType!==Node.ELEMENT_NODE)return;
  const tag=node.tagName.toLowerCase(),block=/^(div|p|li)$/.test(tag);
  if(block&&runs.length&& !runs[runs.length-1].text.endsWith('\n'))append('\n',{...state});
  const styleSize=parseInt(node.dataset.instructionSize||node.style.fontSize,10);
  const next={bold:state.bold||tag==='b'||tag==='strong'||node.style.fontWeight==='bold'||Number(node.style.fontWeight)>=600,size:[12,14,16,18,20,24,28,32].includes(styleSize)?styleSize:state.size};
  if(tag==='br')append('\n',next);else [...node.childNodes].forEach(child=>walk(child,next));
  if(block&&!runs[runs.length-1]?.text.endsWith('\n'))append('\n',{...state});
 };
 const sync=()=>{runs.length=0;[...content.childNodes].forEach(node=>walk(node,{bold:false,size:16}));while(runs.length&&runs[runs.length-1].text==='\n')runs.pop();value.value=JSON.stringify({format:'marand-instructions-v1',runs});};
 const updateBoldState=()=>{const selection=window.getSelection();if(selection?.rangeCount&&content.contains(selection.anchorNode))bold?.setAttribute('aria-pressed',String(document.queryCommandState('bold')));};
 content.addEventListener('keyup',()=>{captureSelection();updateBoldState();});content.addEventListener('mouseup',()=>{captureSelection();updateBoldState();});content.addEventListener('input',()=>{sync();updateBoldState();});
 document.addEventListener('selectionchange',()=>{captureSelection();updateBoldState();});
 form?.addEventListener('submit',sync);
 bold?.addEventListener('mousedown',event=>event.preventDefault());
 bold?.addEventListener('click',()=>{restoreSelection();const selection=window.getSelection();if(selection?.rangeCount){document.execCommand('bold');sync();captureSelection();updateBoldState();}});
 size?.addEventListener('change',()=>{const fontSize=Number(size.value);restoreSelection();const selection=window.getSelection();if(!selection?.rangeCount||selection.getRangeAt(0).collapsed)return;const range=selection.getRangeAt(0);const span=document.createElement('span');span.dataset.instructionSize=String(fontSize);span.style.fontSize=`${fontSize}px`;span.appendChild(range.extractContents());range.insertNode(span);selection.removeAllRanges();const cursor=document.createRange();cursor.setStartAfter(span);cursor.collapse(true);selection.addRange(cursor);savedRange=cursor.cloneRange();sync();});
});
document.querySelectorAll('[data-finishing-notes-editor]').forEach(editor=>{
 const content=editor.querySelector('[data-finishing-notes-content]'),value=editor.querySelector('[data-finishing-notes-value]'),form=editor.closest('form');
 const bold=editor.querySelector('[data-finishing-notes-bold]'),underline=editor.querySelector('[data-finishing-notes-underline]'),italic=editor.querySelector('[data-finishing-notes-italic]'),size=editor.querySelector('[data-finishing-notes-size]');
 if(!content||!value)return;
 const allowedSizes=[14,16,18,20,24,28];let savedRange=null;
 const noteText=value=>{
  if(typeof value==='string'||typeof value==='number')return String(value).replace(/\[object Object\]/g,'');
  if(Array.isArray(value))return value.map(noteText).join('');
  if(value&&typeof value==='object'){
   if(typeof value.text==='string')return noteText(value.text);
   if(typeof value.value==='string')return noteText(value.value);
   if(Array.isArray(value.runs))return value.runs.map(run=>noteText(run?.text??run)).join('');
  }
  return '';
 };
 const captureSelection=()=>{const selection=window.getSelection();if(selection?.rangeCount&&content.contains(selection.anchorNode))savedRange=selection.getRangeAt(0).cloneRange();};
 const restoreSelection=()=>{content.focus();if(savedRange){const selection=window.getSelection();selection.removeAllRanges();selection.addRange(savedRange);}};
 const runs=[];
 const append=(text,state)=>{if(!text)return;const last=runs[runs.length-1];if(last&&last.bold===state.bold&&last.underline===state.underline&&last.italic===state.italic&&last.size===state.size)last.text+=text;else runs.push({text,bold:state.bold,underline:state.underline,italic:state.italic,size:state.size});};
 const walk=(node,state)=>{
  if(node.nodeType===Node.TEXT_NODE){append(node.nodeValue,{...state});return;}
  if(node.nodeType!==Node.ELEMENT_NODE)return;
  const tag=node.tagName.toLowerCase(),block=/^(div|p|li)$/.test(tag);
  if(block&&runs.length&&!runs[runs.length-1].text.endsWith('\n'))append('\n',{...state});
  const rawSize=parseInt(node.dataset.finishingNotesSize||node.style.fontSize,10);
  const decoration=node.style.textDecoration||'';
  const next={bold:state.bold||tag==='b'||tag==='strong'||node.style.fontWeight==='bold'||Number(node.style.fontWeight)>=600,underline:state.underline||tag==='u'||decoration.includes('underline'),italic:state.italic||tag==='i'||tag==='em'||node.style.fontStyle==='italic',size:allowedSizes.includes(rawSize)?rawSize:state.size};
  if(tag==='br')append('\n',next);else [...node.childNodes].forEach(child=>walk(child,next));
  if(block&&!runs[runs.length-1]?.text.endsWith('\n'))append('\n',{...state});
 };
 const sync=()=>{runs.length=0;[...content.childNodes].forEach(node=>walk(node,{bold:false,underline:false,italic:false,size:16}));while(runs.length&&runs[runs.length-1].text==='\n')runs.pop();value.value=JSON.stringify({format:'marand-finishing-notes-v1',runs});};
 const render=()=>{
  let data;try{data=JSON.parse(value.value);}catch{}
  const source=data?.format==='marand-finishing-notes-v1'&&Array.isArray(data.runs)?data.runs:[{text:value.value,bold:false,underline:false,italic:false,size:16}];
  content.replaceChildren();
  for(const run of source){const span=document.createElement('span'),fontSize=Number(run.size);if(allowedSizes.includes(fontSize)&&fontSize!==16)span.style.fontSize=`${fontSize}px`;let node=span;
   if(run.bold){const strong=document.createElement('strong');node.appendChild(strong);node=strong;}
   if(run.underline){const u=document.createElement('u');node.appendChild(u);node=u;}
   if(run.italic){const em=document.createElement('em');node.appendChild(em);node=em;}
   noteText(run.text).split('\n').forEach((line,index)=>{if(index)node.appendChild(document.createElement('br'));if(line)node.appendChild(document.createTextNode(line));});content.appendChild(span);
  }
 };
 const commands=[[bold,'bold'],[underline,'underline'],[italic,'italic']];
 const updateCommandStates=()=>{const selection=window.getSelection();if(!selection?.rangeCount||!content.contains(selection.anchorNode))return;for(const [button,command] of commands)button?.setAttribute('aria-pressed',String(document.queryCommandState(command)));};
 content.addEventListener('keyup',()=>{captureSelection();updateCommandStates();});content.addEventListener('mouseup',()=>{captureSelection();updateCommandStates();});content.addEventListener('input',()=>{sync();updateCommandStates();});document.addEventListener('selectionchange',()=>{captureSelection();updateCommandStates();});form?.addEventListener('submit',sync);
 value.addEventListener('input',render);
 const applyCommand=(button,command)=>{button?.addEventListener('mousedown',event=>event.preventDefault());button?.addEventListener('click',()=>{restoreSelection();const selection=window.getSelection();if(selection?.rangeCount){document.execCommand(command);sync();captureSelection();updateCommandStates();}});};
 applyCommand(bold,'bold');applyCommand(underline,'underline');applyCommand(italic,'italic');
 size?.addEventListener('mousedown',captureSelection);
 size?.addEventListener('change',()=>{const fontSize=Number(size.value);restoreSelection();const selection=window.getSelection();if(!allowedSizes.includes(fontSize)||!selection?.rangeCount||selection.getRangeAt(0).collapsed)return;const range=selection.getRangeAt(0),span=document.createElement('span');span.dataset.finishingNotesSize=String(fontSize);span.style.fontSize=`${fontSize}px`;span.appendChild(range.extractContents());range.insertNode(span);selection.removeAllRanges();const cursor=document.createRange();cursor.setStartAfter(span);cursor.collapse(true);selection.addRange(cursor);savedRange=cursor.cloneRange();sync();});
});
const gbList=document.querySelector('[data-gb-list]');
const gbRows=()=>gbList?[...gbList.querySelectorAll('[data-gb-index]')]:[];
const updateGbRows=()=>{
  const rows=gbRows();
  const selectedNumbers=rows.map(row=>row.querySelector('[data-gb-number-select]')?.value||'');
  rows.forEach((row,index)=>{
    row.dataset.gbIndex=String(index);
    row.querySelectorAll('[name^="gb_"]').forEach(control=>{control.name=control.name.replace(/^gb_\d+_/,`gb_${index}_`);});
    const select=row.querySelector('[data-gb-number-select]');
    const number=select?.value||'';
    if(select)[...select.options].forEach(option=>{option.disabled=Boolean(option.value&&selectedNumbers.includes(option.value)&&option.value!==number);});
    row.dataset.gbNumber=number;
    const heading=row.querySelector('h3');if(heading)heading.textContent=`GB${number||'—'}`;
    const remove=row.querySelector('[data-remove-gb]');
    if(remove){remove.setAttribute('aria-label',`Usuń GB ${number||index+1}`);remove.title=`Usuń GB ${number||index+1}`;remove.hidden=rows.length<=1;}
  });
};
if(gbList)gbList.addEventListener('click',event=>{
  const yarnCode=event.target.closest('[data-yarn-code]');
  if(yarnCode){
    const picker=yarnCode.closest('[data-yarn-process-picker]');
    const input=picker?.querySelector('input[type="hidden"]');
    if(!input)return;
    const codes=[...picker.querySelectorAll('[data-yarn-code]')].map(button=>button.dataset.yarnCode);
    const tokens=input.value.toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean);
    const selected=new Set(tokens.filter(code=>codes.includes(code)));
    const extras=tokens.filter(code=>!codes.includes(code));
    const code=yarnCode.dataset.yarnCode;
    const group=code==='FDY'||code==='DTY'?['FDY','DTY']:['FD','SD','BR'];
    if(!selected.has(code)){group.forEach(item=>selected.delete(item));selected.add(code);}
    input.value=[...codes.filter(item=>selected.has(item)),...extras].join(' ');
    picker.querySelectorAll('[data-yarn-code]').forEach(button=>{
      const active=selected.has(button.dataset.yarnCode);
      button.setAttribute('aria-pressed',String(active));
      button.classList.toggle('selected',active);
    });
    dirty=true;
    return;
  }
  const remove=event.target.closest('[data-remove-gb]');
  if(!remove)return;
  const row=remove.closest('[data-gb-index]');
  if(!row||gbRows().length<=1)return;
  row.remove();updateGbRows();dirty=true;
});
if(gbList)gbList.addEventListener('change',event=>{
  if(!event.target.matches('[data-gb-number-select]'))return;
  updateGbRows();dirty=true;
});
const addGB=document.querySelector('[data-add-gb]');
if(addGB)addGB.addEventListener('click',()=>{
  const list=gbList;const rows=gbRows();
  if(rows.length>=12){alert('Maksymalnie 12 GB w jednym wpisie.');return;}
  const next=rows[0].cloneNode(true);next.dataset.gbIndex=rows.length;next.dataset.gbNumber='';next.querySelector('h3').textContent='GB—';
  next.querySelectorAll('input,textarea,select').forEach(c=>{c.name=c.name.replace(/^gb_\d+_/,`gb_${rows.length}_`);c.value='';c.classList.remove('inherited-value');});
  next.querySelectorAll('[data-yarn-code]').forEach(button=>{const active=button.dataset.yarnCode==='FDY'||button.dataset.yarnCode==='SD';button.setAttribute('aria-pressed',String(active));button.classList.toggle('selected',active);});
  const processInput=next.querySelector('input[name$="_yarn_process"]');if(processInput)processInput.value='FDY SD';
  list.appendChild(next);updateGbRows();dirty=true;next.querySelector('[data-gb-number-select]').focus();
});
document.querySelectorAll('[data-photo]').forEach(form=>form.addEventListener('submit',async event=>{
 event.preventDefault();const status=form.querySelector('[data-photo-status]'),button=form.querySelector('button');button.disabled=true;
 try{
  const file=form.querySelector('[data-photo-file]').files[0];
  if(!file||!['image/jpeg','image/png','image/webp'].includes(file.type))throw new Error('Wybierz zdjęcie JPEG, PNG lub WebP.');
  if(file.size>25*1024*1024)throw new Error('Zdjęcie źródłowe przekracza 25 MB.');
  status.textContent='Zmniejszanie zdjęcia…';
  const bitmap=await createImageBitmap(file);const scale=Math.min(1,1600/Math.max(bitmap.width,bitmap.height));
  const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
  const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close();
  const data=canvas.toDataURL('image/jpeg',0.82);if(data.length>2800000)throw new Error('Zdjęcie nadal jest za duże. Wybierz mniejsze.');
  form.elements.image.value=data;status.textContent='Wysyłanie…';submitting=true;HTMLFormElement.prototype.submit.call(form);
 }catch(err){status.textContent=err.message;button.disabled=false;}
}));

// Search and sort controls update the current result page as soon as a value changes.
document.querySelectorAll('form[data-live-search]').forEach(liveSearch=>{
 const recentSuggestions=document.querySelector('[data-article-recent]');
 const recentInput=liveSearch.querySelector('input[name="q"]');
 if(recentSuggestions&&recentInput){
  const updateRecent=()=>{recentSuggestions.hidden=Boolean(recentInput.value.trim());};
  recentInput.addEventListener('focus',updateRecent);
  recentInput.addEventListener('input',updateRecent);
  recentInput.addEventListener('keydown',event=>{if(event.key==='Escape')recentSuggestions.hidden=true;});
  recentSuggestions.addEventListener('focusout',()=>setTimeout(()=>{if(!recentSuggestions.contains(document.activeElement)&&document.activeElement!==recentInput)recentSuggestions.hidden=true;},0));
  liveSearch.addEventListener('focusout',()=>setTimeout(()=>{if(!recentSuggestions.contains(document.activeElement)&&document.activeElement!==recentInput)recentSuggestions.hidden=true;},0));
 }
 let searchTimer=null,searchSequence=0;
 const results=liveSearch.parentElement.querySelector('[data-live-results]')||document.querySelector('[data-live-results]'),count=liveSearch.querySelector('[data-live-count]')||document.querySelector('[data-live-count]'),searchInput=liveSearch.querySelector('input[name="q"]');let activeRow=-1;
 const resultRows=()=>results?[...results.querySelectorAll('tbody tr')].filter(row=>row.querySelector('a[href]')):[];
 const clearActiveRow=()=>{resultRows().forEach(row=>row.classList.remove('keyboard-active'));activeRow=-1;};
 const currentSearchUrl=()=>{
  const params=new URLSearchParams();
  const minimum=Number(liveSearch.dataset.liveSearchMin||0);
  for(const [key,value] of new FormData(liveSearch)){const text=String(value).trim();if(!text||key==='q'&&minimum>0&&text.length<minimum)continue;params.set(key,text);}
  const query=params.toString();return `${location.pathname}${query?`?${query}`:''}`;
 };
 const syncControls=url=>{
  const params=new URL(url,location.href).searchParams;
  const minimum=Number(liveSearch.dataset.liveSearchMin||0);
  for(const control of liveSearch.elements){if(!control.name)continue;if(params.has(control.name))control.value=params.get(control.name);else if(control.name==='q'&&minimum>0&&control.value.trim().length<minimum)continue;else if(control.type==='text'||control.type==='search'||control.type==='date')control.value='';}
 };
 const loadResults=async(url,sequence=++searchSequence)=>{
  if(!results)return;
  results.setAttribute('aria-busy','true');
  try{
   const response=await fetch(url,{headers:{'X-Requested-With':'fetch'}});
   if(!response.ok)throw new Error('Nie udało się pobrać wyników.');
   const html=await response.text(),doc=new DOMParser().parseFromString(html,'text/html'),next=doc.querySelector('[data-live-results]'),nextCount=doc.querySelector('[data-live-count]');
   if(!next)throw new Error('Brak wyników w odpowiedzi.');
   if(sequence!==searchSequence)return;
   results.innerHTML=next.innerHTML;
   if(count&&nextCount)count.textContent=nextCount.textContent;
   syncControls(url);history.replaceState({},'',url);activeRow=-1;
  }catch(error){if(sequence===searchSequence)location.assign(url);}
  finally{if(sequence===searchSequence)results.removeAttribute('aria-busy');}
 };
 const scheduleSearch=delay=>{clearTimeout(searchTimer);const sequence=++searchSequence;searchTimer=setTimeout(()=>loadResults(currentSearchUrl(),sequence),delay);};
 liveSearch.addEventListener('input',event=>{if(event.target.matches('input[name="q"]')){clearActiveRow();scheduleSearch(220);}});
 liveSearch.addEventListener('change',event=>{if(!event.target.matches('input[name="q"]'))scheduleSearch(0);});
 liveSearch.addEventListener('submit',event=>{event.preventDefault();scheduleSearch(0);});
 searchInput?.addEventListener('keydown',event=>{
  const rows=resultRows();if(!rows.length)return;
  if(event.key==='ArrowDown'||event.key==='ArrowUp'){
   event.preventDefault();activeRow=event.key==='ArrowDown'?(activeRow+1)%rows.length:(activeRow<=0?rows.length-1:activeRow-1);
   rows.forEach((row,index)=>row.classList.toggle('keyboard-active',index===activeRow));rows[activeRow].scrollIntoView({block:'nearest'});
  }else if(event.key==='Enter'&&activeRow>=0&&rows[activeRow]){event.preventDefault();rows[activeRow].querySelector('a[href]')?.click();}
 });
 document.addEventListener('click',event=>{
  const link=event.target.closest('[data-live-results] .pagination a');
  if(!link)return;
  event.preventDefault();clearTimeout(searchTimer);const sequence=++searchSequence;loadResults(link.href,sequence);
 });
});

document.querySelectorAll('[data-article-description]').forEach(container=>{
 const view=container.querySelector('[data-article-description-view]'),form=container.querySelector('[data-article-description-form]'),input=container.querySelector('[data-article-description-input]'),status=container.querySelector('[data-article-description-status]');
 if(!view||!form||!input||!status)return;
 let saved=input.value,timer=null,busy=false,pending=false;
 const setStatus=(message,error=false)=>{status.textContent=message;status.classList.toggle('save-error',error);};
 const showSaved=()=>{view.textContent=saved;if(!saved){view.innerHTML='<span class="muted">Kliknij, aby dodać opis artykułu</span>';}view.hidden=false;form.hidden=true;};
 const open=()=>{if(!form.hidden)return;input.value=saved;view.hidden=true;form.hidden=false;setStatus('');input.focus();input.setSelectionRange(input.value.length,input.value.length);};
 const persist=async()=>{
  if(busy){pending=true;return;}
  if(input.value===saved){showSaved();return;}
  busy=true;
  do{
   pending=false;const snapshot=input.value;setStatus('Zapisywanie…');
   try{
    const response=await fetch(form.action,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded;charset=UTF-8','X-Requested-With':'fetch'},body:new URLSearchParams(new FormData(form))});
    const raw=await response.text();let result={};try{result=JSON.parse(raw);}catch{}
    if(!response.ok||!result.ok)throw new Error(result.error||'Nie udało się zapisać opisu. Odśwież stronę i spróbuj ponownie.');
    saved=result.description;input.value=input.value===snapshot?saved:input.value;form.elements.updated_at.value=result.updated_at;
    if(input.value!==saved||pending)pending=true;
    else {setStatus('Zapisano automatycznie.');showSaved();}
   }catch(error){setStatus(error.message||'Błąd zapisu. Spróbuj ponownie.',true);break;}
  }while(pending);
  busy=false;
 };
 view.addEventListener('click',open);
 view.addEventListener('keydown',event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();open();}});
 input.addEventListener('input',()=>{clearTimeout(timer);setStatus('Niezapisane zmiany…');timer=setTimeout(persist,700);});
 input.addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();if(busy){setStatus('Zapis trwa — poczekaj.');return;}clearTimeout(timer);input.value=saved;setStatus('');showSaved();}});
 form.addEventListener('focusout',()=>setTimeout(()=>{if(form.hidden||form.contains(document.activeElement))return;clearTimeout(timer);persist();},0));
});

document.querySelectorAll('[data-article-min-stock-form]').forEach(form=>{
 const input=form.querySelector('input[name="min_stock_kg"]'),standard=form.querySelector('input[name="standard_product"]'),status=form.querySelector('[data-article-min-stock-status]');
 if(!input||!standard||!status)return;
 const snapshot=()=>JSON.stringify([input.value,standard.checked]);let saved=snapshot(),timer=null,busy=false,queued=false;
 const setStatus=(message,error=false)=>{status.textContent=message;status.classList.toggle('save-error',error);};
 const persist=async()=>{
  if(snapshot()===saved&&!busy)return;
  if(busy){queued=true;return;}
  busy=true;
  do{
   queued=false;const currentSnapshot=snapshot();setStatus('Zapisywanie…');
   try{
    const response=await fetch(form.action,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded;charset=UTF-8','X-Requested-With':'fetch'},body:new URLSearchParams(new FormData(form))});
    const raw=await response.text();let result={};try{result=JSON.parse(raw);}catch{}
    if(!response.ok||!result.ok)throw new Error(result.error||'Nie udało się zapisać stanu minimalnego.');
    form.elements.updated_at.value=result.updated_at;saved=currentSnapshot;
    if(snapshot()!==currentSnapshot||queued)queued=true;else setStatus('Zapisano automatycznie.');
   }catch(error){setStatus(error.message||'Błąd zapisu. Spróbuj ponownie.',true);break;}
  }while(queued);
  busy=false;
 };
 const queue=delay=>{clearTimeout(timer);setStatus('Niezapisane zmiany…');timer=setTimeout(persist,delay);};
 input.addEventListener('input',()=>queue(650));
 input.addEventListener('change',()=>{clearTimeout(timer);persist();});
 standard.addEventListener('change',()=>{clearTimeout(timer);persist();});
 form.addEventListener('focusout',()=>setTimeout(()=>{if(form.contains(document.activeElement))return;clearTimeout(timer);persist();},0));
 form.addEventListener('submit',event=>event.preventDefault());
});

document.addEventListener('keydown',event=>{
 const input=event.target.closest('form[data-specification-key-nav] input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="submit"]):not([type="button"])');
 if(!input||input.disabled||input.readOnly||!['ArrowRight','ArrowDown','ArrowLeft','ArrowUp'].includes(event.key))return;
 if((event.key==='ArrowRight'||event.key==='ArrowLeft')&&['text','search','tel','url','email','password'].includes(input.type)){
  const start=input.selectionStart,end=input.selectionEnd;
  if(event.key==='ArrowRight'&&(start!==end||end<input.value.length))return;
  if(event.key==='ArrowLeft'&&(start!==end||start>0))return;
 }
 const form=input.closest('form[data-specification-key-nav]');
 const fields=[...form.querySelectorAll('input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="submit"]):not([type="button"]),textarea')].filter(field=>!field.disabled&&!field.readOnly&&field.getClientRects().length);
 const index=fields.indexOf(input),next=index+(event.key==='ArrowRight'||event.key==='ArrowDown'?1:-1);
 if(index<0||next<0||next>=fields.length)return;
 event.preventDefault();fields[next].focus();if(fields[next].select&&['text','search','tel','url','email','password'].includes(fields[next].type))fields[next].select();
});

document.querySelectorAll('[data-autosave]').forEach(form=>{
 const control=form.querySelector('[data-autosave-value]'),status=form.querySelector('[data-autosave-status]');
 if(!control||!status)return;
 let timer=null,sequence=0,busy=false,queued=false;
 const setStatus=(message,error=false)=>{status.textContent=message;status.classList.toggle('save-error',error);};
 const persist=async()=>{
  if(busy){queued=true;return;}
  busy=true;
  do{
   queued=false;const value=control.value,version=sequence;
   setStatus('Zapisywanie…');
   try{
    const body=new URLSearchParams(new FormData(form));body.set('value',value);
    const response=await fetch(form.action,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded;charset=UTF-8','X-Requested-With':'fetch'},body});
    const result=await response.json();if(!response.ok||!result.ok)throw new Error(result.error||'Nie udało się zapisać.');
    if(version===sequence&&!queued)setStatus('Zapisano automatycznie.');else queued=true;
   }catch{setStatus('Błąd zapisu. Spróbuj ponownie.',true);break;}
  }while(queued);
  busy=false;
 };
 const schedule=delay=>{sequence++;queued=true;clearTimeout(timer);setStatus('Niezapisane zmiany…');timer=setTimeout(persist,delay);};
 control.addEventListener('input',()=>schedule(650));
 control.addEventListener('change',()=>{clearTimeout(timer);persist();});
 control.addEventListener('blur',()=>{clearTimeout(timer);if(queued)persist();});
});

document.querySelectorAll('[data-comment-composer]').forEach(form=>{
 const journal=form.closest('[data-comment-journal]'),input=form.querySelector('[data-comment-input]'),status=form.querySelector('[data-comment-status]'),list=journal?.querySelector('[data-comment-list]');
 if(!input||!status||!list)return;
 let commentId=null,savedContent='',timer=null,sequence=0,busy=false,queued=false,finalize=false;
 const setStatus=(message,error=false)=>{status.textContent=message;status.classList.toggle('save-error',error);};
 const renderComment=comment=>{
  if(!comment)return;
  journal.querySelector('[data-comment-empty]')?.remove();
  let row=list.querySelector(`[data-comment-entry="${comment.id}"]`);
  if(!row){
   row=document.createElement('article');row.className='project-comment';row.dataset.commentEntry=String(comment.id);
   const meta=document.createElement('div');meta.className='project-comment-meta';
   const author=document.createElement('strong');author.dataset.commentAuthor='';
   const time=document.createElement('time');time.dataset.commentTime='';meta.append(author,time);
   const remove=document.createElement('a');remove.className='delete-x project-comment-delete';remove.setAttribute('aria-label','Usuń komentarz');remove.setAttribute('title','Usuń komentarz');
   remove.href=form.dataset.commentDeleteBase+comment.id+'/delete';remove.textContent='×';meta.append(remove);
   const text=document.createElement('p');text.className='preline';text.dataset.commentContent='';row.append(meta,text);list.appendChild(row);
  }
  row.querySelector('[data-comment-author]').textContent=comment.author_initials||comment.author_name;
  row.querySelector('[data-comment-time]').textContent=new Intl.DateTimeFormat('pl-PL',{timeZone:'Europe/Warsaw',day:'2-digit',month:'2-digit',year:'numeric'}).format(new Date(comment.created_at));
  row.querySelector('[data-comment-content]').textContent=comment.content;
 };
 const persist=async()=>{
  if(busy){queued=true;return;}
  busy=true;
  do{
   queued=false;const content=input.value,version=sequence;
   if(!content.trim()){
    if(finalize){input.value='';commentId=null;savedContent='';setStatus('Komentarz zapisany.');finalize=false;}
    break;
   }
   setStatus('Zapisywanie komentarza…');
   try{
    const body=new URLSearchParams(new FormData(form));body.set('content',content);if(commentId)body.set('comment_id',String(commentId));else body.delete('comment_id');
    const response=await fetch(form.action,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded;charset=UTF-8','X-Requested-With':'fetch'},body});
    const result=await response.json();if(!response.ok||!result.ok)throw new Error(result.error||'Nie udało się zapisać komentarza.');
    if(result.comment){commentId=result.comment.id;savedContent=result.comment.content;renderComment(result.comment);}
    if(version===sequence&&!queued){
     if(finalize){input.value='';commentId=null;savedContent='';finalize=false;setStatus('Komentarz zapisany.');}
     else setStatus('Zapisano automatycznie.');
    }else queued=true;
   }catch{setStatus('Błąd zapisu. Komentarz nadal jest w polu.',true);break;}
  }while(queued);
  busy=false;
 };
 const schedule=delay=>{sequence++;queued=true;finalize=false;clearTimeout(timer);setStatus('Niezapisane zmiany…');timer=setTimeout(persist,delay);};
 input.addEventListener('input',()=>schedule(650));
 input.addEventListener('change',()=>{clearTimeout(timer);persist();});
 input.addEventListener('blur',()=>{
  clearTimeout(timer);finalize=true;
  if(!input.value.trim()&&commentId&&savedContent){input.value=savedContent;commentId=null;savedContent='';finalize=true;}
  if(queued||input.value.trim())persist();else{input.value='';finalize=false;}
 });
});

document.addEventListener('click',event=>{const link=event.target.closest('[data-stage-delete-link]');if(link){event.preventDefault();event.stopPropagation();location.assign(link.href);}},true);

;
'use strict';
(()=>{
const search=document.querySelector('[data-sample-search]');
const entries=[...document.querySelectorAll('[data-sample-entry]')];
const normalize=s=>s.toLocaleLowerCase('pl-PL').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/ł/g,'l');
function filter(){
  const q=normalize(search.value.trim());
  let visible=0;
  for(const entry of entries){
    const show=q.length<2||normalize(entry.dataset.search||'').includes(q);
    entry.hidden=!show;if(show)visible++;
  }
  document.querySelector('[data-sample-empty]').hidden=q.length<2||visible>0;
}
search?.addEventListener('input',filter);
search?.addEventListener('search',filter);
document.querySelector('[data-sample-import-file]')?.addEventListener('change',async event=>{
  const file=event.target.files?.[0];if(!file)return;
  const target=event.target.form.elements.records;
  try{target.value=await file.text();JSON.parse(target.value);target.setCustomValidity('');}
  catch{target.value='';target.setCustomValidity('Wybierz prawidłowy plik JSON.');target.reportValidity();}
});
document.querySelector('[data-sample-import-file]')?.form.addEventListener('submit',async event=>{
  const form=event.currentTarget,file=form.querySelector('[data-sample-import-file]').files?.[0];
  if(!file)return;
  event.preventDefault();
  try{
    const content=await file.text();JSON.parse(content);form.elements.records.value=content;
    form.submit();
  }catch{form.elements.records.setCustomValidity('Wybierz prawidłowy plik JSON.');form.elements.records.reportValidity();}
});
document.querySelectorAll('[data-sample-form]').forEach(form=>{
  const status=form.querySelector('[data-sample-status]'),entry=form.closest('[data-sample-entry]');
  let timer,busy=false,pending=false;
  const snapshot=()=>JSON.stringify([form.elements.shipment_date.value,form.elements.client.value,form.elements.content.value,form.elements.order_date.value,form.elements.status.value]);
  let saved=snapshot();
  const retry=form.querySelector('[data-sample-retry]');
  function reorderWhenUnfocused(){
    if(entry.contains(document.activeElement)||busy||snapshot()!==saved)return;
    const list=entry.parentElement;
    if(list.contains(document.activeElement))return;
    entry.dataset.sortDate=form.elements.shipment_date.value||form.elements.order_date.value||'';
    const entries=[...list.querySelectorAll('[data-sample-entry]')];
    if(!entries.every(item=>item.dataset.sortDate!==undefined))return;
    entries.sort((a,b)=>b.dataset.sortDate.localeCompare(a.dataset.sortDate)||Number(b.dataset.sampleId)-Number(a.dataset.sampleId));
    for(const item of entries)list.appendChild(item);
  }
  entry.dataset.sampleId=form.action.split('/').at(-1);
  entry.dataset.sortDate=form.elements.shipment_date.value||form.elements.order_date.value||'';
  entry.addEventListener('focusout',()=>setTimeout(reorderWhenUnfocused,0));
  window.addEventListener('beforeunload',event=>{if(snapshot()!==saved){event.preventDefault();event.returnValue='';}});
  retry?.addEventListener('click',()=>{clearTimeout(timer);save();});
  async function save(){
    if(busy){pending=true;return;}
    if(!form.reportValidity())return;
    const current=snapshot();if(current===saved)return;
    busy=true;status.textContent='Zapisywanie…';status.classList.remove('save-error');if(retry)retry.hidden=true;
    try{
      const response=await fetch(form.action,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded;charset=UTF-8','X-Requested-With':'fetch'},body:new URLSearchParams(new FormData(form))});
      let result={};try{result=await response.json();}catch{}if(!response.ok||!result.ok)throw new Error(result.error||'Nie udało się zapisać. Odśwież stronę po skopiowaniu zmian.');
      form.elements.version.value=result.version;saved=current;
      entry.querySelector('[data-sample-client-label]').textContent=result.client||'Nowy klient';
      entry.querySelector('[data-sample-date-label]').textContent=result.dateLabel;
      const badge=entry.querySelector('[data-sample-status-label]');
      badge.textContent=result.status==='sent'?'Wysłano':'Do wysłania';
      badge.className='badge '+(result.status==='sent'?'approved':'submitted');
      entry.dataset.search=(result.client+' '+JSON.parse(current)[2]).toLocaleLowerCase('pl-PL');filter();
      status.textContent='Zapisano';reorderWhenUnfocused();
    }catch(error){status.textContent=error.message||'Błąd zapisu';status.classList.add('save-error');if(retry)retry.hidden=false;}
    finally{busy=false;if(pending){pending=false;save();}else if(snapshot()!==saved&&!status.classList.contains('save-error'))save();}
  }
  form.addEventListener('submit',event=>{event.preventDefault();clearTimeout(timer);save();});
  form.addEventListener('input',()=>{status.textContent='Do zapisania…';clearTimeout(timer);timer=setTimeout(save,500);});
  form.addEventListener('change',()=>{clearTimeout(timer);save();});
});
document.querySelectorAll('[data-sample-delete]').forEach(form=>form.addEventListener('submit',event=>{
  event.preventDefault();
  if(window.confirm('Usunąć ten wpis wysyłki?')){
    const confirmation=document.createElement('input');confirmation.type='hidden';confirmation.name='confirm_delete';confirmation.value='1';form.append(confirmation);form.submit();
  }
}));
})();
