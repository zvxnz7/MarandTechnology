'use strict';
(() => {
  if (typeof document === 'undefined') return;
  let lockedScrollY = null;
  let requestedDialogScrollY = null;
  const captureDialogScroll = event => {
    if (!event.target?.closest?.('[data-open-dialog^="tp-"], [data-plan-queue-add], [data-plan-add-machine], [data-plan-queue-delete]')) return;
    requestedDialogScrollY = window.scrollY || document.documentElement.scrollTop || 0;
  };
  document.addEventListener('pointerdown', captureDialogScroll, true);
  document.addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ' ') captureDialogScroll(event); }, true);
  const syncPlanDialogScrollLock = () => {
    const body = document.body;
    if (!body) return;
    const open = [...document.querySelectorAll('dialog[id^="tp-"]')].some(dialog => dialog.open);
    if (open && lockedScrollY === null) {
      lockedScrollY = requestedDialogScrollY ?? window.scrollY ?? document.documentElement.scrollTop ?? 0;
      requestedDialogScrollY = null;
      if ((window.scrollY || 0) !== lockedScrollY) window.scrollTo(0, lockedScrollY);
      body.classList.add('tp-dialog-open');
      body.style.position = 'fixed';
      body.style.top = `-${lockedScrollY}px`;
      body.style.left = '0';
      body.style.right = '0';
      body.style.width = '100%';
    } else if (!open && lockedScrollY !== null) {
      const restoreY = lockedScrollY;
      lockedScrollY = null;
      body.classList.remove('tp-dialog-open');
      body.style.removeProperty('position');
      body.style.removeProperty('top');
      body.style.removeProperty('left');
      body.style.removeProperty('right');
      body.style.removeProperty('width');
      window.scrollTo(0, restoreY);
    }
  };
  const openPlanDialog = (dialog, focusTarget = null) => {
    if (!dialog) return;
    requestedDialogScrollY = window.scrollY || document.documentElement.scrollTop || 0;
    if (typeof dialog.showModal === 'function') dialog.showModal(); else dialog.setAttribute('open', '');
    focusTarget?.focus?.({ preventScroll: true });
  };
  if (typeof MutationObserver !== 'undefined') new MutationObserver(syncPlanDialogScrollLock).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['open'] });
  syncPlanDialogScrollLock();
  const normalize = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pl-PL').trim();
  const isoAddDays = (date, amount) => { const value = new Date(`${date}T00:00:00Z`); value.setUTCDate(value.getUTCDate() + amount); return value.toISOString().slice(0, 10); };
  const mondayOf = date => isoAddDays(date, -((new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7));
  const polishDate = date => new Intl.DateTimeFormat('pl-PL', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${date}T12:00:00Z`));
  const isSnucieMachine = machine => /^S[1-3]$/.test(String(machine || ''));
  const syncBlockPicker = form => {
    const title = form?.elements?.title;
    const machine = form?.elements?.machine?.value || '';
    const kind = form?.elements?.kind?.value || 'production';
    if (!title) return;
    const useYarn = kind === 'production' && isSnucieMachine(machine);
    title.dataset.planPickerSource = useYarn ? 'yarn' : 'article';
    title.placeholder = 'Wpisz co najmniej 2 znaki';
    form.querySelector('[data-plan-article-label]')?.replaceChildren(useYarn ? 'Przędza' : 'Artykuł');
  };
  const syncQueuePicker = form => {
    const selected = form?.elements?.queue_type?.value || 'snucie';
    const title = form?.elements?.title;
    const useYarn = selected === 'snucie';
    if (title) { title.dataset.planPickerSource = useYarn ? 'yarn' : 'article'; title.placeholder = 'Wpisz co najmniej 2 znaki'; }
    form?.querySelector('[data-plan-queue-title-label]')?.replaceChildren(useYarn ? 'Przędza' : 'Artykuł');
    const help = form?.querySelector('[data-plan-queue-help]');
    if (help) help.textContent = useYarn ? 'Wpisz co najmniej 2 znaki, aby wyszukać przędzę wzorcową.' : 'Wpisz co najmniej 2 znaki, aby wyszukać artykuł.';
  };
  const scrollGridToWeek = (container, weekStart, behavior = 'auto') => {
    const grid = container?.matches?.('[data-plan-grid]') ? container : container?.querySelector('[data-plan-grid]');
    if (!grid) return null;
    const headers = [...grid.querySelectorAll('thead th[data-plan-date]')];
    if (!headers.length) return null;
    const weekDates = headers.filter(header => header.dataset.planWeek === weekStart);
    const header = weekDates[0] || headers.find(item => item.dataset.planDate >= weekStart) || headers.at(-1);
    if (!header) return null;
    const scroller = grid.closest('.tp-grid-scroll') || grid;
    const gridRect = scroller.getBoundingClientRect();
    const firstColumn = grid.querySelector('thead th:first-child');
    const stickyWidth = firstColumn?.getBoundingClientRect().width || 0;
    const left = Math.max(0, header.getBoundingClientRect().left - gridRect.left + scroller.scrollLeft - stickyWidth);
    scroller.scrollTo({ left, behavior });
    return { selectedWeek: header.dataset.planWeek, headers };
  };
  const pickerTimers = new WeakMap();
  const pickerControllers = new WeakMap();
  const searchPlanPicker = async input => {
    const results = input?.parentElement?.querySelector('.tp-picker-results');
    if (!input || !results) return;
    const query = input.value.trim();
    const normalizedLength = normalize(query).replace(/\s+/g, '').length;
    if (query && normalizedLength < 2) { results.replaceChildren(); results.hidden = true; input.setAttribute('aria-expanded', 'false'); return; }
    const oldController = pickerControllers.get(input); oldController?.abort();
    const controller = new AbortController(); pickerControllers.set(input, controller);
    const params = new URLSearchParams({ typ: input.dataset.planPickerSource || 'article', q: query });
    try {
      const response = await fetch(`/testowe/plan-produkcji/wyszukaj?${params}`, { credentials: 'same-origin', headers: { Accept: 'application/json', 'X-Requested-With': 'fetch' }, signal: controller.signal });
      if (!response.ok) throw new Error('Nie udało się wyszukać pozycji.');
      const payload = await response.json();
      const matches = Array.isArray(payload.results) ? payload.results : [];
      results.replaceChildren();
      for (const match of matches) {
        const option = document.createElement('button'); option.type = 'button'; option.className = 'tp-picker-option'; option.setAttribute('role', 'option'); option.dataset.planPickerOption = ''; option.textContent = String(match.label || '');
        results.append(option);
      }
      if (!matches.length) { const empty = document.createElement('span'); empty.className = 'tp-picker-empty'; empty.textContent = query ? 'Brak pasujących pozycji.' : 'Brak ostatnio używanych pozycji.'; results.append(empty); }
      results.hidden = false; input.setAttribute('aria-expanded', 'true');
    } catch (error) {
      if (error.name === 'AbortError') return;
      results.replaceChildren(); const message = document.createElement('span'); message.className = 'tp-picker-empty'; message.textContent = error.message || 'Nie udało się wyszukać pozycji.'; results.append(message);
      results.hidden = false; input.setAttribute('aria-expanded', 'true');
    }
  };
  const bindPlanPicker = input => {
    if (!input || input.dataset.pickerBound === '1') return;
    input.dataset.pickerBound = '1';
    input.addEventListener('focus', () => searchPlanPicker(input));
    input.addEventListener('input', () => {
      const previous = pickerTimers.get(input); if (previous) clearTimeout(previous);
      pickerControllers.get(input)?.abort();
      const results = input.parentElement?.querySelector('.tp-picker-results');
      if (results) { results.replaceChildren(); results.hidden = true; }
      input.setAttribute('aria-expanded', 'false');
      const timer = setTimeout(() => searchPlanPicker(input), 160); pickerTimers.set(input, timer);
    });
    input.addEventListener('keydown', event => {
      const results = input.parentElement?.querySelector('.tp-picker-results');
      const options = results ? [...results.querySelectorAll('[data-plan-picker-option]')] : [];
      if (event.key === 'ArrowDown' && options.length) { event.preventDefault(); options[0].focus(); }
      else if (event.key === 'Escape' && results) { results.hidden = true; input.setAttribute('aria-expanded', 'false'); }
    });
  };
  document.addEventListener('click', event => {
    const option = event.target.closest('[data-plan-picker-option]');
    if (!option) return;
    const results = option.closest('.tp-picker-results');
    const input = results?.parentElement?.querySelector('[data-plan-picker-input]');
    if (!input) return;
    input.value = option.textContent || '';
    results.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    input.focus({ preventScroll: true });
  });
  document.querySelectorAll('[data-plan-picker-input]').forEach(bindPlanPicker);
  const setPlanWeek = (state, requested, behavior = 'smooth', updateUrl = true) => {
    if (!state) return;
    const min = state.dataset.planWeekMin;
    const max = state.dataset.planWeekMax;
    let week = requested;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(week || '')) week = min;
    if (week < min) week = min;
    if (week > max) week = max;
    const result = scrollGridToWeek(state.closest('[data-plan-live-region]'), week, behavior);
    if (result?.selectedWeek) week = result.selectedWeek;
    state.dataset.planWeekStart = week;
    const weekEnd = isoAddDays(week, 6);
    const weekHeaders = result?.headers.filter(header => header.dataset.planDate >= week && header.dataset.planDate <= weekEnd) || [];
    const end = weekHeaders.at(-1)?.dataset.planDate || isoAddDays(week, 4);
    const label = state.querySelector('[data-plan-week-label]');
    if (label) label.textContent = `${polishDate(week)} – ${polishDate(end)}`;
    result?.headers.forEach(header => header.classList.toggle('tp-week-focus', header.dataset.planWeek === week));
    const back = state.querySelector('[data-plan-week-direction="-1"]');
    const forward = state.querySelector('[data-plan-week-direction="1"]');
    const current = state.querySelector('[data-plan-week-current]');
    if (back) back.hidden = week <= min;
    if (forward) forward.hidden = week >= max;
    if (current) current.hidden = week <= min;
    state.closest('[data-plan-live-region]')?.querySelectorAll('input[name="return_week"]').forEach(input => { input.value = week; });
    const queuePanel = state.closest('[data-plan-live-region]')?.querySelector('[data-queue-return-week]');
    if (queuePanel) queuePanel.dataset.queueReturnWeek = week;
    state.closest('[data-plan-live-region]')?.querySelectorAll('[data-plan-add-machine]').forEach(button => { button.dataset.planAddStart = week; });
    if (updateUrl) {
      const url = new URL(window.location.href);
      if (week <= min) url.searchParams.delete('od'); else url.searchParams.set('od', week);
      history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
    }
  };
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
  const showDropPreview = (machine, day) => {
    const preview = document.querySelector('[data-plan-drop-preview]');
    if (!preview || !day) return;
    preview.textContent = `Termin po przesunięciu: ${polishDate(day)} · ${machine}`;
    preview.hidden = false;
  };
  const hideDropPreview = () => { const preview = document.querySelector('[data-plan-drop-preview]'); if (preview) preview.hidden = true; };
  const bindPlanForms = () => document.querySelectorAll('[data-plan-block-form], [data-plan-queue-form], [data-plan-delete-form], [data-plan-return-form]').forEach(form => {
    if (form.dataset.ajaxBound === '1') return;
    form.dataset.ajaxBound = '1';
    if (form.matches('[data-plan-block-form]')) syncBlockPicker(form);
    if (form.matches('[data-plan-queue-form]')) syncQueuePicker(form);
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
    const previousGrid = current.querySelector('.tp-grid-scroll');
    const gridScrollLeft = previousGrid?.scrollLeft || 0;
    const motionRects = new Map();
    current.querySelectorAll('[data-plan-block-card], [data-plan-queue-card]').forEach(card => {
      const key = card.dataset.blockId ? `block:${card.dataset.blockId}` : `queue:${card.dataset.queueId}`;
      motionRects.set(key, card.getBoundingClientRect());
    });
    current.innerHTML = region.innerHTML;
    if (response.url) {
      const destination = new URL(response.url, window.location.href);
      history.replaceState(null, '', `${destination.pathname}${destination.search}${destination.hash}`);
    }
    bindPlanInteractions();
    bindPlanForms();
    current.querySelectorAll('[data-plan-picker-input]').forEach(bindPlanPicker);
    const nextGrid = current.querySelector('.tp-grid-scroll');
    if (nextGrid) nextGrid.scrollLeft = gridScrollLeft;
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
          event.dataTransfer.setData('text/plain', JSON.stringify({ source: 'block', id: card.dataset.blockId, version: card.dataset.blockVersion, machine: card.dataset.blockMachine, kind: card.dataset.blockKind }));
          setStatus(`Przeciągnij „${card.querySelector('strong')?.textContent || 'wpis'}” na wybraną maszynę i dzień. Kolejne kafelki zostaną przesunięte automatycznie.`);
        }
      });
      card.addEventListener('dragend', () => { document.querySelectorAll('.tp-drop-over,.tp-queue-drop-over,.tp-trash-over').forEach(target => target.classList.remove('tp-drop-over', 'tp-queue-drop-over', 'tp-trash-over')); hideDropPreview(); });
    }
    for (const target of document.querySelectorAll('[data-plan-drop]')) {
      if (target.dataset.dropBound === '1') continue;
      target.dataset.dropBound = '1';
      target.addEventListener('dragover', event => {
        if (!event.dataTransfer || ![...event.dataTransfer.types].includes('text/plain')) return;
        event.preventDefault(); event.dataTransfer.dropEffect = 'move'; target.classList.add('tp-drop-over');
        let targetDates; try { targetDates = JSON.parse(target.dataset.dropDates || '[]'); } catch { targetDates = []; }
        if (targetDates.length) {
          const rect = target.getBoundingClientRect();
          const dayOffset = Math.min(targetDates.length - 1, Math.max(0, Math.floor(((event.clientX - rect.left) / Math.max(rect.width, 1)) * targetDates.length)));
          showDropPreview(target.dataset.dropMachine, targetDates[dayOffset]);
        }
      });
      target.addEventListener('dragleave', event => { if (!target.contains(event.relatedTarget)) { target.classList.remove('tp-drop-over'); hideDropPreview(); } });
      target.addEventListener('drop', async event => {
        event.preventDefault(); target.classList.remove('tp-drop-over'); hideDropPreview();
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
        setStatus(`Przenoszę kafelek na ${target.dataset.dropMachine} od ${polishDate(values.forecast_start)} i aktualizuję kolejność…`);
        try { await postPlanChange(url, values, payload.source === 'block' ? payload.id : ''); }
        catch (error) { setStatus(error.message || 'Nie udało się przesunąć kafelka.'); }
      });
    }
    for (const target of document.querySelectorAll('[data-queue-return-drop]')) {
      if (target.dataset.returnDropBound === '1') continue;
      target.dataset.returnDropBound = '1';
      target.addEventListener('dragover', event => {
        if (!event.dataTransfer || ![...event.dataTransfer.types].includes('text/plain')) return;
        event.preventDefault(); event.dataTransfer.dropEffect = 'move'; target.classList.add('tp-queue-return-over');
      });
      target.addEventListener('dragleave', event => { if (!target.contains(event.relatedTarget)) target.classList.remove('tp-queue-return-over'); });
      target.addEventListener('drop', async event => {
        event.preventDefault(); target.classList.remove('tp-queue-return-over');
        let payload; try { payload = JSON.parse(event.dataTransfer.getData('text/plain')); } catch { return; }
        if (payload?.source !== 'block') return;
        if (payload.kind !== 'production') { setStatus('Do kolejki można cofnąć tylko kafelek produkcyjny.'); return; }
        if (payload.machine && (/^S[1-3]$/.test(payload.machine) ? 'snucie' : 'dziewiarska') !== target.dataset.queueReturnDrop) {
          setStatus('Cofnij kafelek do kolejki odpowiadającej jego maszynie.'); return;
        }
        if (!/^\d+$/.test(String(payload.version || ''))) return;
        const values = {
          csrf: document.querySelector('input[name="csrf"]')?.value || '',
          version: payload.version,
          return_week: document.querySelector('[data-queue-return-week]')?.dataset.queueReturnWeek || '',
        };
        setStatus('Cofam kafelek do kolejki…');
        try { await postPlanChange(`/testowe/plan-produkcji/bloki/${encodeURIComponent(payload.id)}/do-kolejki`, values); }
        catch (error) { setStatus(error.message || 'Nie udało się cofnąć kafelka do kolejki.'); }
      });
    }
    for (const target of document.querySelectorAll('[data-queue-trash]')) {
      if (target.dataset.trashDropBound === '1') continue;
      target.dataset.trashDropBound = '1';
      target.addEventListener('dragover', event => {
        if (!event.dataTransfer || ![...event.dataTransfer.types].includes('text/plain')) return;
        event.preventDefault(); event.dataTransfer.dropEffect = 'move'; target.classList.add('tp-trash-over');
      });
      target.addEventListener('dragleave', event => { if (!target.contains(event.relatedTarget)) target.classList.remove('tp-trash-over'); });
      target.addEventListener('drop', async event => {
        event.preventDefault(); target.classList.remove('tp-trash-over');
        let payload; try { payload = JSON.parse(event.dataTransfer.getData('text/plain')); } catch { return; }
        if (payload?.source !== 'queue' || !['dziewiarska', 'snucie'].includes(payload.type) || !/^\d+$/.test(String(payload.id || ''))) return;
        const values = { csrf: document.querySelector('input[name="csrf"]')?.value || '', confirm_delete: '1', return_week: document.querySelector('[data-queue-return-week]')?.dataset.queueReturnWeek || '' };
        setStatus(`Usuwam kafelek z kolejki ${payload.type === 'snucie' ? 'Snucie' : 'Dziewiarska'}…`);
        try { await postPlanChange(`/testowe/plan-produkcji/kolejka/${encodeURIComponent(payload.id)}/usun`, values); }
        catch (error) { setStatus(error.message || 'Nie udało się usunąć kafelka.'); }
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
    const queueAdd = event.target.closest('[data-plan-queue-add]');
    if (queueAdd) {
      const dialog = document.getElementById('tp-queue-dialog');
      const form = dialog?.querySelector('[data-plan-queue-form]');
      if (!dialog || !form) return;
      form.elements.queue_type.value = queueAdd.dataset.planQueueAdd || 'dziewiarska';
      syncQueuePicker(form);
      openPlanDialog(dialog, form.elements.title);
      return;
    }
    const deleteQueueButton = event.target.closest('[data-plan-queue-delete]');
    if (deleteQueueButton) {
      const dialog = document.getElementById('tp-queue-delete-dialog');
      const form = dialog?.querySelector('[data-plan-queue-delete-form]');
      const summary = dialog?.querySelector('[data-plan-queue-delete-summary]');
      if (!dialog || !form) return;
      form.action = `/testowe/plan-produkcji/kolejka/${encodeURIComponent(deleteQueueButton.dataset.queueId)}/usun`;
      if (summary) summary.textContent = `Czy usunąć „${deleteQueueButton.dataset.queueTitle || 'kafelek'}” z kolejki?`;
      openPlanDialog(dialog);
      return;
    }
    const weekCurrent = event.target.closest('[data-plan-week-current]');
    const weekDirection = event.target.closest('[data-plan-week-direction]');
    if (weekCurrent || weekDirection) {
      const state = event.target.closest('[data-plan-week-state]') || document.querySelector('[data-plan-week-state]');
      if (!state) return;
      const currentWeek = state.dataset.planWeekStart || state.dataset.planWeekMin;
      const target = weekCurrent ? state.dataset.planWeekMin : isoAddDays(currentWeek, Number(weekDirection.dataset.planWeekDirection) * 7);
      setPlanWeek(state, target, 'smooth');
      return;
    }
    const button = event.target.closest('[data-plan-add-machine]');
    if (!button) return;
    const dialog = document.querySelector('[data-plan-block-dialog]');
    const form = dialog?.querySelector('[data-plan-block-form]');
    if (!form) return;
    form.elements.machine.value = button.dataset.planAddMachine || '';
    form.elements.forecast_start.value = button.dataset.planAddStart || form.elements.forecast_start.value;
    syncBlockPicker(form);
    openPlanDialog(dialog, form.elements.title);
  });
  document.addEventListener('change', event => {
    const field = event.target;
    const blockForm = field.closest('[data-plan-block-form]');
    if (blockForm && (field.name === 'machine' || field.name === 'kind')) syncBlockPicker(blockForm);
  });
  document.querySelectorAll('[data-plan-grid][data-plan-scroll-to-week]').forEach(grid => {
    const region = grid.closest('[data-plan-live-region]');
    if (region) requestAnimationFrame(() => scrollGridToWeek(region, grid.dataset.planScrollToWeek, 'auto'));
  });
  bindPlanInteractions();
  bindPlanForms();
})();
