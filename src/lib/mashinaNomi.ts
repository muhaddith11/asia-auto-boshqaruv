// ─────────────────────────────────────────────────────────────────────────────
// Mashina nomini EKRANGA (chek, hisobot, SMS, Telegram, Excel) chiqarish.
//
// Katalogda alohida markasi yo'q mashinalar "Boshqa" bo'limida turadi, shuning
// uchun bazada ular "Boshqa Porsche Taycan" ko'rinishida saqlanadi. "Boshqa" —
// bo'lim nomi, mashina nomi emas: odam ko'radigan joyda u yozilmaydi.
//
// DIQQAT: bazadagi qiymat o'zgartirilmaydi. Bot va sayt marka/xizmatni aynan
// shu to'liq nom bo'yicha topadi (bot-ui startComplete, bot-ui/price, points/
// norms), shu sababli saqlash va solishtirishda bu funksiyani ishlatmang.
//
// Test: mashinaNomi.spec.ts
// ─────────────────────────────────────────────────────────────────────────────

/** "Boshqa Porsche Taycan" → "Porsche Taycan". Modelsiz "Boshqa" o'z holicha qoladi. */
export function mashinaNomi(mashina: string | null | undefined): string {
  return (mashina ?? '').trim().replace(/^boshqa\s+(?=\S)/i, '');
}

/**
 * Mashina tanlash ro'yxati: `value` — bazadagi to'liq nom (saqlash va filtr
 * uchun), `label` — ko'rinadigan nom. Ko'rinadigan nom bo'yicha tartiblanadi.
 */
export function mashinaTanlovi(mashinalar: string[]): { value: string; label: string }[] {
  return mashinalar
    .map((value) => ({ value, label: mashinaNomi(value) }))
    .sort((a, b) => a.label.localeCompare(b.label));
}
