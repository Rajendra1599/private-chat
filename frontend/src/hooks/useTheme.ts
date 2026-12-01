import { useEffect, useState } from 'react';

export function useTheme() {
  const [dark, setDark] = useState<boolean>(() => {
    const saved = localStorage.getItem('privchat_theme');
    if (saved) return saved === 'dark';
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  });

  useEffect(() => {
    const root = document.documentElement;
    if (dark) {
      root.classList.add('dark');
      localStorage.setItem('privchat_theme', 'dark');
    } else {
      root.classList.remove('dark');
      localStorage.setItem('privchat_theme', 'light');
    }
  }, [dark]);

  return { dark, toggleTheme: () => setDark((d) => !d) };
}
