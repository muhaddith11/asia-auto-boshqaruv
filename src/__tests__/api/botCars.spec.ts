import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import type { CapturedCalls, MockResponder } from '../helpers/mockSupabase';

// Botdagi mashinalar ro'yxati: tayyor (chek chiqarilgan) buyurtmalar hech kimga,
// adminga ham chiqmaydi. Narx kutayotganlar admin va boshliqda qoladi.

const mockState = vi.hoisted(() => ({
  responses: {} as Record<string, MockResponder>,
  calls: {} as CapturedCalls,
  counters: {} as Record<string, number>,
  worker: null as null | { id: number; ism: string; is_admin: boolean; is_boss: boolean },
}));

vi.mock('@/lib/supabaseClient', async () => {
  const { createSupabaseMock } = await import('../helpers/mockSupabase');
  return { default: createSupabaseMock(mockState.responses, mockState.calls, mockState.counters, ['eq', 'neq']) };
});
vi.mock('next/server', async (importOriginal) => {
  const actual = await importOriginal<typeof import('next/server')>();
  return { ...actual, after: () => {} };
});
vi.mock('@/lib/messageCleanup', () => ({ cleanupExpiredMessagesThrottled: () => {} }));
vi.mock('@/lib/botWorker', () => ({ identifyWorker: async () => mockState.worker }));

const route = await import('@/app/api/bot-ui/cars/route');
const load = async () => (await route.GET(new NextRequest('http://localhost/api/bot-ui/cars?phone=1'))).json();
const filters = (m: 'eq' | 'neq') => (mockState.calls.orders?.[m] || []).filter((a) => a[0] === 'bosqich').map((a) => a[1]);

beforeEach(() => {
  for (const obj of [mockState.responses, mockState.calls, mockState.counters]) {
    for (const key of Object.keys(obj)) delete (obj as Record<string, unknown>)[key];
  }
  // 1-so'rov — o'z mashinalari, keyingisi — narx kutayotganlar
  mockState.responses.orders = ({ index }) =>
    ({ data: index === 0 ? [{ id: 1, mashina: 'Kia K5' }] : [{ id: 1436, mashina: 'Boshqa Porsche Taycan' }], error: null });
  mockState.responses.work_sessions = { data: [], error: null };
});

describe('Bot mashinalar ro\'yxati', () => {
  it('adminga tayyor buyurtmalar yuborilmaydi, narx kutayotganlar yuboriladi', async () => {
    mockState.worker = { id: 1, ism: 'admin', is_admin: true, is_boss: false };
    const res = await load();
    expect(res).not.toHaveProperty('readyCars');
    expect(filters('eq')).toEqual(['narx_kutilmoqda']);
    expect(filters('neq')).toContain('tayyor');
    expect(res.pricingCars.map((c: { id: number }) => c.id)).toEqual([1436]);
    expect(res.worker.is_admin).toBe(true);
  });

  it('oddiy xodim faqat o\'z mashinalarini oladi', async () => {
    mockState.worker = { id: 7, ism: 'Anvar', is_admin: false, is_boss: false };
    const res = await load();
    expect(res.myCars.map((c: { id: number }) => c.id)).toEqual([1]);
    expect(res.pricingCars).toBeNull();
    expect(filters('eq')).toEqual([]);
  });
});
