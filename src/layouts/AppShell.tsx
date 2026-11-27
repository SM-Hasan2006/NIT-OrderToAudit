import React, { useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  BarChart3,
  Boxes,
  ClipboardCheck,
  Factory,
  FileSpreadsheet,
  LogOut,
  Menu,
  ShoppingBag,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { ThemeToggle } from '../components/ui/ThemeToggle.tsx';
import type { UserRole } from '../shared/types.ts';

interface NavItem {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  roles: UserRole[];
}

const NAV_ITEMS: NavItem[] = [
  {
    to: '/dashboard',
    label: 'Owner Dashboard',
    icon: BarChart3,
    roles: ['OWNER', 'ADMIN'],
  },
  {
    to: '/salesman',
    label: 'Field Orders',
    icon: ShoppingBag,
    roles: ['SALESMAN'],
  },
  {
    to: '/orders-billing',
    label: 'Orders & GST Billing',
    icon: ClipboardCheck,
    roles: ['ADMIN', 'OWNER'],
  },
  {
    to: '/production',
    label: 'Production & BOM',
    icon: Factory,
    roles: ['PRODUCTION', 'ADMIN', 'OWNER'],
  },
  {
    to: '/inventory',
    label: 'Stock & Ledger',
    icon: Boxes,
    roles: ['PRODUCTION', 'ADMIN', 'OWNER', 'ACCOUNTANT'],
  },
  {
    to: '/reports',
    label: 'Auditor Reports',
    icon: FileSpreadsheet,
    roles: ['ACCOUNTANT', 'ADMIN', 'OWNER'],
  },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  if (!user) return null;

  const visibleNav = NAV_ITEMS.filter((item) => item.roles.includes(user.role));
  const activeItem = visibleNav.find((item) => location.pathname.startsWith(item.to));

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  // Salesman uses dedicated mobile-first touch shell without bloated sidebar on small screens
  const isSalesman = user.role === 'SALESMAN';

  return (
    <div className="min-h-screen flex bg-[#F8F7FC] dark:bg-[#100D1D] text-[#1A1033] dark:text-[#F5F2FF]">
      {/* Desktop Sidebar */}
      {!isSalesman && (
        <aside className="hidden lg:flex lg:flex-col lg:w-64 shrink-0 border-r border-[#2C1747]/10 dark:border-[#9D8CFF]/15 bg-white dark:bg-[#161026]">
          <div className="px-6 py-5 border-b border-[#2C1747]/10 dark:border-[#9D8CFF]/15">
            <span className="font-display text-xl font-extrabold tracking-tight text-[#1A1033] dark:text-white whitespace-nowrap">
              NEXORA
            </span>
            <p className="mt-1 text-xs text-[#5C4E7A] dark:text-[#B6A9D9]">
              Kaveri Heritage Foods · Unit 1
            </p>
          </div>

          <nav className="flex-1 p-4 space-y-1.5 overflow-y-auto">
            {visibleNav.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  className={({ isActive }) =>
                    `flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-semibold transition-colors whitespace-nowrap ${
                      isActive
                        ? 'bg-[#D629AC]/10 dark:bg-[#F34BCB]/15 text-[#D629AC] dark:text-[#F34BCB] border border-[#D629AC]/25 dark:border-[#F34BCB]/30'
                        : 'text-[#5C4E7A] dark:text-[#B6A9D9] hover:text-[#1A1033] dark:hover:text-white hover:bg-[#F1EEF9] dark:hover:bg-[#2C1747]/50 border border-transparent'
                    }`
                  }
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </NavLink>
              );
            })}
          </nav>

          <div className="p-4 border-t border-[#2C1747]/10 dark:border-[#9D8CFF]/15 space-y-3">
            <div className="px-3 py-2.5 rounded-xl bg-[#F1EEF9] dark:bg-[#2C1747]/50">
              <p className="text-xs font-bold truncate">{user.fullName}</p>
              <p className="text-[11px] text-[#5C4E7A] dark:text-[#B6A9D9]">
                Role: {user.role === 'ACCOUNTANT' ? 'ACCOUNTANT (Read-Only)' : user.role}
              </p>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold rounded-lg border border-[#2C1747]/15 dark:border-[#9D8CFF]/20 hover:border-rose-500/40 hover:text-rose-600 dark:hover:text-rose-400 transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </aside>
      )}

      {/* Main Viewport */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar (3 zones: Breadcrumb/Brand — Spacer — Controls) */}
        <header className="sticky top-0 z-30 h-14 px-4 sm:px-6 border-b border-[#2C1747]/10 dark:border-[#9D8CFF]/15 bg-white/90 dark:bg-[#161026]/90 backdrop-blur-md flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            {!isSalesman && (
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                className="lg:hidden p-2 -ml-2 rounded-lg hover:bg-[#F1EEF9] dark:hover:bg-[#2C1747]/60"
                aria-label="Open menu"
              >
                <Menu className="w-5 h-5" />
              </button>
            )}
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="font-display font-bold text-[#D629AC] dark:text-[#F34BCB] whitespace-nowrap">
                NEXORA
              </span>
              <span className="text-[#5C4E7A] dark:text-[#B6A9D9]" aria-hidden="true">
                /
              </span>
              <span className="font-semibold truncate">
                {activeItem?.label ?? (isSalesman ? 'Field Sales Console' : 'Workspace')}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <ThemeToggle />
            {isSalesman && (
              <button
                type="button"
                onClick={handleLogout}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-[#2C1747]/15 dark:border-[#9D8CFF]/25 hover:border-rose-500/40 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Sign Out</span>
              </button>
            )}
          </div>
        </header>

        {/* Mobile Drawer for non-salesman roles */}
        {mobileMenuOpen && !isSalesman && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <div
              className="fixed inset-0 bg-black/60"
              onClick={() => setMobileMenuOpen(false)}
            />
            <div className="relative w-72 max-w-[85vw] bg-white dark:bg-[#161026] h-full flex flex-col p-4 z-10 border-r border-[#9D8CFF]/20">
              <div className="flex items-center justify-between pb-4 border-b border-[#2C1747]/10 dark:border-[#9D8CFF]/15">
                <span className="font-display text-lg font-extrabold">NEXORA</span>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  className="p-1.5 rounded-lg"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <nav className="flex-1 py-4 space-y-1.5">
                {visibleNav.map((item) => {
                  const Icon = item.icon;
                  return (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      onClick={() => setMobileMenuOpen(false)}
                      className={({ isActive }) =>
                        `flex items-center gap-3 px-3.5 py-3 rounded-xl text-sm font-semibold ${
                          isActive
                            ? 'bg-[#D629AC]/10 dark:bg-[#F34BCB]/15 text-[#D629AC] dark:text-[#F34BCB]'
                            : 'text-[#5C4E7A] dark:text-[#B6A9D9]'
                        }`
                      }
                    >
                      <Icon className="w-4 h-4" />
                      <span>{item.label}</span>
                    </NavLink>
                  );
                })}
              </nav>
              <button
                type="button"
                onClick={handleLogout}
                className="flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-xl border border-[#2C1747]/15 dark:border-[#9D8CFF]/25"
              >
                <LogOut className="w-4 h-4" />
                <span>Sign Out ({user.username})</span>
              </button>
            </div>
          </div>
        )}

        <main className={`flex-1 ${isSalesman ? 'pb-20 lg:pb-8' : 'p-4 sm:p-6 lg:p-8'} max-w-[1440px] w-full mx-auto`}>
          {children}
        </main>
      </div>
    </div>
  );
}
