'use strict';
/* Tema claro/escuro. Carregado no <head> (antes do CSS pintar a página), para não piscar o tema errado.
   Sem escolha salva, segue o sistema e acompanha quando ele muda. O botão do cabeçalho grava a escolha. */
const THEME_KEY = 'triagem.tema';
const THEME_BG = { light: '#ffffff', dark: '#16202b' };
const systemDark = window.matchMedia('(prefers-color-scheme: dark)');
function savedTheme() {
  try { const v = localStorage.getItem(THEME_KEY); return v === 'light' || v === 'dark' ? v : null; } catch { return null; }
}
function currentTheme() { return savedTheme() || (systemDark.matches ? 'dark' : 'light'); }
function applyTheme(t) {
  document.documentElement.dataset.theme = t;
  let m = document.querySelector('meta[name="theme-color"]');
  if (!m) { m = document.createElement('meta'); m.name = 'theme-color'; document.head.append(m); }
  m.content = THEME_BG[t];
  document.dispatchEvent(new Event('themechange'));
}
function setTheme(t) {
  try { localStorage.setItem(THEME_KEY, t); } catch { /* sem armazenamento: vale só nesta página */ }
  applyTheme(t);
}
applyTheme(currentTheme());
systemDark.addEventListener('change', () => { if (!savedTheme()) applyTheme(currentTheme()); });
