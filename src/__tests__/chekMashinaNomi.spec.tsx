import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { NextRequest } from 'next/server';
import type { Buyurtma } from '@/types';
import type { CapturedCalls, MockResponder } from './helpers/mockSupabase';

// Chekda mashina "Boshqa Porsche Taycan" emas, "Porsche Taycan" bo'lib chiqadi.

const mockState = vi.hoisted(() => ({
  responses: {} as Record<string, MockResponder>,
  calls: {} as CapturedCalls,
  counters: {} as Record<string, number>,
}));
vi.mock('@/lib/supabaseClient', async () => {
  const { createSupabaseMock } = await import('./helpers/mockSupabase');
  return { default: createSupabaseMock(mockState.responses, mockState.calls, mockState.counters) };
});
vi.mock('@/store/useStore', () => ({
  useStore: (sel?: (s: unknown) => unknown) => {
    const s = { updateBuyurtma: () => {}, xodimlar: [] };
    return sel ? sel(s) : s;
  },
}));

const { default: InvoiceModal } = await import('@/components/InvoiceModal');
const receipt = await import('@/app/api/receipt/[id]/route');

const order = {
  id: 1436, ism: 'Ali', tel: '', mashina: 'Boshqa Porsche Taycan', raqam: '01F777LA', holat: 'tulanmagan',
  sana: '2026-12-01', services: [{ nom: 'Diagnostika', narx: 100000 }], zaps: [],
  srv: 100000, zap: 0, total: 100000, final: 100000, paid: 0,
} as unknown as Buyurtma;

afterEach(cleanup);

describe('Chekda mashina nomi', () => {
  it('saytdagi chek oynasi', () => {
    const { container } = render(<InvoiceModal order={order} onClose={() => {}} />);
    expect(screen.getAllByText('Porsche Taycan').length).toBeGreaterThan(0);
    expect(container.textContent).not.toMatch(/boshqa/i);
  });

  it('HTML chek (/api/receipt/:id)', async () => {
    mockState.responses.orders = { data: order, error: null };
    const res = await receipt.GET(new NextRequest('http://localhost/api/receipt/1436'), { params: Promise.resolve({ id: '1436' }) });
    const html = await res.text();
    expect(html).toContain('>Porsche Taycan<');
    expect(html).not.toMatch(/boshqa/i);
  });
});
