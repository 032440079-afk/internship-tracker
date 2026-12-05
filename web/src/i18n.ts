/*
 * Türkçe ve İngilizce. Seçilen dil yalnızca bu tarayıcıda hatırlanır (localStorage); çerez kullanılmaz.
 * Gizli modda ya da depolama kapalıysa tarayıcı diline göre başlar.
 */
import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import tr from './locales/tr.json';
import en from './locales/en.json';

export const LANGS = ['tr', 'en'] as const;
export type Lang = (typeof LANGS)[number];
const KEY = 'intern.lang';

export function initialLang(stored: string | null, browser: string): Lang {
  if (stored === 'tr' || stored === 'en') return stored;
  return browser.toLowerCase().startsWith('tr') ? 'tr' : 'en';
}

function readStored(): string | null {
  try { return localStorage.getItem(KEY); } catch { return null; }
}

export function setLang(lang: Lang) {
  try { localStorage.setItem(KEY, lang); } catch { /* depolama kapalı: yalnızca bu oturum */ }
  void i18n.changeLanguage(lang);
  document.documentElement.lang = lang;
}

const lng = initialLang(readStored(), typeof navigator === 'undefined' ? 'tr' : navigator.language);
void i18n.use(initReactI18next).init({
  resources: { tr: { translation: tr }, en: { translation: en } },
  lng,
  fallbackLng: 'tr',
  interpolation: { escapeValue: false },
});
if (typeof document !== 'undefined') document.documentElement.lang = lng;

export default i18n;
