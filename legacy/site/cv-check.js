/*
 * CV okunabilirlik kontrolü (ATS uyumu).
 *
 * Neden tarayıcıda: CV kişisel veri içerir. Dosya sunucuya hiç gönderilmez; metin çıkarma ve
 * kuralların hepsi kullanıcının cihazında çalışır. Bu yüzden ek sunucu maliyeti de yoktur.
 *
 * Skor bir "okunabilirlik göstergesi"dir. Gerçek bir ATS'nin sizi geçireceğini garanti etmez:
 * Workday, SuccessFactors, SmartRecruiters gibi sistemler CV'yi farklı ayrıştırır.
 *
 * Bölümler:
 *   1) analyze(): saf kural motoru (Node'da test edilir, DOM gerektirmez)
 *   2) extractPdf / extractDocx: tarayıcıda dosyadan metin ve yapı bilgisi çıkarır
 *   3) mountUI(): panodaki "CV kontrolü" penceresi
 */
(function (root) {
  'use strict';

  // ---------- 1) Kural motoru ----------

  const SEV = { crit: 30, warn: 10, info: 3 }; // skordan düşülen puan
  const MONTHS = 'jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|mär|mai|okt|dez|oca|şub|nis|haz|tem|ağu|eyl|eki|kas|ara';

  // Başlık satırının TAMAMI eşleşmeli: "Internship at Siemens" gibi gövde satırları başlık sayılmasın.
  const SECTION_PATTERNS = {
    experience: /^(work experience|professional experience|experience|internships?|berufserfahrung|praktika|praktische erfahrung|deneyim|deneyimler|iş deneyimi|staj|stajlar|staj deneyimi)$/i,
    education: /^(education|ausbildung|bildung|studium|akademischer werdegang|eğitim|egitim|eğitim bilgileri)$/i,
    skills: /^(technical skills|skills|key skills|kenntnisse|fähigkeiten|fachkenntnisse|it-kenntnisse|beceriler|yetenekler|yetkinlikler|teknik beceriler)$/i,
    languages: /^(languages?|sprachen|sprachkenntnisse|diller|yabancı dil|yabancı diller)$/i,
  };
  // Türkçe büyük harfler ("EĞİTİM") JS'te /i ile eşleşmez; küçük harfe Türkçe kurallarıyla çevirip de dene.
  const matchHeading = (re, t) => re.test(t) || re.test(t.toLocaleLowerCase('tr'));
  const SECTION_LABEL = { experience: 'Deneyim', education: 'Eğitim', skills: 'Beceriler', languages: 'Diller' };

  const STOPWORDS = {
    tr: ['ve', 'ile', 'bir', 'için', 'bu', 'olarak', 'üniversitesi', 'mühendisliği', 'deneyim', 'eğitim'],
    en: ['and', 'the', 'with', 'for', 'university', 'engineering', 'experience', 'education', 'of'],
    de: ['und', 'der', 'die', 'das', 'mit', 'für', 'universität', 'ingenieurwesen', 'erfahrung', 'ausbildung'],
  };

  function detectLanguage(text) {
    const words = text.toLowerCase().match(/[a-zçğıöşüäß]+/g) || [];
    const score = {};
    for (const lang in STOPWORDS) {
      const set = new Set(STOPWORDS[lang]);
      score[lang] = words.reduce((n, w) => n + (set.has(w) ? 1 : 0), 0);
    }
    const best = Object.keys(score).sort((a, b) => score[b] - score[a])[0];
    return score[best] >= 3 ? best : null;
  }

  // Tarih aralıkları ("07/2025 - 09/2025") rakam ve ayraçtan oluştuğu için telefon sanılmasın.
  function findPhone(text) {
    const re = /\+?\d[\d \t().\/-]{7,}\d/g;
    let m;
    while ((m = re.exec(text))) {
      const s = m[0], digits = s.replace(/\D/g, '');
      if (digits.length < 9 || digits.length > 15) continue;
      if (/\b(0?[1-9]|1[0-2])[\/.-](19|20)\d{2}\b/.test(s) || /(19|20)\d{2}\s*[-–]\s*(19|20)\d{2}/.test(s)) continue;
      return s.trim();
    }
    return null;
  }

  function dateFamilies(text) {
    const fams = new Set();
    if (/\b(0?[1-9]|1[0-2])[./-](19|20)\d{2}\b/.test(text)) fams.add('AA/YYYY');
    if (/\b(19|20)\d{2}[./-](0?[1-9]|1[0-2])\b/.test(text)) fams.add('YYYY-AA');
    if (/\b(0?[1-9]|[12]\d|3[01])[./](0?[1-9]|1[0-2])[./](19|20)\d{2}\b/.test(text)) fams.add('GG.AA.YYYY');
    if (new RegExp('\\b(' + MONTHS + ')[a-zäöüş]*\\.?\\s+(19|20)\\d{2}\\b', 'i').test(text)) fams.add('Ay YYYY');
    if (/\b(19|20)\d{2}\s*[-–—]\s*((19|20)\d{2}|heute|present|current|devam|günümüz|halen)\b/i.test(text)) fams.add('YYYY-YYYY');
    return [...fams];
  }

  /**
   * @param {object} d
   *   text: string                çıkarılan düz metin
   *   format: 'pdf' | 'docx'
   *   pages: number               PDF sayfa sayısı (docx için tahmin edilir)
   *   fileName, fileSize
   *   multiColumn: boolean        PDF'te yan yana sütun tespit edildi mi
   *   docx: { tables, textboxes, images, columns, headerText }  yalnızca docx
   */
  function analyze(d) {
    const text = (d.text || '').replace(/\r/g, '');
    const checks = [];
    const add = (id, sev, title, detail, fix) => checks.push({ id, sev, title, detail: detail || '', fix: fix || '' });
    const words = (text.match(/\S+/g) || []).length;
    const pages = d.pages || Math.max(1, Math.ceil(words / 450));
    const info = { words, pages, lang: detectLanguage(text), format: d.format };

    // 1. Metin çıkarılabiliyor mu: taranmış/görsel CV'de ATS hiçbir şey okuyamaz.
    if (text.replace(/\s/g, '').length < 150) {
      add('text', 'crit', 'Metin okunamadı',
        'Dosyadan neredeyse hiç metin çıkmadı. CV bir görsel ya da taranmış sayfa olabilir; ATS bunu boş görür.',
        'CV\'yi Word ya da Google Docs\'ta yazıp "PDF olarak indir" ile dışa aktar. Ekran görüntüsü/tarama kullanma.');
      return finish(checks, info);
    }
    add('text', 'ok', 'Metin okunabiliyor');

    // 2. İletişim bilgisi
    const hasEmail = /[\w.+-]+@[\w-]+\.[\w.-]+/.test(text);
    const hasPhone = !!findPhone(text);
    const headText = d.docx && d.docx.headerText ? d.docx.headerText : '';
    const contactOnlyInHeader = !hasEmail && /[\w.+-]+@[\w-]+\.[\w.-]+/.test(headText);
    if (contactOnlyInHeader) {
      add('contact', 'crit', 'İletişim bilgisi üst/alt bilgide',
        'E-posta yalnızca sayfa üst/alt bilgisinde görünüyor; birçok ATS bu alanı hiç okumaz.',
        'İletişim bilgilerini sayfanın ana gövdesine, en üste taşı.');
    } else if (!hasEmail || !hasPhone) {
      add('contact', 'warn', 'İletişim bilgisi eksik ya da okunamıyor',
        (hasEmail ? '' : 'E-posta bulunamadı. ') + (hasPhone ? '' : 'Telefon bulunamadı.'),
        'E-posta ve telefonu düz yazıyla, ikonsuz ve gövde metninde yaz.');
    } else add('contact', 'ok', 'E-posta ve telefon okunuyor');

    // 3. Bölüm başlıkları
    const found = {};
    for (const line of text.split('\n')) {
      const t = line.trim().replace(/[:：]$/, '');
      if (!t || t.length > 40) continue;
      for (const k in SECTION_PATTERNS) if (matchHeading(SECTION_PATTERNS[k], t)) found[k] = true;
    }
    const missing = ['experience', 'education', 'skills'].filter(k => !found[k]);
    if (missing.length >= 2) {
      add('sections', 'warn', 'Standart bölüm başlıkları bulunamadı',
        'Bulunamayanlar: ' + missing.map(k => SECTION_LABEL[k]).join(', ') + '. ATS içeriği başlıklara göre sınıflandırır.',
        'Başlıkları yalın yaz: "Deneyim", "Eğitim", "Beceriler" (ilan dili İngilizce/Almanca ise "Experience/Education/Skills" ya da "Berufserfahrung/Ausbildung/Kenntnisse").');
    } else if (missing.length === 1) {
      add('sections', 'info', SECTION_LABEL[missing[0]] + ' başlığı bulunamadı', '', 'Standart başlık kullan: "' + SECTION_LABEL[missing[0]] + '".');
    } else add('sections', 'ok', 'Standart bölüm başlıkları var');

    // 4. Yerleşim: sütun, tablo, metin kutusu
    if (d.format === 'pdf' && d.multiColumn) {
      add('layout', 'warn', 'Çok sütunlu yerleşim algılandı',
        'Yan yana sütunlar ATS\'de iç içe geçip okuma sırasını bozabilir (örneğin beceriler deneyimle karışır).',
        'Tek sütunlu bir şablon kullan; yan paneli (iletişim, beceriler) sayfanın üstüne ya da altına taşı.');
    } else if (d.format === 'docx' && d.docx) {
      if (d.docx.textboxes > 0) add('layout', 'crit', 'Metin kutusu kullanılmış',
        d.docx.textboxes + ' metin kutusu var; birçok ATS kutu içindeki metni okumaz ya da yanlış yere koyar.',
        'Metin kutularını kaldır, içeriği normal paragraf olarak yaz.');
      else if (d.docx.tables > 0 || d.docx.columns > 1) add('layout', 'warn', 'Tablo ya da sütun yerleşimi',
        'Tablo/sütunlar okuma sırasını bozabilir.',
        'Düzeni tablo yerine paragraf ve madde işaretleriyle kur; sütun sayısını 1 yap.');
      else add('layout', 'ok', 'Tek akışlı yerleşim');
    } else add('layout', 'ok', 'Tek sütunlu yerleşim');

    // 5. Tarih biçimi
    const fams = dateFamilies(text);
    if (fams.length === 0) add('dates', 'warn', 'Tarih bulunamadı',
      'ATS deneyim süresini tarihlerden hesaplar.', 'Her deneyim ve eğitim için tarih aralığı yaz (örn. 07/2025 – 09/2025).');
    else if (fams.length >= 3) add('dates', 'warn', 'Tarih biçimleri karışık',
      'Kullanılan biçimler: ' + fams.join(', ') + '.', 'Tek biçimde birleştir (örn. hepsi AA/YYYY).');
    else if (fams.length === 2) add('dates', 'info', 'İki farklı tarih biçimi var', fams.join(', '), 'Tek biçime indirmek en güvenlisi.');
    else add('dates', 'ok', 'Tarih biçimi tutarlı');

    // 6. Özel karakter, ikon, ligatür, ayrık harf
    const pua = (text.match(/[-]/g) || []).length;
    const emoji = (text.match(/\p{Extended_Pictographic}/gu) || []).length;
    const rating = /[●○★☆◆◇■□▪▫]{3,}/.test(text);
    if (pua + emoji > 0) add('symbols', 'warn', 'İkon/özel karakter var',
      (pua + emoji) + ' ikon ya da emoji karakteri; ATS bunları kutu (□) ya da boşluk olarak okuyabilir.',
      'İletişim ikonlarını (telefon, mektup) sil, yalnızca düz metin bırak.');
    else add('symbols', 'ok', 'İkon ve emoji yok');
    if (rating) add('rating', 'warn', 'Puanlı beceri göstergesi',
      '●●●○○ benzeri puanlamalar ATS için anlamsızdır ve beceri anahtar kelimesini kirletir.',
      'Beceri seviyesini kelimeyle yaz ("ileri", "orta") ya da kaldır.');
    if (/[ﬀ-ﬆ]/.test(text)) add('ligature', 'warn', 'Ligatür karakterleri var',
      '"fi", "fl" gibi birleşik harfler anahtar kelime aramasını bozabilir (örn. "Workflow").',
      'PDF\'yi başka bir yazı tipiyle dışa aktar ya da Word\'den "ISO 19005-1 uyumlu (PDF/A)" seçeneğiyle kaydet.');
    if (/(?:\b[\p{L}]\s){6,}/u.test(text)) add('spaced', 'warn', 'Harfler ayrık çıkıyor',
      'Metin "P y t h o n" gibi harf harf çıkıyor; anahtar kelimeler eşleşmez.',
      'Harf aralığı (tracking) ayarını normale al ya da CV\'yi farklı bir şablonda yeniden dışa aktar.');

    // 7. Uzunluk
    if (pages > 2) add('length', 'warn', 'CV ' + pages + ' sayfa', 'Staj başvurusunda 1–2 sayfa beklenir.', '2 sayfaya indir.');
    else if (words < 150) add('length', 'warn', 'CV çok kısa', words + ' kelime var.', 'Deneyim, proje ve becerileri biraz daha ayrıntılandır.');
    else add('length', 'ok', 'Uzunluk uygun (' + pages + ' sayfa, ' + words + ' kelime)');

    // 8. DOCX görseller (fotoğraf, ikon)
    if (d.docx && d.docx.images > 0) add('images', 'info', 'Dosyada ' + d.docx.images + ' görsel var',
      'Fotoğraf ve ikonlar ATS tarafından okunmaz.', 'Başvurduğun ülke/şirket fotoğraf istemiyorsa kaldır; metin bilgisi görselin içinde olmasın.');

    // 9. Dosya adı ve boyut
    const name = d.fileName || '';
    if (name && (/\s/.test(name) || /[çğıöşüÇĞİÖŞÜ]/.test(name))) add('filename', 'info', 'Dosya adı sade değil',
      '"' + name + '"', 'Boşluk ve Türkçe karakter olmadan adlandır: Ad_Soyad_CV.pdf');
    if (d.fileSize && d.fileSize > 2 * 1024 * 1024) add('size', 'warn', 'Dosya büyük (' + (d.fileSize / 1048576).toFixed(1) + ' MB)',
      'Bazı başvuru sistemleri 2 MB üstünü reddeder.', 'Görselleri küçült ya da kaldır.');

    return finish(checks, info);
  }

  function finish(checks, info) {
    let score = 100;
    for (const c of checks) if (c.sev !== 'ok') score -= SEV[c.sev];
    // Metin hiç okunmuyorsa diğer kurallar zaten çalışmadı; skor düşük kalmalı.
    if (checks.some(c => c.id === 'text' && c.sev === 'crit')) score = Math.min(score, 20);
    score = Math.max(0, Math.min(100, score));
    const level = score >= 85 ? 'good' : score >= 60 ? 'fix' : 'risk';
    const order = { crit: 0, warn: 1, info: 2, ok: 3 };
    checks.sort((a, b) => order[a.sev] - order[b.sev]);
    return { score, level, checks, info };
  }

  // ---------- 2) Dosyadan metin çıkarma (yalnızca tarayıcı) ----------

  const PDFJS = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
  const PDFJS_WORKER = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
  const JSZIP = 'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js';

  // Dış kaynaklı dosyaların SHA-384 özetleri (SRI). Eskiden CDN'den gelen dosya olduğu gibi çalıştırılıyordu;
  // artık CDN değiştirilse ya da ele geçirilse tarayıcı dosyayı reddeder (CV verisi başka yere sızamaz).
  // Sürüm yükseltilirse özet de yenilenmeli: curl -sL URL | openssl dgst -sha384 -binary | openssl base64 -A
  const SRI = {
    'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js': 'sha384-/1qUCSGwTur9vjf/z9lmu/eCUYbpOTgSjmpbMQZ1/CtX2v/WcAIKqRv+U1DUCG6e',
    'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js': 'sha384-SnzOobpRMLXZ52iJvZm/C0fYw0OQemTXzTjIsdsfMcrCtCEe9qgzxTd3RSklO5x2',
    'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js': 'sha384-+mbV2IY1Zk/X1p/nWllGySJSUN8uMs+gUAN10Or95UBH0fpj6GfKgPmgC5EXieXG',
    'https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js': 'sha384-weMABwrltA6jWR8DDe9Jp5blk+tZQh7ugpCsF3JwSA53WZM9/14PjS5LAJNHNjAI',
    'https://cdn.jsdelivr.net/npm/@pdf-lib/fontkit@1.1.1/dist/fontkit.umd.min.js': 'sha384-2p6U+1mmqF10USehFeRiyG2ESG9FwIqN+jxULn5w9jjQIihSn9Pt13dVCn/Hawjn',
    'https://cdn.jsdelivr.net/npm/dejavu-fonts-ttf@2.37.3/ttf/DejaVuSans.ttf': 'sha384-WWCI8RVJmiZvis8EpwnSyGn7cTtzGfshxkxsg5ZuL9AUFpzKg99zhn/2lkFh2+vG',
    'https://cdn.jsdelivr.net/npm/dejavu-fonts-ttf@2.37.3/ttf/DejaVuSans-Bold.ttf': 'sha384-NaVuSXCZeye4QyXzNedGU5Jz3B9xbAydt90g8TJAfHeosmQCXUNytQnYH5ZzJgKv',
  };

  function loadScript(src) {
    return new Promise((res, rej) => {
      if (document.querySelector('script[data-cv="' + src + '"]')) return res();
      const s = document.createElement('script');
      s.src = src; s.dataset.cv = src; s.crossOrigin = 'anonymous'; s.integrity = SRI[src];
      s.onload = res; s.onerror = () => rej(new Error('Kütüphane yüklenemedi'));
      document.head.appendChild(s);
    });
  }

  // pdf.js işçisini (worker) doğrudan adresinden başlatınca bütünlük kontrolü yapılamıyor; özetiyle indirip
  // tarayıcı içi (blob) adresten başlatıyoruz.
  let workerUrl = null;
  async function pdfWorkerUrl() {
    if (!workerUrl) {
      const r = await fetch(PDFJS_WORKER, { integrity: SRI[PDFJS_WORKER] });
      if (!r.ok) throw new Error('Kütüphane yüklenemedi');
      workerUrl = URL.createObjectURL(new Blob([await r.text()], { type: 'text/javascript' }));
    }
    return workerUrl;
  }

  async function extractPdf(file) {
    await loadScript(PDFJS);
    const pdfjs = root.pdfjsLib;
    pdfjs.GlobalWorkerOptions.workerSrc = await pdfWorkerUrl();
    const pdf = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
    let text = '', sidebarLines = 0;
    for (let p = 1; p <= pdf.numPages; p++) {
      const page = await pdf.getPage(p);
      const W = page.view[2] - page.view[0];
      const items = (await page.getTextContent()).items.filter(i => i.str && i.str.trim());
      // Aynı satırdaki parçaları y koordinatına göre grupla (±3 birim tolerans).
      const rows = [];
      for (const it of items) {
        const y = it.transform[5], x = it.transform[4];
        let row = rows.find(r => Math.abs(r.y - y) <= 3);
        if (!row) rows.push(row = { y, parts: [] });
        row.parts.push({ x, end: x + (it.width || 0), str: it.str });
      }
      rows.sort((a, b) => b.y - a.y);
      // Yan sütun: satırın solunda bir parça varken, sayfanın %30–65'inde yeni bir parça başlıyor ve araları açık.
      const sideXs = [];
      for (const r of rows) {
        r.parts.sort((a, b) => a.x - b.x);
        for (let i = 1; i < r.parts.length; i++) {
          const q = r.parts[i], prev = r.parts[i - 1];
          if (q.x > 0.30 * W && q.x < 0.65 * W && q.x - prev.end > 0.08 * W) { sideXs.push(q.x); break; }
        }
      }
      sidebarLines += sideXs.length;
      if (sideXs.length >= 6) {
        // Okuma sırası: önce sol sütun baştan sona, sonra sağ sütun (satır satır karıştırmak yerine).
        const split = Math.min(...sideXs) - 4;
        for (const side of [0, 1]) for (const r of rows) {
          const t = r.parts.filter(q => (q.x < split) === (side === 0)).map(q => q.str).join(' ');
          if (t.trim()) text += t + '\n';
        }
      } else {
        for (const r of rows) text += r.parts.map(q => q.str).join(' ') + '\n';
      }
    }
    return { text, pages: pdf.numPages, multiColumn: sidebarLines >= 6, format: 'pdf' };
  }

  async function extractDocx(file) {
    await loadScript(JSZIP);
    const zip = await root.JSZip.loadAsync(await file.arrayBuffer());
    const parse = async path => {
      const f = zip.file(path);
      return f ? new DOMParser().parseFromString(await f.async('string'), 'application/xml') : null;
    };
    const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
    const inFallback = n => { for (let p = n.parentNode; p; p = p.parentNode) if (p.localName === 'Fallback') return true; return false; };
    const paras = doc => [...doc.getElementsByTagNameNS(W, 'p')].filter(p => !inFallback(p))
      .map(p => [...p.getElementsByTagNameNS(W, 't')].map(t => t.textContent).join('')).join('\n');
    const body = await parse('word/document.xml');
    if (!body) throw new Error('Geçerli bir .docx değil');
    // mc:Fallback içindeki metin kutusu kopyalarını sayma.
    const boxes = [...body.getElementsByTagNameNS(W, 'txbxContent')].filter(n => {
      for (let p = n.parentNode; p; p = p.parentNode) if (p.localName === 'Fallback') return false;
      return true;
    }).length;
    let headerText = '';
    for (const name of Object.keys(zip.files).filter(n => /^word\/(header|footer)\d*\.xml$/.test(n))) {
      const doc = await parse(name);
      if (doc) headerText += paras(doc) + '\n';
    }
    // Görseli w:drawing ile değil a:blip ile say: metin kutuları da w:drawing içinde durur.
    const A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
    const images = [...body.getElementsByTagNameNS(A, 'blip')].filter(n => {
      for (let p = n.parentNode; p; p = p.parentNode) if (p.localName === 'Fallback') return false;
      return true;
    }).length + body.getElementsByTagName('v:imagedata').length;
    const cols = Math.max(1,...[...body.getElementsByTagNameNS(W, 'cols')].map(c => parseInt(c.getAttributeNS(W, 'num') || '1', 10)));
    return {
      text: paras(body), format: 'docx',
      docx: {
        tables: body.getElementsByTagNameNS(W, 'tbl').length,
        textboxes: boxes,
        images,
        columns: cols,
        headerText,
      },
    };
  }

  async function extractFile(file) {
    const name = file.name.toLowerCase();
    if (name.endsWith('.pdf')) return extractPdf(file);
    if (name.endsWith('.docx')) return extractDocx(file);
    throw new Error('Yalnızca PDF ve DOCX desteklenir');
  }

  const metaOf = file => ({ fileName: file.name, fileSize: file.size });

  async function checkFile(file) {
    return analyze(Object.assign(metaOf(file), await extractFile(file)));
  }

  // ---------- 2b) Otomatik düzeltme, temiz PDF üretimi, yeniden test ----------

  const HEADINGS = {
    summary: { re: /^(profile|summary|about me|profil|kurzprofil|özet|hakkımda)$/i, t: { en: 'Profile', de: 'Profil', tr: 'Özet' } },
    experience: { re: SECTION_PATTERNS.experience, t: { en: 'Experience', de: 'Berufserfahrung', tr: 'Deneyim' } },
    education: { re: SECTION_PATTERNS.education, t: { en: 'Education', de: 'Ausbildung', tr: 'Eğitim' } },
    projects: { re: /^(projects?|projekte|projeler)$/i, t: { en: 'Projects', de: 'Projekte', tr: 'Projeler' } },
    skills: { re: SECTION_PATTERNS.skills, t: { en: 'Skills', de: 'Kenntnisse', tr: 'Beceriler' } },
    languages: { re: SECTION_PATTERNS.languages, t: { en: 'Languages', de: 'Sprachen', tr: 'Diller' } },
    certificates: { re: /^(certificates?|certifications?|zertifikate|sertifikalar)$/i, t: { en: 'Certificates', de: 'Zertifikate', tr: 'Sertifikalar' } },
    interests: { re: /^(interests|hobbies|interessen|hobbys|ilgi alanları|hobiler)$/i, t: { en: 'Interests', de: 'Interessen', tr: 'İlgi Alanları' } },
  };
  const MONTH_NUM = { jan: 1, feb: 2, mar: 3, 'mär': 3, mrz: 3, apr: 4, may: 5, mai: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, okt: 10, nov: 11, dec: 12, dez: 12,
    oca: 1, 'şub': 2, nis: 4, haz: 6, tem: 7, 'ağu': 8, eyl: 9, eki: 10, kas: 11, ara: 12 };

  function headingKey(line) {
    const t = line.trim().replace(/[:：]$/, '');
    if (!t || t.length > 40) return null;
    for (const k in HEADINGS) if (matchHeading(HEADINGS[k].re, t)) return k;
    return null;
  }

  const pad2 = n => String(n).padStart(2, '0');
  function normalizeDates(text) {
    return text
      .replace(/\b(?:0?[1-9]|[12]\d|3[01])\.(0?[1-9]|1[0-2])\.((?:19|20)\d{2})\b/g, (m, mo, y) => pad2(mo) + '/' + y)
      .replace(new RegExp('\\b(' + Object.keys(MONTH_NUM).join('|') + ')[a-zäöüşğı]*\\.?\\s+((?:19|20)\\d{2})\\b', 'gi'),
        (m, mon, y) => pad2(MONTH_NUM[mon.toLowerCase()]) + '/' + y)
      .replace(/\b(0?[1-9]|1[0-2])[.-]((?:19|20)\d{2})\b/g, (m, mo, y) => pad2(mo) + '/' + y)
      .replace(/\b((?:19|20)\d{2})[.-](0?[1-9]|1[0-2])(?!\d)/g, (m, y, mo) => pad2(mo) + '/' + y);
  }

  /** Kural tabanlı temizlik: içerik eklemez, yalnızca ATS'yi bozan biçim sorunlarını giderir. */
  function normalizeText(text, headerText) {
    let t = (text || '').replace(/\r/g, '')
      .replace(/ﬀ/g, 'ff').replace(/ﬁ/g, 'fi').replace(/ﬂ/g, 'fl').replace(/ﬃ/g, 'ffi').replace(/ﬄ/g, 'ffl').replace(/[ﬅﬆ]/g, 'st')
      .replace(/[-]/gu, '').replace(/\p{Extended_Pictographic}️?/gu, '')
      .replace(/[●○★☆◆◇■□▪▫]{2,}/g, '')
      .replace(/\b(?:\p{L} ){5,}\p{L}\b/gu, m => m.replace(/ /g, ''));
    t = normalizeDates(t);
    let lines = t.split('\n').map(l => l.replace(/[ \t]+/g, ' ').trim());
    const lang = detectLanguage(t) || 'en';
    lines = lines.map(l => { const k = headingKey(l); return k ? HEADINGS[k].t[lang] : l; });
    // İletişim bilgisi gövdenin en üstünde olmalı (üst bilgi ya da sayfa sonundaysa taşı).
    const top = lines.slice(0, 8).join('\n');
    const email = (t.match(/[\w.+-]+@[\w-]+\.[\w.-]+/) || (headerText || '').match(/[\w.+-]+@[\w-]+\.[\w.-]+/) || [])[0];
    const phone = findPhone(t) || findPhone(headerText || '');
    const need = [email, phone].filter(v => v && !top.includes(v));
    if (need.length) lines.splice(headingKey(lines[0] || '') ? 0 : 1, 0, need.join(' | '));
    return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  }

  function parseCV(text) {
    const parsed = { header: [], sections: [] };
    let cur = null;
    for (const line of text.split('\n')) {
      const k = headingKey(line);
      if (k) { cur = { key: k, title: line.trim().replace(/[:：]$/, ''), lines: [] }; parsed.sections.push(cur); }
      else if (!line.trim()) continue;
      else (cur ? cur.lines : parsed.header).push(line.trim());
    }
    return parsed;
  }

  /** AI çıktısına güvenme: yeni sayı, kısaltma ya da fazla yeni kelime içeriyorsa reddet (uydurma önlemi). */
  function guardAI(original, rewritten) {
    const base = normalizeText(original), out = String(rewritten || '');
    const words = s => (s.toLowerCase().match(/[\p{L}\p{N}]+/gu) || []);
    const baseWords = new Set(words(base));
    for (const k in HEADINGS) for (const l in HEADINGS[k].t) words(HEADINGS[k].t[l]).forEach(w => baseWords.add(w));
    const ow = words(out);
    if (ow.length < 0.6 * words(base).length || ow.length > 1.3 * words(base).length) return { ok: false, reason: 'çıktı uzunluğu özgün CV ile uyuşmuyor' };
    const baseNums = new Set(base.match(/\d+/g) || []);
    const nums = (out.match(/\d+/g) || []).filter(n => !baseNums.has(n)); // "C1" içindeki 1 gibi rakamlar da özgün metindeki rakamlarla karşılaştırılır
    if (nums.length) return { ok: false, reason: 'özgün CV\'de olmayan sayı eklendi (' + nums[0] + ')' };
    const acr = (out.match(/\b[\p{Lu}]{2,}\b/gu) || []).filter(a => !baseWords.has(a.toLowerCase()));
    if (acr.length) return { ok: false, reason: 'özgün CV\'de olmayan kısaltma eklendi (' + acr[0] + ')' };
    const novel = ow.filter(w => !baseWords.has(w));
    if (novel.length > 0.08 * ow.length) return { ok: false, reason: 'çok fazla yeni kelime eklendi (' + novel.slice(0, 3).join(', ') + ')' };
    return { ok: true };
  }

  const PDFLIB = 'https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js';
  const FONTKIT = 'https://cdn.jsdelivr.net/npm/@pdf-lib/fontkit@1.1.1/dist/fontkit.umd.min.js';
  const FONT_REG = 'https://cdn.jsdelivr.net/npm/dejavu-fonts-ttf@2.37.3/ttf/DejaVuSans.ttf';
  const FONT_BOLD = 'https://cdn.jsdelivr.net/npm/dejavu-fonts-ttf@2.37.3/ttf/DejaVuSans-Bold.ttf';
  const fontCache = {};
  async function fontBytes(url) {
    if (!fontCache[url]) {
      const r = await fetch(url, { integrity: SRI[url] });
      if (!r.ok) throw new Error('Yazı tipi indirilemedi');
      fontCache[url] = await r.arrayBuffer();
    }
    return fontCache[url];
  }

  /** Tek sütunlu, seçilebilir metinli, Türkçe karakter destekli sade ATS şablonu. */
  async function buildPdf(parsed) {
    await Promise.all([loadScript(PDFLIB), loadScript(FONTKIT)]);
    const { PDFDocument, rgb } = root.PDFLib;
    const doc = await PDFDocument.create();
    doc.registerFontkit(root.fontkit);
    const [reg, bold] = await Promise.all([fontBytes(FONT_REG), fontBytes(FONT_BOLD)]);
    const f = await doc.embedFont(reg, { subset: true }), fb = await doc.embedFont(bold, { subset: true });
    const W = 595.28, H = 841.89, M = 50, MAXW = W - 2 * M;
    let page = doc.addPage([W, H]), y = H - M;
    const ensure = h => { if (y - h < M) { page = doc.addPage([W, H]); y = H - M; } };
    const wrap = (text, font, size, maxW) => {
      const out = []; let cur = '';
      for (const w of text.split(/\s+/)) {
        const t = cur ? cur + ' ' + w : w;
        if (cur && font.widthOfTextAtSize(t, size) > maxW) { out.push(cur); cur = w; } else cur = t;
      }
      if (cur) out.push(cur);
      return out;
    };
    const draw = (text, o) => {
      const font = o.bold ? fb : f, x = M + (o.indent || 0);
      for (const ln of wrap(text, font, o.size, MAXW - (o.indent || 0))) {
        ensure(o.lead);
        page.drawText(ln, { x, y: y - o.size, size: o.size, font, color: rgb(0, 0, 0) });
        y -= o.lead;
      }
    };
    const [name, ...contact] = parsed.header;
    if (name) { draw(name, { size: 18, lead: 24, bold: true }); }
    for (const c of contact) draw(c, { size: 10, lead: 14 });
    for (const sec of parsed.sections) {
      y -= 8; ensure(30);
      draw(sec.title, { size: 12, lead: 16, bold: true });
      page.drawLine({ start: { x: M, y: y + 2 }, end: { x: W - M, y: y + 2 }, thickness: 0.6, color: rgb(0.4, 0.4, 0.4) });
      y -= 4;
      for (const l of sec.lines) {
        const m = l.match(/^[-•*–·]\s+(.*)$/);
        if (m) {
          ensure(14);
          page.drawText('•', { x: M + 2, y: y - 10, size: 10, font: f, color: rgb(0, 0, 0) });
          draw(m[1], { size: 10, lead: 14, indent: 14 });
        } else draw(l, { size: 10, lead: 14 });
      }
    }
    doc.setTitle(name || 'CV');
    return doc.save();
  }

  /**
   * Hataları düzelt, temiz PDF üret, ÜRETİLEN PDF'i yeniden okuyup yeniden test et.
   * aiFn (isteğe bağlı): metni yeniden düzenleyen dış hizmet; çıktısı guardAI'den geçmezse kullanılmaz.
   */
  async function fixAndRebuild(ex, meta, aiFn) {
    const before = analyze(Object.assign({}, meta, ex));
    let text = ex.text, aiUsed = false, aiNote = '';
    if (aiFn) {
      try {
        const out = await aiFn(text, detectLanguage(text) || 'en', before.checks.filter(c => c.sev !== 'ok').map(c => c.id));
        const g = guardAI(text, out);
        if (g.ok) { text = out; aiUsed = true; } else aiNote = 'AI düzeltmesi güvenlik kontrolünü geçemedi (' + g.reason + '); kural tabanlı düzeltme kullanıldı.';
      } catch (e) { aiNote = (e.userMessage || 'AI hizmetine ulaşılamadı (' + e.message + ').') + ' Kural tabanlı düzeltme kullanıldı.'; }
    }
    text = normalizeText(text, ex.docx && ex.docx.headerText);
    const bytes = await buildPdf(parseCV(text));
    const base = (meta.fileName || 'CV').replace(/\.[^.]+$/, '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ı/g, 'i').replace(/İ/g, 'I').replace(/[^\w-]+/g, '_').replace(/^_+|_+$/g, '') || 'CV';
    const fileName = base + '_ATS.pdf';
    const blob = new Blob([bytes], { type: 'application/pdf' });
    const file = new File([blob], fileName, { type: 'application/pdf' });
    const after = analyze(Object.assign({ fileName, fileSize: blob.size }, await extractPdf(file)));
    return { before, after, blob, fileName, text, aiUsed, aiNote };
  }

  // ---------- 3) Arayüz (yalnızca tarayıcı) ----------
  // İki yerleşim: panodaki "CV kontrolü" düğmesi (#cvcheck) pencere açar; /cv sayfasındaki #cvinline kutusu
  // aynı arayüzü sayfanın içinde gösterir (giriş gerektirmez).

  function mountUI() {
    const btn = document.getElementById('cvcheck');
    const inline = document.getElementById('cvinline');
    if (!btn && !inline) return;
    const css = document.createElement('style');
    css.textContent =
      '.cvd{border:1px solid var(--line);background:var(--panel);color:var(--text);border-radius:14px;padding:0;max-width:560px;width:calc(100% - 24px);max-height:90vh}' +
      '.cvd::backdrop{background:#000a}' +
      '.cvd .in{padding:18px}.cvd h2{margin:0 0 4px;font-size:18px}.cvd .sub2{color:var(--muted);font-size:13px;margin:0 0 12px}' +
      '.cvdrop{display:block;border:1.5px dashed var(--line);border-radius:12px;padding:22px;text-align:center;color:var(--muted);cursor:pointer;font-size:14px}' +
      '.cvdrop.on{border-color:var(--accent);color:var(--text)}' +
      '.cvscore{display:flex;align-items:center;gap:14px;margin:14px 0 8px}' +
      '.cvscore b{font-size:34px}.cvscore span{font-size:14px;font-weight:600}' +
      '.cvi{border:1px solid var(--line);border-radius:10px;padding:9px 11px;margin-bottom:8px;font-size:13px}' +
      '.cvi strong{display:block;font-size:14px;margin-bottom:2px}.cvi .fix{color:var(--muted);margin-top:3px}' +
      '.cvi.crit{border-color:#5a2a2a}.cvi.warn{border-color:#5a4a1f}.cvi.ok{opacity:.65}' +
      '.cvact{margin:14px 0 6px;padding:12px;border:1px solid var(--line);border-radius:10px;background:var(--panel2)}' +
      '.cvact label{display:flex;gap:8px;align-items:flex-start;font-size:13px;color:var(--muted);margin-bottom:10px}' +
      '.cvdiff{display:flex;align-items:center;gap:12px;margin:12px 0;font-size:14px}.cvdiff b{font-size:28px}' +
      '.cvdl{display:inline-block;text-decoration:none}.cvd pre{white-space:pre-wrap;font-size:12px;color:var(--muted);max-height:180px;overflow:auto}' +
      '.cvnote{color:var(--muted);font-size:12px;margin-top:10px}.cvclose{float:right}' +
      '.cvinline{border:1px solid var(--line);background:var(--panel);border-radius:14px}.cvinline .in{padding:18px}';
    document.head.appendChild(css);

    const dlg = document.createElement(inline ? 'div' : 'dialog');
    dlg.className = inline ? 'cvinline' : 'cvd';
    dlg.innerHTML =
      '<div class="in">' + (inline ? '' : '<button class="btn small cvclose" id="cvx">Kapat</button><h2>CV okunabilirlik kontrolü</h2>' +
      '<p class="sub2">ATS\'lerin CV\'ni doğru okuyup okuyamayacağını kontrol eder. Dosyan bu tarayıcıdan dışarı çıkmaz.</p>') +
      '<label class="cvdrop" id="cvdrop">PDF veya DOCX seç ya da buraya bırak<input type="file" id="cvfile" accept=".pdf,.docx" hidden></label>' +
      '<div id="cvout" aria-live="polite"></div></div>';
    (inline || document.body).appendChild(dlg);

    const out = dlg.querySelector('#cvout'), drop = dlg.querySelector('#cvdrop'), input = dlg.querySelector('#cvfile');
    const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
    const LEVEL = { good: ['İyi: ATS okunabilirliği yüksek', 'var(--green)'], fix: ['Düzeltilmeli', 'var(--yellow)'], risk: ['Riskli: ATS bunu zor okur', 'var(--red)'] };
    let current = null, pdfUrl = null, usedFree = false;

    function scoreHead(res) {
      const head = el('div', 'cvscore');
      const big = el('b', '', String(res.score)); big.style.color = LEVEL[res.level][1];
      const lab = el('span', '', LEVEL[res.level][0]); lab.style.color = LEVEL[res.level][1];
      head.append(big, lab);
      return head;
    }
    function checkList(res, onlyIssues) {
      const frag = document.createDocumentFragment();
      for (const c of res.checks) {
        if (onlyIssues && c.sev === 'ok') continue;
        const box = el('div', 'cvi ' + c.sev);
        box.appendChild(el('strong', '', (c.sev === 'ok' ? '✓ ' : c.sev === 'info' ? 'ℹ ' : '⚠ ') + c.title));
        if (c.detail) box.appendChild(el('div', '', c.detail));
        if (c.fix) box.appendChild(el('div', 'fix', 'Çözüm: ' + c.fix));
        frag.appendChild(box);
      }
      return frag;
    }
    const aiAvailable = () => !!(root.CV_AI_URL && root.firebase && root.firebase.auth && root.firebase.auth().currentUser);
    async function callAI(text, lang, issues) {
      const token = await root.firebase.auth().currentUser.getIdToken();
      const r = await fetch(root.CV_AI_URL, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: JSON.stringify({ text, lang, issues }) });
      if (!r.ok) {
        const e = new Error('HTTP ' + r.status);
        // Eskiden her hata "ulaşılamadı" diye görünüyordu; artık Pro olmayan ve sınırı aşan kullanıcıya ne yapacağı söylenir.
        const j = await r.json().catch(() => ({}));
        if (r.status === 403 && j.error === 'free_used') e.userMessage = 'Ücretsiz AI düzeltme hakkını daha önce kullandın; devamı Pro\'da (Fiyatlar sayfası).';
        else if (r.status === 403) e.userMessage = 'AI ile düzeltme için e-postanı doğrulaman gerekiyor.';
        else if (r.status === 429) e.userMessage = 'Kısa sürede çok fazla AI isteği yapıldı; bir dakika sonra tekrar dene.';
        else if (r.status === 413) e.userMessage = 'CV metni AI için çok uzun.';
        throw e;
      }
      const j = await r.json();
      if (!j || typeof j.text !== 'string') throw new Error('geçersiz yanıt');
      usedFree = !!j.free;
      return j.text;
    }

    function show(res) {
      out.replaceChildren(scoreHead(res));
      const langName = { tr: 'Türkçe', en: 'İngilizce', de: 'Almanca' }[res.info.lang];
      out.appendChild(el('div', 'cvnote', res.info.pages + ' sayfa · ' + res.info.words + ' kelime' + (langName ? ' · CV dili: ' + langName : '')));
      out.appendChild(checkList(res, false));
      // Düzeltme eylemi
      const act = el('div', 'cvact');
      let aiBox = null;
      if (aiAvailable()) {
        const lab = el('label'); aiBox = el('input'); aiBox.type = 'checkbox';
        lab.append(aiBox, el('span', '', 'AI ile de düzelt (Pro; her hesaba 1 kez ücretsiz): CV metni yapay zekâ sunucusuna gönderilir, saklanmaz. Uydurma bilgi eklenirse otomatik reddedilir.'));
        act.appendChild(lab);
      } else if (root.CV_AI_URL) {
        const tip = el('div', 'cvnote'); tip.style.margin = '0 0 10px';
        const a = el('a', '', 'giriş yap'); a.href = '/hesap';
        tip.append('AI ile düzeltmeyi bir kez ücretsiz denemek için ', a, '.');
        act.appendChild(tip);
      }
      const go = el('button', 'btn primary', 'Hataları düzelt ve yeni PDF üret');
      go.onclick = () => fix(go, aiBox && aiBox.checked);
      act.appendChild(go);
      out.appendChild(act);
      out.appendChild(el('div', 'cvnote', 'Bu skor bir okunabilirlik göstergesidir; belirli bir şirketin ATS\'sinden geçeceğini garanti etmez.'));
    }

    async function fix(goBtn, useAI) {
      goBtn.disabled = true; goBtn.textContent = 'Düzeltiliyor…';
      try {
        const r = await fixAndRebuild(current.ex, metaOf(current.file), useAI ? callAI : null);
        if (pdfUrl) URL.revokeObjectURL(pdfUrl);
        pdfUrl = URL.createObjectURL(r.blob);
        out.replaceChildren();
        const diff = el('div', 'cvdiff');
        const b1 = el('b', '', String(r.before.score)); b1.style.color = LEVEL[r.before.level][1];
        const b2 = el('b', '', String(r.after.score)); b2.style.color = LEVEL[r.after.level][1];
        diff.append(el('span', '', 'Önce'), b1, el('span', '', '→ Yeni PDF yeniden test edildi:'), b2);
        out.appendChild(diff);
        out.appendChild(el('div', 'cvnote', LEVEL[r.after.level][0] + (r.aiUsed ? ' · AI düzeltmesi uygulandı' : ' · kural tabanlı düzeltme')));
        if (r.aiNote) out.appendChild(el('div', 'cvi warn', r.aiNote));
        if (usedFree) {
          const n = el('div', 'cvnote'); const a = el('a', '', 'Pro'); a.href = '/fiyatlar';
          n.append('Ücretsiz AI düzeltme hakkını kullandın. Sınırsız AI düzeltme ve başvuru takibi için ', a, '.');
          out.appendChild(n); usedFree = false;
        }
        const dl = el('a', 'btn primary cvdl', '⬇ ' + r.fileName + ' indir'); dl.href = pdfUrl; dl.download = r.fileName;
        out.appendChild(dl);
        const remaining = r.after.checks.filter(c => c.sev !== 'ok');
        out.appendChild(el('div', 'cvnote', remaining.length ? 'Yeni PDF\'te kalan sorunlar (bunlar CV\'nin içeriğiyle ilgili, elle düzeltilmeli):' : 'Yeni PDF\'te sorun kalmadı.'));
        out.appendChild(checkList(r.after, true));
        const det = el('details'); det.appendChild(el('summary', 'cvnote', 'Yeni PDF\'e giren metni göster (kontrol et)'));
        det.appendChild(el('pre', '', r.text)); out.appendChild(det);
        out.appendChild(el('div', 'cvnote', 'Yeni PDF\'i göndermeden önce içeriğini mutlaka gözden geçir: otomatik düzeltme bilgi eklemez, ama sütunlu CV\'lerde sırayı değiştirebilir.'));
      } catch (e) {
        goBtn.disabled = false; goBtn.textContent = 'Hataları düzelt ve yeni PDF üret';
        out.appendChild(el('div', 'cvi crit', 'Düzeltme başarısız: ' + e.message));
      }
    }

    async function run(file) {
      out.replaceChildren(el('div', 'cvnote', 'Okunuyor…'));
      try {
        const ex = await extractFile(file);
        current = { file, ex };
        show(analyze(Object.assign(metaOf(file), ex)));
      } catch (e) { out.replaceChildren(el('div', 'cvi crit', 'Dosya okunamadı: ' + e.message + '. Şifreli ya da bozuk olabilir.')); }
    }

    if (btn) {
      btn.hidden = false;
      btn.onclick = () => { if (inline) inline.scrollIntoView({ behavior: 'smooth' }); else dlg.showModal(); };
    }
    if (!inline) dlg.querySelector('#cvx').onclick = () => dlg.close();
    input.onchange = () => input.files[0] && run(input.files[0]);
    drop.ondragover = e => { e.preventDefault(); drop.classList.add('on'); };
    drop.ondragleave = () => drop.classList.remove('on');
    drop.ondrop = e => { e.preventDefault(); drop.classList.remove('on'); if (e.dataTransfer.files[0]) run(e.dataTransfer.files[0]); };
  }

  const api = { analyze, detectLanguage, dateFamilies, findPhone, normalizeText, normalizeDates, parseCV, guardAI, checkFile, extractFile, fixAndRebuild };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else {
    root.CVCheck = api;
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountUI);
    else mountUI();
  }
})(typeof window !== 'undefined' ? window : globalThis);
