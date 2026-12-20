(function () {
  "use strict";

  const HOURS = 3600 * 1000;
  const MINS = 60 * 1000;

  function isoOffset(msAgo) {
    return new Date(Date.now() - msAgo).toISOString().replace(/\.\d{3}Z$/, "Z");
  }

  window.SEHRIN_SESI_REGIONS = [
    { id: "all", label: "Konya Geneli", center: [37.942, 32.502], zoom: 11 },
    { id: "campus", label: "Kampüs & Bosna", center: [38.025, 32.515], zoom: 14 },
    { id: "zafer", label: "Zafer & Alaaddin", center: [37.873, 32.490], zoom: 15 },
    { id: "meram", label: "Meram", center: [37.870, 32.484], zoom: 15 },
    { id: "otogar", label: "Otogar & Yazır", center: [37.950, 32.508], zoom: 14 }
  ];

  window.SEHRIN_SESI_ZONES = [
    { name: "Selçuklu · Alaaddin Keykubat Kampüsü", lat: 38.0221, lng: 32.5096 },
    { name: "Selçuklu · Bosna Hersek Mah.", lat: 38.0285, lng: 32.5190 },
    { name: "Selçuklu · Yazır / Otogar", lat: 37.9502, lng: 32.5082 },
    { name: "Selçuklu · Nalçacı Cad.", lat: 37.8862, lng: 32.4945 },
    { name: "Selçuklu · Kültürpark Durağı", lat: 37.8749, lng: 32.4912 },
    { name: "Meram · Zafer Meydanı", lat: 37.8716, lng: 32.4898 },
    { name: "Meram · Atatürk Cad.", lat: 37.8704, lng: 32.4846 },
    { name: "Karatay · Mevlana Civarı", lat: 37.8708, lng: 32.5050 }
  ];

  window.SEHRIN_SESI_SEED = function buildSeedReports() {
    return [
      {
        id: 1,
        title: "Atatürk Caddesi sağ şeritte derin yol çukuru",
        description:
          "Sağ şeritte asfalt çökmesi nedeniyle derin çukur oluştu. Özellikle akşam saatlerinde sürücüler ve motosikletliler için tehlike yaratıyor.",
        category: "pothole",
        lifecycle: "persistent",
        neighborhood: "Meram · Atatürk Cad.",
        lat: 37.8704,
        lng: 32.4846,
        photo_data: null,
        status: "open",
        support_count: 28,
        resolve_votes: 0,
        flag_count: 0,
        created_at: isoOffset(76 * HOURS),
        last_confirmed_at: isoOffset(2 * HOURS)
      },
      {
        id: 2,
        title: "Kampüs – Alaaddin Tramvay Hattı Sefer Aksaması",
        description:
          "Kültürpark durağı yakınındaki teknik aksaklık nedeniyle seferlerde yaklaşık 20 dakikalık bekleme yaşanıyor; alternatif otobüs hatları değerlendirilebilir.",
        category: "transit",
        lifecycle: "instant",
        neighborhood: "Selçuklu · Kültürpark Durağı",
        lat: 37.8749,
        lng: 32.4912,
        photo_data: null,
        status: "open",
        support_count: 34,
        resolve_votes: 0,
        flag_count: 0,
        created_at: isoOffset(35 * MINS),
        last_confirmed_at: isoOffset(8 * MINS)
      },
      {
        id: 3,
        title: "Bosna Hersek Yürüyüş Yolu Çalışmayan Sokak Lambaları",
        description:
          "Park kenarındaki yürüyüş hattında art arda dört aydınlatma direği yanmıyor. Akşam saatlerinde öğrenciler ve mahalle sakinleri için karanlık alan oluşuyor.",
        category: "lighting",
        lifecycle: "persistent",
        neighborhood: "Selçuklu · Bosna Hersek Mah.",
        lat: 38.0278,
        lng: 32.5184,
        photo_data: null,
        status: "open",
        support_count: 19,
        resolve_votes: 0,
        flag_count: 0,
        created_at: isoOffset(120 * HOURS),
        last_confirmed_at: isoOffset(5 * HOURS)
      },
      {
        id: 4,
        title: "Selçuk Üni. Gökkuşağı AVM Önü Kaldırım Çökmesi ve Su Birikintisi",
        description:
          "Yağış sonrasında mazgal yetersiz kaldığı için geniş su birikintisi oluşuyor. Tekrarlayan altyapı sorunu nedeniyle yaya geçişi aksıyor.",
        category: "infra",
        lifecycle: "persistent",
        neighborhood: "Selçuklu · Alaaddin Keykubat Kampüsü",
        lat: 38.0221,
        lng: 32.5096,
        photo_data: null,
        status: "open",
        support_count: 23,
        resolve_votes: 1,
        flag_count: 0,
        created_at: isoOffset(164 * HOURS),
        last_confirmed_at: isoOffset(12 * HOURS)
      },
      {
        id: 5,
        title: "Nalçacı Caddesi Bisiklet Yolu Mazgal Boşluğu",
        description:
          "Bisiklet şeridindeki demir mazgalın kenarı açılmış durumda; lastik sıkışması ve düşme riskine karşı sürücülerin dikkatli olması gerekiyor.",
        category: "pothole",
        lifecycle: "persistent",
        neighborhood: "Selçuklu · Nalçacı Cad.",
        lat: 37.8862,
        lng: 32.4945,
        photo_data: null,
        status: "open",
        support_count: 15,
        resolve_votes: 0,
        flag_count: 0,
        created_at: isoOffset(52 * HOURS),
        last_confirmed_at: isoOffset(6 * HOURS)
      },
      {
        id: 6,
        title: "Zafer Meydanı Yaya Geçidi Aydınlatma ve Sinyal Arızası",
        description:
          "Yaya geçidi üzerindeki tepe lambası sönük, akşam yoğunluğunda sürücülerin yayaları fark etmesi güçleşiyor.",
        category: "lighting",
        lifecycle: "persistent",
        neighborhood: "Meram · Zafer Meydanı",
        lat: 37.8716,
        lng: 32.4898,
        photo_data: null,
        status: "open",
        support_count: 12,
        resolve_votes: 0,
        flag_count: 0,
        created_at: isoOffset(38 * HOURS),
        last_confirmed_at: isoOffset(10 * HOURS)
      },
      {
        id: 7,
        title: "Otogar Kavşağı Geçici Şerit Daralması ve Trafik Yoğunluğu",
        description:
          "Kavşak girişindeki kısa süreli bakım çalışması nedeniyle sağ şerit kapalıydı; son saatlerde yeni doğrulama gelmedi.",
        category: "transit",
        lifecycle: "instant",
        neighborhood: "Selçuklu · Yazır / Otogar",
        lat: 37.9502,
        lng: 32.5082,
        photo_data: null,
        status: "open",
        support_count: 9,
        resolve_votes: 0,
        flag_count: 0,
        created_at: isoOffset(9 * HOURS),
        last_confirmed_at: isoOffset(7 * HOURS)
      },
      {
        id: 8,
        title: "Bosna Hersek Pazar Alanı Yanı Su Borusu Sızıntısı",
        description:
          "Kaldırım kenarından yola akan temiz su sızıntısı mahalle sakinleri tarafından doğrulandıktan sonra onarıldı ve topluluk oylarıyla çözüldü olarak işaretlendi.",
        category: "infra",
        lifecycle: "persistent",
        neighborhood: "Selçuklu · Bosna Hersek Mah.",
        lat: 38.0310,
        lng: 32.5225,
        photo_data: null,
        status: "resolved",
        support_count: 16,
        resolve_votes: 3,
        flag_count: 0,
        created_at: isoOffset(96 * HOURS),
        last_confirmed_at: isoOffset(18 * HOURS)
      }
    ];
  };
})();
