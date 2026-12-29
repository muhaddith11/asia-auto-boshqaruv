import { NextRequest, NextResponse, after } from 'next/server';
import supabase from '@/lib/supabaseClient';
import { Telegraf } from 'telegraf';
import { applyStockDelta } from '@/lib/stock';
import { cleanupExpiredMessagesThrottled } from '@/lib/messageCleanup';
import { diffRemovedZaps } from '@/lib/zapArchive';
import { archiveRemovedZaps } from '@/lib/zapArchiveRepo';
import { chekNusxaChatlari } from '@/lib/chekRecipients';
import { mashinaNomi } from '@/lib/mashinaNomi';

const token = process.env.TELEGRAM_BOT_TOKEN;
const adminId = process.env.ADMIN_TELEGRAM_ID;
const bot = new Telegraf(token || '');

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { orderId, brand, model, probeg, plateNumber, services, parts, mechanicChatId, workerPhone } = body;

    const WORKER_COLUMNS = 'id, ism, tel, mutax, foiz, status, role, is_boss, "shareType", "parentId", created_at';
    let worker = null;

    if (workerPhone) {
      const cleanInputPhone = workerPhone.replace(/\D/g, '');
      const searchTarget = cleanInputPhone.slice(-9); // last 9 digits
      const { data: allWorkers } = await supabase.from('workers').select(WORKER_COLUMNS);
      worker = allWorkers?.find((w: any) => {
        if (!w.tel) return false;
        const dbNormalized = String(w.tel).replace(/\D/g, '');
        return dbNormalized.endsWith(searchTarget) || dbNormalized === cleanInputPhone;
      });
    }

    if (!worker && mechanicChatId) {
      const { data: workerByTg } = await supabase
        .from('workers')
        .select(WORKER_COLUMNS)
        .eq('telegram', mechanicChatId.toString())
        .maybeSingle();
      worker = workerByTg;
    }

    if (!worker) {
      console.warn(`Tizimda yo'q xodim urinishi: Phone=${workerPhone}, TgID=${mechanicChatId}`);
      return NextResponse.json({
        ok: false,
        error: 'Siz tizimda xodim sifatida topilmadingiz. Iltimos, raqamingizni botda tasdiqlang yoki rahbaringizga murojaat qiling.'
      }, { status: 403 });
    }

    const worker_id = worker.id;
    const workerName = worker.ism;

    // Narxsiz xizmat bor → chek xodimga chiqmaydi, buyurtma admin botiga o'tadi,
    // admin narx qo'yib chek chiqaradi (/api/bot-ui/price).
    const hasUnpriced = !!orderId && (services || []).some((s: any) => s.noPrice);

    const servicesTotal = services?.reduce((sum: number, s: any) => sum + Number(s.price), 0) || 0;
    // Zapchast narxi miqdorga KO'PAYTIRILMAYDI — narx qanday kiritilgan bo'lsa, shundayligicha.
    // Miqdor (quantity) faqat ma'lumot uchun saqlanadi.
    const partsTotal = parts?.reduce((sum: number, p: any) => sum + Number(p.price), 0) || 0;

    // ── Process Services ──────────────────────────────────────────
    const orderServices = [];
    for (const s of (services || [])) {
      let sId = s.id;
      // Narxsiz xizmat katalogga yozilmaydi (narx 0 bo'lib qolmasin) — admin narx qo'ygach yoziladi.
      if (s.isCustom && !s.noPrice) {
        try {
          const { data: newS } = await supabase.from('services_list').insert({
            name: s.name,
            price: Number(s.price),
            brand: (brand || 'UMUMIY').toUpperCase(),
            car_model: (model || '').toUpperCase(),
            stavka: 0
          }).select('id').single();
          if (newS) sId = newS.id;
        } catch (e) { console.error("Service insert error:", e); }
      }
      orderServices.push({
        id: sId,
        nom: s.name,
        narx: Number(s.price) || 0,
        ...(s.noPrice ? { narxsiz: true } : {}),
        isCustom: !!s.isCustom,
        workerId: worker.id,
        zarplata: Math.round(Number(s.price) * (worker.foiz || 0) / 100)
      });
    }

    // ── Process Parts ─────────────────────────────────────────────
    const orderParts = [];
    // Ombordan ayiriladigan zapchastlar — faqat haqiqiy ombor (source='site')dan
    // tanlanganlar. Botdan qo'lda kiritilgan zapchast balance:0 bilan yangi
    // yaratiladi, uni ombordan ayirish manfiy balansga olib keladi — shuning
    // uchun qo'shilmaydi. Yog'/filtr (source='oil_prices') ombor emas — alohida
    // narx jadvali, stock tushunchasi yo'q.
    const stockZaps: { id: number; qty: number }[] = [];
    for (const p of (parts || [])) {
      let pId = p.id;
      if (p.isCustom) {
        try {
          // Botdan qo'lda kiritilgan zapchast — source='bot'.
          // Bu zapchast bazaga tushadi, lekin botdagi tanlanadigan ro'yxatda ko'rinmaydi.
          const { data: newP } = await supabase.from('parts').insert({
            nom: p.name,
            narx: Number(p.price),
            balance: 0,
            mashina: (brand || 'UMUMIY').toUpperCase(),
            source: 'bot'
          }).select('id').single();
          if (newP) pId = newP.id;
        } catch (e) { console.error("Part insert error:", e); }
      } else if (pId && p.source === 'oil_prices') {
        // Yog'/filtr — ombordan ayirilmaydi (stockZaps'ga qo'shilmaydi).
      } else if (pId) {
        stockZaps.push({ id: Number(pId), qty: Number(p.quantity || 1) });
      }
      orderParts.push({
        id: pId,
        nom: p.name,
        narx: Number(p.price),
        qty: Number(p.quantity || 1),
        sebestoimost: 0,
        source: p.source,
      });
    }

    const servicesStr = services?.map((s: any) => `${s.name} - ${s.price}`).join(', ') || 'Xizmatlar yo\'q';
    const partsStr = parts?.map((p: any) => `${p.name} (${p.quantity}x) - ${p.price}`).join(', ') || 'Zapchastlar yo\'q';

    // Calculate Parts Cost for accurate Profit
    // Narx miqdorga ko'paytirilmagani uchun sebestoimost ham ko'paytirilmaydi (izchillik).
    // sebestoimost har bir zap obyektiga ham yoziladi — Kassaga tushmagan
    // zapchastlar foydasini keyinchalik to'g'ri hisoblash uchun kerak.
    // Tannarx (sebestoimost) HAR DOIM bazadan o'qiladi — klient uni ko'rmaydi
    // ham, yubormaydi ham. Sotish narxi (narx) klientdan kelgan qiymatda qoladi
    // (real ombor zapchastlari bilan bir xil ishonch modeli).
    let partsCostTotal = 0;
    for (const p of orderParts) {
      if (!p.id) continue;
      if (p.source === 'oil_prices') {
        const { data: dbOil } = await supabase.from('oil_prices').select('tannarx').eq('id', p.id).maybeSingle();
        if (dbOil) {
          const cost = Number(dbOil.tannarx) || 0;
          partsCostTotal += cost;
          p.sebestoimost = cost;
        }
      } else {
        const { data: dbPart } = await supabase.from('parts').select('sebestoimost').eq('id', p.id).maybeSingle();
        if (dbPart) {
          const cost = Number(dbPart.sebestoimost) || 0;
          partsCostTotal += cost;
          p.sebestoimost = cost;
        }
      }
    }

    const zarplataTotal = orderServices.reduce((sum: number, s: any) => sum + (s.zarplata || 0), 0);

    const now = new Date();
    const nowIso = now.toISOString();

    // Yakuniy xizmat/moliyaviy maydonlar (ikkala yo'l uchun umumiy)
    const completionFields = {
      km: probeg || '',
      muammo: `Xizmatlar: ${servicesStr}\nZapchastlar: ${partsStr}`,
      services: orderServices,
      zaps: orderParts,
      srv: servicesTotal,
      zap: partsTotal,
      total: servicesTotal + partsTotal,
      final: servicesTotal + partsTotal,
      zarplata: zarplataTotal,
      pribil: (servicesTotal + partsTotal) - zarplataTotal - partsCostTotal,
      print_status: 'pending',
    };

    let insertedData: any[] | null = null;
    // Chek uchun ko'rsatiladigan mashina ma'lumotlari
    let receiptCar = `${brand || ''} ${model || ''}`.trim();
    let receiptPlate = plateNumber || '';
    // Chek (Telegram) uchun ko'rsatiladigan zapchast ro'yxati. orderId yo'lida
    // mavjud rasxodlar (bot orqali qo'shilgan xarajatlar) shu ro'yxat oldiga qo'shiladi.
    let receiptParts: { name: string; quantity: number; price: number }[] =
      (parts || []).map((p: any) => ({ name: p.name, quantity: Number(p.quantity || 1), price: Number(p.price) }));
    let receiptPartsTotal = partsTotal;

    if (orderId) {
      // ── CHEK CHIQARISH: qabul qilingan mashinaga xizmat/zapchast qo'shib
      //    chek chiqariladi → mashina "tayyor" bo'ladi (hali TOPSHIRILMAGAN).
      //    Mijozga topshirish alohida "Topshirildi" tugmasi bilan bo'ladi.
      const { data: existing } = await supabase
        .from('orders')
        .select('mashina, raqam, status_log, zaps')
        .eq('id', orderId)
        .maybeSingle();
      if (!existing) {
        return NextResponse.json({ ok: false, error: 'Mashina topilmadi.' }, { status: 404 });
      }
      if (existing.mashina) receiptCar = existing.mashina;
      if (existing.raqam) receiptPlate = existing.raqam;

      // Bot orqali qo'shilgan rasxod (xarajat) zaplarini saqlab qolamiz — aks
      // holda bu chek jarayoni ularni o'chirib yuborardi. Ular kassadan allaqachon
      // ayirilgan, shuning uchun chekda va buyurtma hisobida ko'rinishi shart.
      const prevZaps = Array.isArray(existing.zaps) ? existing.zaps : [];
      const rasxodZaps = prevZaps.filter((z: any) => z && (z.rasxod === true || z.kat === 'Rasxod'));
      const rasxodTotal = rasxodZaps.reduce((s: number, z: any) => s + (Number(z.narx ?? z.price) || 0), 0);
      const rasxodCost = rasxodZaps.reduce((s: number, z: any) => s + (Number(z.sebestoimost) || 0), 0);

      const mergedZaps = [...rasxodZaps, ...orderParts];
      const mergedZapTotal = partsTotal + rasxodTotal;
      const mergedTotal = servicesTotal + mergedZapTotal;
      const mergedCost = partsCostTotal + rasxodCost;

      // Telegram cheki uchun rasxodlarni ko'rsatiladigan ro'yxat oldiga qo'shamiz
      if (rasxodZaps.length > 0) {
        receiptParts = [
          ...rasxodZaps.map((z: any) => ({
            name: z.nom || z.name || '',
            quantity: Number(z.qty || 1),
            price: Number(z.narx ?? z.price ?? 0),
          })),
          ...receiptParts,
        ];
        receiptPartsTotal = mergedZapTotal;
      }


      if (hasUnpriced) {
        // ── NARX KUTILMOQDA: chek chiqmaydi, printerga ketmaydi (print_status qo'yilmaydi).
        const holdLog = Array.isArray(existing.status_log) ? existing.status_log : [];
        holdLog.push({ bosqich: 'narx_kutilmoqda', vaqt: nowIso, xodim_id: worker.id, izoh: 'Narxsiz xizmat — admin yoki boshliq narx qoyadi' });
        const { print_status: _ps, ...holdFields } = completionFields;
        void _ps;
        const { data: held, error: holdErr } = await supabase
          .from('orders')
          .update({
            ...holdFields,
            zaps: mergedZaps,
            zap: mergedZapTotal,
            total: mergedTotal,
            final: mergedTotal,
            pribil: mergedTotal - zarplataTotal - mergedCost,
            bosqich: 'narx_kutilmoqda',
            status_log: holdLog,
          })
          .eq('id', orderId)
          .select();
        if (holdErr) {
          console.error('Hold update error:', holdErr);
          return NextResponse.json({ ok: false, error: 'Saqlashda xatolik: ' + holdErr.message }, { status: 500 });
        }
        await supabase
          .from('work_sessions')
          .update({ ended_at: nowIso, auto_closed: true })
          .eq('order_id', orderId)
          .is('ended_at', null);
        if (held?.[0]) {
          await archiveRemovedZaps(held[0], diffRemovedZaps(prevZaps, mergedZaps), 'tahrirlandi');
        }
        await applyStockDelta(null, { zaps: stockZaps, holat: 'tulanmagan' });

        // Admin va boshliqlarga xabar — ikkalasi ham narx qo'yib chek chiqara oladi
        const holdSrv = orderServices
          .map((x: any, i: number) => `${i + 1}. ${x.nom}${x.narxsiz ? '' : ' - ' + Number(x.narx).toLocaleString() + ' UZS'}`)
          .join('\n');
        const holdZapLines = receiptParts
          .map((p, i) => `${i + 1}. ${p.name} (${p.quantity} dp) - ${Number(p.price).toLocaleString()} UZS`)
          .join('\n');
        const holdZap = receiptParts.length > 0
          ? `\n⚙️ ZAPCHASTLAR:\n${holdZapLines}\n🔹 Zapchastlar jami: ${mergedZapTotal.toLocaleString()} UZS\n`
          : '';
        const note = `🧾 ELEKTRON CHEK

👤 Usta: ${workerName}
📞 Tel: ${worker.tel || workerPhone || '-'}

🚗 Avto: ${mashinaNomi(receiptCar)}
🔢 Davlat raqami: ${receiptPlate || '-'}
🛣 Probeg: ${probeg ? probeg + ' km' : '-'}
🕒 Sana: ${new Date().toLocaleString('ru-RU', { timeZone: 'Asia/Tashkent' })}

🛠 XIZMATLAR:
${holdSrv}
${holdZap}
(Buyurtma id: #${orderId})`;
        const targets = new Set<string>();
        if (adminId) targets.add(String(adminId));
        const { data: admins } = await supabase.from('workers').select('telegram').or('is_admin.eq.true,is_boss.eq.true,chek_nusxa.eq.true');
        for (const a of admins || []) if (a.telegram) targets.add(String(a.telegram));
        for (const t of targets) {
          try { await bot.telegram.sendMessage(t, note); } catch (e) { console.warn('Admin tg xabar ketmadi:', e); }
        }
        return NextResponse.json({ ok: true, id: orderId, pending: true });
      }

      const log = Array.isArray(existing.status_log) ? existing.status_log : [];
      log.push({ bosqich: 'tayyor', vaqt: nowIso, xodim_id: worker.id, izoh: 'Chek chiqarildi' });

      const { data, error } = await supabase
        .from('orders')
        .update({
          ...completionFields,
          // Rasxodlarni chek zapchastlariga qo'shib qayta hisoblaymiz
          zaps: mergedZaps,
          zap: mergedZapTotal,
          total: mergedTotal,
          final: mergedTotal,
          pribil: mergedTotal - zarplataTotal - mergedCost,
          holat: 'tulanmagan',
          bosqich: 'tayyor',
          tayyor_vaqti: nowIso,
          status_log: log,
        })
        .eq('id', orderId)
        .select();
      if (error) {
        console.error('Complete update error:', error);
        return NextResponse.json({ ok: false, error: 'Yakunlashda xatolik: ' + error.message }, { status: 500 });
      }

      // Ish tugadi — ochiq qolgan vaqt sessiyalarini yopamiz. Xodim "to'xtatdim"
      // bosmasdan to'g'ridan-to'g'ri chek chiqarsa, sessiya kechasi bo'ylab
      // cho'zilib ketib, buyurtma "ishonchsiz" bo'lib qolardi.
      await supabase
        .from('work_sessions')
        .update({ ended_at: nowIso, auto_closed: true })
        .eq('order_id', orderId)
        .is('ended_at', null);

      insertedData = data;

      // Chek qayta chiqarilsa, avvalgi oddiy zapchastlar yangi ro'yxat bilan
      // almashadi — Zapchastlar hisobotidan yo'qolib qolmasligi uchun olib
      // tashlanganlarini arxivga yozamiz (bir xil qolganlari yozilmaydi).
      if (data?.[0]) {
        await archiveRemovedZaps(data[0], diffRemovedZaps(prevZaps, mergedZaps), 'tahrirlandi');
      }
    } else {
      // ── Eski yo'l: to'g'ridan-to'g'ri yangi buyurtma (qabul bosqichisiz) ──
      const orderData = {
        ism: 'Kunlik Mijoz',
        tel: workerPhone || 'Bot Order',
        mashina: receiptCar,
        raqam: receiptPlate,
        sana: nowIso.split('T')[0],
        created_at: nowIso,
        holat: 'tulanmagan',
        vin: '',
        yil: '',
        ...completionFields,
      };
      const { data, error } = await supabase.from('orders').insert([orderData]).select();
      if (error) {
        console.error('Supabase Save Error:', error);
        return NextResponse.json({ ok: false, error: 'Bazaga saqlashda xatolik: ' + error.message }, { status: 500 });
      }
      insertedData = data;
    }

    if (!insertedData || insertedData.length === 0) {
      return NextResponse.json({ ok: false, error: "Ma'lumot saqlanmadi (no data returned)" }, { status: 500 });
    }

    // Ombor balansini kamaytirish — faqat katalogdan tanlangan (isCustom bo'lmagan) zapchastlar.
    await applyStockDelta(null, { zaps: stockZaps, holat: 'tulanmagan' });

    // Formatted Receipt Message
    const sanasi = new Date().toLocaleString('ru-RU', { timeZone: 'Asia/Tashkent' });
    const srvList = services?.length > 0
      ? services.map((s: any, i: number) => `${i + 1}. ${s.name} - ${Number(s.price).toLocaleString()} UZS`).join('\n')
      : "Xizmat kiritilmagan";

    const zapList = receiptParts.length > 0
      ? `\n⚙️ ZAPCHASTLAR:\n${receiptParts.map((p, i: number) => `${i + 1}. ${p.name} (${p.quantity} dp) - ${Number(p.price).toLocaleString()} UZS`).join('\n')}\n🔹 Zapchastlar jami: ${receiptPartsTotal.toLocaleString()} UZS\n`
      : "";

    const baseReceipt = `📣 YANGI CHEK (Nusxa)

🧾 ELEKTRON CHEK

👤 Usta: ${workerName}
📞 Tel: ${workerPhone || '-'}

🚗 Avto: ${mashinaNomi(receiptCar)}
🔢 Davlat raqami: ${receiptPlate || '-'}
🛣 Probeg: ${probeg ? probeg + ' km' : '-'}
🕒 Sana: ${sanasi}

🛠 XIZMATLAR:
${srvList}
🔹 Xizmatlar jami: ${servicesTotal.toLocaleString()} UZS
${zapList}
---------------------------
💰 UMUMIY SUMMA: ${(servicesTotal + receiptPartsTotal).toLocaleString()} UZS

(Ushbu chek id: #${insertedData?.[0]?.id || 'yangi'})`;

    const adminMsg = baseReceipt;
    const mechanicMsg = worker.is_boss
      ? baseReceipt
      : baseReceipt + `\n\n(Ushbu chek 24 soatdan so'ng avtomatik tozalanadi)`;

    // Admin va chek_nusxa xodimlariga — hech qachon o'chirilmaydi
    const nusxaChatlari = await chekNusxaChatlari();
    for (const t of nusxaChatlari) {
      try { await bot.telegram.sendMessage(t, adminMsg); }
      catch (e) { console.warn("Admin tg xabar ketmadi:", e); }
    }

    // Send to Mechanic and log for auto-deletion (boshliqning o'ziga chiqargan cheki o'chirilmaydi;
    // doimiy nusxa olgan xodim o'z chekini ikkinchi marta olmaydi)
    if (mechanicChatId && !nusxaChatlari.has(mechanicChatId.toString())) {
      try {
        const sentMsg = await bot.telegram.sendMessage(mechanicChatId, mechanicMsg);

        if (!worker.is_boss) {
          // Log to DB for guaranteed 24h deletion
          const deleteAt = new Date();
          deleteAt.setHours(deleteAt.getHours() + 24);

          await supabase.from('bot_messages_to_delete').insert({
            chat_id: Number(mechanicChatId),
            message_id: sentMsg.message_id,
            delete_at: deleteAt.toISOString()
          });
        }

      } catch (e) { console.warn("Mexanik tg xabar ketmadi:", e); }
    }

    after(() => cleanupExpiredMessagesThrottled());

    return NextResponse.json({ ok: true, id: insertedData[0].id });
  } catch (err) {
    console.error('Submit API Error:', err);
    return NextResponse.json({ ok: false, error: 'Server xatosi' }, { status: 500 });
  }
}
