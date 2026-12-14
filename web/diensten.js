// Dashboard: eigen diensten met logo en url (compacte tegels)
(() => {
  let lijst = [];
  const SV = (p) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;
  const IC = { plus: SV('<path d="M12 5v14M5 12h14"/>'), bewerk: SV('<path d="M4 20h4L19 9l-4-4L4 16z"/>') };
  const ib = (naam, titel, klik) => { const b = el('button', 'ib'); b.type = 'button'; b.title = titel; b.setAttribute('aria-label', titel); b.innerHTML = IC[naam]; b.addEventListener('click', klik); return b; };
  const host = (u) => { try { return new URL(u).host; } catch { return u; } };

  async function haalDiensten() {
    try {
      const r = await fetch('/api/diensten');
      if (r.ok) { lijst = (await r.json()).diensten; if (!document.querySelector('dialog')) teken(); }
    } catch { /* volgende ronde opnieuw */ }
  }
  const stuurD = async (actie, data) => {
    const r = await fetch(`/api/diensten/${actie}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
    if (r.status === 401) return location.replace('/login');
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.fout || 'Dat is niet gelukt');
    lijst = d.diensten;
  };
  const lees = (bestand) => new Promise((ok, mis) => {
    const f = new FileReader();
    f.onload = () => ok(String(f.result).split(',')[1] || '');
    f.onerror = () => mis(new Error('Het logo kon niet worden gelezen'));
    f.readAsDataURL(bestand);
  });
  const logo = (x, klasse) => {
    if (x.logo) { const i = el('img', klasse); i.src = `/api/logo?id=${x.id}&v=${encodeURIComponent(x.logo)}`; i.alt = ''; return i; }
    return el('span', `${klasse} letter`, (x.naam[0] || '?').toUpperCase());
  };

  function formulier(x) {
    const bestand = el('input'); bestand.type = 'file'; bestand.accept = 'image/png,image/jpeg,image/webp,image/gif,image/svg+xml'; bestand.setAttribute('aria-label', 'Logo');
    const nieuwNaam = veld('naam', 'text', 'Naam'); const url = veld('url', 'text', 'Url, bijvoorbeeld http://192.168.2.61:8096');
    let weg = false;
    if (x) { nieuwNaam.value = x.naam; url.value = x.url; }
    const velden = [nieuwNaam, url, el('div', 'klein', 'Logo (png, jpg, webp, gif of svg, maximaal 300 kB)'), bestand];
    if (x && x.logo) { const w = vink('logo_weg', 'Logo verwijderen'); w.firstChild.addEventListener('change', (e) => { weg = e.target.checked; }); velden.push(w); }
    const d = venster(x ? 'Dienst wijzigen' : 'Dienst toevoegen', velden, {
      tekst: 'Opslaan',
      doe: async (g) => {
        const b = bestand.files[0];
        if (b && b.size > 300000) throw new Error('Het logo is te groot (maximaal 300 kB)');
        await stuurD(x ? 'wijzig' : 'nieuw', { id: x && x.id, naam: g.naam, url: g.url, logo: b ? await lees(b) : '', logo_weg: weg });
      },
    });
    if (x) {
      const verw = knop('Verwijderen', 'knop gevaar', async () => {
        if (!confirm(`${x.naam} van het dashboard halen?`)) return;
        try { await stuurD('verwijder', { id: x.id }); d.close(); teken(); } catch (e) { d.querySelector('.fout').textContent = e.message; }
      });
      d.querySelector('.knoppen').prepend(verw);
    }
  }

  window.haalDiensten = haalDiensten;
  let kaart = null, sleutel = '';
  window.dienstenKaart = () => {
    const nu = JSON.stringify(lijst);
    if (kaart && nu === sleutel) return kaart;   // zelfde element laten staan, zodat een klik niet verloren gaat bij het verversen
    sleutel = nu;
    const tegels = lijst.map((x) => {
      const a = el('a', 'dienst', logo(x, 'dlogo'), el('span', 'dtekst', el('b', '', x.naam), el('small', '', host(x.url))));
      a.href = x.url; a.target = '_blank'; a.rel = 'noopener';
      const w = ib('bewerk', `${x.naam} wijzigen`, (e) => { e.preventDefault(); e.stopPropagation(); formulier(x); });
      w.classList.add('dwijzig');
      return el('div', 'dwrap', a, w);
    });
    const kop = el('div', 'dkop', el('b', '', 'Diensten'), ib('plus', 'Dienst toevoegen', () => formulier(null)));
    kaart = el('div', 'kaart dkaart', kop, tegels.length ? el('div', 'dgrid', ...tegels) : el('div', 'klein', 'Nog geen diensten. Kies + om een dienst met logo en url toe te voegen.'));
    return kaart;
  };
  haalDiensten();
  setInterval(haalDiensten, 15000);
})();
