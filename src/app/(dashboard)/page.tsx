'use client';
export const dynamic = 'force-dynamic';

import React, { useState, useEffect } from 'react';
import { useStore } from '@/store/useStore';
import { useRole } from '@/lib/useRole';
import { isCancelledHolat } from '@/lib/stock';
import { Users, ClipboardList, Package, Banknote, Clock, ExternalLink, CheckCircle2 } from 'lucide-react';
import AiForecast from '@/components/AiForecast';
import BossBusinessReport from '@/components/BossBusinessReport';
import Link from 'next/link';
import { mashinaNomi } from '@/lib/mashinaNomi';

export default function Dashboard() {
  const { buyurtmalar, xodimlar, kassa } = useStore();
  const { boss, ready } = useRole();
  const [mounted, setMounted] = useState(false);

  useEffect(() => { setMounted(true); }, []);

  if (!mounted || !ready) return null;

  // Boshliq — bosh sahifada faqat hisobot. Qolgan hamma narsa (kassa, qarzdorlar,
  // oxirgi buyurtmalar, AI tahlil) alohida /statistika sahifasida.
  if (boss) return <BossBusinessReport />;

  // isCancelledHolat — 'bekor qilingan' (dashboard) VA 'bekor' (bot-ui) ikkalasini
  // ham bekor deb hisoblaydi (@/lib/stock), aks holda botdan bekor qilingan
  // buyurtma "aktiv" deb noto'g'ri sanaladi.
  const activeOrders = buyurtmalar.filter(o => o.holat !== 'tulangan' && !isCancelledHolat(o.holat));
  // "Tayyor" — botda chek chiqarilgan, mijozga topshirishga/to'lovga tayyor
  // buyurtmalar. Botda xodim/boshliqqa ko'rinmaydi — admin shularга javobgar.
  const readyOrders = buyurtmalar.filter(o => o.bosqich === 'tayyor' && o.holat !== 'tulangan' && !isCancelledHolat(o.holat));
  const recentOrders = [...buyurtmalar].sort((a, b) => b.id - a.id).slice(0, 6);

  const stats = [
    { title: 'Jami Buyurtmalar', value: buyurtmalar.length, icon: ClipboardList, color: 'var(--cyan)', path: '/orders' },
    { title: 'Tayyor Buyurtmalar', value: readyOrders.length, icon: CheckCircle2, color: '#a855f7', path: '/orders?status=tayyor' },
    { title: 'Aktiv Buyurtmalar', value: activeOrders.length, icon: Clock, color: 'var(--accent)', path: '/orders' },
    { title: 'Ishchilar', value: xodimlar.length, icon: Users, color: 'var(--orange)', path: '/workers' },
    { title: 'Kassa Jami', value: (kassa.naqd + kassa.karta).toLocaleString() + ' so\'m', icon: Banknote, color: 'var(--green)', path: '/reports/business' },
  ];

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', background: 'var(--bg)' }}>
      <div className="flex-1 overflow-y-auto p-4 lg:p-8 flex flex-col gap-6 lg:gap-8">
        
        {/* Stats Grid */}
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-4 lg:gap-6">
          {stats.map((stat, i) => (
            <Link key={i} href={stat.path} className="stat-card" style={{ textDecoration: 'none' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 12 }}>
                <div style={{ width: 38, height: 38, borderRadius: 10, background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.06)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <stat.icon size={18} color={stat.color} />
                </div>
              </div>
              <div className="text-[10px] lg:text-[13px] font-bold text-[var(--text3)] mb-1 uppercase tracking-wider">{stat.title}</div>
              <div className="text-[15px] lg:text-[22px] font-black text-white">{stat.value}</div>
            </Link>
          ))}
        </div>

        {/* Sections Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 lg:gap-8">
          
          <div className="lg:col-span-2 glass-card flex flex-col overflow-hidden p-0!">
            <div className="flex justify-between items-center px-6 py-5 border-b border-white/5">
              <h3 className="m-0 text-[14px] lg:text-[15px] font-extrabold text-white flex items-center gap-2">
                <Clock size={16} color="var(--accent)" /> Oxirgi buyurtmalar
              </h3>
              <Link href="/orders" className="text-[11px] font-bold text-accent bg-accent/10 px-3 py-1.5 rounded-lg no-underline transition-colors hover:bg-accent/20">
                Hammasi
              </Link>
            </div>
            
            <div className="overflow-x-auto">
              <table className="data-table min-w-[500px] lg:min-w-full">
                <thead>
                  <tr>
                    <th>MASHINA</th>
                    <th>RAQAM</th>
                    <th className="desktop-only text-center">HOLAT</th>
                    <th className="text-right">SUMMA</th>
                  </tr>
                </thead>
                <tbody>
                  {recentOrders.map((order) => (
                    <tr key={order.id}>
                      <td style={{ fontWeight: 700 }}>{mashinaNomi(order.mashina)}</td>
                      <td><span className="badge-outline text-[11px]">{order.raqam}</span></td>
                      <td className="desktop-only text-center">
                        <span className={`status-badge ${order.holat === 'tulangan' ? 'status-done' : 'status-pending'}`}>
                          {order.holat}
                        </span>
                      </td>
                      <td className="text-right" style={{ color: 'var(--green)', fontWeight: 800 }}>{order.final.toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="flex flex-col gap-6 lg:gap-8">
            <AiForecast />
          </div>
        </div>
      </div>
    </div>
  );
}
