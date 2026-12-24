// The 2026 grid: 11 teams, 22 drivers, and how each livery is painted.
//
// A livery is a function paint(p) -> '#hex'. `p` is one spot on the bodywork:
//   part  'chassis' | 'cover' | 'pod' | 'fin' | 'fwing' | 'fend' | 'rwing' | 'rend' | 'halo' | 'mirror'
//   x, y, z  metres; x = sideways (left is +), y = up, z = forward (front axle +1.7, rear axle -1.7)
//   s     |x|, for designs that are the same on both sides
const TEAMS = [
  {
    id: 'ferrari', name: 'Ferrari', word: 'FERRARI', swatch: ['#d3121f', '#f4f1ec'],
    drivers: [['Charles Leclerc', 16], ['Lewis Hamilton', 44]], helmet: ['#f2efe9', '#d3121f'], ink: '#ffffff', numberInk: '#d3121f', noseInk: '#ffffff',
    paint(p) {
      if (p.part === 'fwing') return p.i === 0 ? '#16161a' : p.i === 2 ? '#f4f1ec' : '#d3121f';
      if (p.part === 'rwing') return p.i === 0 ? '#16161a' : '#d3121f';
      if (p.part === 'halo') return '#16161a';
      if (p.part === 'chassis' && p.z < 0.98 && p.y > 0.47 + (p.z - 0.2) * 0.1) return '#f4f1ec';
      if (p.part === 'cover' && p.z > -1.02 - (p.y - 0.6) * 0.9 && p.y > 0.5) return '#f4f1ec';
      if (p.part === 'pod' && p.y < 0.19) return '#17171b';
      return '#d3121f';
    },
  },
  {
    id: 'mclaren', name: 'McLaren', word: 'McLAREN', swatch: ['#ff8000', '#24262b'],
    drivers: [['Lando Norris', 1], ['Oscar Piastri', 81]], helmet: ['#d8f02c', '#1b1d22'], ink: '#24262b', numberInk: '#17181b',
    paint(p) {
      if (p.part === 'fwing') return p.i === 1 ? '#24262b' : '#ff8000';
      if (p.part === 'rwing') return p.i === 0 ? '#24262b' : '#ff8000';
      if (p.part === 'halo') return '#24262b';
      if (p.part === 'pod' && p.y < 0.30 - p.z * 0.16) return '#24262b';
      if (p.part === 'chassis' && p.y < 0.36 && p.z < 1.9) return '#24262b';
      if (p.part === 'cover' && p.y < 0.52 - (p.z + 1) * 0.16) return '#24262b';
      return '#ff8000';
    },
  },
  {
    id: 'redbull', name: 'Red Bull', word: 'RED BULL', swatch: ['#1b2f86', '#e2122e'],
    drivers: [['Max Verstappen', 3], ['Isack Hadjar', 6]], helmet: ['#f3f3f3', '#d8152f'], ink: '#ffffff', numberInk: '#ffffff', noseInk: '#1b2f86',
    paint(p) {
      if (p.part === 'fwing') return p.i === 2 ? '#e2122e' : '#1b2f86';
      if (p.part === 'rwing') return p.i === 0 ? '#14235f' : '#1b2f86';
      if (p.part === 'fend' || p.part === 'rend') return p.y > (p.part === 'fend' ? 0.24 : 0.84) ? '#e2122e' : '#1b2f86';
      if (p.part === 'chassis' && p.z > 1.74) return p.z > 1.83 ? '#ffc61a' : '#e2122e';
      if (p.part === 'cover' && p.z > -0.62) return '#ffc61a';
      return '#1b2f86';
    },
  },
  {
    id: 'mercedes', name: 'Mercedes', word: 'MERCEDES', swatch: ['#b4bbc3', '#00c2ae'],
    drivers: [['George Russell', 63], ['Kimi Antonelli', 12]], helmet: ['#15161a', '#00c2ae'], ink: '#14161a', numberInk: '#0f1114',
    paint(p) {
      if (p.part === 'fwing') return p.i === 2 ? '#00c2ae' : '#17191d';
      if (p.part === 'rwing') return p.i === 2 ? '#00c2ae' : '#17191d';
      if (p.part === 'halo' || p.part === 'rend') return '#17191d';
      const edge = p.y - (0.60 + (p.z + 0.4) * 0.17);
      if (p.part === 'pod' || p.part === 'chassis') {
        const low = p.part === 'pod' ? 0.27 : 0.33;
        if (p.y < low - 0.02) return '#17191d';
        if (p.y < low + 0.012) return '#00c2ae';
        return '#b4bbc3';
      }
      if ((p.part === 'cover' || p.part === 'fin') && p.z < -0.95 - (0.75 - p.y) * 0.8) return p.z > -1.03 - (0.75 - p.y) * 0.8 ? '#00c2ae' : '#17191d';
      return edge > 9 ? '#17191d' : '#b4bbc3';
    },
  },
  {
    id: 'aston', name: 'Aston Martin', word: 'ASTON MARTIN', swatch: ['#0a6a55', '#c8f01e'],
    drivers: [['Fernando Alonso', 14], ['Lance Stroll', 18]], helmet: ['#1f5fc4', '#ffd21e'], ink: '#ffffff', numberInk: '#ffffff',
    paint(p) {
      if (p.part === 'fwing') return p.i === 0 ? '#c8f01e' : '#0a6a55';
      if (p.part === 'rwing') return p.i === 0 ? '#101814' : '#0a6a55';
      if (p.part === 'halo') return '#101814';
      if (p.part === 'pod' && Math.abs(p.y - 0.235) < 0.014) return '#c8f01e';
      if (p.part === 'pod' && p.y < 0.23) return '#101814';
      if (p.part === 'cover' && Math.abs(p.z + 1.5 + (p.y - 0.5) * 0.9) < 0.022) return '#c8f01e';
      return '#0a6a55';
    },
  },
  {
    id: 'williams', name: 'Williams', word: 'WILLIAMS', swatch: ['#1247c9', '#f3f5f8'],
    drivers: [['Alex Albon', 23], ['Carlos Sainz', 55]], helmet: ['#f3f5f8', '#d8152f'], ink: '#ffffff', numberInk: '#ffffff', noseInk: '#1247c9',
    paint(p) {
      if (p.part === 'fwing') return p.i === 1 ? '#f3f5f8' : '#0b1f66';
      if (p.part === 'rwing') return p.i === 2 ? '#1247c9' : '#0b1f66';
      if (p.part === 'halo') return '#0b1f66';
      if (p.part === 'chassis' && p.z > 1.74) return p.z < 1.82 ? '#5cc8ff' : '#f3f5f8';
      const d = p.z + 0.95 + (p.y - 0.4) * 1.1;
      if (p.part !== 'chassis' && d < -0.0) return d > -0.08 ? '#5cc8ff' : '#0b1f66';
      return '#1247c9';
    },
  },
  {
    id: 'racingbulls', name: 'Racing Bulls', word: 'RACING BULLS', swatch: ['#f2f3f6', '#2036c9'],
    drivers: [['Liam Lawson', 30], ['Arvid Lindblad', 41]], helmet: ['#2036c9', '#e2122e'], ink: '#2036c9', numberInk: '#2036c9',
    paint(p) {
      if (p.part === 'fwing') return p.i === 2 ? '#2036c9' : p.i === 1 ? '#e2122e' : '#f2f3f6';
      if (p.part === 'rwing') return p.i === 0 ? '#2036c9' : '#f2f3f6';
      if (p.part === 'halo') return '#2036c9';
      if (p.part === 'pod' && p.y < 0.22) return '#2036c9';
      const d = p.z + 1.25 + (p.y - 0.5) * 0.9;
      if ((p.part === 'cover' || p.part === 'pod' || p.part === 'fin') && d < 0) return d > -0.07 ? '#e2122e' : '#2036c9';
      return '#f2f3f6';
    },
  },
  {
    id: 'haas', name: 'Haas', word: 'HAAS', swatch: ['#f1f1f1', '#e1131f'],
    drivers: [['Esteban Ocon', 31], ['Oliver Bearman', 87]], helmet: ['#e1131f', '#f1f1f1'], ink: '#e1131f', numberInk: '#121317',
    paint(p) {
      if (p.part === 'fwing') return p.i === 2 ? '#e1131f' : '#17181c';
      if (p.part === 'rwing') return p.i === 0 ? '#17181c' : '#f1f1f1';
      if (p.part === 'halo') return '#17181c';
      if (p.part === 'pod' && p.y < 0.24) return p.y > 0.21 ? '#e1131f' : '#17181c';
      if (p.part === 'chassis' && p.y < 0.34 && p.z < 1.8) return '#17181c';
      const d = p.z + 1.05 + (p.y - 0.6) * 1.0;
      if ((p.part === 'cover' || p.part === 'fin') && d < 0) return d > -0.1 ? '#e1131f' : '#17181c';
      return '#f1f1f1';
    },
  },
  {
    id: 'audi', name: 'Audi', word: 'AUDI', swatch: ['#c9ccd0', '#f0331b'],
    drivers: [['Nico Hülkenberg', 27], ['Gabriel Bortoleto', 5]], helmet: ['#f0c419', '#17181c'], ink: '#17181c', numberInk: '#f0331b',
    paint(p) {
      if (p.part === 'fwing') return p.i === 0 ? '#17181c' : '#c9ccd0';
      if (p.part === 'rwing' || p.part === 'rend') return p.i === 2 ? '#f0331b' : '#17181c';
      if (p.part === 'halo') return '#17181c';
      const d = p.z + 0.72 + (p.y - 0.5) * 0.35;
      if (p.part !== 'chassis' && p.part !== 'mirror' && d < 0) return d > -0.34 ? '#f0331b' : '#17181c';
      return '#c9ccd0';
    },
  },
  {
    id: 'alpine', name: 'Alpine', word: 'ALPINE', swatch: ['#0a5fd0', '#ff87c3'],
    drivers: [['Pierre Gasly', 10], ['Franco Colapinto', 43]], helmet: ['#f3f5f8', '#0a5fd0'], ink: '#ffffff', numberInk: '#ffffff',
    paint(p) {
      if (p.part === 'fwing') return p.i === 0 ? '#0a5fd0' : '#ff87c3';
      if (p.part === 'rwing') return p.i === 0 ? '#0a5fd0' : '#ff87c3';
      if (p.part === 'halo') return '#0b1c3f';
      if (p.part === 'pod' && p.y > 0.40 + p.z * 0.16) return '#ff87c3';
      if (p.part === 'cover' && p.y < 0.60 + (p.z + 0.6) * 0.1) return '#ff87c3';
      if (p.part === 'chassis' && p.z > 2.2) return '#ff87c3';
      return '#0a5fd0';
    },
  },
  {
    id: 'cadillac', name: 'Cadillac', word: 'CADILLAC', swatch: ['#121316', '#e9eaec'],
    drivers: [['Sergio Pérez', 11], ['Valtteri Bottas', 77]], helmet: ['#0e6b48', '#f3f5f8'], ink: 'auto', numberInk: 'auto', noseInk: '#e0363c',
    // One flank black, the other white.
    paint(p) {
      if (p.part === 'halo') return '#121316';
      if (p.part === 'pod' && p.y < 0.2) return '#8d9096';
      return p.x > 0 ? '#121316' : '#e9eaec';
    },
  },
];
if (typeof module !== 'undefined') module.exports = TEAMS;
