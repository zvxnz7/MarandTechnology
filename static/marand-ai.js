'use strict';
document.querySelectorAll('form[data-ai-upload]').forEach(form => {
  form.addEventListener('submit', event => {
    const input = form.querySelector('[data-ai-file]');
    if (!input.files.length || form.dataset.ready === 'yes') return;
    event.preventDefault();
    const file = input.files[0];
    if (file.size > 2 * 1024 * 1024) { alert('Plik może mieć maksymalnie 2 MB.'); return; }
    const reader = new FileReader();
    reader.onload = () => {
      form.elements.file_name.value = file.name;
      form.elements.file_data.value = String(reader.result).split(',')[1] || '';
      form.dataset.ready = 'yes';
      form.requestSubmit();
    };
    reader.onerror = () => alert('Nie udało się odczytać pliku.');
    reader.readAsDataURL(file);
  });
  form.querySelector('[data-ai-file]').addEventListener('change', () => { delete form.dataset.ready; });
});
