import React, { useState } from 'react';
import { Monitor, Smartphone, Tablet } from 'lucide-react';
import type { BrandingConfig } from '@/types/siltv';

interface Props {
  draft: BrandingConfig;
  onChange: (next: BrandingConfig) => void;
}

export const AdminBrandingSection: React.FC<Props> = ({ draft, onChange }) => {
  const [previewMode, setPreviewMode] = useState<'desktop' | 'tablet' | 'mobile'>('desktop');

  const handleFileUpload = (field: 'logoDataUrl' | 'faviconDataUrl' | 'authBackgroundUrl', file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onChange({ ...draft, [field]: reader.result });
      }
    };
    reader.readAsDataURL(file);
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Identity & Colors */}
        <div className="bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-2xl p-5 space-y-4">
          <h2 className="text-base font-semibold">Identitate vizuală</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div>
              <label className="block text-[var(--text-secondary)] mb-1">Nume aplicație</label>
              <input
                type="text"
                value={draft.appName}
                onChange={(e) => onChange({ ...draft, appName: e.target.value })}
                className="w-full h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
              />
            </div>
            <div>
              <label className="block text-[var(--text-secondary)] mb-1">Slogan</label>
              <input
                type="text"
                value={draft.slogan}
                onChange={(e) => onChange({ ...draft, slogan: e.target.value })}
                className="w-full h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
              />
            </div>

            <div>
              <label className="block text-[var(--text-secondary)] mb-1">Logo (imagine)</label>
              <input
                type="file"
                accept="image/*"
                onChange={(e) => e.target.files?.[0] && handleFileUpload('logoDataUrl', e.target.files[0])}
                className="w-full text-[11px]"
              />
            </div>
            <div>
              <label className="block text-[var(--text-secondary)] mb-1">Favicon</label>
              <input
                type="file"
                accept="image/*"
                onChange={(e) => e.target.files?.[0] && handleFileUpload('faviconDataUrl', e.target.files[0])}
                className="w-full text-[11px]"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-[var(--text-secondary)] mb-1">
                URL imagine fundal autentificare (opțional)
              </label>
              <input
                type="text"
                value={draft.authBackgroundUrl}
                onChange={(e) => onChange({ ...draft, authBackgroundUrl: e.target.value })}
                className="w-full h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
              />
            </div>

            <div>
              <label className="block text-[var(--text-secondary)] mb-1">Culoare accent</label>
              <input
                type="color"
                value={draft.accentColor}
                onChange={(e) => onChange({ ...draft, accentColor: e.target.value })}
                className="w-full h-9 p-1 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
              />
            </div>
            <div>
              <label className="block text-[var(--text-secondary)] mb-1">Culoare fundal</label>
              <input
                type="color"
                value={draft.bgColor}
                onChange={(e) => onChange({ ...draft, bgColor: e.target.value })}
                className="w-full h-9 p-1 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
              />
            </div>
            <div>
              <label className="block text-[var(--text-secondary)] mb-1">Culoare panouri</label>
              <input
                type="color"
                value={draft.panelColor}
                onChange={(e) => onChange({ ...draft, panelColor: e.target.value })}
                className="w-full h-9 p-1 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
              />
            </div>
            <div>
              <label className="block text-[var(--text-secondary)] mb-1">Culoare text</label>
              <input
                type="color"
                value={draft.textColor}
                onChange={(e) => onChange({ ...draft, textColor: e.target.value })}
                className="w-full h-9 p-1 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
              />
            </div>

            <div>
              <label className="block text-[var(--text-secondary)] mb-1">Rază colțuri (px)</label>
              <input
                type="number"
                min={0}
                max={24}
                value={draft.borderRadiusPx}
                onChange={(e) => onChange({ ...draft, borderRadiusPx: Number(e.target.value) })}
                className="w-full h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] tabular-nums"
              />
            </div>
            <div>
              <label className="block text-[var(--text-secondary)] mb-1">Temă implicită</label>
              <select
                value={draft.defaultTheme}
                onChange={(e) =>
                  onChange({ ...draft, defaultTheme: e.target.value as 'dark' | 'light' | 'auto' })
                }
                className="w-full h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
              >
                <option value="dark">Întunecată</option>
                <option value="light">Deschisă</option>
                <option value="auto">Automată</option>
              </select>
            </div>
          </div>
        </div>

        {/* Menu & Home Rows */}
        <div className="bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-2xl p-5 space-y-4">
          <h2 className="text-base font-semibold">Meniu și pagina Acasă</h2>
          <div className="space-y-2 text-xs">
            {draft.menuOrder.map((key) => {
              const hidden = draft.hiddenMenuItems.includes(key);
              return (
                <div
                  key={key}
                  className="flex items-center gap-2 p-2 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
                >
                  <input
                    type="checkbox"
                    checked={!hidden}
                    onChange={(e) => {
                      const nextHidden = e.target.checked
                        ? draft.hiddenMenuItems.filter((k) => k !== key)
                        : [...draft.hiddenMenuItems, key];
                      onChange({ ...draft, hiddenMenuItems: nextHidden });
                    }}
                  />
                  <input
                    type="text"
                    value={draft.menuLabels[key] || key}
                    onChange={(e) =>
                      onChange({
                        ...draft,
                        menuLabels: { ...draft.menuLabels, [key]: e.target.value },
                      })
                    }
                    className="flex-1 h-7 px-2 rounded bg-[var(--bg-panel)] border border-[var(--border-subtle)]"
                  />
                </div>
              );
            })}
          </div>

          <div className="pt-3 border-t border-[var(--border-subtle)] space-y-2 text-xs">
            <div className="font-semibold">Rânduri pagina Acasă</div>
            {draft.homeRows.map((row, idx) => (
              <div
                key={row.id}
                className="flex items-center gap-2 p-2 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
              >
                <input
                  type="checkbox"
                  checked={row.visible}
                  onChange={(e) => {
                    const next = [...draft.homeRows];
                    next[idx] = { ...row, visible: e.target.checked };
                    onChange({ ...draft, homeRows: next });
                  }}
                />
                <input
                  type="text"
                  value={row.title}
                  onChange={(e) => {
                    const next = [...draft.homeRows];
                    next[idx] = { ...row, title: e.target.value };
                    onChange({ ...draft, homeRows: next });
                  }}
                  className="flex-1 h-7 px-2 rounded bg-[var(--bg-panel)] border border-[var(--border-subtle)]"
                />
                <input
                  type="number"
                  min={4}
                  max={40}
                  value={row.itemsCount}
                  onChange={(e) => {
                    const next = [...draft.homeRows];
                    next[idx] = { ...row, itemsCount: Number(e.target.value) || 12 };
                    onChange({ ...draft, homeRows: next });
                  }}
                  className="w-16 h-7 px-2 rounded bg-[var(--bg-panel)] border border-[var(--border-subtle)] tabular-nums"
                />
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Live Preview Panel */}
      <div className="bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-2xl p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold">Previzualizare live</h2>
          <div className="flex items-center gap-1 p-1 rounded-xl bg-[var(--bg-card)]">
            {[
              { id: 'desktop', icon: Monitor, label: 'Desktop' },
              { id: 'tablet', icon: Tablet, label: 'Tabletă' },
              { id: 'mobile', icon: Smartphone, label: 'Telefon' },
            ].map((v) => {
              const Icon = v.icon;
              return (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => setPreviewMode(v.id as typeof previewMode)}
                  className={`px-3 py-1 rounded-lg text-xs inline-flex items-center gap-1.5 ${
                    previewMode === v.id ? 'bg-[var(--accent)] text-white' : 'text-[var(--text-secondary)]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {v.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex justify-center bg-black/30 p-4 rounded-xl overflow-x-auto">
          <div
            style={{
              width: previewMode === 'mobile' ? 360 : previewMode === 'tablet' ? 768 : '100%',
              backgroundColor: draft.bgColor,
              color: draft.textColor,
              borderRadius: `${draft.borderRadiusPx}px`,
            }}
            className="border border-[var(--border-subtle)] overflow-hidden transition-all"
          >
            <div
              style={{ backgroundColor: draft.panelColor }}
              className="h-12 px-4 flex items-center justify-between border-b border-white/10"
            >
              <div className="flex items-center gap-2 font-semibold text-sm">
                {draft.logoDataUrl ? (
                  <img src={draft.logoDataUrl} alt="" className="w-6 h-6 rounded object-contain" />
                ) : (
                  <span
                    style={{ backgroundColor: draft.accentColor }}
                    className="w-6 h-6 rounded flex items-center justify-center text-white text-xs"
                  >
                    ▶
                  </span>
                )}
                <span>{draft.appName}</span>
              </div>
              {previewMode !== 'mobile' && (
                <div className="flex items-center gap-3 text-xs opacity-80">
                  {draft.menuOrder
                    .filter((k) => !draft.hiddenMenuItems.includes(k))
                    .slice(0, 5)
                    .map((k) => (
                      <span key={k}>{draft.menuLabels[k] || k}</span>
                    ))}
                </div>
              )}
            </div>
            <div className="p-4 space-y-3">
              <div className="text-xs opacity-70">{draft.slogan}</div>
              <div className="grid grid-cols-3 gap-2">
                {[1, 2, 3].map((n) => (
                  <div
                    key={n}
                    style={{
                      backgroundColor: draft.panelColor,
                      borderRadius: `${draft.borderRadiusPx}px`,
                    }}
                    className="h-16 border border-white/10 p-2 flex items-end text-[11px]"
                  >
                    Card {n}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
