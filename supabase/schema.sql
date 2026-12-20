-- =============================================================================
-- Şehrin Sesi — Supabase (PostgreSQL) Veritabanı Şeması ve Güvenlik Politikaları
-- =============================================================================
-- Sunumdaki (Slayt 11 & Slayt 13) ölçeklenebilir bulut mimarisi için hazırlanmıştır.
-- Yerel/MVP sürümünde aynı şema sıfır bağımlılıklı SQLite (app.py) ile çalışır.

create extension if not exists pgcrypto;

-- 1) Ana Bildirimler Tablosu
create table if not exists public.reports (
    id                bigserial primary key,
    title             varchar(100) not null check (char_length(title) >= 4),
    description       varchar(600) not null check (char_length(description) >= 8),
    category          varchar(20)  not null check (category in ('pothole', 'transit', 'lighting', 'infra')),
    lifecycle         varchar(20)  not null check (lifecycle in ('instant', 'persistent')),
    neighborhood      varchar(80)  not null,
    lat               double precision not null check (lat between 36.5 and 39.5),
    lng               double precision not null check (lng between 31.0 and 34.5),
    photo_url         text,
    status            varchar(20)  not null default 'open' check (status in ('open', 'resolved', 'flagged')),
    support_count     integer      not null default 1 check (support_count >= 1),
    resolve_votes     integer      not null default 0 check (resolve_votes >= 0),
    flag_count        integer      not null default 0 check (flag_count >= 0),
    created_at        timestamptz  not null default now(),
    last_confirmed_at timestamptz  not null default now()
);

create index if not exists idx_reports_coords on public.reports (lat, lng);
create index if not exists idx_reports_cat_status on public.reports (category, status);
create index if not exists idx_reports_support on public.reports (support_count desc, created_at desc);

-- 2) Tekil Destek (+1 Ben de gördüm) Oyları
create table if not exists public.report_supports (
    report_id   bigint not null references public.reports(id) on delete cascade,
    voter_hash  text   not null,
    created_at  timestamptz not null default now(),
    primary key (report_id, voter_hash)
);

-- 3) Topluluk "Çözüldü" Onayları (2 tekil onayda status='resolved')
create table if not exists public.report_resolutions (
    report_id   bigint not null references public.reports(id) on delete cascade,
    voter_hash  text   not null,
    created_at  timestamptz not null default now(),
    primary key (report_id, voter_hash)
);

-- 4) Moderasyon / Kötüye Kullanım Raporları (3 tekil raporda status='flagged')
create table if not exists public.report_flags (
    report_id   bigint not null references public.reports(id) on delete cascade,
    voter_hash  text   not null,
    reason      varchar(32) not null check (reason in ('yanlis_bilgi', 'guncel_degil', 'kisisel_veri', 'uygunsuz')),
    created_at  timestamptz not null default now(),
    primary key (report_id, voter_hash)
);

-- -----------------------------------------------------------------------------
-- Row Level Security (RLS) — Gizlilik ve Sorumlu Kullanım (Slayt 13)
-- -----------------------------------------------------------------------------
alter table public.reports enable row level security;
alter table public.report_supports enable row level security;
alter table public.report_resolutions enable row level security;
alter table public.report_flags enable row level security;

-- Kamuya açık okuma: yalnızca moderasyon eşiğine takılmamış kayıtlar görünür.
create policy "public_read_visible_reports"
    on public.reports for select
    using (status <> 'flagged');

-- Sürtünmesiz anonim bildirim ekleme (PII kontrolü uygulama/Edge Function katmanında yapılır).
create policy "public_insert_reports"
    on public.reports for insert
    with check (status = 'open' and support_count = 1 and resolve_votes = 0 and flag_count = 0);

-- Destek, çözüm ve moderasyon tabloları anonim hash üzerinden ekleme kabul eder.
create policy "public_insert_support"
    on public.report_supports for insert
    with check (char_length(voter_hash) >= 16);

create policy "public_insert_resolution"
    on public.report_resolutions for insert
    with check (char_length(voter_hash) >= 16);

create policy "public_insert_flag"
    on public.report_flags for insert
    with check (char_length(voter_hash) >= 16);

-- -----------------------------------------------------------------------------
-- Örnek Başlangıç Verisi (Konya Pilot Bölge)
-- -----------------------------------------------------------------------------
insert into public.reports
    (title, description, category, lifecycle, neighborhood, lat, lng, status, support_count, resolve_votes, created_at, last_confirmed_at)
values
    ('Atatürk Caddesi sağ şeritte derin yol çukuru',
     'Özellikle akşam saatlerinde fark edilmesi zor; araç süspansiyonları ve motosikletliler için risk oluşturuyor.',
     'pothole', 'persistent', 'Meram · Atatürk Cad.', 37.8704, 32.4846, 'open', 28, 0,
     now() - interval '76 hours', now() - interval '2 hours'),
    ('Kampüs – Alaaddin Tramvay Hattı Sefer Aksaması',
     'Kültürpark civarında teknik aksaklık sebebiyle seferlerde yaklaşık 20 dakikalık gecikme yaşanıyor.',
     'transit', 'instant', 'Selçuklu · Kültürpark Durağı', 37.8749, 32.4912, 'open', 34, 0,
     now() - interval '35 minutes', now() - interval '8 minutes'),
    ('Bosna Hersek Yürüyüş Yolu Çalışmayan Sokak Lambaları',
     'Üst üste 4 aydınlatma direği akşam saatlerinden itibaren yanmıyor; yaya güvenliği için karanlık alan oluştu.',
     'lighting', 'persistent', 'Selçuklu · Bosna Hersek Mah.', 38.0278, 32.5184, 'open', 19, 0,
     now() - interval '120 hours', now() - interval '5 hours'),
    ('Selçuk Üni. Gökkuşağı AVM Önü Kaldırım Çökmesi ve Su Birikintisi',
     'Yağış sonrası su tahliyesi gerçekleşmiyor, kaldırım taşları çöktüğü için geçiş zorlaşıyor.',
     'infra', 'persistent', 'Selçuklu · Alaaddin Keykubat Kampüsü', 38.0221, 32.5096, 'open', 23, 0,
     now() - interval '164 hours', now() - interval '12 hours');
