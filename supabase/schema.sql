-- =============================================================================
-- Şehrin Sesi — Supabase (PostgreSQL) Güvenli Canlı Şema, RLS ve Atomik RPC'ler
-- =============================================================================
-- Kullanım: Supabase -> SQL Editor -> New Query içine bu dosyanın tamamını
-- yapıştırıp "Run" butonuna tıklayın. Tekrar çalıştırılabilir (idempotent).

create extension if not exists pgcrypto;

-- 1) Tablolar
create table if not exists public.reports (
    id                bigserial primary key,
    title             varchar(100) not null check (char_length(title) >= 4),
    description       varchar(600) not null check (char_length(description) >= 8),
    category          varchar(20)  not null check (category in ('pothole', 'transit', 'lighting', 'infra')),
    lifecycle         varchar(20)  not null check (lifecycle in ('instant', 'persistent')),
    neighborhood      varchar(80)  not null check (char_length(neighborhood) >= 2),
    lat               double precision not null check (lat between 36.5 and 39.5),
    lng               double precision not null check (lng between 31.0 and 34.5),
    photo_data        text,
    status            varchar(20)  not null default 'open' check (status in ('open', 'resolved', 'flagged')),
    support_count     integer      not null default 1 check (support_count >= 1),
    resolve_votes     integer      not null default 0 check (resolve_votes >= 0),
    flag_count        integer      not null default 0 check (flag_count >= 0),
    created_at        timestamptz  not null default now(),
    last_confirmed_at timestamptz  not null default now()
);

-- Önceki sürümden yükseltenler için photo_data sütun güvencesi
alter table public.reports add column if not exists photo_data text;

create index if not exists idx_reports_coords on public.reports (lat, lng);
create index if not exists idx_reports_cat_status on public.reports (category, status);
create index if not exists idx_reports_support on public.reports (support_count desc, created_at desc);

create table if not exists public.report_supports (
    report_id   bigint not null references public.reports(id) on delete cascade,
    voter_hash  text   not null,
    created_at  timestamptz not null default now(),
    primary key (report_id, voter_hash)
);

create table if not exists public.report_resolutions (
    report_id   bigint not null references public.reports(id) on delete cascade,
    voter_hash  text   not null,
    created_at  timestamptz not null default now(),
    primary key (report_id, voter_hash)
);

create table if not exists public.report_flags (
    report_id   bigint not null references public.reports(id) on delete cascade,
    voter_hash  text   not null,
    reason      varchar(32) not null check (reason in ('yanlis_bilgi', 'guncel_degil', 'kisisel_veri', 'uygunsuz')),
    created_at  timestamptz not null default now(),
    primary key (report_id, voter_hash)
);

-- 2) Row Level Security (RLS)
-- Doğrudan UPDATE/DELETE/INSERT kapalıdır; tüm yazmalar doğrulamalı RPC'ler üzerinden geçer.
alter table public.reports enable row level security;
alter table public.report_supports enable row level security;
alter table public.report_resolutions enable row level security;
alter table public.report_flags enable row level security;

drop policy if exists "public_read_visible_reports" on public.reports;
drop policy if exists "public_insert_reports" on public.reports;
drop policy if exists "public_insert_support" on public.report_supports;
drop policy if exists "public_insert_resolution" on public.report_resolutions;
drop policy if exists "public_insert_flag" on public.report_flags;

create policy "public_read_visible_reports"
    on public.reports for select
    using (status <> 'flagged');

-- 3) Gizlilik (PII) Kontrol Yardımcısı — PostgreSQL POSIX Regex
-- Not: PostgreSQL'de \b backspace anlamına gelir; açık sınır karakterleri kullanılır.
create or replace function public.contains_pii(txt text)
returns boolean
language sql
immutable
as $$
    select coalesce(txt, '') ~ '(^|[^0-9])[1-9][0-9]{10}([^0-9]|$)'
        or coalesce(txt, '') ~ '(^|[^0-9])(\+?90[ -]?)?0?5[0-9]{2}[ -]?[0-9]{3}[ -]?[0-9]{2}[ -]?[0-9]{2}([^0-9]|$)'
        or coalesce(txt, '') ~ '[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+';
$$;

-- 4) Tekil Bildirim JSON Dönüştürücü (app.py ile birebir aynı şema)
create or replace function public.serialize_report_json(
    r public.reports,
    p_voter_hash text default ''
)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
    select jsonb_build_object(
        'id', r.id,
        'title', r.title,
        'description', r.description,
        'category', r.category,
        'lifecycle', r.lifecycle,
        'neighborhood', r.neighborhood,
        'lat', r.lat,
        'lng', r.lng,
        'photo_data', r.photo_data,
        'status', r.status,
        'support_count', r.support_count,
        'resolve_votes', r.resolve_votes,
        'flag_count', r.flag_count,
        'created_at', r.created_at,
        'last_confirmed_at', r.last_confirmed_at,
        'age_hours', round(greatest(0, extract(epoch from (now() - r.created_at)) / 3600.0)::numeric, 2),
        'is_stale', (
            r.status = 'open'
            and r.lifecycle = 'instant'
            and extract(epoch from (now() - r.last_confirmed_at)) > 14400
        ),
        'viewer_supported', (
            coalesce(p_voter_hash, '') <> ''
            and exists (
                select 1 from public.report_supports rs
                where rs.report_id = r.id and rs.voter_hash = p_voter_hash
            )
        ),
        'viewer_resolved', (
            coalesce(p_voter_hash, '') <> ''
            and exists (
                select 1 from public.report_resolutions rr
                where rr.report_id = r.id and rr.voter_hash = p_voter_hash
            )
        ),
        'viewer_flagged', (
            coalesce(p_voter_hash, '') <> ''
            and exists (
                select 1 from public.report_flags rf
                where rf.report_id = r.id and rf.voter_hash = p_voter_hash
            )
        )
    );
$$;

-- 5) Kamusal Atomik RPC Fonksiyonları
create or replace function public.list_public_reports(p_voter_hash text default '')
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
    select coalesce(
        jsonb_agg(
            public.serialize_report_json(r, coalesce(p_voter_hash, ''))
            order by r.support_count desc, r.created_at desc
        ),
        '[]'::jsonb
    )
    from public.reports r
    where r.status <> 'flagged';
$$;

create or replace function public.create_public_report(
    p_title text,
    p_description text,
    p_category text,
    p_lifecycle text,
    p_neighborhood text,
    p_lat double precision,
    p_lng double precision,
    p_photo_data text default null,
    p_voter_hash text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    v_title text := btrim(coalesce(p_title, ''));
    v_desc  text := btrim(coalesce(p_description, ''));
    v_nb    text := btrim(coalesce(p_neighborhood, ''));
    v_photo text := nullif(btrim(coalesce(p_photo_data, '')), '');
    v_hash  text := btrim(coalesce(p_voter_hash, ''));
    v_row   public.reports;
begin
    if p_category not in ('pothole', 'transit', 'lighting', 'infra') then
        raise exception 'Geçersiz bildirim kategorisi.';
    end if;
    if p_lifecycle not in ('instant', 'persistent') then
        raise exception 'Geçersiz bildirim yaşam döngüsü (instant/persistent).';
    end if;
    if char_length(v_title) < 4 or char_length(v_title) > 100 then
        raise exception 'Başlık 4 ile 100 karakter arasında olmalıdır.';
    end if;
    if char_length(v_desc) < 8 or char_length(v_desc) > 600 then
        raise exception 'Açıklama 8 ile 600 karakter arasında olmalıdır.';
    end if;
    if char_length(v_nb) < 2 or char_length(v_nb) > 80 then
        raise exception 'Mahalle / cadde bilgisi 2 ile 80 karakter arasında olmalıdır.';
    end if;
    if p_lat is null or p_lng is null or p_lat < 36.5 or p_lat > 39.5 or p_lng < 31.0 or p_lng > 34.5 then
        raise exception 'Seçilen konum Konya pilot hizmet bölgesi dışında görünüyor.';
    end if;
    if public.contains_pii(v_title) or public.contains_pii(v_desc) or public.contains_pii(v_nb) then
        raise exception 'Gizlilik ilkesi gereği bildirim metninde telefon numarası, T.C. kimlik no veya e-posta paylaşılamaz.';
    end if;
    if v_photo is not null then
        if char_length(v_photo) > 350000 then
            raise exception 'Fotoğraf boyutu izin verilen sınırı (350 KB) aşıyor.';
        end if;
        if v_photo !~ '^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$' then
            raise exception 'Yalnızca JPEG, PNG veya WebP formatındaki görseller kabul edilir.';
        end if;
    end if;

    insert into public.reports (
        title, description, category, lifecycle, neighborhood,
        lat, lng, photo_data, status, support_count,
        resolve_votes, flag_count, created_at, last_confirmed_at
    ) values (
        v_title, v_desc, p_category, p_lifecycle, v_nb,
        round(p_lat::numeric, 6)::double precision,
        round(p_lng::numeric, 6)::double precision,
        v_photo, 'open', 1, 0, 0, now(), now()
    ) returning * into v_row;

    if char_length(v_hash) >= 16 then
        insert into public.report_supports (report_id, voter_hash, created_at)
        values (v_row.id, v_hash, now())
        on conflict do nothing;
    end if;

    return public.serialize_report_json(v_row, v_hash);
end;
$$;

create or replace function public.toggle_report_support(
    p_report_id bigint,
    p_voter_hash text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    v_hash text := btrim(coalesce(p_voter_hash, ''));
    v_row  public.reports;
begin
    if char_length(v_hash) < 16 then
        raise exception 'Geçersiz istemci anahtarı.';
    end if;

    select * into v_row from public.reports where id = p_report_id for update;
    if not found then
        raise exception 'Bildirim bulunamadı.';
    end if;

    if exists (
        select 1 from public.report_supports
        where report_id = p_report_id and voter_hash = v_hash
    ) then
        delete from public.report_supports
        where report_id = p_report_id and voter_hash = v_hash;

        update public.reports
        set support_count = greatest(1, support_count - 1)
        where id = p_report_id
        returning * into v_row;
    else
        insert into public.report_supports (report_id, voter_hash, created_at)
        values (p_report_id, v_hash, now());

        update public.reports
        set support_count = support_count + 1,
            last_confirmed_at = now()
        where id = p_report_id
        returning * into v_row;
    end if;

    return public.serialize_report_json(v_row, v_hash);
end;
$$;

create or replace function public.vote_report_resolve(
    p_report_id bigint,
    p_voter_hash text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    v_hash     text := btrim(coalesce(p_voter_hash, ''));
    v_inserted integer := 0;
    v_row      public.reports;
begin
    if char_length(v_hash) < 16 then
        raise exception 'Geçersiz istemci anahtarı.';
    end if;

    select * into v_row from public.reports where id = p_report_id for update;
    if not found then
        raise exception 'Bildirim bulunamadı.';
    end if;

    insert into public.report_resolutions (report_id, voter_hash, created_at)
    values (p_report_id, v_hash, now())
    on conflict do nothing;

    get diagnostics v_inserted = row_count;
    if v_inserted > 0 then
        update public.reports
        set resolve_votes = resolve_votes + 1,
            status = case when resolve_votes + 1 >= 2 then 'resolved' else status end,
            last_confirmed_at = now()
        where id = p_report_id
        returning * into v_row;
    end if;

    return public.serialize_report_json(v_row, v_hash);
end;
$$;

create or replace function public.submit_report_flag(
    p_report_id bigint,
    p_voter_hash text,
    p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    v_hash     text := btrim(coalesce(p_voter_hash, ''));
    v_reason   text := btrim(coalesce(p_reason, ''));
    v_inserted integer := 0;
    v_row      public.reports;
begin
    if char_length(v_hash) < 16 then
        raise exception 'Geçersiz istemci anahtarı.';
    end if;
    if v_reason not in ('yanlis_bilgi', 'guncel_degil', 'kisisel_veri', 'uygunsuz') then
        raise exception 'Geçersiz raporlama sebebi.';
    end if;

    select * into v_row from public.reports where id = p_report_id for update;
    if not found then
        raise exception 'Bildirim bulunamadı.';
    end if;

    insert into public.report_flags (report_id, voter_hash, reason, created_at)
    values (p_report_id, v_hash, v_reason, now())
    on conflict do nothing;

    get diagnostics v_inserted = row_count;
    if v_inserted > 0 then
        update public.reports
        set flag_count = flag_count + 1,
            status = case when flag_count + 1 >= 3 then 'flagged' else status end
        where id = p_report_id
        returning * into v_row;
    end if;

    return public.serialize_report_json(v_row, v_hash);
end;
$$;

-- Kamusal istemcilerin yalnız bu RPC'leri çalıştırmasına izin ver
grant execute on function public.list_public_reports(text) to anon, authenticated;
grant execute on function public.create_public_report(text, text, text, text, text, double precision, double precision, text, text) to anon, authenticated;
grant execute on function public.toggle_report_support(bigint, text) to anon, authenticated;
grant execute on function public.vote_report_resolve(bigint, text) to anon, authenticated;
grant execute on function public.submit_report_flag(bigint, text, text) to anon, authenticated;

-- 6) Başlangıç Konya Pilot Verisi (Idempotent — tablo boşsa 8 kayıt ekler)
do $$
begin
    if not exists (select 1 from public.reports limit 1) then
        insert into public.reports (
            title, description, category, lifecycle, neighborhood,
            lat, lng, photo_data, status, support_count,
            resolve_votes, flag_count, created_at, last_confirmed_at
        ) values
        (
            'Atatürk Caddesi sağ şeritte derin yol çukuru',
            'Sağ şeritte asfalt çökmesi nedeniyle derin çukur oluştu. Özellikle akşam saatlerinde sürücüler ve motosikletliler için tehlike yaratıyor.',
            'pothole', 'persistent', 'Meram · Atatürk Cad.', 37.8704, 32.4846, null, 'open', 28, 0, 0,
            now() - interval '76 hours', now() - interval '2 hours'
        ),
        (
            'Kampüs – Alaaddin Tramvay Hattı Sefer Aksaması',
            'Kültürpark durağı yakınındaki teknik aksaklık nedeniyle seferlerde yaklaşık 20 dakikalık bekleme yaşanıyor; alternatif otobüs hatları değerlendirilebilir.',
            'transit', 'instant', 'Selçuklu · Kültürpark Durağı', 37.8749, 32.4912, null, 'open', 34, 0, 0,
            now() - interval '35 minutes', now() - interval '8 minutes'
        ),
        (
            'Bosna Hersek Yürüyüş Yolu Çalışmayan Sokak Lambaları',
            'Park kenarındaki yürüyüş hattında art arda dört aydınlatma direği yanmıyor. Akşam saatlerinde öğrenciler ve mahalle sakinleri için karanlık alan oluşuyor.',
            'lighting', 'persistent', 'Selçuklu · Bosna Hersek Mah.', 38.0278, 32.5184, null, 'open', 19, 0, 0,
            now() - interval '120 hours', now() - interval '5 hours'
        ),
        (
            'Selçuk Üni. Gökkuşağı AVM Önü Kaldırım Çökmesi ve Su Birikintisi',
            'Yağış sonrasında mazgal yetersiz kaldığı için geniş su birikintisi oluşuyor. Tekrarlayan altyapı sorunu nedeniyle yaya geçişi aksıyor.',
            'infra', 'persistent', 'Selçuklu · Alaaddin Keykubat Kampüsü', 38.0221, 32.5096, null, 'open', 23, 1, 0,
            now() - interval '164 hours', now() - interval '12 hours'
        ),
        (
            'Nalçacı Caddesi Bisiklet Yolu Mazgal Boşluğu',
            'Bisiklet şeridindeki demir mazgalın kenarı açılmış durumda; lastik sıkışması ve düşme riskine karşı sürücülerin dikkatli olması gerekiyor.',
            'pothole', 'persistent', 'Selçuklu · Nalçacı Cad.', 37.8862, 32.4945, null, 'open', 15, 0, 0,
            now() - interval '52 hours', now() - interval '6 hours'
        ),
        (
            'Zafer Meydanı Yaya Geçidi Aydınlatma ve Sinyal Arızası',
            'Yaya geçidi üzerindeki tepe lambası sönük, akşam yoğunluğunda sürücülerin yayaları fark etmesi güçleşiyor.',
            'lighting', 'persistent', 'Meram · Zafer Meydanı', 37.8716, 32.4898, null, 'open', 12, 0, 0,
            now() - interval '38 hours', now() - interval '10 hours'
        ),
        (
            'Otogar Kavşağı Geçici Şerit Daralması ve Trafik Yoğunluğu',
            'Kavşak girişindeki kısa süreli bakım çalışması nedeniyle sağ şerit kapalıydı; son saatlerde yeni doğrulama gelmedi.',
            'transit', 'instant', 'Selçuklu · Yazır / Otogar', 37.9502, 32.5082, null, 'open', 9, 0, 0,
            now() - interval '9 hours', now() - interval '7 hours'
        ),
        (
            'Bosna Hersek Pazar Alanı Yanı Su Borusu Sızıntısı',
            'Kaldırım kenarından yola akan temiz su sızıntısı mahalle sakinleri tarafından doğrulandıktan sonra onarıldı ve topluluk oylarıyla çözüldü olarak işaretlendi.',
            'infra', 'persistent', 'Selçuklu · Bosna Hersek Mah.', 38.0310, 32.5225, null, 'resolved', 16, 3, 0,
            now() - interval '96 hours', now() - interval '18 hours'
        );
    end if;
end $$;
