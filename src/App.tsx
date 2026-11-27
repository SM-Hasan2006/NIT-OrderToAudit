import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ThemeProvider } from './context/ThemeContext.tsx';
import { AuthProvider, useAuth } from './context/AuthContext.tsx';
import { ToastProvider } from './components/ui/Toast.tsx';
import { AppShell } from './layouts/AppShell.tsx';
import { LoginPage } from './pages/LoginPage.tsx';
import { OwnerDashboardPage } from './pages/OwnerDashboardPage.tsx';
import { SalesmanMobilePage } from './pages/SalesmanMobilePage.tsx';
import { AdminOrdersBillingPage } from './pages/AdminOrdersBillingPage.tsx';
import { ProductionFloorPage } from './pages/ProductionFloorPage.tsx';
import { InventoryLedgerPage } from './pages/InventoryLedgerPage.tsx';
import { AuditorReportsPage } from './pages/AuditorReportsPage.tsx';
import type { UserRole } from './shared/types.ts';

function getDefaultRoute(role: UserRole): string {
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

function ProtectedRoute({
  allowedRoles,
  children,
}: {
  allowedRoles: UserRole[];
  children: React.ReactNode;
}) {
  const { user } = useAuth();
  if (!user) {
    return <Navigate to="/login" replace />;
  }
  if (!allowedRoles.includes(user.role)) {
    return <Navigate to={getDefaultRoute(user.role)} replace />;
  }
  return <AppShell>{children}</AppShell>;
}

function RootRedirect() {
  const { user } = useAuth();
  if (!user) return <Navigate to="/login" replace />;
  return <Navigate to={getDefaultRoute(user.role)} replace />;
}

export default function App() {
  return (
    <ThemeProvider>
      <ToastProvider>
        <AuthProvider>
          <BrowserRouter>
            <Routes>
              <Route path="/login" element={<LoginPage />} />
              <Route
                path="/dashboard"
                element={
                  <ProtectedRoute allowedRoles={['OWNER', 'ADMIN']}>
                    <OwnerDashboardPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/salesman"
                element={
                  <ProtectedRoute allowedRoles={['SALESMAN']}>
                    <SalesmanMobilePage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/orders-billing"
                element={
                  <ProtectedRoute allowedRoles={['ADMIN', 'OWNER']}>
                    <AdminOrdersBillingPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/production"
                element={
                  <ProtectedRoute allowedRoles={['PRODUCTION', 'ADMIN', 'OWNER']}>
                    <ProductionFloorPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/inventory"
                element={
                  <ProtectedRoute allowedRoles={['PRODUCTION', 'ADMIN', 'OWNER', 'ACCOUNTANT']}>
                    <InventoryLedgerPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/reports"
                element={
                  <ProtectedRoute allowedRoles={['ACCOUNTANT', 'ADMIN', 'OWNER']}>
                    <AuditorReportsPage />
                  </ProtectedRoute>
                }
              />
              <Route path="*" element={<RootRedirect />} />
            </Routes>
          </BrowserRouter>
        </AuthProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}
