import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import type { CapturedCalls, MockResponder } from '../helpers/mockSupabase';

// /api/attendance/scan — skaner WiFi qurilmalari bilan birga yuz terminali
// hodisalarini ham yuboradi. Terminal hodisasi yozilmasa ham WiFi skani yozilib,
// skanerga faceOk=false qaytadi (u keyingi safar qayta yuboradi).

const mockState = vi.hoisted(() => ({
  responses: {} as Record<string, MockResponder>,
  calls: {} as CapturedCalls,
  counters: {} as Record<string, number>,
}));

vi.mock('@/lib/supabaseClient', async () => {
  const { createSupabaseMock } = await import('../helpers/mockSupabase');
  return { default: createSupabaseMock(mockState.responses, mockState.calls, mockState.counters) };
});
vi.mock('telegraf', () => ({ Telegraf: class { telegram = { sendMessage: async () => ({}) }; } }));

const { POST } = await import('@/app/api/attendance/scan/route');

const post = (body: unknown, key = 'kalit') =>
  POST(new NextRequest('http://localhost/api/attendance/scan', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-scanner-key': key },
    body: JSON.stringify(body),
  }));

const today = (hm: string) => {
  const d = new Date(Date.now() + 5 * 3600e3).toISOString().slice(0, 10);
  return `${d}T${hm}:00+05:00`;
};

beforeEach(() => {
  for (const k of Object.keys(mockState.responses)) delete mockState.responses[k];
  for (const k of Object.keys(mockState.calls)) delete mockState.calls[k];
  for (const k of Object.keys(mockState.counters)) delete mockState.counters[k];
  mockState.responses.attendance_settings = {
    data: { work_start: '09:00', report_time: '09:30', notify: false, scanner_key: 'kalit' },
    error: null,
  };
  mockState.responses.workers = { data: [{ id: 2 }, { id: 3 }], error: null };
});

describe('/api/attendance/scan — yuz terminali', () => {
  it('hodisalar xodimga bog\'lanib yoziladi, noma\'lum raqam ham saqlanadi', async () => {
    const res = await post({
      devices: [{ mac: 'AA-BB-CC-DD-EE-01', ip: '192.168.1.20' }],
      face: [
        { employeeNo: '2', time: today('08:55') },
        { employeeNo: '99', time: today('09:01') }, // terminalda noto'g'ri ID
        { employeeNo: '', time: today('09:02') }, // notanish yuz
      ],
    });
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json).toMatchObject({ ok: true, seen: 1, face: 2, faceOk: true });

    const [rows, opts] = mockState.calls.face_events.upsert[0] as [any[], any];
    expect(opts).toEqual({ onConflict: 'employee_no,event_time', ignoreDuplicates: true });
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ employee_no: '2', worker_id: 2 });
    expect(rows[1]).toMatchObject({ employee_no: '99', worker_id: null });
    expect(rows[0].day).toBe(today('08:55').slice(0, 10));
    // WiFi skani ham yozilgan
    expect(mockState.calls.wifi_devices.upsert).toHaveLength(1);
  });

  it('face_events jadvali yo\'q bo\'lsa ham WiFi skani o\'tadi, faceOk=false', async () => {
    mockState.responses.face_events = { data: null, error: { message: 'relation "face_events" does not exist', code: '42P01' } };
    const res = await post({ devices: [{ mac: 'AA-BB-CC-DD-EE-01' }], face: [{ employeeNo: '3', time: today('08:30') }] });
    const json = await res.json();
    expect(res.status).toBe(200);
    expect(json).toMatchObject({ ok: true, seen: 1, faceOk: false });
    expect(mockState.calls.wifi_presence.upsert).toHaveLength(1);
  });

  it('face maydonisiz (eski skaner) — avvalgidek, terminalga tegilmaydi', async () => {
    const res = await post({ devices: [] });
    expect(await res.json()).toMatchObject({ ok: true, face: 0, faceOk: true });
    expect(mockState.calls.face_events).toBeUndefined();
  });

  it('face massiv bo\'lmasa — 400, kalit noto\'g\'ri bo\'lsa — 401', async () => {
    expect((await post({ devices: [], face: 'x' })).status).toBe(400);
    expect((await post({ devices: [], face: [] }, 'boshqa')).status).toBe(401);
  });
});
