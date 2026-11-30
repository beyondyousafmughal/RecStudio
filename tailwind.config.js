module.exports = {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        brand: {
          50:  '#eef6ff',
          100: '#d8ebff',
          200: '#b8dcff',
          300: '#78bfff',
          400: '#409CFF', // Apple Blue Dark Hover
          500: '#0A84FF', // Apple System Blue
          600: '#0071E3', // Apple Primary CTA Blue
          700: '#005BBF',
          800: '#004799',
          900: '#003470',
          950: '#001E42',
        },
        apple: {
          blue:   '#0A84FF',
          red:    '#FF453A',
          green:  '#30D158',
          amber:  '#FF9F0A',
          yellow: '#FFD60A',
          purple: '#BF5AF2',
        },
        surface: {
          950: '#070709',
          900: '#0D0D0F', // Canvas Backdrop
          800: '#161618', // Window Chrome
          750: '#1C1C1E', // Recessed Segmented / Inset Well
          700: '#2C2C2E', // Elevated Control
          600: '#3A3A3C', // Active Segmented Tab
          500: '#48484A', // Neutral Track / Switch Off
        },
      },
      fontFamily: {
        sans: [
          '-apple-system',
          'BlinkMacSystemFont',
          '"SF Pro Display"',
          '"SF Pro Text"',
          '"Inter"',
          'system-ui',
          'sans-serif',
        ],
        mono: [
          '"SF Mono"',
          'ui-monospace',
          'SFMono-Regular',
          '"JetBrains Mono"',
          'Menlo',
          'monospace',
        ],
      },
      animation: {
        'pulse-rec': 'pulse-rec 1.6s ease-in-out infinite',
        'fade-in': 'fade-in 0.22s cubic-bezier(0.22, 1, 0.36, 1)',
        'slide-up': 'slide-up 0.3s cubic-bezier(0.22, 1, 0.36, 1)',
      },
      keyframes: {
        'pulse-rec': {
          '0%, 100%': { opacity: '1', transform: 'scale(1)' },
          '50%':       { opacity: '0.52', transform: 'scale(0.86)' },
        },
        'fade-in': {
          from: { opacity: '0' },
          to:   { opacity: '1' },
        },
        'slide-up': {
          from: { opacity: '0', transform: 'translateY(10px)' },
          to:   { opacity: '1', transform: 'translateY(0)' },
        },
      },
    },
  },
  plugins: [],
}
