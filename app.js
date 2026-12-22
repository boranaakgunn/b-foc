(() => {
  'use strict';
  // Kişisel veri bu dosyada YOK. Plan, geçmiş, devirler sadece bu cihazın localStorage'ında durur.
  const K_PLAN = 'odak-plan-v1';   // v2 ile aynı anahtar: eski veri otomatik taşınır
  const K_LOG = 'odak-log-v1';
  const K_ST = 'odak-v3-state';
  const GUN = ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'];
  const GUN3 = ['Paz', 'Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt'];
  const AY = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
  const KAT = { ders: 'Ders', spor: 'Spor', ingilizce: 'İngilizce', sistem: 'Sistem', checkin: 'Check-in' };
  const SPOR_HEDEF = 3;
  const DEVIR_UYARI = 480; // dakika
  const TEKRAR_GUN = [3, 10];

  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = (n) => String(n).padStart(2, '0');
  const iso = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const bugunIso = () => iso(new Date());
  const dateOf = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const gunFark = (a, b) => Math.round((dateOf(b) - dateOf(a)) / 86400000);
  const toDk = (s) => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };
  const sureDk = (b) => Math.max(0, toDk(b.bit) - toDk(b.bas));
  const sa = (dk) => { dk = Math.round(dk); const h = Math.floor(dk / 60), m = dk % 60; return h ? (m ? `${h} sa ${m} dk` : `${h} sa`) : `${m} dk`; };
  const saOndalik = (dk) => (Math.round(dk / 6) / 10).toString().replace('.', ',');
  const gunAdi = (d) => GUN[dateOf(d).getDay()];
  const kisaTarih = (d) => { const x = dateOf(d); return `${x.getDate()} ${AY[x.getMonth()].slice(0, 3)} ${GUN3[x.getDay()]}`; };
  const uzunTarih = (d) => { const x = dateOf(d); return `${x.getDate()} ${AY[x.getMonth()]} ${GUN[x.getDay()]}`; };
  const haftaBas = (d) => { const x = dateOf(d); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return iso(x); };
  const gunEkle = (d, n) => { const x = dateOf(d); x.setDate(x.getDate() + n); return iso(x); };

  const load = (k, def) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : def; } catch (e) { return def; } };
  const kaydet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } };

  // ---------- durum ----------
  let plan = load(K_PLAN, null);
  if (!plan || typeof plan !== 'object' || !plan.gunler) plan = { gunler: {} };
  let log = load(K_LOG, {});
  let st = load(K_ST, null);
  if (!st || typeof st !== 'object') st = {};
  st.v = 3;
  st.dersler = st.dersler || {};
  st.gecmis = st.gecmis || {};
  st.cozum = st.cozum || {};
  st.ekstra = st.ekstra || [];
  st.hatalar = st.hatalar || [];
  let persistDurumu = '';

  const saveAll = () => { kaydet(K_PLAN, plan); kaydet(K_LOG, log); kaydet(K_ST, st); };

  // ---------- yardımcılar ----------
  const dersOf = (b) => {
    if (b.ders) return String(b.ders).toLowerCase();
    const m = /^(CN|OS|OOP|ADS)\b/i.exec(b.baslik || '');
    return m ? m[1].toLowerCase() : null;
  };
  const dersAd = (k) => (st.dersler[k] && st.dersler[k].ad) || (k ? k.toUpperCase() : 'Ders');
  const durumOf = (d, id) => log[d + '_' + id] || null;
  const arr = (x) => (x == null ? [] : Array.isArray(x) ? x : [x]);

  // Biten günleri geçmişe kalıcı yaz
  function gunleriKapat() {
    const t = bugunIso();
    let degisti = false;
    for (const d of Object.keys(plan.gunler)) {
      if (d >= t || st.gecmis[d]) continue;
      const g = plan.gunler[d];
      const bl = (g.bloklar || []).map((b) => {
        const v = durumOf(d, b.id);
        return {
          id: String(b.id), bas: b.bas, bit: b.bit, kat: b.kat, ders: dersOf(b), konu: b.konu || null,
          baslik: b.baslik, dk: sureDk(b), opsiyonel: !!b.opsiyonel, devir: b.devir || null,
          durum: v === 'yapti' || v === 'yarim' || v === 'yapamadi' ? v : 'yok',
        };
      });
      st.gecmis[d] = { yer: g.yer || '', tip: g.tip || '', bloklar: bl };
      for (const b of bl) {
        if (b.durum === 'yapti') for (const k of arr(b.devir)) st.cozum[k] = { durum: 'yapti', tarih: d };
      }
      degisti = true;
    }
    if (degisti) saveAll();
  }

  // Bugünün canlı verisi veya kapanmış günün kaydı
  function gunVeri(d) {
    if (st.gecmis[d]) return st.gecmis[d];
    const g = plan.gunler[d];
    if (!g) return null;
    return {
      yer: g.yer || '', tip: g.tip || '',
      bloklar: (g.bloklar || []).map((b) => ({
        id: String(b.id), bas: b.bas, bit: b.bit, kat: b.kat, ders: dersOf(b), konu: b.konu || null,
        baslik: b.baslik, dk: sureDk(b), opsiyonel: !!b.opsiyonel, devir: b.devir || null,
        durum: durumOf(d, b.id) || 'yok',
      })),
    };
  }
  const tumGunler = () => {
    const s = new Set([...Object.keys(st.gecmis), ...Object.keys(plan.gunler)]);
    return [...s].sort();
  };

  function devirSayilir(key) {
    const t = bugunIso();
    const g = plan.gunler[t];
    if (!g) return false;
    return (g.bloklar || []).some((b) => arr(b.devir).includes(key) && durumOf(t, b.id) === 'yapti');
  }

  function devirler() {
    const t = bugunIso();
    const out = [];
    for (const d of Object.keys(st.gecmis).sort()) {
      for (const b of st.gecmis[d].bloklar) {
        if (b.durum === 'yapti') continue;
        if (b.kat !== 'ders' && b.kat !== 'ingilizce') continue;
        if (b.opsiyonel && b.durum !== 'yarim') continue;
        const key = d + '_' + b.id;
        if (st.cozum[key]) continue;
        const yas = gunFark(d, t);
        if (b.kat === 'ingilizce' && yas > 1) continue; // İngilizce en fazla 1 gün borç
        if (devirSayilir(key)) continue;
        out.push({ key, date: d, yas, kat: b.kat, ders: b.ders, konu: b.konu, baslik: b.baslik, dk: b.durum === 'yarim' ? Math.ceil(b.dk / 2) : b.dk, yarim: b.durum === 'yarim' });
      }
    }
    return out;
  }

  // Dakika defteri: ders -> dk, ingilizce, spor
  function defter() {
    const m = {};
    const ekle = (anahtar, dk) => { if (anahtar) m[anahtar] = (m[anahtar] || 0) + dk; };
    const say = (bl) => {
      for (const b of bl) {
        const dk = b.durum === 'yapti' ? b.dk : b.durum === 'yarim' ? b.dk / 2 : 0;
        if (!dk) continue;
        if (b.kat === 'ders') ekle(b.ders || '?', dk);
        else if (b.kat === 'ingilizce') ekle('_ing', dk);
        else if (b.kat === 'spor') ekle('_spor', dk);
      }
    };
    for (const d of tumGunler()) { const v = gunVeri(d); if (v) say(v.bloklar); }
    for (const e of st.ekstra) {
      if (e.kat === 'ders') ekle(e.ders || '?', e.dk);
      else if (e.kat === 'ingilizce') ekle('_ing', e.dk);
      else if (e.kat === 'spor') ekle('_spor', e.dk);
    }
    return m;
  }

  // Gün -> dakika (bir kategori için)
  function gunDakika(kat) {
    const m = {};
    for (const d of tumGunler()) {
      const v = gunVeri(d);
      if (!v) continue;
      for (const b of v.bloklar) {
        if (b.kat !== kat) continue;
        const dk = b.durum === 'yapti' ? b.dk : b.durum === 'yarim' ? b.dk / 2 : 0;
        if (dk) m[d] = (m[d] || 0) + dk;
      }
    }
    for (const e of st.ekstra) if (e.kat === kat) m[e.tarih] = (m[e.tarih] || 0) + e.dk;
    return m;
  }

  // ---------- plan kodu ----------
  const rxTarih = /^\d{4}-\d{2}-\d{2}$/;
  const rxSaat = /^([01]\d|2[0-3]):[0-5]\d$/;
  function parseKod(txt) {
    const a = txt.indexOf('{'), b = txt.lastIndexOf('}');
    if (a < 0 || b <= a) throw new Error('Süslü parantezli plan kodu bulunamadı.');
    let o;
    try { o = JSON.parse(txt.slice(a, b + 1)); } catch (e) { throw new Error('Kod okunamadı (JSON hatası): ' + e.message); }
    return o;
  }
  function normalize(o) {
    if (!o || typeof o !== 'object') throw new Error('Plan kodu bir nesne olmalı.');
    const out = { dersler: {}, gunler: {} };
    if (o.dersler != null) {
      if (typeof o.dersler !== 'object') throw new Error('"dersler" bir nesne olmalı.');
      for (const [k, v] of Object.entries(o.dersler)) {
        if (!v || typeof v !== 'object') throw new Error(`dersler.${k} geçersiz.`);
        const konular = [];
        const ids = new Set();
        for (const kn of arr(v.konular)) {
          if (!kn || !kn.id || !kn.ad) throw new Error(`dersler.${k}: her konuda id ve ad olmalı.`);
          if (ids.has(String(kn.id))) throw new Error(`dersler.${k}: tekrar eden konu id: ${kn.id}`);
          ids.add(String(kn.id));
          const du = kn.durum || 'yok';
          if (!['yok', 'devam', 'bitti'].includes(du)) throw new Error(`dersler.${k}.${kn.id}: durum yok/devam/bitti olmalı.`);
          konular.push({ id: String(kn.id), ad: String(kn.ad), durum: du, bitti: kn.bitti && rxTarih.test(kn.bitti) ? kn.bitti : null });
        }
        out.dersler[String(k).toLowerCase()] = { ad: v.ad ? String(v.ad) : null, hedef: typeof v.hedef === 'number' ? v.hedef : null, konular };
      }
    }
    const g = o.gunler;
    if (!g || typeof g !== 'object' || !Object.keys(g).length) { if (!Object.keys(out.dersler).length) throw new Error('"gunler" veya "dersler" bulunamadı.'); return out; }
    for (const [d, v] of Object.entries(g)) {
      if (!rxTarih.test(d) || isNaN(dateOf(d))) throw new Error(`Geçersiz tarih: ${d}`);
      if (!v || !Array.isArray(v.bloklar) || !v.bloklar.length) throw new Error(`${d}: bloklar boş.`);
      const ids = new Set();
      const bl = v.bloklar.map((b, i) => {
        const n = `${d} blok ${i + 1}`;
        if (!b || typeof b !== 'object') throw new Error(`${n}: geçersiz.`);
        if (b.id == null || b.id === '') throw new Error(`${n}: id eksik.`);
        const id = String(b.id);
        if (ids.has(id)) throw new Error(`${n}: tekrar eden id (${id}).`);
        ids.add(id);
        if (!rxSaat.test(b.bas || '') || !rxSaat.test(b.bit || '')) throw new Error(`${n}: saat SS:DD biçiminde olmalı.`);
        if (toDk(b.bit) <= toDk(b.bas)) throw new Error(`${n}: bitiş başlangıçtan sonra olmalı.`);
        if (!KAT[b.kat]) throw new Error(`${n}: kat şunlardan biri olmalı: ${Object.keys(KAT).join(', ')}.`);
        if (!b.baslik) throw new Error(`${n}: başlık eksik.`);
        return { id, bas: b.bas, bit: b.bit, kat: b.kat, ders: b.ders ? String(b.ders).toLowerCase() : undefined, konu: b.konu ? String(b.konu) : undefined,
          baslik: String(b.baslik), detay: b.detay ? String(b.detay) : '', neden: b.neden ? String(b.neden) : '', opsiyonel: !!b.opsiyonel, devir: b.devir ? arr(b.devir).map(String) : undefined };
      });
      bl.sort((a, b) => toDk(a.bas) - toDk(b.bas));
      out.gunler[d] = { yer: v.yer ? String(v.yer) : '', tip: v.tip === 'agir' || v.tip === 'hafif' ? v.tip : '', bloklar: bl };
    }
    return out;
  }
  function planYukle(txt) {
    const n = normalize(parseKod(txt));
    const t = bugunIso();
    let gun = 0, blok = 0, atlanan = 0, konuYeni = 0;
    for (const [k, v] of Object.entries(n.dersler)) {
      const cur = st.dersler[k] || (st.dersler[k] = { ad: k.toUpperCase(), hedef: 0, konular: [] });
      if (v.ad) cur.ad = v.ad;
      if (v.hedef != null) cur.hedef = v.hedef;
      for (const kn of v.konular) {
        const ex = cur.konular.find((x) => x.id === kn.id);
        if (ex) ex.ad = kn.ad;
        else { cur.konular.push({ id: kn.id, ad: kn.ad, durum: kn.durum, bitti: kn.durum === 'bitti' ? (kn.bitti || t) : null, tekrar: 0 }); konuYeni++; }
      }
    }
    for (const [d, v] of Object.entries(n.gunler)) {
      if (d < t || st.gecmis[d]) { atlanan++; continue; }
      plan.gunler[d] = v; gun++; blok += v.bloklar.length;
    }
    saveAll();
    const parca = [];
    if (gun) parca.push(`${gun} gün, ${blok} blok`);
    if (konuYeni) parca.push(`${konuYeni} yeni konu`);
    if (atlanan) parca.push(`${atlanan} geçmiş gün atlandı`);
    return parca.join(' · ') || 'Dersler güncellendi';
  }

  // ---------- metin (Claude'a kopyalanacak) ----------
  const IKON = { yapti: '✅', yarim: '🟡', yapamadi: '❌', yok: '⬜' };
  function altBilgi() {
    const d = devirler();
    const top = d.reduce((s, x) => s + x.dk, 0);
    const m = defter();
    const satirlar = [];
    if (d.length) satirlar.push(`DEVREDENLER (${d.length} iş, ${sa(top)}): ` + d.map((x) => `${x.baslik} [${kisaTarih(x.date)}, ${sa(x.dk)}]`).join('; '));
    else satirlar.push('DEVREDENLER: yok');
    satirlar.push(`SPOR: bu hafta ${sporHafta().length}/${SPOR_HEDEF}`);
    const sd = Object.keys(st.dersler).map((k) => `${dersAd(k)} ${saOndalik(m[k] || 0)}/${st.dersler[k].hedef || '?'} sa`);
    if (sd.length) satirlar.push('DERS SAATLERİ (yapılan/hedef): ' + sd.join(', '));
    satirlar.push(`İNGİLİZCE toplam: ${sa(m._ing || 0)}`);
    return satirlar.join('\n');
  }
  function gunMetni(d) {
    const v = gunVeri(d);
    if (!v) return `GÜNLÜK ÖZET - ${d} (${gunAdi(d)})\n(plan yok)`;
    const satir = [`GÜNLÜK ÖZET - ${d} (${gunAdi(d)}${v.yer ? ', ' + v.yer : ''})`];
    for (const b of v.bloklar) satir.push(`${IKON[b.durum]} ${b.bas}-${b.bit} ${b.baslik}${b.opsiyonel ? ' (opsiyonel)' : ''}${b.durum === 'yok' ? ' - işaretlenmedi' : ''}`);
    const ek = st.ekstra.filter((e) => e.tarih === d);
    for (const e of ek) satir.push(`➕ Ek: ${KAT[e.kat]}${e.ders ? ' ' + dersAd(e.ders) : ''} ${e.dk} dk${e.baslik ? ' - ' + e.baslik : ''}`);
    return satir.join('\n');
  }
  const gunlukMetin = () => gunMetni(bugunIso()) + '\n' + altBilgi();
  function haftaMetni() {
    const t = bugunIso();
    const parca = [];
    for (let i = 6; i >= 0; i--) { const d = gunEkle(t, -i); if (gunVeri(d) || st.ekstra.some((e) => e.tarih === d)) parca.push(gunMetni(d)); }
    return 'SON 7 GÜN\n\n' + parca.join('\n\n') + '\n\n' + altBilgi();
  }

  async function kopyala(txt) {
    try { await navigator.clipboard.writeText(txt); return true; } catch (e) { /* düş */ }
    const ta = document.createElement('textarea');
    ta.value = txt; ta.style.position = 'fixed'; ta.style.opacity = '0'; ta.setAttribute('readonly', '');
    document.body.appendChild(ta); ta.select(); ta.setSelectionRange(0, txt.length);
    let ok = false; try { ok = document.execCommand('copy'); } catch (e) { /* yok */ }
    ta.remove(); return ok;
  }
  let toastT;
  function toast(m) {
    let el = $('.toast');
    if (!el) { el = document.createElement('div'); el.className = 'toast'; document.body.appendChild(el); }
    el.textContent = m; el.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('on'), 1800);
  }

  // ---------- spor / ingilizce türevleri ----------
  function sporGunleri() {
    const s = new Set(Object.keys(gunDakika('spor')));
    return [...s].sort();
  }
  function sporHafta() {
    const hb = haftaBas(bugunIso());
    return sporGunleri().filter((d) => d >= hb && d <= gunEkle(hb, 6));
  }
  function ingSeri() {
    const m = gunDakika('ingilizce');
    let t = bugunIso();
    if (!m[t]) t = gunEkle(t, -1);
    let n = 0;
    while (m[t]) { n++; t = gunEkle(t, -1); }
    return n;
  }

  // ---------- görünüm ----------
  let tab = 'bugun';
  let gSek = 'gunler';
  let ekAcik = false;
  const acikDers = {};
  const acikGun = {};
  let mesaj = { yer: '', t: '', m: '' };

  function rBugun() {
    const t = bugunIso();
    const v = gunVeri(t);
    const now = new Date();
    const dk = now.getHours() * 60 + now.getMinutes();
    let h = '';
    if (!v) {
      h += `<div class="card bos"><h4>Bugün için plan yok</h4><p>Claude'a bugünün durumunu yaz. Gelen plan kodunu Geçmiş → Plan'a yapıştır.</p></div>`;
    } else {
      const yapilan = v.bloklar.filter((b) => b.durum === 'yapti' || b.durum === 'yarim').length;
      h += `<div class="gun-etiket"><span class="chip ${v.tip}">${v.tip === 'agir' ? 'Ağır gün' : v.tip === 'hafif' ? 'Hafif gün' : 'Gün'}</span>${v.yer ? `<span class="chip">${esc(v.yer)}</span>` : ''}<span class="chip">${yapilan}/${v.bloklar.length} blok</span></div>`;
      const acik = v.bloklar.filter((b) => b.durum === 'yok' && !b.opsiyonel);
      let cur = v.bloklar.find((b) => b.durum === 'yok' && toDk(b.bas) <= dk && dk < toDk(b.bit));
      let ne = 'şimdi';
      if (!cur) { cur = v.bloklar.find((b) => b.durum === 'yok' && toDk(b.bas) > dk); ne = 'sıradaki'; }
      if (!cur) { cur = acik.find((b) => toDk(b.bit) <= dk); ne = 'geçti'; }
      if (cur) {
        const kal = ne === 'şimdi' ? toDk(cur.bit) - dk : ne === 'sıradaki' ? toDk(cur.bas) - dk : 0;
        const sayac = ne === 'şimdi' ? `${sa(kal)} kaldı` : ne === 'sıradaki' ? `${sa(kal)} sonra başlıyor` : 'Süresi geçti, durumunu işaretle';
        h += `<div class="card blok k-${cur.kat}"><div class="ust"><span class="etiket">${ne === 'şimdi' ? 'Şimdi' : ne === 'sıradaki' ? 'Sıradaki' : 'Süresi geçti'} · ${KAT[cur.kat]}${cur.ders ? ' · ' + esc(dersAd(cur.ders)) : ''}</span><span class="saatler">${cur.bas}-${cur.bit}</span></div>
          <h2>${esc(cur.baslik)}</h2><div class="sayac">${sayac}</div>
          ${blokDetay(t, blokTam(t, cur))}
          <div class="dugmeler">${['yapti', 'yarim', 'yapamadi'].map((x) => `<button class="d ${cur.durum === x ? 'on' : ''}" data-act="isaret" data-d="${t}" data-id="${esc(cur.id)}" data-v="${x}">${{ yapti: 'Yaptım', yarim: 'Yarım', yapamadi: 'Yapamadım' }[x]}</button>`).join('')}</div></div>`;
      } else {
        h += `<div class="card bos"><h4>Bugünkü bloklar tamam</h4><p>Kalan iş yok. Devredenlere bak veya gün özetini Claude'a gönder.</p></div>`;
      }
      h += `<h3 class="bas">Bugünün blokları</h3>`;
      for (const b of v.bloklar) {
        const simdi = cur && cur.id === b.id && ne === 'şimdi';
        const gecti = b.durum === 'yok' && toDk(b.bit) <= dk;
        h += `<div class="satir k-${b.kat} ${simdi ? 'simdi' : ''} ${b.durum !== 'yok' ? 'gecti' : ''}"><div class="sol"><span class="saat">${b.bas}-${b.bit}${b.opsiyonel ? ' · opsiyonel' : ''}${gecti ? ' · ⏳' : ''}</span><span class="baslik">${esc(b.baslik)}</span>${b.devir ? `<span class="not">devir işi</span>` : ''}</div>
          <div class="mini">${[['yapti', '✅'], ['yarim', '🟡'], ['yapamadi', '❌']].map(([x, ik]) => `<button class="m ${b.durum === x ? 'on' : ''}" data-act="isaret" data-d="${t}" data-id="${esc(b.id)}" data-v="${x}" aria-label="${x}">${ik}</button>`).join('')}</div></div>`;
      }
    }
    // devredenler
    const dv = devirler();
    const top = dv.reduce((s, x) => s + x.dk, 0);
    h += `<h3 class="bas">Devredenler${dv.length ? ` · ${dv.length} iş · ${sa(top)}` : ''}</h3>`;
    if (top > DEVIR_UYARI) h += `<div class="card uyari"><h4>Devir ${sa(top)} oldu</h4><p>8 saati geçti. Claude'a yaz, kapsamı birlikte kısalım. Yığılmaya izin verme.</p></div>`;
    if (!dv.length) h += `<p class="ozet">Devreden iş yok.</p>`;
    for (const x of dv) {
      h += `<div class="satir devir-satir k-${x.kat}"><div class="sol"><span class="saat">${x.yas} gün önce · ${sa(x.dk)}${x.yarim ? ' · yarım kalmıştı' : ''}</span><span class="baslik">${esc(x.baslik)}</span></div>
        <div class="mini"><button class="m act" data-act="dv-yap" data-k="${esc(x.key)}" aria-label="yaptım">✅</button><button class="m act" data-act="dv-vaz" data-k="${esc(x.key)}" aria-label="bırak">🗑</button></div></div>`;
    }
    h += `<h3 class="bas">Ek çalışma</h3>`;
    if (!ekAcik) h += `<button class="ikinci" data-act="ek-ac">+ Ek çalışma ekle</button>`;
    else {
      const dk_ = Object.keys(st.dersler);
      h += `<div class="card"><h4>Planda olmayan çalışma</h4>
        <select id="ek-kat"><option value="ders">Ders</option><option value="ingilizce">İngilizce</option><option value="spor">Spor</option></select>
        <select id="ek-ders"><option value="">Ders seç (sadece Ders için)</option>${dk_.map((k) => `<option value="${esc(k)}">${esc(dersAd(k))}</option>`).join('')}</select>
        <input type="number" id="ek-dk" inputmode="numeric" placeholder="Süre (dakika)" min="5" max="600">
        <input type="text" id="ek-not" placeholder="Ne yaptın? (kısa)">
        <div class="dugmeler"><button class="d" data-act="ek-iptal">Vazgeç</button><button class="d on" data-act="ek-ekle">Ekle</button></div></div>`;
    }
    h += `<button class="kopya" data-act="gun-kopya">Günü kopyala (Claude'a gönder)</button>`;
    return h;
  }
  function blokDetay(d, b) {
    let h = '';
    if (b.detay) h += `<p>${esc(b.detay)}</p>`;
    if (b.neden) h += `<p class="neden">Neden: ${esc(b.neden)}</p>`;
    return h;
  }
  // Şimdi kartı için detay planda durur; gunVeri'de olmadığından plandan al
  function blokTam(d, b) { const g = plan.gunler[d]; const x = g && g.bloklar.find((y) => String(y.id) === String(b.id)); return x || b; }

  function rDersler() {
    const m = defter();
    const keys = Object.keys(st.dersler);
    const dv = devirler();
    const t = bugunIso();
    let h = '';
    if (!keys.length) return `<div class="card bos"><h4>Dersler henüz yüklenmedi</h4><p>İlk plan kodu ders ve konu listelerini getirir. Geçmiş → Plan'dan yükle.</p></div>`;
    // tekrar zamanı
    const tekrar = [];
    for (const k of keys) for (const kn of st.dersler[k].konular) {
      if (kn.durum !== 'bitti' || !kn.bitti) continue;
      const a = kn.tekrar || 0;
      if (a >= TEKRAR_GUN.length) continue;
      if (gunFark(kn.bitti, t) >= TEKRAR_GUN[a]) tekrar.push({ k, kn });
    }
    if (tekrar.length) {
      h += `<h3 class="bas">Tekrar zamanı</h3>`;
      for (const { k, kn } of tekrar) h += `<div class="satir k-ders"><div class="sol"><span class="saat">${esc(dersAd(k))}</span><span class="baslik">${esc(kn.ad)}</span></div><button class="mini-btn" data-act="tekrar" data-k="${esc(k)}" data-kn="${esc(kn.id)}">Tekrar ettim</button></div>`;
    }
    h += `<h3 class="bas">Dersler</h3>`;
    for (const k of keys) {
      const d = st.dersler[k];
      const yapilan = m[k] || 0;
      const hedefDk = (d.hedef || 0) * 60;
      const oran = hedefDk ? Math.min(100, Math.round((yapilan / hedefDk) * 100)) : 0;
      const bitti = d.konular.filter((x) => x.durum === 'bitti').length;
      const devam = d.konular.filter((x) => x.durum === 'devam').length;
      const dvK = dv.filter((x) => x.ders === k);
      h += `<div class="card"><button class="ders-bas" data-act="ders-ac" data-k="${esc(k)}"><span class="ad">${esc(d.ad)}</span><span class="sag">${saOndalik(yapilan)} / ${d.hedef || '?'} sa ${acikDers[k] ? '▴' : '▾'}</span></button>
        <div class="bar b-ders"><i style="width:${oran}%"></i></div>
        <div class="ders-alt"><span class="chip">${bitti}/${d.konular.length} konu bitti</span>${devam ? `<span class="chip ders">${devam} devam</span>` : ''}${dvK.length ? `<span class="chip kirmizi">${dvK.length} devir · ${sa(dvK.reduce((s, x) => s + x.dk, 0))}</span>` : ''}</div>`;
      if (acikDers[k]) {
        for (const kn of d.konular) {
          const a = kn.tekrar || 0;
          const etiket = { yok: 'Başlanmadı', devam: 'Devam', bitti: 'Bitti' }[kn.durum];
          h += `<div class="konu"><div class="kad">${esc(kn.ad)}${kn.durum === 'bitti' && a > 0 ? `<br><span class="ktekrar">tekrar ${a}/${TEKRAR_GUN.length}</span>` : ''}</div><button class="pill ${kn.durum === 'yok' ? '' : kn.durum}" data-act="konu" data-k="${esc(k)}" data-kn="${esc(kn.id)}">${etiket}</button></div>`;
        }
      }
      h += `</div>`;
    }
    return h;
  }

  function rIngilizce() {
    const hb = haftaBas(bugunIso());
    const m = gunDakika('ingilizce');
    const gunler = Object.keys(m).sort().reverse();
    const hafta = gunler.filter((d) => d >= hb);
    const toplam = Object.values(m).reduce((s, x) => s + x, 0);
    let h = `<div class="card"><h4>İngilizce</h4><p class="ozet">Hedef: ikinci dönem proje ve sunumu. Her gün kısa konuşma, haftada yazı.</p>
      <div class="istat"><div><b>${hafta.length}</b><span>bu hafta gün</span></div><div><b>${ingSeri()}</b><span>gün seri</span></div><div><b>${sa(toplam)}</b><span>toplam</span></div></div></div>`;
    const ing = devirler().filter((x) => x.kat === 'ingilizce');
    if (ing.length) h += `<div class="card uyari"><h4>1 günlük borç var</h4><p>${esc(ing[0].baslik)}. Bugün 1 ek blok yeter, daha fazlası biriktirilmez.</p></div>`;
    h += `<h3 class="bas">Oturumlar</h3>`;
    if (!gunler.length) h += `<p class="ozet">Henüz kayıtlı oturum yok.</p>`;
    h += `<div class="card">` + gunler.slice(0, 14).map((d) => `<div class="liste-satir"><span>${esc(kisaTarih(d))}</span><span>${sa(m[d])}</span></div>`).join('') + `</div>`;
    h += `<h3 class="bas">Sık yaptığım hatalar</h3><div class="card">`;
    if (!st.hatalar.length) h += `<p class="ozet">Konuşma veya yazı sonrası tekrar eden hatayı buraya yaz. Claude her hafta bunlara göre pratik verir.</p>`;
    st.hatalar.forEach((x, i) => { h += `<div class="hata"><span>${esc(x.m)}</span><button data-act="hata-sil" data-i="${i}" aria-label="sil">✕</button></div>`; });
    h += `<input type="text" id="hata-m" placeholder="Örn: 'depend of' yerine 'depend on'"><button class="ikinci" data-act="hata-ekle">Ekle</button></div>`;
    return h;
  }

  function rSpor() {
    const hafta = sporHafta();
    const n = hafta.length;
    const gunler = sporGunleri().reverse();
    let h = `<div class="card"><h4>Bu hafta</h4><div class="noktalar">${Array.from({ length: Math.max(SPOR_HEDEF, n) }, (_, i) => `<span class="nokta ${i < n ? 'dolu' : ''}"></span>`).join('')}</div>
      <p class="ozet">${n >= SPOR_HEDEF ? 'Haftalık hedef tamam.' : `${SPOR_HEDEF - n} antrenman kaldı. Kaçırırsan hafta içinde telafi edilir, ertesi güne yığılmaz.`}</p></div>`;
    h += `<h3 class="bas">Antrenman geçmişi</h3><div class="card">`;
    if (!gunler.length) h += `<p class="ozet">Henüz kayıt yok.</p>`;
    h += gunler.slice(0, 20).map((d) => `<div class="liste-satir"><span>${esc(uzunTarih(d))}</span><span>${sa(gunDakika('spor')[d])}</span></div>`).join('') + `</div>`;
    return h;
  }

  function rGecmis() {
    const t = bugunIso();
    let h = `<div class="seg">${[['gunler', 'Günler'], ['hafta', 'Hafta'], ['plan', 'Plan'], ['yedek', 'Yedek']].map(([k, a]) => `<button class="${gSek === k ? 'on' : ''}" data-act="gsek" data-k="${k}">${a}</button>`).join('')}</div>`;
    if (gSek === 'gunler') {
      const gunler = Object.keys(st.gecmis).sort().reverse();
      if (!gunler.length) h += `<div class="card bos"><h4>Henüz biten gün yok</h4><p>Gün bitince bloklar buraya kalıcı yazılır. Burada durumu sonradan düzeltebilirsin.</p></div>`;
      const dvKey = new Set(devirler().map((x) => x.key));
      for (const d of gunler) {
        const v = st.gecmis[d];
        const yp = v.bloklar.filter((b) => b.durum === 'yapti').length;
        const ek = st.ekstra.filter((e) => e.tarih === d);
        h += `<div class="card gk"><button class="gbas" data-act="gun-ac" data-d="${d}"><span>${esc(kisaTarih(d))}</span>${v.yer ? `<span class="chip">${esc(v.yer)}</span>` : ''}<span class="gs">${yp}/${v.bloklar.length} ${acikGun[d] ? '▴' : '▾'}</span></button>`;
        if (acikGun[d]) {
          h += `<div class="gicerik">`;
          for (const b of v.bloklar) {
            h += `<div class="satir k-${b.kat}"><div class="sol"><span class="saat">${b.bas}-${b.bit}</span><span class="baslik">${esc(b.baslik)}</span>${dvKey.has(d + '_' + b.id) ? `<span class="devnot">devirde</span>` : ''}</div>
              <div class="mini">${[['yapti', '✅'], ['yarim', '🟡'], ['yapamadi', '❌']].map(([x, ik]) => `<button class="m ${b.durum === x ? 'on' : ''}" data-act="g-isaret" data-d="${d}" data-id="${esc(b.id)}" data-v="${x}">${ik}</button>`).join('')}</div></div>`;
          }
          for (const e of ek) h += `<div class="liste-satir"><span>➕ ${KAT[e.kat]}${e.ders ? ' · ' + esc(dersAd(e.ders)) : ''}${e.baslik ? ' · ' + esc(e.baslik) : ''}</span><span>${e.dk} dk</span></div>`;
          h += `</div>`;
        }
        h += `</div>`;
      }
    } else if (gSek === 'hafta') {
      for (let i = 0; i < 7; i++) {
        const d = gunEkle(t, -i);
        const v = gunVeri(d);
        const ek = st.ekstra.filter((e) => e.tarih === d);
        h += `<div class="card hgun"><h4>${esc(uzunTarih(d))}${v && v.yer ? `<span class="chip">${esc(v.yer)}</span>` : ''}${d === t ? '<span class="chip ders">bugün</span>' : ''}</h4>`;
        if (!v && !ek.length) h += `<div class="yok">Kayıt yok</div>`;
        else {
          h += `<ul>${(v ? v.bloklar : []).map((b) => `<li>${IKON[b.durum]} <span>${b.bas}</span>${esc(b.baslik)}</li>`).join('')}${ek.map((e) => `<li>➕ ${KAT[e.kat]} ${e.dk} dk${e.baslik ? ' · ' + esc(e.baslik) : ''}</li>`).join('')}</ul>`;
        }
        h += `</div>`;
      }
      h += `<button class="kopya" data-act="hafta-kopya">Son 7 günü kopyala</button>`;
    } else if (gSek === 'plan') {
      h += `<div class="card"><h4>Plan kodu yükle</h4><p class="ozet">Claude'un verdiği kodu yapıştır. Geçmiş günler ve geçmiş kayıtlar silinmez, yalnızca bugün ve sonrası güncellenir.</p>
        <textarea id="kod" rows="8" placeholder="Plan kodunu buraya yapıştır" autocomplete="off" autocapitalize="off" spellcheck="false"></textarea>
        <div class="dugmeler"><button class="d" data-act="yapistir">Panodan yapıştır</button><button class="d on" data-act="yukle">Yükle</button></div>
        <div class="msg ${mesaj.yer === 'plan' ? mesaj.t : ''}" id="mesaj">${mesaj.yer === 'plan' ? esc(mesaj.m) : ''}</div></div>`;
    } else {
      h += `<div class="card"><h4>Yedek</h4><p class="ozet">Geçmişin sadece bu telefonda durur. Uygulamayı silersen veya tarayıcı verisini temizlersen gider. Haftada bir yedeği kopyalayıp Claude sohbetine yapıştır, iki kopya olsun.</p>
        <button class="kopya" data-act="yedek-kopya">Yedeği kopyala</button>
        <textarea id="yedek" rows="5" placeholder="Yedekten yüklemek için yedek metnini buraya yapıştır" autocomplete="off" autocapitalize="off" spellcheck="false"></textarea>
        <button class="ikinci" data-act="yedek-yukle">Yedekten yükle</button>
        <div class="msg ${mesaj.yer === 'yedek' ? mesaj.t : ''}" id="mesaj-y">${mesaj.yer === 'yedek' ? esc(mesaj.m) : ''}</div>
        <p class="ozet">Kalıcı depolama: ${esc(persistDurumu || 'bilinmiyor')}</p></div>`;
    }
    return h;
  }

  function render() {
    const x = new Date();
    $('#tarih').textContent = uzunTarih(bugunIso());
    $('#saat').textContent = pad(x.getHours()) + ':' + pad(x.getMinutes());
    let h = '';
    if (tab === 'bugun') h = rBugun(); else if (tab === 'dersler') h = rDersler(); else if (tab === 'ingilizce') h = rIngilizce(); else if (tab === 'spor') h = rSpor(); else h = rGecmis();
    $('#ic').innerHTML = h;
    document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
  }

  // ---------- olaylar ----------
  function isaretle(d, id, v, gecmisMi) {
    if (gecmisMi) {
      const b = st.gecmis[d].bloklar.find((y) => y.id === id);
      if (!b) return;
      b.durum = b.durum === v ? 'yok' : v;
      if (b.durum === 'yapti') for (const k of arr(b.devir)) st.cozum[k] = { durum: 'yapti', tarih: d };
    } else {
      const k = d + '_' + id;
      if (log[k] === v) delete log[k]; else log[k] = v;
      if (log[k] === 'yapti') {
        const b = (plan.gunler[d].bloklar || []).find((y) => String(y.id) === id);
        if (b && b.ders && b.konu && st.dersler[b.ders]) {
          const kn = st.dersler[b.ders].konular.find((y) => y.id === b.konu);
          if (kn && kn.durum === 'yok') kn.durum = 'devam';
        }
      }
    }
    saveAll(); render();
  }

  document.addEventListener('click', async (e) => {
    const el = e.target.closest('[data-act]');
    if (el) {
      const a = el.dataset.act;
      if (a === 'isaret') isaretle(el.dataset.d, el.dataset.id, el.dataset.v, false);
      else if (a === 'g-isaret') isaretle(el.dataset.d, el.dataset.id, el.dataset.v, true);
      else if (a === 'dv-yap') {
        const x = devirler().find((y) => y.key === el.dataset.k);
        if (x) {
          st.cozum[x.key] = { durum: 'yapti', tarih: bugunIso() };
          st.ekstra.push({ tarih: bugunIso(), kat: x.kat, ders: x.ders || null, konu: x.konu || null, dk: x.dk, baslik: x.baslik, kaynak: 'devir' });
          saveAll(); render(); toast('Devir işi tamam');
        }
      } else if (a === 'dv-vaz') {
        if (confirm('Bu işi devir listesinden çıkarayım mı? Geçmişte "vazgeçildi" olarak kalır.')) {
          st.cozum[el.dataset.k] = { durum: 'vazgec', tarih: bugunIso() };
          saveAll(); render();
        }
      } else if (a === 'ek-ac') { ekAcik = true; render(); }
      else if (a === 'ek-iptal') { ekAcik = false; render(); }
      else if (a === 'ek-ekle') {
        const dk = parseInt($('#ek-dk').value, 10);
        const kat = $('#ek-kat').value;
        const ders = $('#ek-ders').value;
        if (!dk || dk < 5 || dk > 600) { toast('Süre 5-600 dk olmalı'); return; }
        if (kat === 'ders' && !ders) { toast('Ders seç'); return; }
        st.ekstra.push({ tarih: bugunIso(), kat, ders: kat === 'ders' ? ders : null, dk, baslik: $('#ek-not').value.trim().slice(0, 80), kaynak: 'ek' });
        ekAcik = false; saveAll(); render(); toast('Eklendi');
      } else if (a === 'gun-kopya') toast((await kopyala(gunlukMetin())) ? 'Kopyalandı' : 'Kopyalanamadı');
      else if (a === 'hafta-kopya') toast((await kopyala(haftaMetni())) ? 'Kopyalandı' : 'Kopyalanamadı');
      else if (a === 'ders-ac') { acikDers[el.dataset.k] = !acikDers[el.dataset.k]; render(); }
      else if (a === 'konu') {
        const kn = st.dersler[el.dataset.k].konular.find((y) => y.id === el.dataset.kn);
        if (kn) {
          kn.durum = { yok: 'devam', devam: 'bitti', bitti: 'yok' }[kn.durum];
          if (kn.durum === 'bitti') { kn.bitti = bugunIso(); kn.tekrar = 0; } else { kn.bitti = null; kn.tekrar = 0; }
          saveAll(); render();
        }
      } else if (a === 'tekrar') {
        const kn = st.dersler[el.dataset.k].konular.find((y) => y.id === el.dataset.kn);
        if (kn) { kn.tekrar = (kn.tekrar || 0) + 1; kn.bitti = bugunIso(); saveAll(); render(); toast('Tekrar kaydedildi'); }
      } else if (a === 'hata-ekle') {
        const v = $('#hata-m').value.trim();
        if (v) { st.hatalar.push({ m: v.slice(0, 120), t: bugunIso() }); saveAll(); render(); }
      } else if (a === 'hata-sil') { st.hatalar.splice(+el.dataset.i, 1); saveAll(); render(); }
      else if (a === 'gsek') { gSek = el.dataset.k; mesaj = { yer: '', t: '', m: '' }; render(); }
      else if (a === 'gun-ac') { acikGun[el.dataset.d] = !acikGun[el.dataset.d]; render(); }
      else if (a === 'yapistir') {
        try { const v = await navigator.clipboard.readText(); $('#kod').value = v; } catch (err) { toast('Panoya erişilemedi, elle yapıştır'); }
      } else if (a === 'yukle') {
        try { const r = planYukle($('#kod').value); mesaj = { yer: 'plan', t: 'ok', m: 'Yüklendi: ' + r }; }
        catch (err) { mesaj = { yer: 'plan', t: 'err', m: err.message }; }
        const kod = $('#kod').value; render(); if (mesaj.t === 'err') $('#kod').value = kod;
      } else if (a === 'yedek-kopya') toast((await kopyala(JSON.stringify({ app: 'odak', v: 3, plan, log, st }))) ? 'Yedek kopyalandı' : 'Kopyalanamadı');
      else if (a === 'yedek-yukle') {
        try {
          const o = JSON.parse($('#yedek').value.trim());
          if (!o || o.app !== 'odak' || !o.st || !o.plan) throw new Error('Bu bir Odak yedeği değil.');
          if (!confirm('Mevcut tüm veri yedektekiyle DEĞİŞTİRİLECEK. Devam?')) return;
          plan = o.plan; log = o.log || {}; st = o.st;
          st.dersler = st.dersler || {}; st.gecmis = st.gecmis || {}; st.cozum = st.cozum || {}; st.ekstra = st.ekstra || []; st.hatalar = st.hatalar || [];
          saveAll(); gunleriKapat(); mesaj = { yer: 'yedek', t: 'ok', m: 'Yedek yüklendi.' };
        } catch (err) { mesaj = { yer: 'yedek', t: 'err', m: 'Yüklenemedi: ' + err.message }; }
        render();
      }
      return;
    }
    const tb = e.target.closest('.tabs button');
    if (tb) { tab = tb.dataset.tab; window.scrollTo(0, 0); render(); }
  });

  function odakta() { const a = document.activeElement; return a && /^(TEXTAREA|INPUT|SELECT)$/.test(a.tagName); }
  setInterval(() => {
    const x = new Date();
    $('#saat').textContent = pad(x.getHours()) + ':' + pad(x.getMinutes());
  }, 1000);
  setInterval(() => { gunleriKapat(); if (!odakta() && (tab === 'bugun' || tab === 'ingilizce')) render(); }, 30000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { gunleriKapat(); if (!odakta()) render(); } });

  // Başlat
  gunleriKapat();
  saveAll();
  render();
  try {
    if (navigator.storage && navigator.storage.persist) {
      navigator.storage.persist().then((ok) => { persistDurumu = ok ? 'verildi' : 'verilmedi (iOS çoğu zaman sormaz, yedek al)'; });
    }
  } catch (e) { /* yok */ }
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
