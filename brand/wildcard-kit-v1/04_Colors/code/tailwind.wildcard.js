// tailwind.config.js -> theme.extend
module.exports = {
  theme: { extend: {
    colors: { wc: {
      'vault-black': '#050806',
      'deep-vault': '#0B2216',
      'surface': '#111A15',
      'line': '#1E2E25',
      'signal-green': '#39FF7A',
      'mint': '#7CFFC4',
      'volt': '#E9FF8A',
      'ice': '#5CE1E6',
      'bone': '#F2F5F3',
      'sage': '#9FE8BC',
      'muted': '#A7B3AC',
      'tier-deuce': '#8FA89A',
      'tier-jack': '#5CE1E6',
      'tier-king': '#E9FF8A',
    } },
    backgroundImage: {
      'wc-holo': 'linear-gradient(120deg, #7CFFC4 0%, #39FF7A 28%, #E9FF8A 52%, #5CE1E6 76%, #2BD96B 100%)',
      'wc-spotlight': 'radial-gradient(ellipse at 50% 0%, #1D5C36 0%, #0A1F13 45%, #030504 100%)',
    },
    boxShadow: { 'wc-glow': '0 0 24px rgba(57,255,122,0.35)', 'wc-glow-strong': '0 0 48px rgba(57,255,122,0.55)' },
  } },
};
// usage: bg-wc-vault-black text-wc-bone border-wc-line bg-wc-holo shadow-wc-glow
