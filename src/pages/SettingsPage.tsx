import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Lock, Monitor, Moon, Plus, ShieldAlert, Snowflake, Trash2, Users, Film, Radio } from 'lucide-react';
import { Header } from '@/components/Header';
import { useAuth } from '@/contexts/AuthContext';
import { useAppConfig } from '@/contexts/AppConfigContext';
import { generateSalt, hashPin } from '@/lib/crypto';
import type { ThemePreferenceMode } from '@/types/siltv';

export const SettingsPage: React.FC = () => {
  const {
    isAdmin,
    isGuest,
    preferences,
    updatePreferences,
    profiles,
    activeProfile,
    saveProfile,
    deleteProfile,
    selectProfile,
    deleteAccountAndData,
  } = useAuth();
  const {
    features,
    firestoreWinterMode,
    localThemePreference,
    activeTheme,
    setLocalThemePreference,
    updateFirestoreWinterMode,
    t,
  } = useAppConfig();

  const [newProfileName, setNewProfileName] = useState('');
  const [newProfileKids, setNewProfileKids] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [adultKeywordsText, setAdultKeywordsText] = useState(
    (activeProfile?.adultKeywords || ['adult', '18+', 'xxx']).join(', ')
  );
  useEffect(() => {
    setAdultKeywordsText((activeProfile?.adultKeywords || ['adult', '18+', 'xxx']).join(', '));
  }, [activeProfile?.id, activeProfile?.adultKeywords]);
  const [deleteStep, setDeleteStep] = useState<0 | 1 | 2>(0);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [savingWinter, setSavingWinter] = useState(false);

  const handleToggleFirestoreWinter = async () => {
    if (!isAdmin) {
      setStatusMsg(
        'Doar administratorul poate modifica setarea globală în Firestore. Poți folosi opțiunile locale de mai jos pentru acest dispozitiv.'
      );
      return;
    }
    setSavingWinter(true);
    try {
      const nextValue = !firestoreWinterMode;
      await updateFirestoreWinterMode(nextValue);
      setStatusMsg(
        nextValue
          ? 'Winter Mode a fost activat global în Firestore (sincronizat live pe toate dispozitivele).'
          : 'Winter Mode a fost dezactivat global în Firestore (tema Cinema Dark revine activă).'
      );
    } catch (err) {
      setStatusMsg(
        err instanceof Error
          ? err.message
          : 'Nu s-a putut actualiza Winter Mode în Firestore.'
      );
    } finally {
      setSavingWinter(false);
    }
  };

  const handleAddProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newProfileName.trim()) return;
    const id = `prof_${Date.now()}`;
    await saveProfile({
      id,
      name: newProfileName.trim(),
      isKids: newProfileKids,
      hideAdult: newProfileKids,
      adultKeywords: ['adult', '18+', 'xxx', 'porn', 'erotic'],
    });
    setNewProfileName('');
    setNewProfileKids(false);
    setStatusMsg('Profil creat.');
  };

  const handleSavePin = async () => {
    if (!activeProfile) return;
    if (!/^\d{4}$/.test(pinInput)) {
      setStatusMsg('PIN-ul trebuie să aibă exact 4 cifre.');
      return;
    }
    const salt = generateSalt();
    const pinHash = await hashPin(pinInput, salt);
    await saveProfile({
      ...activeProfile,
      pinHash,
      pinSalt: salt,
    });
    setPinInput('');
    setStatusMsg('PIN-ul de control parental a fost salvat.');
  };

  const handleDeleteAccount = async () => {
    if (deleteConfirmText.trim().toUpperCase() !== 'STERGE') {
      setStatusMsg('Scrie STERGE pentru confirmarea finală.');
      return;
    }
    try {
      await deleteAccountAndData();
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Eroare la ștergerea contului.');
    }
  };

  const localThemeOptions: {
    id: ThemePreferenceMode;
    label: string;
    desc: string;
    icon: React.ComponentType<{ className?: string }>;
  }[] = [
    {
      id: 'auto',
      label: 'Automat (Firestore)',
      desc: firestoreWinterMode
        ? 'Sincronizat live — Winter Mode activ'
        : 'Sincronizat live — Sală de cinema activă',
      icon: Monitor,
    },
    {
      id: 'cinema',
      label: 'Sală de cinema',
      desc: 'Bordo adânc, alamă și cremă (implicită)',
      icon: Film,
    },
    {
      id: 'on-air',
      label: 'Regie on-air',
      desc: 'Tonuri calde de studio cu accent roșu on-air',
      icon: Radio,
    },
    {
      id: 'default',
      label: 'Cinema Dark (Clasică)',
      desc: 'Tema întunecată clasică pe acest dispozitiv',
      icon: Moon,
    },
    {
      id: 'winter',
      label: 'Winter Mode (Local)',
      desc: 'Fulgi CSS GPU și fundal glaciar pe acest dispozitiv',
      icon: Snowflake,
    },
  ];

  return (
    <div className="min-h-screen bg-[var(--bg-app)] text-[var(--text-primary)] flex flex-col">
      <Header />

      <main className="flex-1 max-w-4xl w-full mx-auto px-4 sm:px-6 pt-5 pb-24 lg:py-8 space-y-6">
        <h1 className="text-2xl font-semibold">Setări</h1>

        {statusMsg && (
          <div className="p-3.5 rounded-xl bg-[var(--bg-panel)] border border-[#38BDF8]/35 text-xs text-sky-300">
            {statusMsg}
          </div>
        )}

        {/* Mod Sezonier & Winter Mode (Fulgi CSS) */}
        <section className="bg-[var(--bg-panel)] border border-white/10 rounded-2xl p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#38BDF8]/15 border border-[#38BDF8]/30 text-[#38BDF8] flex items-center justify-center shrink-0">
                <Snowflake className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-semibold">
                  Mod Sezonier &amp; Winter Mode (Fulgi CSS)
                </h2>
                <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                  Sincronizat live cu Firestore (<code className="text-sky-300">config/features</code>) și optimizat GPU fără impact asupra redării video.
                </p>
              </div>
            </div>
            <span className="text-xs font-medium px-2.5 py-1 rounded-lg bg-[var(--bg-card)] border border-white/10 text-[var(--text-secondary)] self-start sm:self-center whitespace-nowrap">
              Activ acum:{' '}
              <strong className="text-[#38BDF8]">
                {activeTheme === 'winter' ? 'Winter Mode' : activeTheme === 'on-air' ? 'Regie on-air' : activeTheme === 'default' ? 'Cinema Dark' : 'Sală de cinema'}
              </strong>
            </span>
          </div>

          {/* Global Firestore Toggle Switch */}
          <div className="p-4 rounded-xl bg-[var(--bg-card)] border border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="text-sm font-medium text-[var(--text-primary)]">
                Winter Mode Global (Firestore Live)
              </div>
              <p className="text-xs text-[var(--text-secondary)]">
                {isAdmin
                  ? 'Activează sau dezactivează tema de iarnă în timp real pentru toate dispozitivele conectate (Desktop, Mobil și Smart TV).'
                  : `Stare globală curentă: ${firestoreWinterMode ? 'Pornit' : 'Oprit'}. Doar administratorul poate modifica comutatorul global.`}
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={firestoreWinterMode}
              aria-label="Comută Winter Mode global în Firestore"
              disabled={savingWinter || !isAdmin}
              onClick={handleToggleFirestoreWinter}
              className={`relative inline-flex items-center w-14 h-8 rounded-full transition-colors shrink-0 border ${
                firestoreWinterMode
                  ? 'bg-[#38BDF8] border-[#38BDF8]'
                  : 'bg-[#1E293B] border-white/15'
              } ${!isAdmin ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'}`}
            >
              <span
                className={`inline-block w-6 h-6 rounded-full bg-white shadow transition-transform duration-200 ${
                  firestoreWinterMode ? 'translate-x-7' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          {/* Local Per-Device Mode Selector */}
          <div className="space-y-2.5">
            <p className="text-xs font-medium text-[var(--text-secondary)]">
              Preferință locală pentru acest dispozitiv
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {localThemeOptions.map((opt) => {
                const Icon = opt.icon;
                const isSelected = localThemePreference === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setLocalThemePreference(opt.id)}
                    aria-pressed={isSelected}
                    className={`p-3.5 rounded-xl border text-left transition-all min-h-[76px] flex flex-col justify-between gap-1.5 ${
                      isSelected
                        ? 'bg-[#38BDF8]/14 border-[#38BDF8] text-[var(--text-primary)]'
                        : 'bg-[var(--bg-card)] border-white/10 text-[var(--text-secondary)] hover:border-white/25 hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <div className="flex items-center gap-2 text-xs font-semibold">
                      <Icon className={`w-4 h-4 ${isSelected ? 'text-[#38BDF8]' : ''}`} />
                      <span>{opt.label}</span>
                    </div>
                    <p className="text-[11px] text-[var(--text-secondary)] leading-snug">
                      {opt.desc}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* Aspect & Interface */}
        <section className="bg-[var(--bg-panel)] border border-white/10 rounded-2xl p-6 space-y-4">
          <h2 className="text-base font-semibold">Aspect și interfață</h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs text-[var(--text-secondary)] mb-1.5">Temă sistem</label>
              <select
                value={preferences.theme}
                onChange={(e) =>
                  updatePreferences({ theme: e.target.value as 'dark' | 'light' | 'auto' })
                }
                className="w-full h-10 px-3 rounded-xl bg-[var(--bg-card)] border border-white/10 text-sm"
              >
                <option value="dark">Întunecată (Cinema Dark)</option>
                <option value="light">Deschisă</option>
                <option value="auto">Automată</option>
              </select>
            </div>

            <div>
              <label className="block text-xs text-[var(--text-secondary)] mb-1.5">Culoare de accent</label>
              <input
                type="color"
                value={preferences.accentColor || '#38BDF8'}
                onChange={(e) => updatePreferences({ accentColor: e.target.value })}
                className="w-full h-10 p-1 rounded-xl bg-[var(--bg-card)] border border-white/10 cursor-pointer"
              />
            </div>

            <div>
              <label className="block text-xs text-[var(--text-secondary)] mb-1.5">Dimensiune interfață</label>
              <select
                value={preferences.uiScale}
                onChange={(e) => updatePreferences({ uiScale: e.target.value as 'normal' | 'large' })}
                className="w-full h-10 px-3 rounded-xl bg-[var(--bg-card)] border border-white/10 text-sm"
              >
                <option value="normal">Normal (Desktop/Mobil)</option>
                <option value="large">Mare (TV 10-foot UI)</option>
              </select>
            </div>
          </div>
        </section>

        {/* Playback & Proxy */}
        <section className="bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-2xl p-6 space-y-4">
          <h2 className="text-base font-semibold">Redare și Proxy</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="flex items-center justify-between p-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] cursor-pointer">
              <span className="text-sm">Reluare automată ultimul canal</span>
              <input
                type="checkbox"
                checked={preferences.resumeLastChannel}
                onChange={(e) => updatePreferences({ resumeLastChannel: e.target.checked })}
              />
            </label>

            <div>
              <label className="block text-xs text-[var(--text-secondary)] mb-1.5">Mod Proxy</label>
              <select
                value={preferences.proxyMode}
                onChange={(e) =>
                  updatePreferences({ proxyMode: e.target.value as 'auto' | 'always' | 'never' })
                }
                className="w-full h-10 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] text-sm"
              >
                <option value="auto">Automat (fallback prin proxy la eroare)</option>
                <option value="always">Mereu prin proxy</option>
                <option value="never">Niciodată (doar direct)</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Link
              to="/sources"
              className="px-4 py-2 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] text-xs font-medium hover:border-[var(--accent)]"
            >
              Gestionare liste & backup
            </Link>
            <Link
              to="/epg"
              className="px-4 py-2 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] text-xs font-medium hover:border-[var(--accent)]"
            >
              Gestionare EPG
            </Link>
            {(preferences.hiddenCategories?.length || 0) > 0 && (
              <button
                type="button"
                onClick={() => updatePreferences({ hiddenCategories: [] })}
                className="px-4 py-2 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] text-xs font-medium"
              >
                Afișează categoriile ascunse ({preferences.hiddenCategories?.length})
              </button>
            )}
          </div>
        </section>

        {/* Profiles & Parental Control */}
        {features.multiProfile && (
          <section className="bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-2xl p-6 space-y-5">
            <div className="flex items-center gap-2">
              <Users className="w-5 h-5 text-[var(--accent)]" />
              <h2 className="text-base font-semibold">Profile și Control Parental</h2>
            </div>

            <div className="flex flex-wrap gap-2">
              {profiles.map((p) => (
                <div
                  key={p.id}
                  className={`px-3 py-2 rounded-xl border text-xs flex items-center gap-2 ${
                    activeProfile?.id === p.id
                      ? 'bg-[var(--accent)]/15 border-[var(--accent)]'
                      : 'bg-[var(--bg-card)] border-[var(--border-subtle)]'
                  }`}
                >
                  <button type="button" onClick={() => selectProfile(p.id)} className="font-medium">
                    {p.name} {p.isKids ? '(Copii)' : ''}
                  </button>
                  {p.id !== 'default' && (
                    <button
                      type="button"
                      onClick={() => deleteProfile(p.id)}
                      className="text-red-400 hover:text-red-300"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>

            <form onSubmit={handleAddProfile} className="flex flex-wrap items-center gap-2.5">
              <input
                type="text"
                value={newProfileName}
                onChange={(e) => setNewProfileName(e.target.value)}
                placeholder="Nume profil nou (ex. Copii)"
                className="h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] text-xs"
              />
              <label className="flex items-center gap-1.5 text-xs">
                <input
                  type="checkbox"
                  checked={newProfileKids}
                  onChange={(e) => setNewProfileKids(e.target.checked)}
                />
                Profil Copii
              </label>
              <button
                type="submit"
                className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-[var(--accent)] text-white text-xs font-medium"
              >
                <Plus className="w-3.5 h-3.5" />
                Adaugă profil
              </button>
            </form>

            {features.parentalControl && activeProfile && (
              <div className="pt-4 border-t border-[var(--border-subtle)] space-y-3">
                <div className="flex items-center gap-2 text-xs font-semibold">
                  <Lock className="w-4 h-4 text-[var(--accent)]" />
                  Control parental pentru profilul „{activeProfile.name}”
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <input
                    type="password"
                    maxLength={4}
                    inputMode="numeric"
                    value={pinInput}
                    onChange={(e) => setPinInput(e.target.value.replace(/\D/g, ''))}
                    placeholder="PIN 4 cifre"
                    className="h-9 w-36 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] text-xs tabular-nums"
                  />
                  <button
                    type="button"
                    onClick={handleSavePin}
                    className="px-3 py-2 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] text-xs font-medium"
                  >
                    Setează PIN
                  </button>
                  <label className="flex items-center gap-2 text-xs ml-2">
                    <input
                      type="checkbox"
                      checked={activeProfile.hideAdult}
                      onChange={(e) =>
                        saveProfile({ ...activeProfile, hideAdult: e.target.checked })
                      }
                    />
                    Ascunde categoriile pentru adulți
                  </label>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={adultKeywordsText}
                    onChange={(e) => setAdultKeywordsText(e.target.value)}
                    placeholder="Cuvinte cheie adulți (separate prin virgulă)"
                    className="flex-1 min-w-[220px] h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] text-xs"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      saveProfile({
                        ...activeProfile,
                        adultKeywords: adultKeywordsText
                          .split(',')
                          .map((s) => s.trim())
                          .filter(Boolean),
                      })
                    }
                    className="px-3 py-2 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] text-xs"
                  >
                    Salvează cuvinte cheie
                  </button>
                </div>
              </div>
            )}
          </section>
        )}

        {/* About & Legal */}
        <section className="bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-2xl p-6 space-y-2">
          <h2 className="text-base font-semibold">Despre</h2>
          <p className="text-sm text-[var(--text-secondary)]">{t('about.legal')}</p>
          <div className="flex items-center gap-4 text-xs text-[var(--accent)] pt-1">
            <Link to="/terms" className="hover:underline">
              Termeni de utilizare
            </Link>
            <Link to="/privacy" className="hover:underline">
              Politica de confidențialitate
            </Link>
            <Link to="/about" className="hover:underline">
              Despre aplicație
            </Link>
          </div>
        </section>

        {/* Delete Account (Double Confirmation) */}
        <section className="bg-[var(--bg-panel)] border border-red-500/30 rounded-2xl p-6 space-y-3">
          <div className="flex items-center gap-2 text-red-400">
            <ShieldAlert className="w-5 h-5" />
            <h2 className="text-base font-semibold">Zona de pericol</h2>
          </div>
          {deleteStep === 0 && (
            <button
              type="button"
              onClick={() => setDeleteStep(1)}
              className="px-4 py-2 rounded-xl bg-red-500/15 border border-red-500/40 text-red-400 text-xs font-medium"
            >
              {isGuest ? 'Șterge datele locale și ieși' : 'Șterge contul și datele'}
            </button>
          )}
          {deleteStep === 1 && (
            <div className="space-y-3">
              <p className="text-xs text-[var(--text-secondary)]">
                {isGuest
                  ? 'Această acțiune va șterge toate listele, favoritele și preferințele salvate local în browser. Ești sigur?'
                  : 'Această acțiune va șterge permanent contul, listele sincronizate, favoritele și datele locale. Ești sigur?'}
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setDeleteStep(2)}
                  className="px-4 py-2 rounded-xl bg-red-600 text-white text-xs font-medium"
                >
                  Continuă spre confirmare
                </button>
                <button
                  type="button"
                  onClick={() => setDeleteStep(0)}
                  className="px-4 py-2 rounded-xl bg-[var(--bg-card)] text-xs"
                >
                  Anulează
                </button>
              </div>
            </div>
          )}
          {deleteStep === 2 && (
            <div className="space-y-3">
              <p className="text-xs text-red-400">
                Confirmare finală: scrie cuvântul <strong>STERGE</strong> și apasă butonul.
              </p>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={deleteConfirmText}
                  onChange={(e) => setDeleteConfirmText(e.target.value)}
                  placeholder="STERGE"
                  className="h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-red-500/40 text-xs"
                />
                <button
                  type="button"
                  onClick={handleDeleteAccount}
                  className="px-4 py-2 rounded-xl bg-red-600 text-white text-xs font-medium"
                >
                  Confirmă ștergerea definitivă
                </button>
                <button
                  type="button"
                  onClick={() => setDeleteStep(0)}
                  className="px-4 py-2 rounded-xl bg-[var(--bg-card)] text-xs"
                >
                  Anulează
                </button>
              </div>
            </div>
          )}
        </section>
      </main>
    </div>
  );
};
