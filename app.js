(() => {
  'use strict';

  const GUN = ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'];
  const AY = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
  const KAT = { ders: 'Ders', spor: 'Spor', ingilizce: 'İngilizce', sistem: 'Sistem', checkin: 'Check-in' };
  const EMOJI = { yapti: '✅', yarim: '🟡', yapamadi: '❌' };
  const ETIKET = { yapti: 'Yaptım', yarim: 'Yarım', yapamadi: 'Yapamadım' };
  const IKON = { ders: '📚', spor: '🏋️', ingilizce: '🗣️', sistem: '⚙️', checkin: '📝' };
  const LOGKEY = 'odak-log-v1';
  const PLANKEY = 'odak-plan-v1';
  const TABS = ['simdi', 'bugun', 'hafta', 'plan'];

  let plan = loadPlan();
  let log = loadLog();
  let tab = 'simdi';

  const $ = (id) => document.getElementById(id);
  const pad = (n) => String(n).padStart(2, '0');
  const ds = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* ---------- depolama (sadece bu cihaz) ---------- */
  function loadLog() {
    try { return JSON.parse(localStorage.getItem(LOGKEY)) || {}; } catch (e) { return {}; }
  }
  function saveLog() {
    try { localStorage.setItem(LOGKEY, JSON.stringify(log)); } catch (e) { /* ignore */ }
  }
  function loadPlan() {
    try {
      const p = JSON.parse(localStorage.getItem(PLANKEY));
      if (p && p.gunler) return p;
    } catch (e) { /* ignore */ }
    return { gunler: {}, guncelleme: '' };
  }
  function savePlan() {
    try { localStorage.setItem(PLANKEY, JSON.stringify(plan)); } catch (e) { /* ignore */ }
  }

  /* ---------- yardımcılar ---------- */
  function at(dateStr, hhmm) {
    const [y, m, d] = dateStr.split('-').map(Number);
    const [h, mi] = hhmm.split(':').map(Number);
    return new Date(y, m - 1, d, h, mi, 0);
  }
  const dayOf = (dateStr) => plan.gunler[dateStr] || null;
  const sorted = (day) => ((day && day.bloklar) || []).slice().sort((a, b) => a.bas.localeCompare(b.bas));
  const key = (date, b) => `${date}_${b.id}`;

  function fmtDur(ms) {
    const m = Math.max(0, Math.round(ms / 60000));
    const h = Math.floor(m / 60);
    const r = m % 60;
    if (h && r) return `${h} sa ${r} dk`;
    if (h) return `${h} sa`;
    return `${r} dk`;
  }

  /* ---------- plan doğrulama ---------- */
  function normalizePlan(raw) {
    const gunler = raw && raw.gunler ? raw.gunler : raw;
    if (!gunler || typeof gunler !== 'object' || Array.isArray(gunler)) {
      throw new Error('Plan biçimi tanınmadı: "gunler" alanı yok.');
    }
    const out = {};
    let nBlok = 0;
    for (const [date, day] of Object.entries(gunler)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error(`Geçersiz tarih: ${date}`);
      if (!day || !Array.isArray(day.bloklar)) throw new Error(`${date}: "bloklar" listesi yok`);
      const ids = new Set();
      const bl = day.bloklar.map((b, i) => {
        if (!b || !/^\d{2}:\d{2}$/.test(b.bas || '') || !/^\d{2}:\d{2}$/.test(b.bit || '')) {
          throw new Error(`${date} blok ${i + 1}: saat SS:DD biçiminde olmalı`);
        }
        if (!b.baslik) throw new Error(`${date} blok ${i + 1}: başlık yok`);
        const id = String(b.id != null ? b.id : i + 1);
        if (ids.has(id)) throw new Error(`${date}: aynı id iki kez kullanılmış (${id})`);
        ids.add(id);
        return {
          id, bas: b.bas, bit: b.bit, kat: KAT[b.kat] ? b.kat : 'ders', baslik: String(b.baslik),
          detay: b.detay ? String(b.detay) : '', neden: b.neden ? String(b.neden) : '', opsiyonel: !!b.opsiyonel,
        };
      });
      out[date] = { yer: day.yer ? String(day.yer) : '', tip: day.tip === 'hafif' ? 'hafif' : 'agir', bloklar: bl };
      nBlok += bl.length;
    }
    return { gunler: out, nGun: Object.keys(out).length, nBlok };
  }

  function parseKod(text) {
    const t = String(text || '');
    const i = t.indexOf('{');
    const j = t.lastIndexOf('}');
    if (i < 0 || j < i) throw new Error('Süslü parantezli plan kodu bulunamadı.');
    return JSON.parse(t.slice(i, j + 1));
  }

  function mesaj(txt, ok) {
    const el = $('mesaj');
    el.textContent = txt;
    el.className = 'msg ' + (ok ? 'ok' : 'err');
  }

  function planYukle() {
    try {
      const r = normalizePlan(parseKod($('kod').value));
      Object.assign(plan.gunler, r.gunler);
      // 21 günden eski günleri temizle
      const sinir = new Date();
      sinir.setDate(sinir.getDate() - 21);
      for (const k of Object.keys(plan.gunler)) if (k < ds(sinir)) delete plan.gunler[k];
      plan.guncelleme = new Date().toLocaleString('tr-TR');
      savePlan();
      $('kod').value = '';
      mesaj(`✓ ${r.nGun} gün, ${r.nBlok} blok yüklendi.`, true);
      render();
    } catch (e) {
      mesaj(`Yüklenemedi: ${e.message}`, false);
    }
  }

  /* ---------- takvim dosyası (.ics) ---------- */
  const icsEsc = (s) => String(s == null ? '' : s)
    .replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

  function icsFold(line) {
    const enc = new TextEncoder();
    const out = [];
    let cur = '';
    let bytes = 0;
    for (const ch of line) {
      const b = enc.encode(ch).length;
      if (bytes + b > 75) { out.push(cur); cur = ' ' + ch; bytes = 1 + b; } else { cur += ch; bytes += b; }
    }
    out.push(cur);
    return out.join('\r\n');
  }

  function icsUret() {
    const bugun = ds(new Date());
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
    const yerel = (date, hhmm) => `${date.replace(/-/g, '')}T${hhmm.replace(':', '')}00`;
    const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Odak//TR//EN', 'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH', 'X-WR-CALNAME:Odak'];
    let n = 0;
    for (const date of Object.keys(plan.gunler).sort()) {
      if (date < bugun) continue;
      for (const b of sorted(plan.gunler[date])) {
        const baslik = `${IKON[b.kat] || ''} ${b.baslik}${b.opsiyonel ? ' (opsiyonel)' : ''}`.trim();
        const aciklama = [b.detay, b.neden ? `Neden: ${b.neden}` : ''].filter(Boolean).join('\n\n');
        lines.push(
          'BEGIN:VEVENT', `UID:${date}-${b.id}@odak`, `DTSTAMP:${stamp}`,
          `DTSTART:${yerel(date, b.bas)}`, `DTEND:${yerel(date, b.bit)}`,
          `SUMMARY:${icsEsc(baslik)}`, `DESCRIPTION:${icsEsc(aciklama)}`,
          'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsEsc(baslik)}`, 'TRIGGER:-PT10M', 'END:VALARM',
          'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsEsc(baslik)}`, 'TRIGGER:PT0M', 'END:VALARM',
          'END:VEVENT'
        );
        n++;
      }
    }
    lines.push('END:VCALENDAR');
    return n ? lines.map(icsFold).join('\r\n') + '\r\n' : null;
  }

  async function takvimPaylas() {
    const ics = icsUret();
    if (!ics) { toast('Bugünden sonra blok yok'); return; }
    const file = new File([ics], 'odak-plan.ics', { type: 'text/calendar' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: 'Odak planı' }); return; } catch (e) {
        if (e && e.name === 'AbortError') return;
      }
    }
    const url = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'odak-plan.ics';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  /* ---------- ekranlar ---------- */
  function durumDugmeleri(date, b) {
    const st = log[key(date, b)];
    return ['yapti', 'yarim', 'yapamadi'].map((k) =>
      `<button class="d ${st === k ? 'on' : ''}" data-set="${date}|${b.id}|${k}">${EMOJI[k]} ${ETIKET[k]}</button>`
    ).join('');
  }

  function blokKart(date, b, now, aktif) {
    const s = at(date, b.bas);
    const e = at(date, b.bit);
    let sayac = '';
    let bar = '';
    if (aktif) {
      const p = Math.min(100, Math.max(0, ((now - s) / (e - s)) * 100));
      sayac = `<div class="sayac">${fmtDur(e - now)} kaldı</div>`;
      bar = `<div class="bar"><i style="width:${p}%"></i></div>`;
    }
    return `<div class="card blok k-${esc(b.kat)}">
      <div class="ust"><span class="etiket">${esc(KAT[b.kat] || '')}${b.opsiyonel ? ' · opsiyonel' : ''}</span>
      <span class="saatler">${esc(b.bas)}–${esc(b.bit)}</span></div>
      <h2>${esc(b.baslik)}</h2>${sayac}${bar}
      ${b.detay ? `<p>${esc(b.detay)}</p>` : ''}
      ${b.neden ? `<p class="neden"><b>Neden:</b> ${esc(b.neden)}</p>` : ''}
      <div class="dugmeler">${durumDugmeleri(date, b)}</div></div>`;
  }

  function renderSimdi(now, today) {
    const el = $('simdi');
    const day = dayOf(today);
    const blocks = sorted(day);
    if (!day || !blocks.length) {
      el.innerHTML = `<div class="card bos"><div class="etiket">Plan yok</div>
        <h2>Bugün için plan yok</h2>
        <p>Claude'dan plan kodunu al, Plan sekmesine yapıştırıp yükle.</p></div>`;
      return;
    }
    const cur = blocks.find((b) => at(today, b.bas) <= now && now < at(today, b.bit));
    const next = blocks.find((b) => at(today, b.bas) > now);
    let html = `<div class="gun-etiket">${day.yer ? `<span class="chip">${esc(day.yer)}</span>` : ''}
      <span class="chip ${day.tip === 'hafif' ? 'hafif' : 'agir'}">${day.tip === 'hafif' ? 'Hafif gün' : 'Ağır gün'}</span></div>`;
    if (cur) {
      html += blokKart(today, cur, now, true);
      if (next) html += `<div class="ozet">Sıradaki: ${esc(next.bas)} · ${esc(next.baslik)}</div>`;
    } else if (next) {
      html += `<div class="card bos"><div class="etiket">Şu an boş</div>
        <h2>Sıradaki ${fmtDur(at(today, next.bas) - now)} sonra</h2></div>`;
      html += blokKart(today, next, now, false);
    } else {
      const done = blocks.filter((b) => log[key(today, b)] === 'yapti').length;
      html += `<div class="card bos"><div class="etiket">Bugünlük bitti</div>
        <h2>${done}/${blocks.length} blok tamamlandı</h2>
        <p>Bugün sekmesinden eksik işaretleri düzelt, sonra günü kopyalayıp Claude'a yapıştır.</p></div>
        <button class="kopya" data-copy="${today}">📋 Günü kopyala</button>`;
    }
    el.innerHTML = html;
  }

  function renderBugun(now, today) {
    const el = $('bugun');
    const blocks = sorted(dayOf(today));
    if (!blocks.length) {
      el.innerHTML = '<div class="card bos"><h2>Bugün için plan yok</h2></div>';
      return;
    }
    const done = blocks.filter((b) => log[key(today, b)] === 'yapti').length;
    let html = `<div class="ozet">${done}/${blocks.length} tamamlandı</div>`;
    for (const b of blocks) {
      const st = log[key(today, b)];
      const s = at(today, b.bas);
      const e = at(today, b.bit);
      const cls = `${s <= now && now < e ? 'simdi' : ''} ${e <= now ? 'gecti' : ''}`;
      html += `<div class="satir k-${esc(b.kat)} ${cls}">
        <div class="sol"><span class="saat">${esc(b.bas)}–${esc(b.bit)}</span>
        <span class="baslik">${esc(b.baslik)}${b.opsiyonel ? ' <em>(opsiyonel)</em>' : ''}</span></div>
        <div class="mini">${['yapti', 'yarim', 'yapamadi'].map((k) =>
          `<button class="m ${st === k ? 'on' : ''}" data-set="${today}|${b.id}|${k}" aria-label="${ETIKET[k]}">${EMOJI[k]}</button>`
        ).join('')}</div></div>`;
    }
    html += `<button class="kopya" data-copy="${today}">📋 Günü kopyala (Claude'a yapıştır)</button>`;
    el.innerHTML = html;
  }

  function renderHafta(now) {
    const el = $('hafta');
    let html = '';
    for (let i = 0; i < 7; i++) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
      const k = ds(d);
      const day = dayOf(k);
      const blocks = sorted(day);
      html += `<div class="card hgun"><h3>${GUN[d.getDay()]} ${d.getDate()} ${AY[d.getMonth()]}`;
      if (day) {
        html += `${day.yer ? `<span class="chip">${esc(day.yer)}</span>` : ''}
          <span class="chip ${day.tip === 'hafif' ? 'hafif' : 'agir'}">${day.tip === 'hafif' ? 'Hafif' : 'Ağır'}</span>`;
      }
      html += '</h3>';
      if (blocks.length) {
        html += '<ul>' + blocks.map((b) =>
          `<li><span>${esc(b.bas)}</span>${esc(b.baslik)}${b.opsiyonel ? ' (opsiyonel)' : ''}</li>`).join('') + '</ul>';
      } else {
        html += '<div class="yok">Plan yok</div>';
      }
      html += '</div>';
    }
    html += `<div class="alt">Son yükleme: ${esc(plan.guncelleme || 'henüz yok')}</div>`;
    el.innerHTML = html;
  }

  function render() {
    const now = new Date();
    const today = ds(now);
    $('tarih').textContent = `${GUN[now.getDay()]}, ${now.getDate()} ${AY[now.getMonth()]}`;
    $('saat').textContent = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
    renderSimdi(now, today);
    renderBugun(now, today);
    renderHafta(now);
    for (const t of TABS) $(t).classList.toggle('on', t === tab);
    document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
  }

  /* ---------- kopyalanan metinler ---------- */
  function ozetMetni(date) {
    const day = dayOf(date);
    const blocks = sorted(day);
    const d = at(date, '00:00');
    let t = `GÜNLÜK ÖZET - ${date} (${GUN[d.getDay()]}${day && day.yer ? ', ' + day.yer : ''})\n`;
    for (const b of blocks) {
      const st = log[key(date, b)];
      t += `${st ? EMOJI[st] : '⬜'} ${b.bas}-${b.bit} ${b.baslik}${b.opsiyonel ? ' (opsiyonel)' : ''}\n`;
    }
    const done = blocks.filter((b) => log[key(date, b)] === 'yapti').length;
    t += `Tamamlanan: ${done}/${blocks.length}\nNot (kendi cümlenle ekle): `;
    return t;
  }

  function haftaMetni() {
    const now = new Date();
    let t = 'HAFTALIK ÖZET\n';
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      const k = ds(d);
      const day = dayOf(k);
      if (!day) continue;
      const bl = sorted(day);
      const done = bl.filter((b) => log[key(k, b)] === 'yapti').length;
      t += `${k} ${GUN[d.getDay()]}${day.yer ? ' (' + day.yer + ')' : ''}: ${done}/${bl.length}\n`;
      for (const b of bl) {
        const st = log[key(k, b)];
        if (st !== 'yapti') t += `   ${st ? EMOJI[st] : '⬜'} ${b.bas} ${b.baslik}\n`;
      }
    }
    t += 'Not (kendi cümlenle ekle): ';
    return t;
  }

  function toast(msg) {
    let el = document.querySelector('.toast');
    if (!el) {
      el = document.createElement('div');
      el.className = 'toast';
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.classList.add('on');
    setTimeout(() => el.classList.remove('on'), 2000);
  }

  async function kopyala(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (e) {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand('copy');
        ta.remove();
        return ok;
      } catch (e2) {
        return false;
      }
    }
  }

  /* ---------- olaylar ---------- */
  document.addEventListener('click', async (ev) => {
    const t = ev.target.closest('button');
    if (!t) return;
    if (t.dataset.tab) {
      tab = t.dataset.tab;
      render();
    } else if (t.dataset.set) {
      const [date, id, val] = t.dataset.set.split('|');
      const k = `${date}_${id}`;
      if (log[k] === val) delete log[k]; else log[k] = val;
      saveLog();
      render();
    } else if (t.dataset.copy) {
      const ok = await kopyala(ozetMetni(t.dataset.copy));
      toast(ok ? "Kopyalandı, Claude'a yapıştır" : 'Kopyalanamadı');
    } else if (t.dataset.act === 'yapistir') {
      try {
        $('kod').value = await navigator.clipboard.readText();
        mesaj('Yapıştırıldı. Şimdi "Yükle"ye bas.', true);
      } catch (e) {
        mesaj('Pano okunamadı. Kutuya uzun basıp "Yapıştır"ı seç.', false);
      }
    } else if (t.dataset.act === 'yukle') {
      planYukle();
    } else if (t.dataset.act === 'takvim') {
      takvimPaylas();
    } else if (t.dataset.act === 'hafta-kopya') {
      const ok = await kopyala(haftaMetni());
      toast(ok ? "Kopyalandı, Claude'a yapıştır" : 'Kopyalanamadı');
    } else if (t.dataset.act === 'sil') {
      if (window.confirm('Plan ve tüm işaretler bu telefondan silinsin mi?')) {
        plan = { gunler: {}, guncelleme: '' };
        log = {};
        try { localStorage.removeItem(PLANKEY); localStorage.removeItem(LOGKEY); } catch (e) { /* ignore */ }
        mesaj('Silindi.', true);
        render();
      }
    }
  });

  setInterval(render, 15000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) render(); });
  render();

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(() => { /* ignore */ });
  }
})();
