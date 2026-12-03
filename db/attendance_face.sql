-- Davomat — yuz terminali (Hikvision DS-K1T343MWX) hodisalari.
--
-- Terminal ishxona tarmog'ida turadi, Vercel unga kira olmaydi. Shuning uchun
-- davomat skaneri (davomat-skaner/skaner.ps1) har daqiqada terminaldan so'nggi
-- hodisalarni ISAPI orqali o'qib, WiFi skani bilan birga /api/attendance/scan
-- ga yuboradi. Terminalda xodim raqami (Employee ID) = workers.id.
--
-- Skaner hodisalarni ustma-ust yuboradi (oxirgi ~10 daqiqa qayta) — takror
-- yozilmasligi uchun kalit (employee_no, event_time).
--
-- db/attendance.sql dan keyin, qo'lda Supabase SQL editorda ishga tushiriladi.

create table if not exists public.face_events (
  employee_no  text not null,                       -- terminaldagi xodim raqami (matn — noto'g'ri ID ham saqlansin)
  event_time   timestamptz not null,                -- terminal yozgan vaqt
  worker_id    bigint references workers(id) on delete set null, -- employee_no workers'da bo'lsa
  day          date not null,                       -- Toshkent kuni
  created_at   timestamptz not null default now(),
  primary key (employee_no, event_time)
);

create index if not exists face_events_day_idx on public.face_events (day);

alter table public.face_events enable row level security;
