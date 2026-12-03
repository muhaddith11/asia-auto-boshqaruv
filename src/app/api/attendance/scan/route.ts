import { NextRequest, NextResponse } from 'next/server';
import { normalizeMac, parseFaceEvents } from '@/lib/attendance';
import { getSettings, ingestFaceEvents, ingestScan, maybeNotify, scannerKeyMatches } from '@/lib/attendanceRepo';
import { readJsonObject } from '@/lib/routeGuard';

export const dynamic = 'force-dynamic';

// Ishxona tarmog'idagi skaner (davomat-skaner/skaner.ps1) har daqiqada shu
// yerga "hozir WiFi'da turgan qurilmalar" ro'yxatini yuboradi. Cookie yo'q —
// proxy.ts da ochiq, o'rniga attendance_settings.scanner_key tekshiriladi.
//
// Yuz terminali sozlangan bo'lsa, skaner shu so'rovda `face` ro'yxatini ham
// yuboradi: [{ employeeNo, time }] (terminalning so'nggi hodisalari).
export async function POST(req: NextRequest) {
  try {
    const settings = await getSettings();
    if (!settings || !scannerKeyMatches(req.headers.get('x-scanner-key'), settings.scanner_key)) {
      return NextResponse.json({ ok: false, error: "Ruxsat yo'q" }, { status: 401 });
    }

    const body = await readJsonObject(req);
    const list = Array.isArray(body?.devices) ? body.devices : null;
    const now = new Date();
    const faceEvents = parseFaceEvents(body?.face, now);
    if (!list || list.length > 1024 || !faceEvents) {
      return NextResponse.json({ ok: false, error: "Ma'lumot noto'g'ri" }, { status: 400 });
    }

    const byMac = new Map<string, { mac: string; ip: string | null }>();
    for (const d of list as any[]) {
      const mac = normalizeMac(d?.mac);
      if (!mac) continue;
      const ip = typeof d?.ip === 'string' && /^[\d.]{7,15}$/.test(d.ip) ? d.ip : null;
      byMac.set(mac, { mac, ip });
    }

    const result = await ingestScan([...byMac.values()], now);

    // Terminal hodisalari yozilmasa ham WiFi skani yozilgan bo'lsin. faceOk=false
    // bo'lsa skaner o'sha hodisalarni keyingi safar qayta yuboradi.
    let faceOk = true;
    try {
      await ingestFaceEvents(faceEvents);
    } catch (e) {
      faceOk = false;
      console.error('Yuz terminali hodisalari yozilmadi:', e);
    }

    // Xabar yuborilmasa ham skan yozilgan bo'lsin.
    try {
      await maybeNotify(settings, now);
    } catch (e) {
      console.error('Davomat xabari xatosi:', e);
    }

    return NextResponse.json({ ok: true, ...result, face: faceEvents.length, faceOk });
  } catch (err) {
    console.error('attendance scan xatosi:', err);
    return NextResponse.json({ ok: false, error: 'Server xatosi' }, { status: 500 });
  }
}
