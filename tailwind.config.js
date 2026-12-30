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
        warn: token('warn'),
        alert: token('alert'),
        ok: token('ok'),
        accent: token('accent'), // the one main action on a screen
        onaccent: token('onaccent'),
        bar: token('bar'), // the app bar and the Garage dashboard
        barfg: token('barfg'),
        wheel: token('wheel'), // the odometer's number wheels
      },
      borderRadius: { '2xl': '0.875rem' },
    },
  },
  plugins: [],
}
