/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./src/**/*.{js,jsx,ts,tsx}', './app.json'],
  presets: [require('nativewind/preset')],
  theme: {
    extend: {
      colors: {
        // Flowrite brand — keep in sync with src/constants/theme.ts
        primary: '#3B82F6',   // blue-500
        surface: '#FFFFFF',
        ink: '#0F172A',
        muted: '#475569',
        ice: '#EFF6FF',
        rule: '#E2E8F0',
      },
    },
  },
  plugins: [],
};
