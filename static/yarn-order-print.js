'use strict';
document.querySelector('[data-print-order]')?.addEventListener('click',()=>window.print());
document.querySelector('[data-close-print]')?.addEventListener('click',()=>window.close());
window.addEventListener('load',()=>setTimeout(()=>window.print(),200));
