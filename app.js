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
  st.eklenen = st.eklenen || [];
  st.ilerleme = st.ilerleme || {};
  st.sinavlar = st.sinavlar || {};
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
        const kalan = (b.durum === 'yarim' ? Math.ceil(b.dk / 2) : b.dk) - (st.ilerleme[key] || 0);
        if (kalan <= 0) continue;
        out.push({ key, date: d, yas, kat: b.kat, ders: b.ders, konu: b.konu, baslik: b.baslik, dk: kalan, yarim: b.durum === 'yarim' });
      }
    }
    const tdy = plan.gunler[t];
    if (tdy && !st.gecmis[t]) {
      for (const b of tdy.bloklar || []) {
        if (b.kat !== 'ders' || b.opsiyonel) continue;
        const du = durumOf(t, b.id);
        if (du !== 'yarim' && du !== 'yapamadi') continue;
        const key = t + '_' + b.id;
        if (st.cozum[key] || devirSayilir(key)) continue;
        const kalan = (du === 'yarim' ? Math.ceil(sureDk(b) / 2) : sureDk(b)) - (st.ilerleme[key] || 0);
        if (kalan <= 0) continue;
        out.push({ key, date: t, yas: 0, kat: 'ders', ders: dersOf(b), konu: b.konu, baslik: b.baslik, dk: kalan, yarim: du === 'yarim' });
      }
    }
    for (const e of st.eklenen) {
      if (e.tarih >= t || e.durum === 'yapti') continue;
      const key = 'ek_' + e.id;
      if (st.cozum[key]) continue;
      const kalan = (e.durum === 'yarim' ? Math.ceil(e.dk / 2) : e.dk) - (st.ilerleme[key] || 0);
      if (kalan <= 0) continue;
      out.push({ key, date: e.tarih, yas: gunFark(e.tarih, t), kat: 'ders', ders: e.ders, konu: e.konu, baslik: e.baslik, dk: kalan, yarim: e.durum === 'yarim' });
    }
    out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    return out;
  }

  const GUNLUK_DEVIR_DK = 120;
  function bugunAtananlar() {
    const g = plan.gunler[bugunIso()];
    const s = new Set();
    if (g) for (const b of g.bloklar || []) for (const k of arr(b.devir)) s.add(k);
    return s;
  }
  // Devirler günün listesine otomatik girer: en eskiden başlayarak günde ~2 saat
  function gunDevirleri() {
    const at = bugunAtananlar();
    const hepsi = devirler().filter((x) => x.kat === 'ders' && x.yas > 0 && !at.has(x.key));
    const gor = []; let top = 0;
    for (const x of hepsi) { if (gor.length && top + x.dk > GUNLUK_DEVIR_DK) break; gor.push(x); top += x.dk; }
    return { gor, kalan: hepsi.slice(gor.length) };
  }
  const ekIsleri = (d) => st.eklenen.filter((e) => e.tarih === d);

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
    for (const e of st.eklenen) { const dk = e.durum === 'yapti' ? e.dk : e.durum === 'yarim' ? e.dk / 2 : 0; if (dk) ekle(e.ders || '?', dk); }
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
    const out = { dersler: {}, gunler: {}, sinavlar: {}, baslangic: null };
    if (o.baslangic && rxTarih.test(o.baslangic)) out.baslangic = o.baslangic;
    if (o.sinavlar && typeof o.sinavlar === 'object') for (const [k, v] of Object.entries(o.sinavlar)) { const d = typeof v === 'string' ? v : v && v.tarih; if (!rxTarih.test(d || '')) throw new Error(`sinavlar.${k}: tarih YYYY-AA-GG olmalı.`); out.sinavlar[String(k).toLowerCase()] = { tarih: d }; }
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
    if (!g || typeof g !== 'object' || !Object.keys(g).length) { if (!Object.keys(out.dersler).length && !Object.keys(out.sinavlar).length) throw new Error('"gunler" veya "dersler" bulunamadı.'); return out; }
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
    Object.assign(st.sinavlar, n.sinavlar);
    if (n.baslangic) st.baslangic = n.baslangic;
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
    for (const e of ekIsleri(d)) satir.push(`${IKON[e.durum === 'yok' ? 'yok' : e.durum]} (eklenen) ${e.baslik} ${e.dk} dk`);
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
  let eyAcik = false;
  const acikDers = {};
  const acikGun = {};
  let mesaj = { yer: '', t: '', m: '' };

  let odak = null; // {d,id}
  let wake = null;

  function sinavlar() {
    const t = bugunIso();
    return Object.entries(st.sinavlar || {}).map(([k, v]) => ({ k, d: v.tarih, kal: gunFark(t, v.tarih) })).filter((x) => x.kal >= 0).sort((a, b) => a.kal - b.kal);
  }
  function beklenen(k) {
    const s = st.sinavlar && st.sinavlar[k], d = st.dersler[k];
    if (!s || !d || !d.hedef || !st.baslangic) return null;
    const tot = Math.max(1, gunFark(st.baslangic, s.tarih) - 1);
    const el = Math.min(tot, Math.max(0, gunFark(st.baslangic, bugunIso())));
    return (d.hedef * 60 * el) / tot;
  }
  function tempo() {
    const m = defter();
    let fark = 0, var_ = false, kalan = 0;
    for (const k of Object.keys(st.dersler)) {
      const b = beklenen(k);
      kalan += Math.max(0, (st.dersler[k].hedef || 0) * 60 - (m[k] || 0));
      if (b != null) { fark += (m[k] || 0) - b; var_ = true; }
    }
    const ss = sinavlar();
    const son = ss.length ? ss[ss.length - 1].kal - 1 : 0;
    return { fark, var: var_, gunluk: son > 0 ? kalan / son : 0, kalan };
  }
  function blokDetay(d, b) {
    let h = '';
    if (b.detay) h += `<p>${esc(b.detay)}</p>`;
    if (b.neden) h += `<p class="neden">Neden: ${esc(b.neden)}</p>`;
    return h;
  }
  function blokTam(d, b) { const g = plan.gunler[d]; const x = g && g.bloklar.find((y) => String(y.id) === String(b.id)); return x || b; }
  const mini = (act, d, b) => `<div class="mini">${[['yapti', '✅'], ['yarim', '🟡'], ['yapamadi', '❌']].map(([x, ik]) => `<button class="m ${b.durum === x ? 'on' : ''}" data-act="${act}" data-d="${d}" data-id="${esc(b.id)}" data-v="${x}" aria-label="${x}">${ik}</button>`).join('')}</div>`;

  let ekForm = { ders: '' };
  const IK3 = [['yapti', '✅'], ['yarim', '🟡']];
  function rBugun() {
    const t = bugunIso();
    const v = gunVeri(t);
    const now = new Date();
    const dk = now.getHours() * 60 + now.getMinutes();
    let h = '';
    const ss = sinavlar();
    if (ss.length) h += `<div class="sinav-seridi">${ss.map((x) => `<span><b>${esc(dersAd(x.k))}</b> ${x.kal} gün</span>`).join('')}</div>`;
    const dersB = v ? v.bloklar.filter((b) => b.kat === 'ders') : [];
    const ekler = ekIsleri(t);
    const { gor, kalan } = gunDevirleri();
    const zorunlu = dersB.filter((b) => !b.opsiyonel);
    const biten = zorunlu.filter((b) => b.durum === 'yapti' || b.durum === 'yarim').length;
    if (!v) h += `<div class="card bos"><h4>Bugün için plan yok</h4><p>Claude'a bugünün durumunu yaz. Gelen plan kodunu Geçmiş & Plan → Plan yükle'ye yapıştır. Aşağıdan kendin de iş ekleyebilirsin.</p></div>`;
    else {
      h += `<div class="gun-etiket"><span class="chip ${v.tip}">${v.tip === 'agir' ? 'Ağır gün' : v.tip === 'hafif' ? 'Hafif gün' : 'Gün'}</span>${v.yer ? `<span class="chip">${esc(v.yer)}</span>` : ''}<span class="chip ders">Saatli blok ${biten}/${zorunlu.length}</span></div>`;
      const acik = dersB.filter((b) => b.durum === 'yok' && !b.opsiyonel);
      let cur = dersB.find((b) => b.durum === 'yok' && toDk(b.bas) <= dk && dk < toDk(b.bit));
      let ne = 'şimdi';
      if (!cur) { cur = dersB.find((b) => b.durum === 'yok' && toDk(b.bas) > dk); ne = 'sıradaki'; }
      if (!cur) { cur = acik.find((b) => toDk(b.bit) <= dk); ne = 'geçti'; }
      if (cur) {
        const kal = ne === 'şimdi' ? toDk(cur.bit) - dk : ne === 'sıradaki' ? toDk(cur.bas) - dk : 0;
        const sayac = ne === 'şimdi' ? `${sa(kal)} kaldı` : ne === 'sıradaki' ? `${sa(kal)} sonra başlıyor` : 'Süresi geçti, durumunu işaretle';
        h += `<div class="card blok k-${cur.kat}"><div class="ust"><span class="etiket">${ne === 'şimdi' ? 'Şimdi' : ne === 'sıradaki' ? 'Sıradaki' : 'Süresi geçti'}${cur.ders ? ' · ' + esc(dersAd(cur.ders)) : ''}</span><span class="saatler">${cur.bas}-${cur.bit}</span></div>
          <h2>${esc(cur.baslik)}</h2><div class="sayac">${sayac}</div>
          ${blokDetay(t, blokTam(t, cur))}
          ${ne === 'şimdi' ? `<button class="odakbtn" data-act="odak" data-d="${t}" data-id="${esc(cur.id)}">⏱ Odak modu</button>` : ''}
          <div class="dugmeler">${['yapti', 'yarim', 'yapamadi'].map((x) => `<button class="d ${cur.durum === x ? 'on' : ''}" data-act="isaret" data-d="${t}" data-id="${esc(cur.id)}" data-v="${x}">${{ yapti: 'Yaptım', yarim: 'Yarım', yapamadi: 'Yapamadım' }[x]}</button>`).join('')}</div></div>`;
      } else if (dersB.length) {
        h += `<div class="card bos"><h4>Saatli bloklar bitti</h4><p>Aşağıdaki saatsiz işlere bakabilirsin.</p></div>`;
      }
    }
    // tek liste
    const toplamIs = dersB.length + gor.length + ekler.length;
    h += `<h3 class="bas">Bugünün ders işleri${toplamIs ? ' · ' + toplamIs : ''}</h3>`;
    if (!toplamIs) h += `<p class="ozet">Listede iş yok. Aşağıdan ekleyebilirsin.</p>`;
    for (const b of dersB) {
      const gecti = b.durum === 'yok' && toDk(b.bit) <= dk;
      const simdi = b.durum === 'yok' && toDk(b.bas) <= dk && dk < toDk(b.bit);
      h += `<div class="satir k-ders ${simdi ? 'simdi' : ''} ${b.durum !== 'yok' ? 'gecti' : ''}"><div class="sol"><span class="saat">${b.bas}-${b.bit}${b.opsiyonel ? ' · opsiyonel' : ''}${gecti ? ' · ⏳' : ''}</span><span class="baslik">${esc(b.baslik)}</span>${b.devir ? `<span class="not">devir işi</span>` : ''}</div>${mini('isaret', t, b)}</div>`;
    }
    for (const x of gor) {
      h += `<div class="satir devir-satir k-ders"><div class="sol"><span class="saat">saatsiz · ${x.yas} gün önceden · ${sa(x.dk)}${x.yarim ? ' kaldı' : ''}</span><span class="baslik">${esc(x.baslik)}</span></div><div class="mini"><button class="m act" data-act="dv-yap" data-k="${esc(x.key)}" aria-label="bitti">✅</button><button class="m act" data-act="dv-yarim" data-k="${esc(x.key)}" aria-label="yarım">🟡</button><button class="m act" data-act="dv-vaz" data-k="${esc(x.key)}" aria-label="bırak">🗑</button></div></div>`;
    }
    for (const e of ekler) {
      h += `<div class="satir k-ders ${e.durum !== 'yok' ? 'gecti' : ''}"><div class="sol"><span class="saat">saatsiz · eklediğin · ${sa(e.dk)}</span><span class="baslik">${esc(e.baslik)}</span></div><div class="mini">${IK3.map(([x, ik]) => `<button class="m ${e.durum === x ? 'on' : ''}" data-act="ek-isaret" data-id="${esc(e.id)}" data-v="${x}">${ik}</button>`).join('')}<button class="m act" data-act="ek-sil" data-id="${esc(e.id)}" aria-label="sil">🗑</button></div></div>`;
    }
    if (kalan.length) h += `<p class="ozet">+ ${kalan.length} iş (${sa(kalan.reduce((x, y) => x + y.dk, 0))}) sonraki günlere kalıyor. Toplam borcu Dersler sekmesinden görürsün.</p>`;
    // iş ekle
    if (!ekAcik) h += `<button class="ikinci" data-act="ek-ac">+ Listeye iş ekle</button>`;
    else {
      const keys = Object.keys(st.dersler);
      const kd = st.dersler[ekForm.ders];
      h += `<div class="card"><h4>Listeye iş ekle</h4><p class="ozet">Biten günde fazladan yapmak istediğin bir konuyu ekle. Yapamazsan yarına kendiliğinden kalır.</p>
        <select id="ek-ders"><option value="">Ders seç</option>${keys.map((k) => `<option value="${esc(k)}" ${ekForm.ders === k ? 'selected' : ''}>${esc(dersAd(k))}</option>`).join('')}</select>
        <select id="ek-konu" ${kd ? '' : 'disabled'}><option value="">Konu seç (eksik veya ileri konular)</option>${kd ? kd.konular.filter((x) => x.durum !== 'bitti').map((x) => `<option value="${esc(x.id)}">${esc(x.ad)}${x.durum === 'devam' ? ' (devam)' : ''}</option>`).join('') : ''}</select>
        <input type="text" id="ek-not" placeholder="veya kendi yaz (örn. eski sınav 2024)">
        <select id="ek-dk"><option value="30">30 dk</option><option value="45">45 dk</option><option value="60" selected>1 saat</option><option value="90">1,5 saat</option><option value="120">2 saat</option></select>
        <div class="dugmeler"><button class="d" data-act="ek-iptal">Vazgeç</button><button class="d on" data-act="ek-ekle">Ekle</button></div></div>`;
    }
    h += `<button class="kopya" data-act="gun-kopya">Günü kopyala (Claude'a gönder)</button>`;
    return h;
  }

  function rDersler() {
    const m = defter();
    const keys = Object.keys(st.dersler);
    const dv = devirler();
    const t = bugunIso();
    let h = '';
    if (!keys.length) return `<div class="card bos"><h4>Ders listesi boş</h4><p>İlk plan kodu ders ve konu listelerini getirir. Geçmiş & Plan → Plan yükle.</p></div>`;
    const bor = dv.filter((x) => x.kat === 'ders');
    if (bor.length) {
      const top = bor.reduce((x, y) => x + y.dk, 0);
      const bg = gunDevirleri().gor.map((x) => x.key);
      h += `<div class="card ${top > DEVIR_UYARI ? 'uyari' : ''}"><span class="etiket">Geride kalanlar</span><h4>${bor.length} iş · ${sa(top)}</h4><p class="neden">Her gün en eskiden başlayarak ~${sa(GUNLUK_DEVIR_DK)} bugünün listesine kendiliğinden eklenir.${top > DEVIR_UYARI ? ' 8 saati geçti, Claude ile kapsamı kısalt.' : ''}</p>${bor.map((x) => `<div class="liste-satir"><span>${bg.includes(x.key) ? '▶ ' : ''}${esc(x.baslik)}</span><span>${x.yas ? x.yas + ' g · ' : ''}${sa(x.dk)}</span></div>`).join('')}</div>`;
    }
    const tp = tempo();
    if (tp.var) {
      const iyi = tp.fark >= 0;
      h += `<div class="card ${iyi ? '' : 'uyari'}"><span class="etiket">Genel durum</span><h4>${iyi ? `Planın ${sa(tp.fark)} önündesin` : `Planın ${sa(-tp.fark)} gerisindesin`}</h4><p class="neden">Kalan toplam ${sa(tp.kalan)}. Sınavlara kadar günde ortalama ${sa(tp.gunluk)} gerekiyor.</p></div>`;
    }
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
      const bk = beklenen(k);
      const bOran = bk != null && hedefDk ? Math.min(100, Math.round((bk / hedefDk) * 100)) : null;
      const bitti = d.konular.filter((x) => x.durum === 'bitti').length;
      const devam = d.konular.filter((x) => x.durum === 'devam').length;
      const dvK = dv.filter((x) => x.ders === k);
      const s = st.sinavlar && st.sinavlar[k];
      const kalG = s ? gunFark(t, s.tarih) : null;
      const sirada = d.konular.find((x) => x.durum === 'devam') || d.konular.find((x) => x.durum === 'yok');
      const gunluk = kalG && kalG > 1 ? Math.max(0, hedefDk - yapilan) / (kalG - 1) : null;
      let durum = '';
      if (bk != null) { const f = yapilan - bk; durum = f >= 0 ? `${sa(f)} önde` : `${sa(-f)} geride`; }
      h += `<div class="card"><button class="ders-bas" data-act="ders-ac" data-k="${esc(k)}"><span class="ad">${esc(d.ad)}</span><span class="sag">${kalG != null ? kalG + ' gün · ' : ''}${saOndalik(yapilan)}/${d.hedef || '?'} sa ${acikDers[k] ? '▴' : '▾'}</span></button>
        <div class="bar2"><i style="width:${oran}%"></i>${bOran != null ? `<u style="left:${bOran}%"></u>` : ''}</div>
        <div class="ders-alt"><span class="chip">${bitti}/${d.konular.length} konu bitti</span>${devam ? `<span class="chip ders">${devam} devam</span>` : ''}${durum ? `<span class="chip">${durum}</span>` : ''}${dvK.length ? `<span class="chip kirmizi">${dvK.length} borç · ${sa(dvK.reduce((x, y) => x + y.dk, 0))}</span>` : ''}</div>
        ${sirada ? `<p class="ozet">Sıradaki konu: <b>${esc(sirada.ad)}</b>${gunluk ? ` · sınava kadar günde ~${sa(gunluk)}` : ''}</p>` : ''}`;
      if (acikDers[k]) {
        for (const kn of d.konular) {
          const a = kn.tekrar || 0;
          const etiket = { yok: 'Başlanmadı', devam: 'Devam', bitti: 'Bitti' }[kn.durum];
          h += `<div class="konu"><div class="kad">${esc(kn.ad)}${kn.durum === 'bitti' && a > 0 ? `<br><span class="ktekrar">tekrar ${a}/${TEKRAR_GUN.length}</span>` : ''}</div><button class="pill ${kn.durum === 'yok' ? '' : kn.durum}" data-act="konu" data-k="${esc(k)}" data-kn="${esc(kn.id)}">${etiket}</button></div>`;
        }
      }
      h += `</div>`;
    }
    h += `<p class="ozet">Çubuktaki dikey çizgi, bugün olman gereken noktadır. Konu durumuna dokunarak değiştirirsin: Başlanmadı, Devam, Bitti.</p>`;
    return h;
  }

  function rYan() {
    const t = bugunIso();
    const hb = haftaBas(t);
    const sp = sporHafta().length;
    const kalanGun = 7 - ((dateOf(t).getDay() + 6) % 7); // bugün dahil, pazar'a kadar
    const eksik = Math.max(0, SPOR_HEDEF - sp);
    const vv = gunVeri(t);
    const yanB = vv ? vv.bloklar.filter((b) => b.kat !== 'ders') : [];
    let h = '';
    if (yanB.length) {
      h += `<h3 class="bas">Bugünün yan görevleri</h3><div class="yan">${yanB.map((b) => `<div class="yan-satir k-${b.kat}"><div class="sol"><span class="saat">${b.bas}-${b.bit} · ${KAT[b.kat]}</span><span class="baslik">${esc(b.baslik)}</span></div>${mini('isaret', t, b)}</div>`).join('')}</div>`;
    }
    const ingB = devirler().filter((x) => x.kat === 'ingilizce');
    if (ingB.length) h += `<div class="card uyari"><h4>İngilizce borcu</h4><p>${esc(ingB[0].baslik)}. Bugün 1 ek blok yeter.</p><div class="dugmeler"><button class="d on" data-act="dv-yap" data-k="${esc(ingB[0].key)}">Yaptım</button></div></div>`;
    h += `<h3 class="bas">Spor</h3><div class="card k-spor"><div class="noktalar">${Array.from({ length: Math.max(SPOR_HEDEF, sp) }, (_, i) => `<span class="nokta ${i < sp ? 'dolu' : ''}"></span>`).join('')}</div>
      <p class="ozet">${eksik === 0 ? 'Bu haftanın hedefi tamam.' : `Bu hafta ${eksik} antrenman kaldı, haftanın bitmesine ${kalanGun} gün var.${eksik >= kalanGun ? ' Her gün gitmen gerekiyor, yoksa hedef kaçar.' : ''}`}</p>`;
    const sg = sporGunleri().reverse().slice(0, 8);
    h += sg.map((d) => `<div class="liste-satir"><span>${esc(uzunTarih(d))}</span><span>${sa(gunDakika('spor')[d])}</span></div>`).join('');
    h += `</div>`;
    const im = gunDakika('ingilizce');
    const gunler = Object.keys(im).sort().reverse();
    const haftaIng = gunler.filter((d) => d >= hb).length;
    h += `<h3 class="bas">İngilizce</h3><div class="card k-ingilizce"><p class="ozet">Hedef: ikinci dönem proje ve sunumu. Her gün kısa konuşma, haftada yazı.</p>
      <div class="istat"><div><b>${haftaIng}</b><span>bu hafta gün</span></div><div><b>${ingSeri()}</b><span>art arda gün</span></div><div><b>${sa(Object.values(im).reduce((x, y) => x + y, 0))}</b><span>toplam</span></div></div>`;
    h += gunler.slice(0, 8).map((d) => `<div class="liste-satir"><span>${esc(kisaTarih(d))}</span><span>${sa(im[d])}</span></div>`).join('');
    h += `</div><h3 class="bas">Sık yaptığım hatalar</h3><div class="card">`;
    if (!st.hatalar.length) h += `<p class="ozet">Konuşma veya yazıdan sonra tekrar eden hatayı buraya yaz. Claude haftalık pratiği buna göre verir.</p>`;
    st.hatalar.forEach((x, i) => { h += `<div class="hata"><span>${esc(x.m)}</span><button data-act="hata-sil" data-i="${i}" aria-label="sil">✕</button></div>`; });
    h += `<input type="text" id="hata-m" placeholder="Tekrar eden hata ekle"><button class="ikinci" data-act="hata-ekle">Ekle</button></div>`;
    h += `<h3 class="bas">Planda olmayan çalışma</h3>`;
    if (!eyAcik) h += `<button class="ikinci" data-act="ey-ac">+ Ek spor veya İngilizce ekle</button>`;
    else h += `<div class="card"><select id="ey-kat"><option value="ingilizce">İngilizce</option><option value="spor">Spor</option></select><input type="number" id="ey-dk" inputmode="numeric" placeholder="Süre (dakika)" min="5" max="600"><input type="text" id="ey-not" placeholder="Ne yaptın? (kısa)"><div class="dugmeler"><button class="d" data-act="ey-iptal">Vazgeç</button><button class="d on" data-act="ey-ekle">Ekle</button></div></div>`;
    return h;
  }

  function rGecmis() {
    const t = bugunIso();
    let h = `<div class="seg">${[['gunler', 'Geçmiş'], ['yaklasan', 'Yaklaşan'], ['plan', 'Plan yükle'], ['yedek', 'Yedek']].map(([k, a]) => `<button class="${gSek === k ? 'on' : ''}" data-act="gsek" data-k="${k}">${a}</button>`).join('')}</div>`;
    if (gSek === 'gunler') {
      h += `<button class="ikinci" data-act="hafta-kopya">Son 7 günü kopyala (Claude'a gönder)</button>`;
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
    } else if (gSek === 'yaklasan') {
      const ilk = Object.keys(plan.gunler).filter((d) => d > t).sort();
      if (!ilk.length) h += `<div class="card bos"><h4>Planlanmış gün yok</h4><p>Claude'dan plan kodu iste, Plan yükle'den yapıştır.</p></div>`;
      for (const d of ilk) {
        const g = plan.gunler[d];
        h += `<div class="card hgun"><h4>${esc(uzunTarih(d))}${g.yer ? `<span class="chip">${esc(g.yer)}</span>` : ''}${g.tip ? `<span class="chip ${g.tip}">${g.tip === 'agir' ? 'Ağır' : 'Hafif'}</span>` : ''}</h4><ul>${g.bloklar.map((b) => `<li><span>${b.bas}</span>${esc(b.baslik)}${b.opsiyonel ? ' (opsiyonel)' : ''}</li>`).join('')}</ul></div>`;
      }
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
    if (tab === 'bugun') h = rBugun(); else if (tab === 'dersler') h = rDersler(); else if (tab === 'yan') h = rYan(); else h = rGecmis();
    $('#ic').innerHTML = h;
    document.querySelectorAll('.odak-ekran').forEach((x) => x.remove());
    if (odak) {
      const g = plan.gunler[odak.d]; const b = g && g.bloklar.find((y) => String(y.id) === odak.id);
      if (b) { const o = document.createElement('div'); o.className = 'odak-ekran'; o.innerHTML = `<span class="etiket">${esc(KAT[b.kat])}${b.ders ? ' · ' + esc(dersAd(b.ders)) : ''}</span><h1>${esc(b.baslik)}</h1><div id="od-sayac" class="od-sayac"></div><p>${esc(b.detay || '')}</p><div class="dugmeler"><button class="d" data-act="odak-cik">Çık</button><button class="d on" data-act="isaret" data-d="${odak.d}" data-id="${esc(b.id)}" data-v="yapti">Bitirdim</button></div>`; document.body.appendChild(o); odakSayac(); }
      else odak = null;
    }
    document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
  }

  // ---------- olaylar ----------
  function isaretle(d, id, v, gecmisMi) {
    if (odak && odak.id === id && odak.d === d) { odak = null; try { if (wake) wake.release(); } catch (e) { /* yok */ } wake = null; }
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
      else if (a === 'odak') { odak = { d: el.dataset.d, id: el.dataset.id }; try { if (navigator.wakeLock) navigator.wakeLock.request('screen').then((w) => { wake = w; }).catch(() => {}); } catch (err) { /* yok */ } render(); }
      else if (a === 'odak-cik') { odak = null; try { if (wake) wake.release(); } catch (err) { /* yok */ } wake = null; render(); }
      else if (a === 'g-isaret') isaretle(el.dataset.d, el.dataset.id, el.dataset.v, true);
      else if (a === 'dv-yap') {
        const x = devirler().find((y) => y.key === el.dataset.k);
        if (x) {
          st.cozum[x.key] = { durum: 'yapti', tarih: bugunIso() };
          st.ekstra.push({ tarih: bugunIso(), kat: x.kat, ders: x.ders || null, konu: x.konu || null, dk: x.dk, baslik: x.baslik, kaynak: 'devir' });
          if (x.ders && x.konu && st.dersler[x.ders]) { const kn = st.dersler[x.ders].konular.find((y) => y.id === x.konu); if (kn && kn.durum === 'yok') kn.durum = 'devam'; }
          saveAll(); render();
        }
      } else if (a === 'dv-yarim') {
        const x = devirler().find((y) => y.key === el.dataset.k);
        if (x) {
          const yarisi = Math.max(5, Math.ceil(x.dk / 2));
          st.ilerleme[x.key] = (st.ilerleme[x.key] || 0) + yarisi;
          st.ekstra.push({ tarih: bugunIso(), kat: x.kat, ders: x.ders || null, konu: x.konu || null, dk: yarisi, baslik: x.baslik, kaynak: 'devir' });
          saveAll(); render();
        }
      } else if (a === 'dv-vaz') {
        if (confirm('Bu işi listeden çıkarayım mı? Geçmişte "vazgeçildi" olarak kalır.')) {
          st.cozum[el.dataset.k] = { durum: 'vazgec', tarih: bugunIso() };
          saveAll(); render();
        }
      } else if (a === 'ek-ac') { ekAcik = true; ekForm = { ders: '' }; render(); }
      else if (a === 'ek-iptal') { ekAcik = false; render(); }
      else if (a === 'ek-ekle') {
        const ders = $('#ek-ders').value, konuId = $('#ek-konu').value, not = $('#ek-not').value.trim().slice(0, 80);
        const dkk = parseInt($('#ek-dk').value, 10);
        if (!ders) { toast('Ders seç'); return; }
        const kn = konuId ? st.dersler[ders].konular.find((y) => y.id === konuId) : null;
        if (!kn && !not) { toast('Konu seç veya yaz'); return; }
        st.eklenen.push({ id: Date.now().toString(36) + Math.floor(Math.random() * 99), tarih: bugunIso(), ders, konu: kn ? kn.id : null, baslik: dersAd(ders) + ': ' + (kn ? kn.ad : not), dk: dkk, durum: 'yok' });
        ekAcik = false; saveAll(); render();
      } else if (a === 'ek-isaret') {
        const e = st.eklenen.find((y) => y.id === el.dataset.id);
        if (e) {
          e.durum = e.durum === el.dataset.v ? 'yok' : el.dataset.v;
          if (e.durum === 'yapti' && e.konu && st.dersler[e.ders]) { const kn = st.dersler[e.ders].konular.find((y) => y.id === e.konu); if (kn && kn.durum === 'yok') kn.durum = 'devam'; }
          saveAll(); render();
        }
      } else if (a === 'ek-sil') { st.eklenen = st.eklenen.filter((y) => y.id !== el.dataset.id); saveAll(); render(); }
      else if (a === 'ey-ac') { eyAcik = true; render(); }
      else if (a === 'ey-iptal') { eyAcik = false; render(); }
      else if (a === 'ey-ekle') {
        const dkk = parseInt($('#ey-dk').value, 10);
        if (!dkk || dkk < 5 || dkk > 600) { toast('Süre 5-600 dk olmalı'); return; }
        st.ekstra.push({ tarih: bugunIso(), kat: $('#ey-kat').value, ders: null, dk: dkk, baslik: $('#ey-not').value.trim().slice(0, 80), kaynak: 'ek' });
        eyAcik = false; saveAll(); render();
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
          st.dersler = st.dersler || {}; st.gecmis = st.gecmis || {}; st.cozum = st.cozum || {}; st.ekstra = st.ekstra || []; st.hatalar = st.hatalar || []; st.sinavlar = st.sinavlar || {}; st.eklenen = st.eklenen || []; st.ilerleme = st.ilerleme || {};
          saveAll(); gunleriKapat(); mesaj = { yer: 'yedek', t: 'ok', m: 'Yedek yüklendi.' };
        } catch (err) { mesaj = { yer: 'yedek', t: 'err', m: 'Yüklenemedi: ' + err.message }; }
        render();
      }
      return;
    }
    const tb = e.target.closest('.tabs button');
    if (tb) { tab = tb.dataset.tab; window.scrollTo(0, 0); render(); }
  });

  function odakSayac() {
    if (!odak) return;
    const g = plan.gunler[odak.d]; const b = g && g.bloklar.find((y) => String(y.id) === odak.id); const el = $('#od-sayac');
    if (!b || !el) return;
    const x = new Date(); const kal = toDk(b.bit) * 60 - (x.getHours() * 3600 + x.getMinutes() * 60 + x.getSeconds());
    el.textContent = kal > 0 ? `${pad(Math.floor(kal / 60))}:${pad(kal % 60)}` : 'Süre doldu';
  }
  document.addEventListener('change', (e) => { if (e.target && e.target.id === 'ek-ders') { ekForm.ders = e.target.value; const n = $('#ek-not') ? $('#ek-not').value : ''; render(); if ($('#ek-not')) $('#ek-not').value = n; } });
  function odakta() { const a = document.activeElement; return a && /^(TEXTAREA|INPUT|SELECT)$/.test(a.tagName); }
  setInterval(() => {
    const x = new Date();
    $('#saat').textContent = pad(x.getHours()) + ':' + pad(x.getMinutes());
    odakSayac();
  }, 1000);
  setInterval(() => { gunleriKapat(); if (!odakta() && tab === 'bugun') render(); }, 30000);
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
