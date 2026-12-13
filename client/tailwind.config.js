/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        // Government portal palette: deep navy, royal blue, restrained status accents.
        gov: {
          navy: '#0b2545',
          navy2: '#123a63',
          blue: '#15539e',
          blue2: '#1d6bc4',
          sky: '#e8eff8',
          mist: '#f4f6f9',
          line: '#d3dae4',
          ink: '#1c2733',
          muted: '#5b6b7c',
          saffron: '#c2650a',
          green: '#0f6b3e',
          red: '#a32020',
          amber: '#8a5a00',
        },
      },
      fontFamily: {
        sans: ['"Segoe UI"', 'Roboto', 'Helvetica', 'Arial', 'sans-serif'],
        serif: ['Georgia', '"Times New Roman"', 'serif'],
      },
      borderRadius: {
        card: '3px',
        btn: '2px',
      },
      boxShadow: {
        card: '0 1px 2px rgba(11, 37, 69, 0.06)',
        panel: '0 1px 3px rgba(11, 37, 69, 0.10)',
      },
    },
  },
  plugins: [],
};
