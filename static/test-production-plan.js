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
  const setStatus = message => { const status = document.querySelector('[data-plan-drag-status]'); if (status) status.textContent = message; };
  const bindPlanForms = () => document.querySelectorAll('[data-plan-block-form], [data-plan-queue-form]').forEach(form => {
    if (form.dataset.ajaxBound === '1') return;
    form.dataset.ajaxBound = '1';
    form.addEventListener('submit', async event => {
      if (event.submitter?.hasAttribute('formaction')) return;
      event.preventDefault();
      const button = event.submitter || form.querySelector('[type="submit"]');
      if (button) button.disabled = true;
      try {
        const response = await fetch(form.action, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8', 'X-Requested-With': 'fetch' }, body: new URLSearchParams(new FormData(form)) });
        await refreshRegion(response);
      } catch (error) {
        setStatus(error.message || 'Nie udało się zapisać. Spróbuj ponownie.');
        if (button) button.disabled = false;
      }
    });
  });
  const refreshRegion = async (response, movedBlockId = '') => {
    const markup = await response.text();
    const page = new DOMParser().parseFromString(markup, 'text/html');
    const region = page.querySelector('[data-plan-live-region]');
    if (!response.ok || !region) throw new Error(page.querySelector('main .notice')?.textContent.trim() || 'Nie udało się zapisać zmian. Odśwież harmonogram i spróbuj ponownie.');
    const current = document.querySelector('[data-plan-live-region]');
    if (!current) throw new Error('Nie można odświeżyć harmonogramu w tym oknie.');
    const motionRects = new Map();
    current.querySelectorAll('[data-plan-block-card], [data-plan-queue-card]').forEach(card => {
      const key = card.dataset.blockId ? `block:${card.dataset.blockId}` : `queue:${card.dataset.queueId}`;
      motionRects.set(key, card.getBoundingClientRect());
    });
    const scrollLeft = current.querySelector('.tp-grid-scroll')?.scrollLeft || 0;
    current.innerHTML = region.innerHTML;
    if (response.url) {
      const destination = new URL(response.url, window.location.href);
      history.replaceState(null, '', `${destination.pathname}${destination.search}${destination.hash}`);
    }
    const grid = current.querySelector('.tp-grid-scroll');
    if (grid) grid.scrollLeft = scrollLeft;
    bindPlanInteractions();
    bindPlanForms();
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (!reducedMotion) current.querySelectorAll('[data-plan-block-card], [data-plan-queue-card]').forEach(card => {
      const key = card.dataset.blockId ? `block:${card.dataset.blockId}` : `queue:${card.dataset.queueId}`;
      const before = motionRects.get(key);
      if (!before || typeof card.animate !== 'function') return;
      const after = card.getBoundingClientRect();
      const dx = before.left - after.left;
      const dy = before.top - after.top;
      const scaleX = after.width ? before.width / after.width : 1;
      const scaleY = after.height ? before.height / after.height : 1;
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1 && Math.abs(scaleX - 1) < .02 && Math.abs(scaleY - 1) < .02) return;
      card.animate([
        { transformOrigin: 'top left', transform: `translate(${dx}px, ${dy}px) scale(${scaleX}, ${scaleY})` },
        { transformOrigin: 'top left', transform: 'translate(0, 0) scale(1, 1)' },
      ], { duration: 230, easing: 'cubic-bezier(.2,.75,.25,1)' });
    });
    if (movedBlockId) current.querySelector(`[data-block-id="${CSS.escape(String(movedBlockId))}"]`)?.classList.add('tp-live-updated');
    const notice = page.querySelector('main .notice[role="status"]');
    setStatus(notice?.textContent.trim() || 'Zapisano zmianę bez przeładowania strony.');
    setTimeout(() => current.querySelectorAll('.tp-live-updated').forEach(card => card.classList.remove('tp-live-updated')), 350);
  };
  const postPlanChange = async (url, values, movedBlockId = '') => {
    const response = await fetch(url, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8', 'X-Requested-With': 'fetch' }, body: new URLSearchParams(values) });
    await refreshRegion(response, movedBlockId);
  };
  const bindPlanInteractions = () => {
    const cards = document.querySelectorAll('[data-plan-queue-card], [data-plan-block-card]');
    for (const card of cards) {
      if (card.dataset.dragBound === '1') continue;
      card.dataset.dragBound = '1';
      card.addEventListener('dragstart', event => {
        event.dataTransfer.effectAllowed = 'move';
        if (card.matches('[data-plan-queue-card]')) {
          event.dataTransfer.setData('text/plain', JSON.stringify({ source: 'queue', id: card.dataset.queueId, type: card.dataset.queueType }));
          setStatus(`Przeciągnij „${card.querySelector('strong')?.textContent || 'wpis'}” na maszynę i dzień albo zmień kolejność w kolejce.`);
        } else {
          event.dataTransfer.setData('text/plain', JSON.stringify({ source: 'block', id: card.dataset.blockId, version: card.dataset.blockVersion }));
          setStatus(`Przeciągnij „${card.querySelector('strong')?.textContent || 'wpis'}” na wybraną maszynę i dzień. Kolejne kafelki zostaną przesunięte automatycznie.`);
        }
      });
      card.addEventListener('dragend', () => document.querySelectorAll('.tp-drop-over,.tp-queue-drop-over').forEach(target => target.classList.remove('tp-drop-over', 'tp-queue-drop-over')));
    }
    for (const target of document.querySelectorAll('[data-plan-drop]')) {
      if (target.dataset.dropBound === '1') continue;
      target.dataset.dropBound = '1';
      target.addEventListener('dragover', event => {
        if (!event.dataTransfer || ![...event.dataTransfer.types].includes('text/plain')) return;
        event.preventDefault(); event.dataTransfer.dropEffect = 'move'; target.classList.add('tp-drop-over');
      });
      target.addEventListener('dragleave', event => { if (!target.contains(event.relatedTarget)) target.classList.remove('tp-drop-over'); });
      target.addEventListener('drop', async event => {
        event.preventDefault(); target.classList.remove('tp-drop-over');
        let payload; try { payload = JSON.parse(event.dataTransfer.getData('text/plain')); } catch { return; }
        if (!payload?.id || !['queue', 'block'].includes(payload.source)) return;
        if (payload.source === 'queue' && !['snucie', 'dziewiarska'].includes(payload.type)) return;
        if (payload.source === 'queue' && payload.type !== target.dataset.dropType) { setStatus(`Wpis z kolejki ${payload.type === 'snucie' ? 'snucia' : 'dziewiarskiej'} można przypisać tylko do właściwych maszyn.`); return; }
        if (payload.source === 'block' && !/^\d+$/.test(String(payload.version || ''))) return;
        let targetDates; try { targetDates = JSON.parse(target.dataset.dropDates || '[]'); } catch { return; }
        if (!Array.isArray(targetDates) || targetDates.length === 0) return;
        const rect = target.getBoundingClientRect();
        const dayOffset = Math.min(targetDates.length - 1, Math.max(0, Math.floor(((event.clientX - rect.left) / Math.max(rect.width, 1)) * targetDates.length)));
        const values = { csrf: document.querySelector('input[name="csrf"]')?.value || '', machine: target.dataset.dropMachine, forecast_start: targetDates[dayOffset] };
        const url = payload.source === 'queue' ? `/testowe/plan-produkcji/kolejka/${encodeURIComponent(payload.id)}/przypisz` : `/testowe/plan-produkcji/bloki/${encodeURIComponent(payload.id)}/przesun`;
        if (payload.source === 'block') values.version = payload.version;
        setStatus('Przesuwam kafelek i aktualizuję kolejność…');
        try { await postPlanChange(url, values, payload.source === 'block' ? payload.id : ''); }
        catch (error) { setStatus(error.message || 'Nie udało się przesunąć kafelka.'); }
      });
    }
    for (const target of document.querySelectorAll('[data-queue-reorder-target]')) {
      if (target.dataset.reorderBound === '1') continue;
      target.dataset.reorderBound = '1';
      target.addEventListener('dragover', event => {
        if (!event.dataTransfer || ![...event.dataTransfer.types].includes('text/plain')) return;
        event.preventDefault(); event.dataTransfer.dropEffect = 'move'; target.classList.add('tp-queue-drop-over');
      });
      target.addEventListener('dragleave', event => { if (!target.contains(event.relatedTarget)) target.classList.remove('tp-queue-drop-over'); });
      target.addEventListener('drop', async event => {
        event.preventDefault(); target.classList.remove('tp-queue-drop-over');
        let payload; try { payload = JSON.parse(event.dataTransfer.getData('text/plain')); } catch { return; }
        if (payload?.source !== 'queue' || String(payload.type) !== target.dataset.queueType || String(payload.id) === target.dataset.queueId) return;
        const lane = target.closest('[data-queue-lane]');
        const items = [...lane.querySelectorAll('[data-queue-reorder-target]')];
        const moving = items.find(item => item.dataset.queueId === String(payload.id));
        if (!moving) return;
        const priorIds = items.map(item => item.dataset.queueId);
        const rect = target.getBoundingClientRect();
        const before = event.clientY < rect.top + rect.height / 2;
        lane.querySelector('.tp-queue-items').insertBefore(moving, before ? target : target.nextElementSibling);
        const ids = [...lane.querySelectorAll('[data-queue-reorder-target]')].map(item => item.dataset.queueId);
        setStatus('Zapisuję kolejność kolejki…');
        const values = { csrf: document.querySelector('input[name="csrf"]')?.value || '', queue_type: payload.type, ids: JSON.stringify(ids), return_week: document.querySelector('[data-queue-return-week]')?.dataset.queueReturnWeek || '' };
        try { await postPlanChange('/testowe/plan-produkcji/kolejka/reorder', values); }
        catch (error) {
          const itemsById = new Map([...lane.querySelectorAll('[data-queue-reorder-target]')].map(item => [item.dataset.queueId, item]));
          for (const id of priorIds) if (itemsById.has(id)) lane.querySelector('.tp-queue-items').append(itemsById.get(id));
          setStatus(error.message || 'Nie udało się zapisać kolejności kolejki.');
        }
      });
    }
  };
  document.addEventListener('click', event => {
    const button = event.target.closest('[data-plan-add-machine]');
    if (!button) return;
    const dialog = document.querySelector('[data-plan-block-dialog]');
    const form = dialog?.querySelector('[data-plan-block-form]');
    if (!form) return;
    form.elements.machine.value = button.dataset.planAddMachine || '';
    form.elements.forecast_start.value = button.dataset.planAddStart || form.elements.forecast_start.value;
    form.elements.title.focus({ preventScroll: true });
  });
  bindPlanInteractions();
  bindPlanForms();
})();
