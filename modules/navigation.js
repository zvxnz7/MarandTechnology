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
  { id: 'articles', label: 'Artykuły', href: '/articles' },
  { id: 'projects', label: 'Projekty / próby', href: '/projects' },
  { id: 'warehouse', label: 'MAGAZYN SUROWEJ', href: '/production', children: [
    { id: 'production', label: 'Stan bieżący', href: '/production' },
    { id: 'catalog', label: 'Wykaz sztuk', href: '/warehouse' },
    { id: 'shipments', label: 'Wysyłka', href: '/shipments' },
  ] },
  { id: 'yarn-warehouse', label: 'MAGAZYN PRZĘDZY', href: '/magazyn-przedzy' },
  { id: 'finishing', label: 'WYKAŃCZANIE', href: '/finishing/orders', children: [
    ...finishingLinks,
  ] },
  { id: 'sales', label: 'SPRZEDAŻ', href: '/sample-shipments', children: [
    { id: 'sample-shipments', label: 'Wysyłka próbek', href: '/sample-shipments' },
    { id: 'sales-quotes', label: 'Oferty cenowe', href: '/sales/quotes' },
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
navigation.finishingLinks = finishingLinks;
navigation.finishingCounts = finishingCounts;
module.exports = navigation;
