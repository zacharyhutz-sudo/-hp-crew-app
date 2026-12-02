import React, { createContext, useContext, useEffect, useState } from 'react';
import { Session } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import { Profile } from '../types/database';
import { phoneToSyntheticEmail } from '../lib/phoneAuth';
import { useLang } from '../i18n/LanguageContext';

interface AuthContextValue {
  session: Session | null;
  profile: Profile | null;
  loading: boolean;
  signInWithPhonePin: (phone: string, pin: string) => Promise<string | null>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({
  session: null,
  profile: null,
  loading: true,
  signInWithPhonePin: async () => null,
  signOut: async () => {},
  refreshProfile: async () => {}
});

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const { setLang } = useLang();

  const loadProfile = async (userId: string) => {
    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', userId)
      .single();
    if (!error && data) {
      const p = data as Profile;
      if (!p.is_active) {
        await supabase.auth.signOut();
        setProfile(null);
        setSession(null);
        return;
      }
      setProfile(p);
      setLang(p.preferred_lang === 'es' ? 'es' : 'en');
    }
  };

  useEffect(() => {
    let active = true;

    const init = async () => {
      const params = new URLSearchParams(window.location.search);
      const tokenHash = params.get('token_hash');
      const otpType = params.get('type');

      if (tokenHash && otpType === 'magiclink') {
        window.history.replaceState({}, document.title, window.location.pathname);
        const { data: otpData, error: otpErr } = await supabase.auth.verifyOtp({
          token_hash: tokenHash,
          type: 'magiclink'
        });
        if (!active) return;
        if (!otpErr && otpData.session?.user) {
          setSession(otpData.session);
          await loadProfile(otpData.session.user.id);
          setLoading(false);
          return;
        }
      }

      const { data } = await supabase.auth.getSession();
      if (!active) return;
      setSession(data.session);
      if (data.session?.user) {
        await loadProfile(data.session.user.id);
      }
      setLoading(false);
    };

    init();

    const { data: sub } = supabase.auth.onAuthStateChange(async (_event, nextSession) => {
      if (!active) return;
      setSession(nextSession);
      if (nextSession?.user) {
        await loadProfile(nextSession.user.id);
      } else {
        setProfile(null);
      }
      setLoading(false);
    });

    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  const signInWithPhonePin = async (phone: string, pin: string): Promise<string | null> => {
    const email = phoneToSyntheticEmail(phone);
    if (!email) return 'invalidPhone';
    if (pin.trim().length < 6) return 'invalidPin';
    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password: pin.trim()
    });
    if (error || !data.user) return 'invalidLogin';
    await loadProfile(data.user.id);
    return null;
  };

  const signOut = async () => {
    await supabase.auth.signOut();
    setProfile(null);
    setSession(null);
  };

  const refreshProfile = async () => {
    if (session?.user) await loadProfile(session.user.id);
  };

  return (
    <AuthContext.Provider value={{ session, profile, loading, signInWithPhonePin, signOut, refreshProfile }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
