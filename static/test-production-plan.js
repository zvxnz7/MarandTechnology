'use strict';
(() => {
  if (typeof document === 'undefined') return;
  const normalize = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pl-PL').trim();
  const input = document.querySelector('[data-plan-live-search]');
  if (input) {
    const cards = [...document.querySelectorAll('[data-plan-searchable]')];
    const status = document.querySelector('.tp-live-status');
    const update = () => {
      const query = normalize(input.value);
      const words = query.split(/\s+/).filter(Boolean);
      let shown = 0;
      for (const card of cards) {
        const haystack = normalize(card.dataset.search);
        const visible = words.length === 0 || words.length < 1 || words.every(word => haystack.includes(word));
        card.hidden = !visible;
        if (visible) shown += 1;
      }
      if (status) status.textContent = query.length > 0 && query.length < 2 ? 'Wpisz jeszcze jeden znak.' : `${shown} pozycji`;
    };
    input.addEventListener('input', update);
  }
  for (const select of document.querySelectorAll('[data-plan-filter-form]')) {
    select.addEventListener('change', () => {
      const url = new URL(window.location.href);
      if (select.value === 'wszystkie') url.searchParams.delete('maszyna');
      else url.searchParams.set('maszyna', select.value);
      window.location.assign(url);
    });
  }
  const queueStatus = document.querySelector('[data-plan-drag-status]');
  const queueCards = document.querySelectorAll('[data-plan-queue-card]');
  for (const card of queueCards) {
    card.addEventListener('dragstart', event => {
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', JSON.stringify({ id: card.dataset.queueId, type: card.dataset.queueType }));
      if (queueStatus) queueStatus.textContent = `Przeciągnij „${card.querySelector('strong')?.textContent || 'wpis'}” na maszynę z kolejki ${card.dataset.queueType === 'snucie' ? 'snucia' : 'dziewiarskiej'}.`;
    });
    card.addEventListener('dragend', () => document.querySelectorAll('[data-plan-drop].tp-drop-over').forEach(target => target.classList.remove('tp-drop-over')));
  }
  const dropTargets = document.querySelectorAll('[data-plan-drop]');
  for (const target of dropTargets) {
    target.addEventListener('dragover', event => {
      const transfer = event.dataTransfer;
      if (!transfer || ![...transfer.types].includes('text/plain')) return;
      event.preventDefault();
      transfer.dropEffect = 'move';
      target.classList.add('tp-drop-over');
    });
    target.addEventListener('dragleave', event => {
      if (!target.contains(event.relatedTarget)) target.classList.remove('tp-drop-over');
    });
    target.addEventListener('drop', event => {
      event.preventDefault();
      target.classList.remove('tp-drop-over');
      let payload;
      try { payload = JSON.parse(event.dataTransfer.getData('text/plain')); } catch { return; }
      if (!payload?.id || !['snucie', 'dziewiarska'].includes(payload.type)) return;
      if (payload.type !== target.dataset.dropType) {
        if (queueStatus) queueStatus.textContent = `Wpis z kolejki ${payload.type === 'snucie' ? 'snucia' : 'dziewiarskiej'} można przypisać tylko do właściwych maszyn.`;
        return;
      }
      const start = target.dataset.dropStart;
      const days = Math.max(1, Number(target.dataset.dropDays) || 1);
      const rect = target.getBoundingClientRect();
      const dayOffset = Math.min(days - 1, Math.max(0, Math.floor(((event.clientX - rect.left) / Math.max(rect.width, 1)) * days)));
      const date = new Date(`${start}T00:00:00Z`);
      date.setUTCDate(date.getUTCDate() + dayOffset);
      const startDate = date.toISOString().slice(0, 10);
      const csrf = document.querySelector('input[name="csrf"]')?.value || '';
      const form = document.createElement('form');
      form.method = 'post';
      form.action = `/testowe/plan-produkcji/kolejka/${encodeURIComponent(payload.id)}/przypisz`;
      for (const [name, value] of [['csrf', csrf], ['machine', target.dataset.dropMachine], ['forecast_start', startDate]]) {
        const input = document.createElement('input');
        input.type = 'hidden'; input.name = name; input.value = value;
        form.append(input);
      }
      document.body.append(form);
      form.submit();
    });
  }
})();
