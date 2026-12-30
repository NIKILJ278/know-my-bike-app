const token = (name) => `rgb(var(--${name}) / <alpha-value>)`

/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      fontFamily: {
        display: ['"Anek Latin Variable"', 'sans-serif'],
        body: ['"Anek Latin Variable"', 'sans-serif'],
      },
      colors: {
        // These change with the light/dark setting. Values are in styles/index.css.
        ground: token('ground'), // the page
        panel: token('panel'), // lists, fields and bars on top of it
        line: token('line'),
        fg: token('fg'),
        muted: token('muted'),
        link: token('link'),
        alert: token('alert'),
        ok: token('ok'),
        // These don't.
        ink: '#1B1D20',
        amber: '#F2A93B',
      },
      borderRadius: { '2xl': '0.875rem' },
    },
  },
  plugins: [],
}
