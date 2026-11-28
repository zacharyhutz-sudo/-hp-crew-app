import React, { createContext, useContext, useState, useEffect } from 'react';
import en from './en.json';
import es from './es.json';
import { supabase } from '../lib/supabase';

export type Lang = 'en' | 'es';
type DictKey = keyof typeof en;

interface LanguageContextValue {
  lang: Lang;
  setLang: (next: Lang, userId?: string) => void;
  t: (key: DictKey) => string;
}

const STORAGE_KEY = 'hp_crew_lang';
const dicts: Record<Lang, Record<string, string>> = { en, es };

const LanguageContext = createContext<LanguageContextValue>({
  lang: 'en',
  setLang: () => {},
  t: (k) => en[k]
});

export const LanguageProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [lang, setLangState] = useState<Lang>(() => {
    const saved = localStorage.getItem(STORAGE_KEY);
    return saved === 'es' ? 'es' : 'en';
  });

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const setLang = (next: Lang, userId?: string) => {
    setLangState(next);
    localStorage.setItem(STORAGE_KEY, next);
    if (userId) {
      supabase.from('profiles').update({ preferred_lang: next }).eq('id', userId).then(() => {});
    }
  };

  const t = (key: DictKey): string => dicts[lang][key] ?? en[key] ?? key;

  return (
    <LanguageContext.Provider value={{ lang, setLang, t }}>
      {children}
    </LanguageContext.Provider>
  );
};

export const useLang = () => useContext(LanguageContext);
