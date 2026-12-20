/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./src/**/*.{js,jsx,ts,tsx}', './modules/**/*.{js,jsx,ts,tsx}'],
  presets: [require('nativewind/preset')],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        canvas: {
          DEFAULT: '#F6F5F2',
          dark: '#0E0F12',
        },
        ink: {
          DEFAULT: '#16171A',
          muted: '#6B6F76',
          faint: '#9A9EA6',
        },
        card: {
          DEFAULT: '#FFFFFF',
          dark: '#17191E',
        },
        line: {
          DEFAULT: '#E7E5E0',
          dark: '#2A2D34',
        },
        accent: {
          DEFAULT: '#3D5AFE',
          soft: '#E8ECFF',
          dark: '#8B9CFF',
        },
        success: '#1F8A4C',
        warning: '#C47B17',
        danger: '#C2413B',
        skip: '#6B7280',
      },
    },
  },
  plugins: [],
};
