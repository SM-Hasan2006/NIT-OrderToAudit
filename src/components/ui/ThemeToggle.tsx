import React from 'react';
import { Moon, Sun } from 'lucide-react';
import { useTheme } from '../../context/ThemeContext.tsx';

export function ThemeToggle() {
  const { theme, toggleTheme } = useTheme();
  return (
    <button
      type="button"
      onClick={toggleTheme}
      className="inline-flex items-center gap-2 px-3 py-2 text-xs font-semibold rounded-lg border border-[#2C1747]/15 dark:border-[#9D8CFF]/25 bg-white dark:bg-[#2C1747]/60 text-[#1A1033] dark:text-[#F5F2FF] hover:border-[#D629AC]/50 dark:hover:border-[#F34BCB]/50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
      aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
    >
      {theme === 'dark' ? (
        <>
          <Sun className="w-3.5 h-3.5 text-[#F34BCB]" />
          <span>Light Mode</span>
        </>
      ) : (
        <>
          <Moon className="w-3.5 h-3.5 text-[#6D54E8]" />
          <span>Dark Mode</span>
        </>
      )}
    </button>
  );
}
