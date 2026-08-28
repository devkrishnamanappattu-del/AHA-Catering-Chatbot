/**
 * Tailwind v3 (the `v3-lts` line), not v4, and deliberately so.
 *
 * The widget renders inside a shadow root. v3's utilities are self-contained —
 * the only runtime custom properties it needs (`--tw-ring-*`, `--tw-shadow-*`)
 * come from preflight's universal selector, which matches shadow descendants.
 * v4 emits its theme tokens on a top-level selector, which a shadow root does
 * not inherit from in the same way, so v3 is the lower-risk choice here.
 *
 * Preflight stays ON: the compiled CSS is injected into the shadow root, so it
 * cannot reach the host page's styles, and we want the reset inside the widget.
 *
 * @type {import('tailwindcss').Config}
 */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        // Warm spice palette — deep chilli and turmeric over cream.
        // Deliberately not SaaS blue.
        cream: '#FBF7F2',
        shell: '#F3E7DA',
        line: '#E5D5C3',
        ink: '#2A1C14',
        muted: '#7C6555',
        brick: {
          DEFAULT: '#A8341A',
          dark: '#8A2814',
          soft: '#F2D9CF',
        },
        turmeric: '#E0A526',
        leaf: '#3F6B4A',
      },
      fontFamily: {
        sans: [
          'ui-sans-serif',
          'system-ui',
          '-apple-system',
          'Segoe UI',
          'Roboto',
          'Helvetica Neue',
          'Arial',
          'sans-serif',
        ],
      },
      fontSize: {
        // 16px floor: readable at arm's length, and stops iOS zooming on focus.
        base: ['16px', '1.55'],
        sm: ['15px', '1.5'],
        xs: ['13px', '1.45'],
      },
      boxShadow: {
        panel: '0 18px 48px -12px rgba(42, 28, 20, 0.32)',
        launcher: '0 8px 24px -6px rgba(138, 40, 20, 0.5)',
      },
      keyframes: {
        'aha-rise': {
          '0%': { opacity: '0', transform: 'translateY(12px) scale(0.98)' },
          '100%': { opacity: '1', transform: 'translateY(0) scale(1)' },
        },
        'aha-blink': {
          '0%, 80%, 100%': { opacity: '0.25', transform: 'translateY(0)' },
          '40%': { opacity: '1', transform: 'translateY(-3px)' },
        },
      },
      animation: {
        rise: 'aha-rise 180ms ease-out',
        blink: 'aha-blink 1.2s infinite',
      },
    },
  },
  plugins: [],
};
