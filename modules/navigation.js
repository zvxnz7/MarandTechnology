'use strict';
// Future modules register their own navigation and route handler here.
// They share authentication, roles, database and the article catalog.
const finishingLinks = [
  { id: 'finishing-orders', label: 'Zlecenia/przyjęcia', href: '/finishing/orders' },
  { id: 'finishing-receipts', label: 'Rozliczenie przyjęć', href: '/finishing/receipts', badge: 'pms' },
  { id: 'finishing-lost', label: 'Zagubione/zniszczone', href: '/finishing/lost', badge: 'lost' },
  { id: 'finishing-recipes', label: 'Biblioteka receptur wykańczania', href: '/finishing/recipes' },
  { id: 'finishing-labels', label: 'Drukowanie etykiet', href: '/finishing/labels' },
];

function finishingCounts(db) {
  if (!db) return { pms: 0, lost: 0 };
  try {
    const pms = Number(db.prepare(`SELECT count(DISTINCT o.id) count FROM finishing_batches b JOIN finishing_orders o ON o.id=b.order_id LEFT JOIN finishing_settlements fs ON fs.batch_id=b.id WHERE o.order_type='raw_sale' AND o.status<>'cancelled' AND b.cancelled_at IS NULL AND (fs.status IS NULL OR fs.status<>'settled') AND ((b.closed_at IS NOT NULL AND EXISTS(SELECT 1 FROM finishing_receipts r WHERE r.batch_id=b.id)) OR (o.source_remainder_batch_id IS NOT NULL AND EXISTS(SELECT 1 FROM finishing_settlements x WHERE x.batch_id=b.id)))`).get()?.count || 0);
    const lost = Number(db.prepare("SELECT count(*) count FROM finishing_incidents WHERE auto_generated=1 AND incident_type='lost' AND found_at IS NULL AND settled_at IS NULL").get()?.count || 0);
    return { pms, lost };
  } catch {
    return { pms: 0, lost: 0 };
  }
}

const navigation = [
  { id: 'marand-ai', label: 'MARANDTECH AI', href: '/ai' },
  { id: 'production', label: 'PRODUKCJA', href: '/articles', children: [
    { id: 'articles', label: 'Artykuły', href: '/articles' },
    { id: 'projects', label: 'Projekty / próby', href: '/projects' },
  ] },
  { id: 'test-area', label: 'TESTOWE', roles: ['admin'], testOnly: true, children: [
    { id: 'test-production-plan', label: 'Plan produkcji', href: '/testowe/plan-produkcji', roles: ['admin'], testOnly: true },
  ] },
  { id: 'warehouse', label: 'MAGAZYN SUROWEJ', href: '/production', children: [
    { id: 'production', label: 'Stan bieżący', href: '/production' },
    { id: 'catalog', label: 'Wykaz sztuk', href: '/warehouse' },
    { id: 'shipments', label: 'Wysyłka', href: '/shipments' },
  ] },
  { id: 'yarn-warehouse', label: 'MAGAZYN PRZĘDZY', href: '/magazyn-przedzy?tab=stock', children: [
    { id: 'yarn-stock', label: 'Stany', href: '/magazyn-przedzy?tab=stock' },
    { id: 'yarn-orders', label: 'Zamówienia', href: '/magazyn-przedzy?tab=orders' },
    { id: 'yarn-deliveries', label: 'Dostawy', href: '/magazyn-przedzy?tab=deliveries' },
    { id: 'yarn-moves', label: 'Wydania', href: '/magazyn-przedzy?tab=moves' },
    { id: 'yarn-wyklejki', label: 'Wyklejki', href: '/magazyn-przedzy/wyklejki' },
  ] },
  { id: 'finishing', label: 'WYKAŃCZANIE', href: '/finishing/orders', children: [
    ...finishingLinks,
  ] },
  { id: 'sales', label: 'SPRZEDAŻ', href: '/sample-shipments', children: [
    { id: 'sample-shipments', label: 'Wysyłka próbek', href: '/sample-shipments' },
    { id: 'sales-quotes', label: 'Oferty cenowe', href: '/sales/quotes' },
    { id: 'sales-clients', label: 'Klienci', href: '/sales/clients' },
    { id: 'sales-quote-folder', label: 'Folder ofert PDF', href: '/sales/quotes/folder', topOnly: true },
  ] },
  { id: 'settings', label: 'USTAWIENIA', children: [
    { id: 'users', label: 'Użytkownicy i dostęp', href: '/admin/users', roles: ['admin'] },
    { id: 'libraries', label: 'Biblioteki', href: '/settings/libraries', roles: ['admin','approver'] },
    { id: 'archive', label: 'Archiwum · 30 dni', href: '/archive' },
    { id: 'import', label: 'Import danych', href: '/admin/import', roles: ['admin'] },
    { id: 'article-merge', label: 'Scalanie artykułów', href: '/admin/article-merge', roles: ['admin'] },
    { id: 'github-update', label: 'Aktualizacje GitHub', href: '/admin/update', roles: ['admin'] },
  ] },
  { id: 'local-connection', label: 'Połączenie z panelem lokalnym', href: '/production/connection' },
];

navigation.rawWarehouseTabs = function rawWarehouseTabs(pathname) {
  const links=navigation.find(item=>item.id==='warehouse').children;
  if(!links.some(item=>item.href===pathname))return '';
  return '<nav class="module-tabs" aria-label="Magazyn surowej">'+links.map(item=>
    `<a href="${item.href}" class="${item.href===pathname?'selected':''}" ${item.href===pathname?'aria-current="page"':''}>${item.label}</a>`
  ).join('')+'</nav>';
};
navigation.salesTabs = function salesTabs(pathname) {
  const links=navigation.find(item=>item.id==='sales').children;
  if(!links.some(item=>item.href===pathname))return '';
  return '<nav class="module-tabs" aria-label="Sprzedaż">'+links.map(item=>
    `<a href="${item.href}" class="${item.href===pathname?'selected':''}" ${item.href===pathname?'aria-current="page"':''}>${item.label}</a>`
  ).join('')+'</nav>';
};
navigation.visible = function visible(item,user){
  const access=require('./access-policy');
  return (!item.testOnly||process.env.MARAND_TEST_MODE==='1')&&(!item.roles||item.roles.includes(user?.role))&&access.permits(user,access.required(item.href||''));
};
navigation.productionTabs = function productionTabs(pathname,user){
  const links=navigation.find(item=>item.id==='production').children;
  const active=links.find(item=>pathname===item.href||pathname.startsWith(item.href+'/'));
  if(!active)return '';
  return '<nav class="module-tabs" aria-label="Produkcja">'+links.filter(item=>navigation.visible(item,user)).map(item=>
    `<a href="${item.href}" class="${item===active?'selected':''}" ${item===active?'aria-current="page"':''}>${item.label}</a>`
  ).join('')+'</nav>';
};
navigation.modulePresentation={
  production:{description:'Kartoteka artykułów, projekty i próby.',icon:'<path d="M3 21V10l6 3V8l6 3V4h5l1 17z"/><path d="M7 17h2m4 0h2m3 0h2"/>'},
  warehouse:{description:'Stany surowej, wykaz sztuk i wysyłki.',icon:'<path d="M3 9l9-6 9 6v12H3z"/><path d="M7 21V11h10v10M7 15h10m-10 3h10"/>'},
  'yarn-warehouse':{description:'Przędza, zamówienia, dostawy i stany.',icon:'<path d="M7 3h10l-2 4 2 10 2 4H5l2-4L9 7zM7 3v2h10V3M7 17h10M9 8l6 2m-7 1 8 3m-8 0 8 3"/>'},
  finishing:{description:'Zlecenia, przyjęcia i receptury wykańczania.',icon:'<path d="M3 8c3-4 5 4 9 0s6 4 9 0M3 13c3-4 5 4 9 0s6 4 9 0M3 18c3-4 5 4 9 0s6 4 9 0"/>'},
  sales:{description:'Wysyłka próbek i oferty cenowe.',icon:'<path d="M3 5h12l6 6-10 10-8-8z"/><circle cx="8" cy="9" r="1.5"/>'},
  'marand-ai':{description:'Asystent i baza wiedzy MarandTech.',icon:'<rect x="5" y="6" width="14" height="14" rx="3"/><path d="M12 3v3M2 12h3m14 0h3M8 15h8"/><circle cx="9" cy="11" r="1"/><circle cx="15" cy="11" r="1"/>'},
  settings:{description:'Biblioteki, archiwum i ustawienia programu.',icon:'<path d="M4 6h16M4 12h16M4 18h16"/><circle cx="9" cy="6" r="2"/><circle cx="15" cy="12" r="2"/><circle cx="10" cy="18" r="2"/>'},
  'local-connection':{description:'Połączenie z lokalnym panelem produkcji.',icon:'<rect x="3" y="4" width="7" height="7" rx="1"/><rect x="14" y="13" width="7" height="7" rx="1"/><path d="M10 7h5a3 3 0 013 3v3M14 17H9a3 3 0 01-3-3v-3"/>'},
};
navigation.moduleIcon=function moduleIcon(id){
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${navigation.modulePresentation[id]?.icon||''}</svg>`;
};
navigation.finishingLinks = finishingLinks;
navigation.finishingCounts = finishingCounts;
module.exports = navigation;
