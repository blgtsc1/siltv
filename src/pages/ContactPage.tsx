import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  Check,
  Copy,
  ExternalLink,
  Heart,
  Mail,
  MessageCircle,
  Phone,
  Send,
  Sparkles,
  UserRound,
} from 'lucide-react';
import { Header } from '@/components/Header';
import { useAppConfig } from '@/contexts/AppConfigContext';
import { useAuth } from '@/contexts/AuthContext';

const DEFAULT_FACEBOOK_ID = (import.meta.env.VITE_CONTACT_FACEBOOK_ID || '').trim();
const DEFAULT_FACEBOOK_URL = (import.meta.env.VITE_CONTACT_FACEBOOK_URL || '').trim();
const DEFAULT_FACEBOOK_NAME = (import.meta.env.VITE_CONTACT_FACEBOOK_NAME || 'SilTV Support').trim();
const DEFAULT_WHATSAPP_DISPLAY = (import.meta.env.VITE_CONTACT_WHATSAPP || '').trim();

function buildWhatsAppUrl(rawPhone: string): string {
  const digits = rawPhone.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('40')) return `https://wa.me/${digits}`;
  if (digits.startsWith('0') && digits.length === 10) return `https://wa.me/4${digits}`;
  return `https://wa.me/${digits}`;
}

export const ContactPage: React.FC = () => {
  const { isApproved } = useAuth();
  const { branding, contactConfig, donationsConfig, headerConfig, texts } = useAppConfig();
  const [avatarError, setAvatarError] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const facebookId =
    contactConfig.facebookId && /^\d{5,25}$/.test(contactConfig.facebookId.trim())
      ? contactConfig.facebookId.trim()
      : DEFAULT_FACEBOOK_ID;
  const facebookUrl = contactConfig.facebookUrl?.trim() || DEFAULT_FACEBOOK_URL;
  const facebookName = contactConfig.facebookName?.trim() || DEFAULT_FACEBOOK_NAME;
  const facebookAvatarSrc = facebookId
    ? `/api/facebook-avatar?id=${encodeURIComponent(facebookId)}`
    : '';

  const whatsappDisplay = contactConfig.whatsapp?.trim() || DEFAULT_WHATSAPP_DISPLAY;
  const whatsappUrl = buildWhatsAppUrl(whatsappDisplay);

  const welcomeMessage =
    contactConfig.welcomeMessage?.trim() ||
    headerConfig.welcomeText?.trim() ||
    texts.welcomeMessage?.trim() ||
    '';

  const donationText =
    donationsConfig.text?.trim() ||
    donationsConfig.message?.trim() ||
    contactConfig.donationText?.trim() ||
    branding.donationText?.trim() ||
    headerConfig.donationText?.trim() ||
    texts.donationText?.trim() ||
    '';

  const contactEmail = contactConfig.email?.trim() || '';
  const contactPhone =
    contactConfig.phone?.trim() ||
    headerConfig.phone?.trim() ||
    branding.headerPhone?.trim() ||
    '';
  const contactTelegram = contactConfig.telegram?.trim() || '';
  const supportHours = contactConfig.supportHours?.trim() || '';

  const telegramHref = contactTelegram
    ? /^https?:\/\//i.test(contactTelegram)
      ? contactTelegram
      : `https://t.me/${contactTelegram.replace(/^@/, '')}`
    : '';

  const handleCopy = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <div className="min-h-screen bg-[var(--bg-app)] text-[var(--text-primary)] flex flex-col">
      <Header />

      <main className="flex-1 max-w-4xl w-full mx-auto px-4 sm:px-6 pt-5 pb-24 md:py-8 space-y-6">
        {!isApproved && (
          <Link
            to="/auth/login"
            className="inline-flex items-center gap-1.5 min-h-[40px] text-xs font-medium text-[#38BDF8] hover:underline"
          >
            <ArrowLeft className="w-4 h-4" />
            Înapoi la autentificare
          </Link>
        )}

        {/* Header Hero */}
        <section className="rounded-2xl bg-[var(--bg-panel)] border border-white/10 p-6 sm:p-7 space-y-2.5">
          <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#38BDF8]">
            <Phone className="w-4 h-4" />
            <span>Suport direct & Comunitate</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">
            Contact &amp; Suport {branding.appName || 'SilTV'}
          </h1>
          <p className="text-sm text-[var(--text-secondary)] leading-relaxed max-w-2xl">
            {welcomeMessage ||
              'Ai nevoie de ajutor cu configurarea aplicației, actualizarea listelor sau suport tehnic? Ne poți scrie direct pe Facebook sau WhatsApp.'}
          </p>
          {supportHours && (
            <p className="text-xs text-[#38BDF8] font-medium pt-1">
              Program suport: {supportHours}
            </p>
          )}
        </section>

        {/* Primary Interactive Contact Cards: Facebook & WhatsApp */}
        <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Facebook Card with live profile avatar via /api/facebook-avatar */}
          <div className="rounded-2xl bg-[var(--bg-panel)] border border-white/10 hover:border-[#38BDF8]/40 transition-all duration-200 p-5 sm:p-6 flex flex-col justify-between gap-5">
            <div className="flex items-center gap-4">
              <div className="relative w-16 h-16 rounded-2xl overflow-hidden bg-[#1877F2]/15 border border-[#1877F2]/40 flex items-center justify-center shrink-0">
                {facebookAvatarSrc && !avatarError ? (
                  <img
                    src={facebookAvatarSrc}
                    alt={`Profil Facebook ${facebookName}`}
                    className="w-full h-full object-cover"
                    referrerPolicy="strict-origin-when-cross-origin"
                    onError={() => setAvatarError(true)}
                  />
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-[#1877F2]/30 to-[#38BDF8]/20 text-sky-200">
                    <UserRound className="w-7 h-7" />
                  </div>
                )}
              </div>

              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold uppercase tracking-wider text-[#38BDF8]">
                  Facebook Oficial
                </p>
                <h2 className="text-lg font-bold text-[var(--text-primary)] truncate">
                  {facebookName}
                </h2>
                <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                  Mesaj direct &amp; actualizări rapide
                </p>
              </div>
            </div>

            {facebookUrl ? (
              <a
                href={facebookUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full min-h-[46px] px-4 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
              >
                <span>Deschide profilul Facebook</span>
                <ExternalLink className="w-4 h-4 shrink-0" />
              </a>
            ) : (
              <p className="text-xs text-[var(--text-secondary)]">
                Configurează linkul Facebook din panoul Admin sau variabilele de mediu.
              </p>
            )}
          </div>

          {/* WhatsApp Direct Chat Card */}
          <div className="rounded-2xl bg-[var(--bg-panel)] border border-white/10 hover:border-emerald-400/40 transition-all duration-200 p-5 sm:p-6 flex flex-col justify-between gap-5">
            <div className="flex items-center gap-4">
              <div className="w-16 h-16 rounded-2xl bg-emerald-500/15 border border-emerald-400/35 text-emerald-400 flex items-center justify-center shrink-0">
                <MessageCircle className="w-8 h-8" />
              </div>

              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold uppercase tracking-wider text-emerald-400">
                  WhatsApp Direct
                </p>
                <h2 className="text-lg font-bold text-[var(--text-primary)] tabular-nums">
                  {whatsappDisplay || 'Suport WhatsApp'}
                </h2>
                <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                  Răspuns rapid pe telefon și desktop
                </p>
              </div>
            </div>

            {whatsappUrl ? (
              <div className="flex items-center gap-2">
                <a
                  href={whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex-1 min-h-[46px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
                >
                  <MessageCircle className="w-4 h-4 shrink-0" />
                  <span>Scrie pe WhatsApp</span>
                </a>
                <button
                  type="button"
                  onClick={() => handleCopy('whatsapp', whatsappDisplay)}
                  aria-label="Copiază numărul de WhatsApp"
                  title="Copiază numărul"
                  className="min-w-[46px] min-h-[46px] flex items-center justify-center rounded-xl bg-[var(--bg-card)] border border-white/10 text-[var(--text-primary)] hover:border-emerald-400/50 transition-colors shrink-0"
                >
                  {copiedKey === 'whatsapp' ? (
                    <Check className="w-4 h-4 text-emerald-400" />
                  ) : (
                    <Copy className="w-4 h-4" />
                  )}
                </button>
              </div>
            ) : (
              <p className="text-xs text-[var(--text-secondary)]">
                Configurează numărul WhatsApp din panoul Admin sau variabilele de mediu.
              </p>
            )}
          </div>
        </section>

        {/* Live Firestore Donations / Support Section */}
        {donationText && (
          <section className="rounded-2xl bg-[var(--bg-panel)] border border-[#38BDF8]/25 p-5 sm:p-6 space-y-3">
            <div className="flex items-center gap-2 text-[#38BDF8]">
              <Heart className="w-5 h-5" />
              <h2 className="text-base font-semibold">
                {donationsConfig.title?.trim() || 'Susține proiectul SilTV'}
              </h2>
            </div>
            <p className="text-sm text-[var(--text-secondary)] leading-relaxed whitespace-pre-line">
              {donationText}
            </p>
            {(donationsConfig.revolut || donationsConfig.paypal || donationsConfig.iban) && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2">
                {donationsConfig.revolut && (
                  <div className="p-3 rounded-xl bg-[var(--bg-card)] border border-white/10 text-xs space-y-1">
                    <span className="text-[var(--text-secondary)] block">Revolut</span>
                    <span className="font-semibold text-[var(--text-primary)] break-all">
                      {donationsConfig.revolut}
                    </span>
                  </div>
                )}
                {donationsConfig.paypal && (
                  <div className="p-3 rounded-xl bg-[var(--bg-card)] border border-white/10 text-xs space-y-1">
                    <span className="text-[var(--text-secondary)] block">PayPal</span>
                    <span className="font-semibold text-[var(--text-primary)] break-all">
                      {donationsConfig.paypal}
                    </span>
                  </div>
                )}
                {donationsConfig.iban && (
                  <div className="p-3 rounded-xl bg-[var(--bg-card)] border border-white/10 text-xs space-y-1">
                    <span className="text-[var(--text-secondary)] block">IBAN</span>
                    <span className="font-semibold text-[var(--text-primary)] tabular-nums break-all">
                      {donationsConfig.iban}
                    </span>
                  </div>
                )}
              </div>
            )}
          </section>
        )}

        {/* Additional Live Firestore Channels (Email, Phone, Telegram) */}
        {(contactEmail || contactPhone || contactTelegram) && (
          <section className="rounded-2xl bg-[var(--bg-panel)] border border-white/10 p-5 sm:p-6 space-y-4">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Sparkles className="w-4 h-4 text-[#38BDF8]" />
              <h2>Alte date de contact (actualizate live)</h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {contactEmail && (
                <a
                  href={`mailto:${contactEmail}`}
                  className="p-4 rounded-xl bg-[var(--bg-card)] border border-white/10 hover:border-[#38BDF8]/40 transition-colors flex items-center gap-3 min-h-[64px]"
                >
                  <Mail className="w-5 h-5 text-[#38BDF8] shrink-0" />
                  <div className="min-w-0">
                    <p className="text-[11px] text-[var(--text-secondary)]">Email</p>
                    <p className="text-xs font-medium text-[var(--text-primary)] truncate">
                      {contactEmail}
                    </p>
                  </div>
                </a>
              )}

              {contactPhone && (
                <a
                  href={`tel:${contactPhone.replace(/\s+/g, '')}`}
                  className="p-4 rounded-xl bg-[var(--bg-card)] border border-white/10 hover:border-[#38BDF8]/40 transition-colors flex items-center gap-3 min-h-[64px]"
                >
                  <Phone className="w-5 h-5 text-[#38BDF8] shrink-0" />
                  <div className="min-w-0">
                    <p className="text-[11px] text-[var(--text-secondary)]">Telefon</p>
                    <p className="text-xs font-medium text-[var(--text-primary)] tabular-nums truncate">
                      {contactPhone}
                    </p>
                  </div>
                </a>
              )}

              {contactTelegram && (
                <a
                  href={telegramHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="p-4 rounded-xl bg-[var(--bg-card)] border border-white/10 hover:border-[#38BDF8]/40 transition-colors flex items-center gap-3 min-h-[64px]"
                >
                  <Send className="w-5 h-5 text-[#38BDF8] shrink-0" />
                  <div className="min-w-0">
                    <p className="text-[11px] text-[var(--text-secondary)]">Telegram</p>
                    <p className="text-xs font-medium text-[var(--text-primary)] truncate">
                      {contactTelegram}
                    </p>
                  </div>
                </a>
              )}
            </div>
          </section>
        )}
      </main>
    </div>
  );
};
