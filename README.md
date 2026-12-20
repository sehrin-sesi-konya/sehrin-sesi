# ŞEHRİN SESİ — Konya Dijital Dayanışma Ağı

> *"Bir kişinin bildiği bir sorun, binlerce kişinin haberi olmadığı bir sorun olmamalı."*

**Topluma Hizmet Uygulamaları** dersi kapsamında geliştirilen **Şehrin Sesi**, vatandaşların şehirde karşılaştıkları sorunları ve anlık gelişmeleri konum tabanlı olarak paylaştığı, birbirini uyardığı ve ortak talepleri görünür kıldığı bir **CivicTech (Kentsel Dayanışma)** web uygulamasıdır.

🌐 **Canlı Uygulama (Herkese Açık Ortak Harita):** [https://sehrin-sesi-konya.github.io/sehrin-sesi/](https://sehrin-sesi-konya.github.io/sehrin-sesi/)

---

## 🎯 Konumlandırma: `Waze` + `Şikayetvar`

> **Şehrin Sesi = `Waze`'in konum tabanlı anlık uyarı hızı + `Şikayetvar`'ın kamusal görünürlük ve topluluk baskısı gücü.**

Düz şikâyet platformları veya kapalı kutu dilekçe sistemlerinden **4 temel farkı**:

| Özellik | Klasik Şikâyet / Dilekçe Sistemi | Şehrin Sesi |
| --- | --- | --- |
| **Muhatap & Fayda** | Vatandaş → Kurum (çözülene kadar fayda yok) | **Vatandaş ↔ Vatandaş + Kurum** (kurum çözene kadar da anlık uyarı sağlar) |
| **Veri Yapısı** | Aynı sorun için yüzlerce dağınık metin | **Tek Konum Pini = Ortak Talep Kümesi** (`300m` içinde akıllı tekrar tespiti + `+1 Destek`) |
| **Zaman Ömrü** | Tek tip statik kayıt | **İki hızlı yaşam döngüsü:** ⚡ *Anlık Uyarı* (4 saat taze kalır) ve 🏗️ *Kalıcı Altyapı* (çözülene kadar açık) |
| **Açık Veri Köprüsü** | Kapalı veritabanı | **CSV / JSON açık veri dışa aktarımı** (belediye, muhtarlık ve yerel basın için anlamlı şehir verisi) |

---

## ✨ Özellikler (Çalışan MVP)

- **Gerçek Konya OpenStreetMap Haritası (`Leaflet`):**
  - Kategoriye göre renkli ve ikonlu pinler: **`!` Yol Çukuru**, **`T` Tramvay / Ulaşım**, **`L` Aydınlatma**, **`+` Altyapı**.
  - `Kampüs & Bosna`, `Zafer & Alaaddin`, `Meram`, `Otogar & Yazır` hızlı bölge geçişleri.
  - Canlı arama, kategori filtreleme ve *"Çözülenleri göster"* anahtarı.
- **Şehir Gündemi (Topluluk Beslemesi):**
  - En çok desteklenen ortak talepler, en yeni ve en uzun süredir çözüm bekleyen sıralamaları.
  - Pin ve kart üzerinde canlı **`+1 Bildirimi Destekle`** oylaması (anlık bildirimleri yeniden doğrulayıp güncelliğini tazeler).
  - **Akıllı Tekrar Kümeleme:** Yeni bildirim oluştururken seçilen noktadan `300m` içinde aynı kategoride açık bir kayıt varsa kullanıcıyı uyarır ve tek tıkla mevcut pine `+1` destek vermeye yönlendirir.
- **Bölge Verisi & Açık Veri Çıktısı:**
  - Toplam destek, aktif sorun, çözülen bildirim KPI özetleri.
  - Kategori dağılım grafiği ve Konya mahalle yoğunluğu tablosu.
  - Tek tıkla **`CSV İndir`** (UTF-8 BOM, Excel uyumlu) ve **`JSON İndir`**.
- **Güven ve Sorumlu Kullanım İlkeleri (Slayt 13):**
  1. **Zaman damgası:** Oluşturulma ve son doğrulama zamanı her kayıtta görünür.
  2. **Güncellik:** 4 saatten uzun süredir doğrulanmayan *anlık* bildirimler *"Güncelliğini yitirmiş olabilir"* etiketiyle işaretlenir.
  3. **Doğrulama durumu:** Her detay ekranında *"Bu kayıt vatandaş bildirimidir; resmî kurum açıklaması değildir"* uyarısı yer alır.
  4. **Topluluk moderasyonu:** `2` tekil onayla **Çözüldü**, `3` tekil raporla inceleme için haritadan **gizleme**.
  5. **Gizlilik (PII) koruması:** Telefon numarası, T.C. kimlik numarası ve e-posta içeren gönderimler hem istemci hem sunucu tarafında otomatik engellenir.
- **Çift Çalışma Modu (Sıfır Kurulum Engel):**
  - **Canlı Sunucu Modu (`SQLite`):** `app.py` çalıştırıldığında veriler `data/sehrin_sesi.db` üzerinde kalıcı tutulur.
  - **Tarayıcı Demo Modu (`GitHub Pages`):** `docs/` klasörü sunucusuz açıldığında otomatik olarak `localStorage` moduna geçer ve tüm özellikler eksiksiz çalışır.
- **Mobil-Öncelikli PWA Tasarım:** Telefondan açıldığında alt gezinme çubuğu (`Harita` / `Gündem` / `Veri`) ile uygulama deneyimi sunar.

---

## 🏗️ Mimari ve Klasör Yapısı

```text
sehrin-sesi/
├── app.py                   # Sıfır bağımlılıklı Python 3 HTTP + SQLite API sunucusu
├── baslat.bat               # Windows tek tıkla başlatma betiği
├── requirements.txt         # Bağımlılık notu (yalnız Python stdlib kullanılır)
├── docs/                    # Mobil-öncelikli Web/PWA önyüzü (GitHub Pages uyumlu)
│   ├── index.html           # Ana ekran, Şehir Gündemi, Bölge Verisi ve native <dialog> modalları
│   ├── styles.css           # Sunum paletine (#0D1829 + #17B897) uyumlu responsive tasarım
│   ├── app.js               # Leaflet harita, çift modlu DataService, kümeleme ve PII kontrolü
│   ├── seed-data.js         # Konya pilot bölge temsilî başlangıç kayıtları
│   ├── icon.svg             # Uygulama logosu
│   └── manifest.webmanifest # PWA manifest dosyası
├── supabase/
│   └── schema.sql           # Sunumda hedeflenen ölçeklenebilir PostgreSQL/Supabase + RLS şeması
└── tests/
    └── test_api.py          # Backend REST API, PII, kümeleme/oy ve güvenlik birim testleri
```

---

## 🚀 Kurulum ve Çalıştırma

Herhangi bir `pip install` veya `npm install` gerekmez. **Python 3.10+** yeterlidir.

### 1) Yerel Sunucu (SQLite ile Kalıcı Veri)

```bash
python app.py --port 8080
# Windows'ta: py -3 app.py --port 8080  (veya baslat.bat dosyasına çift tıklayın)
```

Ardından tarayıcıda açın: **http://localhost:8080**

### 2) Otomatik Testleri Çalıştırma

```bash
python -m unittest discover -s tests -v
# Windows'ta: py -3 -m unittest discover -s tests -v
```

### 3) Herkese Açık Gerçek Canlı Sistem Kurulumu (3 Dakika)

Uygulama, linke giren **herkesin aynı harita ve ortak veritabanı üzerinde canlı etkileşimde bulunabileceği** iki farklı ücretsiz dağıtım modelini hazır destekler:

#### Seçenek A (Önerilen): GitHub Pages + Supabase (Uyku Yok, Kalıcı PostgreSQL)
1. [supabase.com](https://supabase.com) üzerinde ücretsiz bir proje oluşturun.
2. **SQL Editor → New Query** ekranında [`supabase/schema.sql`](supabase/schema.sql) dosyasının tamamını yapıştırıp **Run** deyin. *(8 Konya pilot kaydı, RLS güvenlik politikaları, PII filtresi ve 5 atomik RPC fonksiyonu otomatik kurulur.)*
3. **Project Settings → API** ekranından **Project URL** ve **anon public key** değerlerini [`docs/config.js`](docs/config.js) dosyasına yapıştırıp GitHub'a pushlayın.
4. GitHub reposunda **Settings → Pages → Source: `Deploy from a branch` → `main` / `/docs`** seçin.
   - Uygulama açılışta otomatik olarak **`● Canlı Bulut (Supabase)`** moduna geçer ve 25 saniyede bir diğer kullanıcıların eklediği yeni pin/destekleri canlı eşitler.

#### Seçenek B: Render.com (Docker Tek Tık Kurulum)
Repo kökündeki [`Dockerfile`](Dockerfile) ve [`render.yaml`](render.yaml) ile doğrudan **Render Web Service** (Docker, Free, `/api/health`) olarak yayınlanabilir. *(Ücretsiz planda 15 dakika boş kalınca kısa uyku/soğuk başlangıç olur.)*

*(Not: `docs/config.js` boş bırakılıp yalnız GitHub Pages açılırsa uygulama otomatik olarak sunucusuz **Tarayıcı Demo Modu (`localStorage`)** ile çalışır.)*

---

## 🔌 REST API Uç Noktaları

| Yöntem | Uç Nokta | Açıklama |
| --- | --- | --- |
| `GET` | `/api/health` | Sunucu sağlık durumu ve aktif kayıt sayısı |
| `GET` | `/api/reports` | Görünür bildirim listesi (`?include_flagged=1` opsiyonel) |
| `POST` | `/api/reports` | Yeni bildirim oluşturma (PII ve Konya sınır kontrolü ile) |
| `POST` | `/api/reports/:id/support` | Tekil `+1` destek ekle/geri al (anlık bildirimi tazeler) |
| `POST` | `/api/reports/:id/resolve` | Çözüm onayı (`2` farklı onayda `resolved`) |
| `POST` | `/api/reports/:id/flag` | Moderasyon raporu (`3` farklı raporda gizlenir) |
| `GET` | `/api/stats` | Kategori ve mahalle bazlı özet istatistikler |

---

## 👥 Proje Ekibi

| Ad Soyad | Öğrenci No | Görev / Katkı |
| --- | --- | --- |
| *(Ekip Üyesi 1)* | `...` | Fikir, Sunum ve Tasarım |
| *(Ekip Üyesi 2)* | `...` | Web / API Geliştirme ve Test |

> **Not:** Uygulamadaki başlangıç kayıtları temsilî pilot senaryolardır; gerçek kullanıcı verisi veya resmî belediye/kurum açıklaması değildir.

## 📄 Lisans

Bu proje eğitim ve toplumsal fayda amacıyla hazırlanmıştır (MIT Lisansı).
