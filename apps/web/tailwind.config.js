/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        canvas: {
          DEFAULT: '#0f1419',
          raised: '#161d25',
          overlay: '#1c2530',
        },
        ink: {
          DEFAULT: '#e8eef4',
          muted: '#9aabbc',
          faint: '#6b7c8f',
        },
        accent: {
          DEFAULT: '#2f6fed',
          soft: '#1a3a7a',
          strong: '#4d8aff',
        },
        line: '#243041',
        danger: '#e25555',
        success: '#2f9e6b',
        warn: '#c9952a',
      },
      fontFamily: {
        sans: ['"IBM Plex Sans"', 'Segoe UI', 'sans-serif'],
        display: ['"IBM Plex Sans"', 'Segoe UI', 'sans-serif'],
        mono: ['"IBM Plex Mono"', 'ui-monospace', 'monospace'],
      },
      boxShadow: {
        panel: '0 12px 40px rgba(0,0,0,0.35)',
      },
    },
  },
  plugins: [],
};
