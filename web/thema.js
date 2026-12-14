(() => {
  const d = document.documentElement;
  const lees = () => { try { return localStorage.getItem('setos_thema') || 'auto'; } catch { return 'auto'; } };
  function zet(t) {
    if (t === 'auto') d.removeAttribute('data-theme'); else d.setAttribute('data-theme', t);
    try { localStorage.setItem('setos_thema', t); } catch { /* geen opslag */ }
    document.querySelectorAll('.thema button').forEach((b) => b.classList.toggle('on', b.dataset.t === t));
  }
  zet(lees());
  addEventListener('DOMContentLoaded', () => zet(lees()));
  addEventListener('click', (e) => { const b = e.target.closest('.thema button'); if (b) zet(b.dataset.t); });
})();
