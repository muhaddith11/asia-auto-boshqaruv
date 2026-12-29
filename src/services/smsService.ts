// SMS Service — Eskiz.uz orqali haqiqiy SMS yuboradi
// Server tomoni: /api/send-sms/route.ts

import { mashinaNomi } from '@/lib/mashinaNomi';

export const sendSMS = async (phone: string, message: string) => {
  const res = await fetch('/api/send-sms', {
    method:  'POST',
    headers: { 'Content-Type': 'application/json' },
    body:    JSON.stringify({ phone, message }),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'SMS yuborishda xatolik yuz berdi');
  }

  return res.json();
};

// Buyurtma "tayyor" xabarini Telegram guruhga yuborish
export const notifyTelegramGroup = async (orderId: string | number) => {
  const res = await fetch(`/api/orders/${orderId}/notify`, { method: 'POST' });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Telegram guruhga yuborishda xatolik');
  }

  return res.json();
};

export const getStatusMessage = (status: string, orderId: string, mashina: string) => {
  const templates: Record<string, string> = {
    'yaratildi':
      `Assalomu alaykum! Sizning #${orderId} raqamli buyurtmangiz qabul qilindi. Mashina: ${mashinaNomi(mashina)}. AsiaAutoService.`,
    'tamirlanmoqda':
      `Hurmatli mijoz! #${orderId} buyurtmangiz bo'yicha ishlar boshlandi. Mashina: ${mashinaNomi(mashina)}. AsiaAutoService.`,
    'tulangan':
      `Xushxabar! #${orderId} buyurtmangiz yakunlandi. Mashinangizni olib ketishingiz mumkin. AsiaAutoService.`,
    'bekor qilingan':
      `Afsuski, #${orderId} buyurtmangiz bekor qilindi. Batafsil ma'lumot uchun biz bilan bog'laning. AsiaAutoService.`,
  };

  return templates[status] || templates['yaratildi'];
};

// Qarzdorlik bo'yicha eslatma SMS matni
export const getDebtReminderMessage = (ism: string, qarz: number) => {
  const summa = qarz.toLocaleString('ru-RU');
  return `Hurmatli ${ism || 'mijoz'}! Sizning AsiaAutoService oldidagi ${summa} so'm qarzingiz mavjud. Iltimos, qulay vaqtda to'lab qo'yishingizni so'raymiz. Tel: +998...`;
};

// Texnik xizmat (TO) eslatmasi — oxirgi tashrif ancha oldin bo'lsa
export const getServiceReminderMessage = (ism: string, mashina?: string) => {
  const avto = mashina ? ` (${mashinaNomi(mashina)})` : '';
  return `Assalomu alaykum, ${ism || 'mijoz'}! Mashinangiz${avto} navbatdagi texnik ko'rikdan o'tish vaqti keldi. Sizni AsiaAutoService'da kutamiz!`;
};
