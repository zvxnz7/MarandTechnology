'use strict';
document.querySelectorAll('[data-yarn-import]').forEach(input=>{
 input.addEventListener('change',async()=>{
  const target=input.form.elements.seed;
  target.value='';
  if(input.files[0]){try{target.value=await input.files[0].text();input.setCustomValidity('');}catch{input.setCustomValidity('Nie można odczytać pliku.');}}
 });
});
