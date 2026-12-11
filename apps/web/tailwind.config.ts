import type { Config } from 'tailwindcss';

export default {
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        navy: { 950: '#0b1630', 900: '#10203f', 800: '#172a4f', 700: '#22386a' },
        brand: { 600: '#2563eb', 500: '#3b82f6', 100: '#dbeafe', 50: '#eff6ff' },
      },
      fontFamily: { sans: ['Inter', 'ui-sans-serif', 'system-ui', '-apple-system', 'Segoe UI', 'Noto Sans Bengali', 'sans-serif'] },
      boxShadow: { card: '0 1px 2px rgba(16,32,63,.04), 0 4px 16px rgba(16,32,63,.05)' },
    },
  },
  plugins: [],
} satisfies Config;
