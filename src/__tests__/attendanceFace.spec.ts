import { describe, it, expect } from 'vitest';
import { buildDayView, parseFaceEvents, summaryText } from '@/lib/attendance';

// Yuz terminali (Hikvision) — xodim raqami = workers.id, vaqti aniq.
// Toshkent = UTC+5. '2026-12-01T03:00:00Z' = Toshkentda 08:00.
const at = (hm: string) => `2026-12-01T${String(Number(hm.slice(0, 2)) - 5).padStart(2, '0')}:${hm.slice(3)}:00.000Z`;

const workers = [
  { id: 2, ism: 'Yahyo aka' },
  { id: 3, ism: 'Abdulazizxon' },
  { id: 7, ism: 'Ismoil aka' },
  { id: 13, ism: 'Anvar' },
];
const devices = [{ mac: 'aa:00:00:00:00:03', worker_id: 3 }];
const base = { day: '2026-12-01', workStart: '09:00', workers, devices };

describe('yuz terminali — kun ko\'rinishi', () => {
  it('telefoni yo\'q xodim terminal orqali "keldi" bo\'ladi, vaqti aniq', () => {
    const view = buildDayView({
      ...base,
      presence: [],
      dayRow: { scanner_first: at('08:00'), scanner_last: at('10:00'), report_sent_at: null, late_notified: [] },
      faceEvents: [
        { worker_id: 2, event_time: '2026-12-01T08:55:00+05:00' },
        { worker_id: 7, event_time: at('09:12') },
        { worker_id: 7, event_time: at('18:05') },
      ],
    });
    const yahyo = view.rows.find((r) => r.workerId === 2)!;
    expect(yahyo).toMatchObject({ source: 'face', approx: false, late: false, hasPhone: false });
    const ismoil = view.rows.find((r) => r.workerId === 7)!;
    expect(ismoil.late).toBe(true);
    expect(ismoil.lastSeenAt).toBe(at('18:05'));
    // Telefoni ham, terminal hodisasi ham yo'q — ro'yxatda yo'q
    expect(view.rows.some((r) => r.workerId === 13)).toBe(false);
    // Abdulazizxonning telefoni bor, lekin bugun ko'rinmagan
    expect(view.absent.map((r) => r.workerId)).toEqual([3]);
  });

  it('skaner kech yoqilsa ham terminal vaqti "gacha" bo\'lmaydi va WiFi\'dan ustun', () => {
    // Laptop 10:50 da yoqildi: telefon 10:50 da ko'rindi ("10:50 gacha"),
    // terminal esa 08:47 ni yozib qo'ygan.
    const view = buildDayView({
      ...base,
      presence: [{ mac: 'aa:00:00:00:00:03', first_seen: at('10:50'), last_seen: at('11:00') }],
      dayRow: { scanner_first: at('10:50'), scanner_last: at('11:00'), report_sent_at: null, late_notified: [] },
      faceEvents: [{ worker_id: 3, event_time: at('08:47') }],
    });
    const r = view.rows.find((x) => x.workerId === 3)!;
    expect(r).toMatchObject({ arrivedAt: at('08:47'), source: 'face', approx: false, late: false, hasPhone: true });
    // Oxirgi ko'rinish — WiFi (keyinroq)
    expect(r.lastSeenAt).toBe(at('11:00'));
  });

  it('WiFi terminaldan erta bo\'lsa kelgan vaqt WiFi\'dan olinadi', () => {
    const view = buildDayView({
      ...base,
      presence: [{ mac: 'aa:00:00:00:00:03', first_seen: at('08:40'), last_seen: at('12:00') }],
      dayRow: { scanner_first: at('07:00'), scanner_last: at('12:00'), report_sent_at: null, late_notified: [] },
      faceEvents: [{ worker_id: 3, event_time: at('08:42') }],
    });
    expect(view.rows.find((x) => x.workerId === 3)).toMatchObject({ arrivedAt: at('08:40'), source: 'wifi' });
  });

  it('yaqinda terminalda ko\'ringan xodim bugun kelmasa "Kelmadi"da turadi', () => {
    const view = buildDayView({
      ...base,
      devices: [],
      presence: [],
      dayRow: null,
      faceEvents: [],
      faceWorkerIds: [13],
    });
    expect(view.absent.map((r) => r.ism)).toEqual(['Anvar']);
    expect(summaryText(view, at('09:30'))).toContain('❌ Kelmadi (1):\n   • Anvar');
  });

  it('terminal bo\'lmasa (eski xulq) — faqat telefoni bog\'langanlar', () => {
    const view = buildDayView({ ...base, presence: [], dayRow: null });
    expect(view.rows.map((r) => r.workerId)).toEqual([3]);
    expect(view.rows[0]).toMatchObject({ source: null, hasPhone: true });
  });
});

describe('yuz terminali — skaner yuborgan hodisalar', () => {
  const now = new Date('2026-12-01T06:00:00Z'); // Toshkentda 11:00

  it('xodim raqami va vaqt tekshiriladi, takrorlar tashlanadi', () => {
    const out = parseFaceEvents(
      [
        { employeeNo: '2', time: '2026-12-01T08:55:12+05:00' },
        { employeeNo: '2', time: '2026-12-01T08:55:12+05:00' }, // takror
        { employeeNo: '007', time: '2026-12-01T09:01:00+05:00' }, // '7'
        { employeeNo: 'abc', time: '2026-12-01T09:02:00+05:00' }, // raqam emas
        { employeeNo: '', time: '2026-12-01T09:03:00+05:00' }, // notanish yuz
        { employeeNo: '3', time: 'kecha' }, // vaqt yaroqsiz
        { employeeNo: '3', time: '2026-11-01T09:00:00+05:00' }, // juda eski
        { employeeNo: '3', time: '2026-12-01T12:00:00+05:00' }, // kelajakda (terminal soati noto'g'ri)
      ],
      now,
    );
    expect(out).toEqual([
      { employeeNo: '2', eventTime: '2026-12-01T03:55:12.000Z' },
      { employeeNo: '7', eventTime: '2026-12-01T04:01:00.000Z' },
    ]);
  });

  it('face yo\'q bo\'lsa bo\'sh ro\'yxat, massiv bo\'lmasa rad etiladi', () => {
    expect(parseFaceEvents(undefined, now)).toEqual([]);
    expect(parseFaceEvents(null, now)).toEqual([]);
    expect(parseFaceEvents('salom', now)).toBeNull();
    expect(parseFaceEvents(new Array(2001).fill({}), now)).toBeNull();
  });
});
