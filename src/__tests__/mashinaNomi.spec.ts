import { describe, it, expect } from 'vitest';
import { mashinaNomi, mashinaTanlovi } from '@/lib/mashinaNomi';
import { buildLedgerRows } from '@/lib/businessLedger';
import { suggestCars } from '@/lib/rasxodDaftar';
import { getServiceReminderMessage, getStatusMessage } from '@/services/smsService';

describe('mashinaNomi — "Boshqa" bo\'lim nomi ko\'rinmaydi', () => {
  it.each([
    ['Boshqa Porsche Taycan', 'Porsche Taycan'],
    ['BOSHQA VOLVO EV', 'VOLVO EV'],
    ['boshqa  Jac Jac J7 ', 'Jac Jac J7'],
    ['Boshqa 212', '212'],
  ])('%s → %s', (kirish, chiqish) => {
    expect(mashinaNomi(kirish)).toBe(chiqish);
  });

  it('boshqa markalar va UMUMIY o\'zgarmaydi', () => {
    expect(mashinaNomi('Chevrolet Gentra')).toBe('Chevrolet Gentra');
    expect(mashinaNomi('UMUMIY')).toBe('UMUMIY');
    expect(mashinaNomi('Boshqacha Model')).toBe('Boshqacha Model');
  });

  it('modelsiz "BOSHQA" bo\'sh qatorga aylanmaydi', () => {
    expect(mashinaNomi('BOSHQA')).toBe('BOSHQA');
    expect(mashinaNomi('Boshqa ')).toBe('Boshqa');
  });

  it('bo\'sh qiymatlar', () => {
    expect(mashinaNomi(null)).toBe('');
    expect(mashinaNomi(undefined)).toBe('');
  });
});

describe('mashinaTanlovi', () => {
  it('value to\'liq nom, label qisqa nom, ko\'rinadigan nom bo\'yicha tartib', () => {
    expect(mashinaTanlovi(['BMW X5', 'BOSHQA VOLVO', 'BOSHQA FOTON', 'KIA K5'])).toEqual([
      { value: 'BMW X5', label: 'BMW X5' },
      { value: 'BOSHQA FOTON', label: 'FOTON' },
      { value: 'KIA K5', label: 'KIA K5' },
      { value: 'BOSHQA VOLVO', label: 'VOLVO' },
    ]);
  });
});

describe('Matnlarda "Boshqa" yozilmaydi', () => {
  it('SMS', () => {
    expect(getStatusMessage('yaratildi', '5', 'Boshqa Volvo')).toContain('Mashina: Volvo.');
    expect(getServiceReminderMessage('Ali', 'Boshqa Volvo')).toContain('Mashinangiz (Volvo)');
  });

  it('ishxona hisoboti izohi', () => {
    const [row] = buildLedgerRows(
      [{ id: 9, ism: 'Ali', mashina: 'Boshqa Volvo', holat: 'tulangan', final: 100000, sana: '2026-12-01', zaps: [] } as any], [], [], [],
    );
    expect(row._izoh).toBe('Buyurtma #9 - Volvo');
  });

  it('rasxod daftari taklifi', () => {
    const [s] = suggestCars('777', [{ raqam: '01F777LA', mashina: 'Boshqa Porsche Taycan', ism: 'Ali' }]);
    expect(s.mashina).toBe('Porsche Taycan');
  });
});
