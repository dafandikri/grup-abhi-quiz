const group = new URLSearchParams(location.search).get('group') === 'babi' ? 'babi' : 'abhi';
document.body.dataset.group = group;
document.getElementById('group-' + group).setAttribute('aria-current', 'page');

if (group === 'babi') {
  // Retired invitation and challenge links must not unlock a game.
  if (location.hash) history.replaceState(null, '', location.pathname + location.search);
  document.title = 'Grup Babi · Lagi disiapin';
  document.body.dataset.screen = 'maintenance';
  document.getElementById('view-maintenance').hidden = false;
  document.querySelector('#brand strong').textContent = 'BABI';
  document.getElementById('brand').setAttribute('aria-label', 'Kembali ke Grup Abhi');
  document.querySelector('.top-nav').hidden = true;
  document.querySelector('.site-footer span').textContent = 'Grup Abhi × Grup Babi';
  document.getElementById('brand').addEventListener('click', () => location.assign('?group=abhi'));
} else {
  await import('./app.js?v=3');
}
