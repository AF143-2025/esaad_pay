import type { Config } from "tailwindcss";

/**
 * ESAAD PAY design tokens.
 * Brand: deep black #090B10, charcoal #151922, metallic gold #D6B15E, white, light gray text.
 * Layout uses logical utilities (ms-/me-/ps-/pe-/start-/end-) so Arabic RTL and English LTR share one codebase.
 */
const config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: {
          DEFAULT: "#090B10",
          950: "#050609",
          900: "#090B10",
          850: "#0D1016",
          800: "#11141B",
          700: "#151922",
          600: "#1B202B",
          500: "#232937",
          400: "#2F3646",
          300: "#3E4659",
        },
        gold: {
          DEFAULT: "#D6B15E",
          50: "#FBF6EA",
          100: "#F5EACB",
          200: "#EBD69F",
          300: "#E1C37C",
          400: "#D6B15E",
          500: "#C29A42",
          600: "#A07D33",
          700: "#7C6028",
          800: "#58441D",
          900: "#382B12",
        },
        mist: {
          DEFAULT: "#C5CAD3",
          50: "#F4F5F7",
          100: "#E6E8EC",
          200: "#C5CAD3",
          300: "#A2A9B6",
          400: "#7E8696",
          500: "#5E6676",
          600: "#454C5A",
        },
        positive: { DEFAULT: "#3FB68B", soft: "rgba(63,182,139,0.12)" },
        caution: { DEFAULT: "#E3A948", soft: "rgba(227,169,72,0.12)" },
        negative: { DEFAULT: "#E5616B", soft: "rgba(229,97,107,0.12)" },
        informative: { DEFAULT: "#6EA8FE", soft: "rgba(110,168,254,0.12)" },
      },
      fontFamily: {
        // Interface: IBM Plex Sans Arabic (Arabic + Latin designed together).
        sans: ['"IBM Plex Sans Arabic"', "system-ui", "-apple-system", "Segoe UI", "sans-serif"],
        // Display: Reem Kufi — Kufic script is named after Kufa, Iraq.
        display: ['"Reem Kufi"', '"IBM Plex Sans Arabic"', "system-ui", "sans-serif"],
      },
      borderRadius: {
        xl: "0.875rem",
        "2xl": "1.125rem",
        "3xl": "1.5rem",
        "4xl": "2rem",
      },
      boxShadow: {
        card: "inset 0 1px 0 0 rgba(255,255,255,0.04), 0 24px 48px -28px rgba(0,0,0,0.9)",
        gold: "0 0 0 1px rgba(214,177,94,0.35), 0 16px 40px -18px rgba(214,177,94,0.35)",
        lift: "0 30px 60px -30px rgba(0,0,0,0.95)",
      },
      backgroundImage: {
        "gold-sheen": "linear-gradient(135deg, #F3E1AC 0%, #D6B15E 42%, #9C7A31 100%)",
        "gold-line": "linear-gradient(90deg, transparent, rgba(214,177,94,0.6), transparent)",
        "ink-radial": "radial-gradient(120% 80% at 50% -10%, #1B202B 0%, #090B10 60%)",
      },
      keyframes: {
        "fade-up": {
          "0%": { opacity: "0", transform: "translateY(8px)" },
          "100%": { opacity: "1", transform: "translateY(0)" },
        },
        sheen: {
          "0%": { transform: "translateX(-120%)" },
          "100%": { transform: "translateX(120%)" },
        },
        "pulse-soft": {
          "0%, 100%": { opacity: "0.55" },
          "50%": { opacity: "1" },
        },
      },
      animation: {
        "fade-up": "fade-up 420ms cubic-bezier(0.2, 0.7, 0.2, 1) both",
        sheen: "sheen 2.4s ease-in-out infinite",
        "pulse-soft": "pulse-soft 1.8s ease-in-out infinite",
      },
    },
  },
  plugins: [],
} satisfies Config;

export default config;
