import type { Config } from 'tailwindcss';

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Space Grotesk', 'Inter', 'system-ui', 'sans-serif'],
        heading: ['Space Grotesk', 'Inter', 'system-ui', 'sans-serif'],
        body: ['Inter', 'system-ui', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      colors: {
        mint: {
          primary: '#7AE6A7',
          bgStart: '#F4FDF8',
          bgEnd: '#DDF8E9',
          ink: '#0F2A1D',
          muted: '#476356',
          dark: '#137A48',
          border: '#BFEFD4',
        },
        status: {
          voice: '#0369A1',
          web: '#6D28D9',
          downloads: '#137A48',
          flood: '#E11D48',
          routing: '#475569',
          ecn: '#B45309',
        },
      },
      borderRadius: {
        glass: '24px',
      },
      boxShadow: {
        glass: '0 12px 36px rgba(15, 42, 29, 0.08)',
        'mint-soft': '0 6px 20px rgba(19, 122, 72, 0.14)',
      },
    },
  },
  plugins: [],
} satisfies Config;
