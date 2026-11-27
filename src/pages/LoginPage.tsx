import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Lock, User } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { ThemeToggle } from '../components/ui/ThemeToggle.tsx';
import type { UserRole } from '../shared/types.ts';

const DEMO_ACCOUNTS: Array<{
  username: string;
  label: string;
  role: UserRole;
  scope: string;
}> = [
  {
    username: 'owner',
    label: 'Factory Owner',
    role: 'OWNER',
    scope: 'Executive KPIs, variance alerts & benchmark suite',
  },
  {
    username: 'admin',
    label: 'Factory Admin',
    role: 'ADMIN',
    scope: 'Order approval, GST invoices, dispatch & payments',
  },
  {
    username: 'production',
    label: 'Production Supervisor',
    role: 'PRODUCTION',
    scope: 'Purchases, BOM recipes, production runs & costing',
  },
  {
    username: 'salesman_a',
    label: 'Salesman A (Arjun)',
    role: 'SALESMAN',
    scope: 'Mobile order taking · Tamil Nadu retailers',
  },
  {
    username: 'salesman_b',
    label: 'Salesman B (Karthik)',
    role: 'SALESMAN',
    scope: 'Mobile order taking · Karnataka distributors',
  },
  {
    username: 'accountant',
    label: 'Accountant / Auditor',
    role: 'ACCOUNTANT',
    scope: 'Read-only GST, stock ledger & audit exports',
  },
];

function getLandingRoute(role: UserRole): string {
  switch (role) {
    case 'SALESMAN':
      return '/salesman';
    case 'ADMIN':
      return '/orders-billing';
    case 'PRODUCTION':
      return '/production';
    case 'ACCOUNTANT':
      return '/reports';
    case 'OWNER':
    default:
      return '/dashboard';
  }
}

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [usernameOrEmail, setUsernameOrEmail] = useState('owner');
  const [password, setPassword] = useState('Demo@1234');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const performLogin = async (user: string, pass: string) => {
    setLoading(true);
    setError(null);
    try {
      const signedIn = await login(user, pass);
      navigate(getLandingRoute(signedIn.role));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void performLogin(usernameOrEmail, password);
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F8F7FC] dark:bg-[#100D1D] text-[#1A1033] dark:text-[#F5F2FF]">
      <header className="px-6 py-4 flex items-center justify-between border-b border-[#2C1747]/10 dark:border-[#9D8CFF]/15">
        <div className="flex items-center gap-3">
          <span className="font-display text-xl font-extrabold tracking-tight text-[#D629AC] dark:text-[#F34BCB]">
            NEXORA
          </span>
          <span className="text-xs text-[#5C4E7A] dark:text-[#B6A9D9] hidden sm:inline">
            Order-to-Audit Manufacturing ERP · Kaveri Heritage Foods
          </span>
        </div>
        <ThemeToggle />
      </header>

      <main className="flex-1 flex items-center justify-center p-4 sm:p-8">
        <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          {/* Left: Sign-In Form */}
          <section className="lg:col-span-5 rounded-2xl border border-[#2C1747]/12 dark:border-[#9D8CFF]/20 bg-white dark:bg-[#1A122E] p-6 sm:p-8 flex flex-col justify-between">
            <div>
              <p className="text-xs font-semibold tracking-wider text-[#6D54E8] dark:text-[#9D8CFF]">
                NIT TIRUCHIRAPPALLI · BENCHMARK ERP
              </p>
              <h1 className="mt-2 text-2xl sm:text-3xl font-display font-bold tracking-tight">
                From Every Order to Every Audit
              </h1>
              <p className="mt-2 text-sm text-[#5C4E7A] dark:text-[#B6A9D9] leading-relaxed">
                Unified field order capture, GST invoicing, recipe-driven BOM production, variance
                alerts, weighted-average costing, and auditor exports.
              </p>

              <form onSubmit={handleSubmit} className="mt-6 space-y-4">
                <div>
                  <label className="block text-xs font-semibold mb-1.5">
                    Username or Email
                  </label>
                  <div className="relative">
                    <User className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#5C4E7A] dark:text-[#B6A9D9]" />
                    <input
                      type="text"
                      value={usernameOrEmail}
                      onChange={(e) => setUsernameOrEmail(e.target.value)}
                      required
                      className="w-full pl-10 pr-3.5 py-2.5 text-sm rounded-xl border border-[#2C1747]/15 dark:border-[#9D8CFF]/25 bg-[#F8F7FC] dark:bg-[#100D1D] focus:outline-none focus:border-[#D629AC] dark:focus:border-[#F34BCB]"
                      placeholder="e.g. admin or admin@nexora.local"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold mb-1.5">Password</label>
                  <div className="relative">
                    <Lock className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[#5C4E7A] dark:text-[#B6A9D9]" />
                    <input
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      required
                      className="w-full pl-10 pr-3.5 py-2.5 text-sm rounded-xl border border-[#2C1747]/15 dark:border-[#9D8CFF]/25 bg-[#F8F7FC] dark:bg-[#100D1D] focus:outline-none focus:border-[#D629AC] dark:focus:border-[#F34BCB]"
                      placeholder="Enter password"
                    />
                  </div>
                </div>

                {error && (
                  <div className="p-3 rounded-xl border border-rose-500/35 bg-rose-500/10 text-xs text-rose-700 dark:text-rose-300">
                    {error}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 px-4 rounded-xl bg-[#D629AC] dark:bg-[#F34BCB] hover:bg-[#B81F93] dark:hover:bg-[#E035B6] text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
                >
                  <span>{loading ? 'Signing in...' : 'Sign In to NEXORA'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </form>
            </div>

            <div className="mt-6 pt-4 border-t border-[#2C1747]/10 dark:border-[#9D8CFF]/15 text-xs text-[#5C4E7A] dark:text-[#B6A9D9]">
              Demo password for all seeded role accounts:{' '}
              <code className="font-mono font-semibold text-[#1A1033] dark:text-white">
                Demo@1234
              </code>
            </div>
          </section>

          {/* Right: Quick Evaluator Role Access */}
          <section className="lg:col-span-7 rounded-2xl border border-[#2C1747]/12 dark:border-[#9D8CFF]/20 bg-white dark:bg-[#1A122E] p-6 sm:p-8 flex flex-col justify-between">
            <div>
              <h2 className="text-lg font-display font-bold">Role-Based Quick Access</h2>
              <p className="mt-1 text-xs text-[#5C4E7A] dark:text-[#B6A9D9]">
                Select any factory role below to authenticate with the backend and inspect its
                permission-scoped workspace.
              </p>

              <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-3">
                {DEMO_ACCOUNTS.map((acc) => (
                  <button
                    key={acc.username}
                    type="button"
                    disabled={loading}
                    onClick={() => {
                      setUsernameOrEmail(acc.username);
                      setPassword('Demo@1234');
                      void performLogin(acc.username, 'Demo@1234');
                    }}
                    className="text-left p-4 rounded-xl border border-[#2C1747]/12 dark:border-[#9D8CFF]/20 bg-[#F8F7FC] dark:bg-[#2C1747]/35 hover:border-[#D629AC] dark:hover:border-[#F34BCB] transition-colors group cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-bold group-hover:text-[#D629AC] dark:group-hover:text-[#F34BCB]">
                        {acc.label}
                      </span>
                      <span className="text-[11px] font-mono text-[#6D54E8] dark:text-[#9D8CFF]">
                        {acc.role}
                      </span>
                    </div>
                    <p className="mt-1.5 text-xs text-[#5C4E7A] dark:text-[#B6A9D9] leading-snug">
                      {acc.scope}
                    </p>
                    <p className="mt-2 text-[11px] font-mono text-[#5C4E7A] dark:text-[#B6A9D9]">
                      user: {acc.username}
                    </p>
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-6 pt-4 border-t border-[#2C1747]/10 dark:border-[#9D8CFF]/15 flex flex-wrap items-center justify-between gap-2 text-xs text-[#5C4E7A] dark:text-[#B6A9D9]">
              <span>Tamil Nadu GSTIN: 33AAACN4821K1Z5</span>
              <span>·</span>
              <span>Valuation: Weighted Average Cost</span>
              <span>·</span>
              <span>Ledger-Derived Stock</span>
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
