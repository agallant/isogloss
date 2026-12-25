import { computed, signal } from '@preact/signals';

/** Canvas colours, after printed nautical charts: white water, blue shoals, buff land, magenta notes. */
export interface ChartTheme {
  dark: boolean;
  sea: string;
  shoal: [string, string, string];
  land: string;
  ink: string;
  faint: string;
  relief: string;
  river: string;
  magenta: string;
  halo: string;
}

const day: ChartTheme = {
  dark: false,
  sea: '#eef4f5',
  shoal: ['#e0edf0', '#cde2e9', '#b4d4df'],
  land: '#ecdcae',
  ink: '#1b2a33',
  faint: 'rgba(27, 42, 51, 0.16)',
  relief: 'rgba(64, 46, 16, 0.5)',
  river: '#5f9db5',
  magenta: '#a90f74',
  halo: 'rgba(255, 255, 255, 0.86)',
};

const night: ChartTheme = {
  dark: true,
  sea: '#0e171c',
  shoal: ['#111f26', '#152932', '#1a3540'],
  land: '#3b3626',
  ink: '#d8e2e3',
  faint: 'rgba(216, 226, 227, 0.13)',
  relief: 'rgba(0, 0, 0, 0.55)',
  river: '#3d7f99',
  magenta: '#ff7cc6',
  halo: 'rgba(14, 23, 28, 0.82)',
};

const query = matchMedia('(prefers-color-scheme: dark)');
export const isDark = signal(query.matches);
query.addEventListener('change', () => (isDark.value = query.matches));

export const chartTheme = computed<ChartTheme>(() => (isDark.value ? night : day));
