const $ = (i) => document.getElementById(i);
fetch('/api/versie').then((r) => r.json()).then((j) => { $('versie').textContent = j.versie; });
$('f').addEventListener('submit', async (e) => {
  e.preventDefault(); $('fout').textContent = '';
  try {
    const r = await fetch('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ gebruiker: $('g').value, wachtwoord: $('w').value }) });
    if (!r.ok) throw new Error((await r.json()).fout);
    location.replace('/');
  } catch (er) { $('fout').textContent = er.message; }
});
