'use client';
import toast from 'react-hot-toast';
import React, { useState, useEffect } from 'react';
import {
  X,
  User,
  Phone,
  Car,
  CreditCard,
  DollarSign,
  ClipboardList,
  Plus,
  ShieldCheck,
  Zap,
  ChevronRight
} from 'lucide-react';
import { Buyurtma, Xodim } from '@/types';
import { useStore } from '@/store/useStore';
import { formatDigits, stripToDigits } from '@/lib/numberInput';
import { mashinaNomi } from '@/lib/mashinaNomi';

interface PaymentModalProps {
  order: Buyurtma;
  onClose: () => void;
}

export default function PaymentModal({ order, onClose }: PaymentModalProps) {
  const { xodimlar, loadInitialData } = useStore();
  const [method, setMethod] = useState<'naqd' | 'karta'>('naqd');
  const [discount, setDiscount] = useState(0);
  const [comment, setComment] = useState('');
  const [loading, setLoading] = useState(false);

  // Total amount to be paid after discount
  const totalToPay = Math.max(0, (order?.final || 0) - discount);
  // How much has already been paid
  const alreadyPaid = order.paid || 0;
  // Remaining balance
  const remaining = Math.max(0, totalToPay - alreadyPaid);

  // "Alohida" belgilangan zapchastlar puli — KASSAGA TUSHMAYDI (zapchast puli bo'limida yig'iladi).
  // Narx miqdorga ko'paytirilmaydi.
  const alohidaTotal = (order.zaps || []).reduce(
    (s, z: any) => s + (z.alohida === true ? Number(z.narx ?? z.price ?? 0) : 0),
    0
  );
  // Kassaga tushishi kerak bo'lgan summa (xizmatlar + alohida BELGILANMAGAN zapchastlar)
  const kassaEligibleTotal = Math.max(0, totalToPay - alohidaTotal);

  // Amount being paid right now
  const [paidNow, setPaidNow] = useState<number>(remaining);

  // Sync paidNow when discount changes, but only if it's the first time or matches the full amount
  useEffect(() => {
    setPaidNow(remaining);
  }, [discount, remaining]);

  const handleConfirmPayment = async () => {
    if (paidNow <= 0 && discount <= 0) return;
    setLoading(true);

    const newPaidTotal = alreadyPaid + paidNow;
    const isFullyPaid = newPaidTotal >= totalToPay;
    const newHolat = isFullyPaid ? 'tulangan' : order.holat;

    // Kassaga tushadigan qism — "alohida" zapchastlar puli kassaga tushmaydi.
    // Kassa avval to'ladi (xizmat + oddiy zapchast), qolgani (alohida) pool'da qoladi.
    const prevKassaPart = Math.min(alreadyPaid, kassaEligibleTotal);
    const newKassaPart = Math.min(newPaidTotal, kassaEligibleTotal);
    const kassaIncrementNow = Math.max(0, newKassaPart - prevKassaPart);

    const prevKassa = useStore.getState().kassa;
    const nextKassa = kassaIncrementNow > 0
      ? { ...prevKassa, [method]: prevKassa[method] + kassaIncrementNow }
      : null;

    const op = kassaIncrementNow > 0 ? {
      date: new Date().toISOString(), // To'liq vaqt (ISO format)
      type: 'income' as const,
      method: method,
      amount: kassaIncrementNow,
      category: "Buyurtma to'lovi",
      comment: `Buyurtma #${order.id} - ${order.ism}${isFullyPaid ? ' (To\'liq)' : ' (Qisman)'}${alohidaTotal > 0 ? ` | Alohida zapchast: ${alohidaTotal.toLocaleString()}` : ''}${comment ? ' | ' + comment : ''}`,
      source: 'buyurtma',
    } : null;

    try {
      // Buyurtma + kassa + operatsiya — BITTA so'rovda (uchta ketma-ket
      // borib-kelish o'rniga). Server ichida ham parallel bajariladi.
      const res = await fetch(`/api/orders/${order.id}/payment`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          holat: newHolat,
          final: totalToPay,
          paid: newPaidTotal,
          kassa: nextKassa,
          operation: op,
        })
      });
      const result = await res.json();
      if (!res.ok || result?.error) {
        throw new Error(result?.error || `Server xatosi: ${res.status}`);
      }

      // Store'ni joyida yangilaymiz — hamma narsani qayta yuklash shart emas.
      useStore.setState((state) => ({
        buyurtmalar: state.buyurtmalar.map((b) =>
          Number(b.id) === Number(order.id)
            ? { ...b, ...(result.order || { holat: newHolat, final: totalToPay, paid: newPaidTotal }) }
            : b
        ),
        kassa: result.kassa
          ? { naqd: result.kassa.naqd, karta: result.kassa.karta }
          : state.kassa,
        ishxonaOperatsiyalar: result.operation
          ? [...state.ishxonaOperatsiyalar, result.operation]
          : state.ishxonaOperatsiyalar,
        counters: result.operation
          ? { ...state.counters, cash: state.counters.cash + 1 }
          : state.counters,
      }));

      onClose();
    } catch (err: any) {
      toast.error('XATOLIK: ' + (err.message || 'Noma\'lum xato'));
      // Qisman bajarilgan bo'lishi mumkin — holatni DB dan aniqlab olamiz.
      void loadInitialData(true);
    } finally {
      setLoading(false);
    }
  };


  const getWorkerName = (id: number) => {
    const w = xodimlar.find(x => x.id === id);
    return w ? `${w.ism} ${w.familiya || ''}` : 'Noma\'lum usta';
  };


  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/70 backdrop-blur-[6px] animate-in fade-in duration-300">
      <div className="bg-[#1a1c24] border border-[#2a2d3d] rounded-3xl w-full max-w-[850px] overflow-hidden shadow-[0_32px_64px_-12px_rgba(0,0,0,0.7)] animate-in zoom-in duration-300 flex flex-col max-h-[90vh]">

        {/* Header */}
        <div className="px-8 py-5 border-b border-[#2a2d3d] flex items-center justify-between bg-[#1f222d] shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-500/10 flex items-center justify-center border border-blue-500/20">
              <DollarSign size={20} className="text-blue-500" />
            </div>
            <div>
              <h3 className="font-black text-[16px] text-white uppercase tracking-tight">To'lovni qabul qilish #{order?.id || '???'}</h3>
              <p className="text-[11px] text-slate-500 font-bold uppercase tracking-widest leading-none mt-1">Moliya va hisob-kitob</p>
            </div>
          </div>
          <button onClick={onClose} className="w-10 h-10 flex items-center justify-center text-slate-500 hover:text-white transition-all hover:bg-white/5 rounded-xl">
            <X size={20} />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-8 space-y-8 custom-scrollbar">

          <div className="grid grid-cols-2 gap-8">
            {/* 1. Client Info */}
            <div className="space-y-4">
              <h4 className="text-[11px] font-black text-slate-500 uppercase tracking-widest flex items-center gap-2">
                <User size={14} className="text-blue-500" /> Mijoz ma'lumotlari
              </h4>
              <div className="bg-[#1e212b] border border-[#2a2d3d] rounded-2xl p-5 space-y-4">
                <div className="flex justify-between items-center pb-3 border-b border-white/5">
                  <span className="text-[12px] text-slate-500 font-medium">Ism Familiya</span>
                  <span className="text-[13px] text-white font-bold">{order.ism}</span>
                </div>
                <div className="flex justify-between items-center pb-3 border-b border-white/5">
                  <span className="text-[12px] text-slate-500 font-medium">Telefon</span>
                  <span className="text-[13px] text-emerald-400 font-black">{order.tel || '—'}</span>
                </div>
                <div className="flex justify-between items-center pb-3 border-b border-white/5">
                  <span className="text-[12px] text-slate-500 font-medium">Mashina</span>
                  <span className="text-[13px] text-white font-bold uppercase tracking-tight">{mashinaNomi(order.mashina)}</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-[12px] text-slate-500 font-medium">Raqam / VIN</span>
                  <span className="text-[11px] text-slate-300 font-mono font-bold">{order.raqam} {order.vin ? `/ ${order.vin}` : ''}</span>
                </div>
              </div>
            </div>

            {/* 2. Financial Info */}
            <div className="space-y-4">
              <h4 className="text-[11px] font-black text-slate-500 uppercase tracking-widest flex items-center gap-2">
                <Zap size={14} className="text-blue-500" /> Moliyaviy ma'lumotlar
              </h4>
              <div className="bg-blue-600/5 border border-blue-500/20 rounded-2xl p-5 space-y-4">
                <div className="flex justify-between items-center text-[12px] text-slate-400">
                  <span>Jami summa</span>
                  <span className="font-bold text-white">{(order?.final || 0).toLocaleString()} so'm</span>
                </div>
                {alreadyPaid > 0 && (
                  <div className="flex justify-between items-center text-[12px] text-emerald-400">
                    <span>Avval to'langan</span>
                    <span className="font-bold">{(alreadyPaid).toLocaleString()} so'm</span>
                  </div>
                )}
                {discount > 0 && (
                  <div className="flex justify-between items-center text-[12px] text-red-400">
                    <span>Yangi chegirma</span>
                    <span className="font-black">-{discount.toLocaleString()} so'm</span>
                  </div>
                )}
                {alohidaTotal > 0 && (
                  <div className="flex justify-between items-center text-[12px] text-amber-400">
                    <span>Shundan kassaga tushmaydi (alohida)</span>
                    <span className="font-black">{alohidaTotal.toLocaleString()} so'm</span>
                  </div>
                )}
                <div className="flex justify-between items-center pt-2 border-t border-white/10 mt-2">
                  <span className="text-[13px] text-white font-black uppercase tracking-widest">Qolgan qarz</span>
                  <span className="text-[22px] text-blue-400 font-black tracking-tight">{remaining.toLocaleString()} <span className="text-[10px] text-slate-500 uppercase">sum</span></span>
                </div>
              </div>
            </div>
          </div>

          {/* 3. Performed Works & Parts */}
          <div className="grid grid-cols-2 gap-8">
            <div className="space-y-4">
              <h4 className="text-[11px] font-black text-slate-500 uppercase tracking-widest flex items-center gap-2">
                <ClipboardList size={14} className="text-blue-500" /> Bajarilgan ishlar
              </h4>
              <div className="space-y-2 max-h-[150px] overflow-y-auto pr-2 custom-scrollbar">
                {order.services.map((s, i) => (
                  <div key={i} className="bg-[#1e212b] border border-[#2a2d3d] p-3 rounded-xl flex items-center justify-between group hover:border-blue-500/40 transition-all">
                    <div className="flex flex-col">
                      <span className="text-[12px] text-white font-bold">{s.nom}</span>
                      <span className="text-[10px] text-slate-500">{getWorkerName(s.workerId)}</span>
                    </div>
                    <span className="text-[11px] font-black text-blue-400">{s.narx.toLocaleString()} sum</span>
                  </div>
                ))}
                {order.services.length === 0 && <p className="text-[11px] text-slate-600 italic">Xizmatlar qo'shilmagan</p>}
              </div>
            </div>

            <div className="space-y-4">
              <h4 className="text-[11px] font-black text-slate-500 uppercase tracking-widest flex items-center gap-2">
                <Zap size={14} className="text-blue-500" /> Ishlatilgan ehtiyot qismlar
              </h4>
              <div className="space-y-2 max-h-[150px] overflow-y-auto pr-2 custom-scrollbar">
                {order.zaps.map((z, i) => (
                  <div key={i} className="bg-[#1e212b] border border-[#2a2d3d] p-3 rounded-xl flex items-center justify-between">
                    <div className="flex flex-col">
                      <span className="text-[12px] text-white font-bold">{z.nom}</span>
                      <span className="text-[10px] text-slate-500">{z.qty} {z.bir}</span>
                    </div>
                    <span className="text-[11px] font-black text-amber-500">{Number(z.narx).toLocaleString()} sum</span>
                  </div>
                ))}
                {order.zaps.length === 0 && <p className="text-[11px] text-slate-600 italic">Zapchastlar ishlatilmagan</p>}
              </div>
            </div>
          </div>

          {/* 4. Payment Action Section */}
          <div className="bg-[#1e212b] border border-blue-500/20 rounded-2xl p-6 grid grid-cols-2 gap-8">
            <div className="space-y-4">
              <div className="space-y-2">
                <label className="text-[11px] font-black text-slate-500 uppercase tracking-widest ml-1">To'lov usuli *</label>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    onClick={() => setMethod('naqd')}
                    className={`flex items-center justify-center gap-2 py-3 rounded-xl border-2 transition-all font-black text-[12px] uppercase tracking-widest ${method === 'naqd' ? 'bg-emerald-500/10 border-emerald-500 text-emerald-500 shadow-[0_0_15px_rgba(16,185,129,0.2)]' : 'border-border bg-black/20 text-slate-500 hover:border-slate-700'
                      }`}
                  >
                    <DollarSign size={16} /> Naqd
                  </button>
                  <button
                    onClick={() => setMethod('karta')}
                    className={`flex items-center justify-center gap-2 py-3 rounded-xl border-2 transition-all font-black text-[12px] uppercase tracking-widest ${method === 'karta' ? 'bg-blue-500/10 border-blue-500 text-blue-500 shadow-[0_0_15px_rgba(59,130,246,0.2)]' : 'border-border bg-black/20 text-slate-500 hover:border-slate-700'
                      }`}
                  >
                    <CreditCard size={16} /> Karta
                  </button>
                </div>
              </div>

              <div className="space-y-4">
                <div className="space-y-2">
                  <label className="text-[11px] font-black text-blue-400 uppercase tracking-widest ml-1">To'lanayotgan summa (so'm)</label>
                  <div className="relative">
                    <input
                      type="text" inputMode="numeric"
                      value={formatDigits(paidNow || '')}
                      onChange={(e) => setPaidNow(Math.max(0, parseInt(stripToDigits(e.target.value)) || 0))}
                      placeholder="To'lanayotgan summani kiriting"
                      className="w-full bg-blue-500/5 border-blue-500/30 border-2 rounded-xl py-3 px-4 text-[16px] text-white font-black outline-none focus:border-blue-500 transition-all"
                    />
                    <div className="absolute right-4 top-1/2 -translate-y-1/2 text-[10px] text-blue-500 font-black uppercase">UZS</div>
                  </div>
                </div>

                <div className="space-y-2">
                  <label className="text-[11px] font-black text-slate-500 uppercase tracking-widest ml-1">Qo'shimcha Skidka (so'm)</label>
                  <div className="relative">
                    <input
                      type="text" inputMode="numeric"
                      value={formatDigits(discount || '')}
                      onChange={(e) => setDiscount(Math.max(0, parseInt(stripToDigits(e.target.value)) || 0))}
                      placeholder="Chegirma summasini kiriting"
                      className="w-full bg-black/20 border-border border-2 rounded-xl py-3 px-4 text-[14px] text-white font-black outline-none focus:border-red-500 transition-all"
                    />
                    <div className="absolute right-4 top-1/2 -translate-y-1/2 text-[10px] text-red-500 font-black uppercase">UZS</div>
                  </div>
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <label className="text-[11px] font-black text-slate-500 uppercase tracking-widest ml-1">Izoh (ixtiyoriy)</label>
              <textarea
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder="To'lov haqida qo'shimcha ma'lumot..."
                className="w-full bg-black/20 border-border border-2 rounded-xl p-3 text-[12px] text-white outline-none focus:border-blue-500 transition-all h-[208px] resize-none"
              />
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-8 py-6 border-t border-[#2a2d3d] bg-[#1f222d] flex items-center justify-end gap-3 shrink-0">
          <button
            onClick={onClose}
            disabled={loading}
            className="px-6 py-3 rounded-xl text-slate-500 text-[12px] font-black uppercase tracking-widest hover:bg-white/5 transition-all disabled:opacity-50"
          >
            Bekor qilish
          </button>
          <button
            onClick={handleConfirmPayment}
            disabled={loading}
            className="bg-blue-600 hover:bg-blue-500 disabled:bg-blue-800 disabled:opacity-70 text-white font-black px-10 py-3.5 rounded-xl text-[13px] uppercase tracking-widest transition-all shadow-xl shadow-blue-900/40 flex items-center gap-2 active:scale-95"
          >
            <ShieldCheck size={18} />
            {loading ? 'Saqlanmoqda...' : "To'lovni tasdiqlash"}
          </button>
        </div>

      </div>
    </div>
  );
}
