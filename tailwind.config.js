/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        app: {
          bg: '#121214',
          surface: '#1E1E22',
          elevated: '#26262B',
          border: '#2E2E35',
          accent: '#D4A853',
          'accent-hover': '#E5BC6A',
          muted: '#8B8B95',
          text: '#F2F2F5',
          danger: '#EF4444',
          success: '#22C55E',
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'sans-serif'],
      },
    },
  },
  plugins: [],
};
