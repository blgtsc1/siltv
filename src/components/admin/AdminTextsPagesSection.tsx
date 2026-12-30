import React, { useEffect, useState } from 'react';
import { collection, deleteDoc, doc, onSnapshot, serverTimestamp, setDoc } from 'firebase/firestore';
import { marked } from 'marked';
import DOMPurify from 'dompurify';
import { Plus, RotateCcw, Search, Trash2 } from 'lucide-react';
import { db } from '@/lib/firebase';
import { triggerAdminCacheRefresh } from '@/lib/publicBootstrap';
import { useAuth } from '@/contexts/AuthContext';
import { DEFAULT_CMS_PAGES, DEFAULT_TEXTS_EN, DEFAULT_TEXTS_RO } from '@/lib/defaults';
import type { CmsPageData, FeaturesConfig, TextsConfig } from '@/types/siltv';

interface Props {
  textsDraft: TextsConfig;
  onChangeTexts: (next: TextsConfig) => void;
  featuresDraft: FeaturesConfig;
  onChangeFeatures: (next: FeaturesConfig) => void;
}

export const AdminTextsPagesSection: React.FC<Props> = ({
  textsDraft,
  onChangeTexts,
  featuresDraft,
  onChangeFeatures,
}) => {
  const { firebaseUser } = useAuth();
  const [textSearch, setTextSearch] = useState('');
  const [selectedLang, setSelectedLang] = useState(textsDraft.activeLanguage || 'ro');
  const [pagesList, setPagesList] = useState<CmsPageData[]>(Object.values(DEFAULT_CMS_PAGES));
  const [editingPage, setEditingPage] = useState<CmsPageData>(DEFAULT_CMS_PAGES.terms);
  const [pageStatus, setPageStatus] = useState<string | null>(null);

  useEffect(() => {
    const unsub = onSnapshot(
      collection(db, 'configPages'),
      (snap) => {
        const map = new Map<string, CmsPageData>(
          Object.entries(DEFAULT_CMS_PAGES).map(([k, v]) => [k, v])
        );
        snap.forEach((d) => {
          const p = d.data() as CmsPageData;
          if (p.slug) map.set(p.slug, p);
        });
        setPagesList(Array.from(map.values()));
      },
      () => {}
    );
    return () => unsub();
  }, []);

  const currentStrings = textsDraft.strings?.[selectedLang] || DEFAULT_TEXTS_RO;
  const filteredKeys = Object.keys(DEFAULT_TEXTS_RO).filter((k) => {
    const q = textSearch.trim().toLowerCase();
    return (
      !q ||
      k.toLowerCase().includes(q) ||
      (currentStrings[k] || '').toLowerCase().includes(q)
    );
  });

  const handleSavePage = async () => {
    if (!editingPage.slug.trim() || !editingPage.title.trim()) return;
    const cleanSlug = editingPage.slug.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '-');
    const cleanMd = DOMPurify.sanitize(editingPage.markdownContent || '');
    await setDoc(doc(db, 'configPages', cleanSlug), {
      slug: cleanSlug,
      title: editingPage.title.trim(),
      markdownContent: cleanMd,
      published: editingPage.published,
      updatedBy: firebaseUser?.uid || 'admin',
      updatedAt: serverTimestamp(),
    });
    triggerAdminCacheRefresh().catch(() => {});
    setPageStatus(`Pagina /${cleanSlug} a fost salvată.`);
  };

  const handleDeletePage = async (slug: string) => {
    if (['terms', 'privacy', 'about', 'contact'].includes(slug)) {
      setPageStatus('Paginile de sistem nu pot fi șterse.');
      return;
    }
    await deleteDoc(doc(db, 'configPages', slug));
    triggerAdminCacheRefresh().catch(() => {});
    setEditingPage(DEFAULT_CMS_PAGES.terms);
    setPageStatus(`Pagina /${slug} a fost ștearsă.`);
  };

  const previewHtml = DOMPurify.sanitize(
    marked.parse(editingPage.markdownContent || '', { async: false }) as string
  );

  return (
    <div className="space-y-6">
      {/* Announcement Banner & Pending Message */}
      <div className="bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-2xl p-5 space-y-4">
        <h2 className="text-base font-semibold">Anunțuri pe site și mesaj așteptare</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          <div className="space-y-2.5 p-3.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]">
            <div className="flex items-center justify-between font-medium">
              <span>Banner global de anunț</span>
              <input
                type="checkbox"
                checked={featuresDraft.announcementBanner.enabled}
                onChange={(e) =>
                  onChangeFeatures({
                    ...featuresDraft,
                    announcementBanner: {
                      ...featuresDraft.announcementBanner,
                      enabled: e.target.checked,
                    },
                  })
                }
              />
            </div>
            <input
              type="text"
              value={featuresDraft.announcementBanner.text}
              onChange={(e) =>
                onChangeFeatures({
                  ...featuresDraft,
                  announcementBanner: {
                    ...featuresDraft.announcementBanner,
                    text: e.target.value,
                  },
                })
              }
              placeholder="Text banner..."
              className="w-full h-9 px-3 rounded-lg bg-[var(--bg-panel)] border border-[var(--border-subtle)]"
            />
            <div className="grid grid-cols-3 gap-2">
              <input
                type="color"
                value={featuresDraft.announcementBanner.color || '#3B82F6'}
                onChange={(e) =>
                  onChangeFeatures({
                    ...featuresDraft,
                    announcementBanner: {
                      ...featuresDraft.announcementBanner,
                      color: e.target.value,
                    },
                  })
                }
                className="w-full h-8 p-0.5 rounded bg-[var(--bg-panel)] border border-[var(--border-subtle)]"
              />
              <input
                type="date"
                value={featuresDraft.announcementBanner.startDate}
                onChange={(e) =>
                  onChangeFeatures({
                    ...featuresDraft,
                    announcementBanner: {
                      ...featuresDraft.announcementBanner,
                      startDate: e.target.value,
                    },
                  })
                }
                className="w-full h-8 px-2 rounded bg-[var(--bg-panel)] border border-[var(--border-subtle)]"
              />
              <input
                type="date"
                value={featuresDraft.announcementBanner.endDate}
                onChange={(e) =>
                  onChangeFeatures({
                    ...featuresDraft,
                    announcementBanner: {
                      ...featuresDraft.announcementBanner,
                      endDate: e.target.value,
                    },
                  })
                }
                className="w-full h-8 px-2 rounded bg-[var(--bg-panel)] border border-[var(--border-subtle)]"
              />
            </div>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={featuresDraft.announcementBanner.dismissible}
                onChange={(e) =>
                  onChangeFeatures({
                    ...featuresDraft,
                    announcementBanner: {
                      ...featuresDraft.announcementBanner,
                      dismissible: e.target.checked,
                    },
                  })
                }
              />
              <span>Poate fi închis de utilizator</span>
            </label>
          </div>

          <div className="space-y-2 p-3.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]">
            <label className="block font-medium">Mesaj personalizat pe ecranul „Cont în așteptare”</label>
            <textarea
              rows={5}
              value={featuresDraft.pendingCustomMessage}
              onChange={(e) =>
                onChangeFeatures({ ...featuresDraft, pendingCustomMessage: e.target.value })
              }
              placeholder="Lasă gol pentru mesajul implicit..."
              className="w-full p-2.5 rounded-lg bg-[var(--bg-panel)] border border-[var(--border-subtle)]"
            />
          </div>
        </div>
      </div>

      {/* UI Texts Dictionary Editor */}
      <div className="bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-semibold">Editor texte din interfață</h2>
          <div className="flex items-center gap-2 text-xs">
            <select
              value={selectedLang}
              onChange={(e) => {
                setSelectedLang(e.target.value);
                onChangeTexts({ ...textsDraft, activeLanguage: e.target.value });
              }}
              className="h-8 px-2.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)]"
            >
              <option value="ro">Română (ro)</option>
              <option value="en">English (en)</option>
            </select>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[var(--text-secondary)] absolute left-2.5 top-2" />
              <input
                type="search"
                value={textSearch}
                onChange={(e) => setTextSearch(e.target.value)}
                placeholder="Caută cheie..."
                className="h-8 pl-8 pr-2.5 rounded-lg bg-[var(--bg-card)] border border-[var(--border-subtle)]"
              />
            </div>
          </div>
        </div>

        <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
          {filteredKeys.map((key) => {
            const defVal = selectedLang === 'en' ? DEFAULT_TEXTS_EN[key] : DEFAULT_TEXTS_RO[key];
            return (
              <div
                key={key}
                className="flex flex-col sm:flex-row sm:items-center gap-2 p-2.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] text-xs"
              >
                <span className="w-48 shrink-0 font-mono text-[11px] text-[var(--text-secondary)] truncate">
                  {key}
                </span>
                <input
                  type="text"
                  value={currentStrings[key] ?? defVal ?? ''}
                  onChange={(e) =>
                    onChangeTexts({
                      ...textsDraft,
                      strings: {
                        ...textsDraft.strings,
                        [selectedLang]: {
                          ...currentStrings,
                          [key]: e.target.value,
                        },
                      },
                    })
                  }
                  className="flex-1 h-8 px-2.5 rounded-lg bg-[var(--bg-panel)] border border-[var(--border-subtle)]"
                />
                <button
                  type="button"
                  title="Restaurează implicit"
                  onClick={() =>
                    onChangeTexts({
                      ...textsDraft,
                      strings: {
                        ...textsDraft.strings,
                        [selectedLang]: {
                          ...currentStrings,
                          [key]: defVal || '',
                        },
                      },
                    })
                  }
                  className="p-1.5 rounded-lg bg-[var(--bg-panel)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {/* CMS Pages Editor */}
      <div className="bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-semibold">Pagini CMS (Termeni, Confidențialitate, Despre, Personalizate)</h2>
          <button
            type="button"
            onClick={() =>
              setEditingPage({
                slug: `pagina-${Date.now()}`,
                title: 'Pagină nouă',
                markdownContent: '## Titlu\nConținut nou...',
                published: true,
              })
            }
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] text-xs"
          >
            <Plus className="w-3.5 h-3.5" />
            Pagină nouă
          </button>
        </div>

        <div className="flex flex-wrap gap-2">
          {pagesList.map((p) => (
            <button
              key={p.slug}
              type="button"
              onClick={() => setEditingPage(p)}
              className={`px-3 py-1.5 rounded-xl text-xs font-medium border ${
                editingPage.slug === p.slug
                  ? 'bg-[var(--accent)] border-[var(--accent)] text-white'
                  : 'bg-[var(--bg-card)] border-[var(--border-subtle)]'
              }`}
            >
              {p.title} (/{p.slug})
            </button>
          ))}
        </div>

        {pageStatus && <p className="text-xs text-[#34D399]">{pageStatus}</p>}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                value={editingPage.title}
                onChange={(e) => setEditingPage({ ...editingPage, title: e.target.value })}
                placeholder="Titlu pagină"
                className="h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
              />
              <input
                type="text"
                value={editingPage.slug}
                onChange={(e) => setEditingPage({ ...editingPage, slug: e.target.value })}
                placeholder="slug"
                className="h-9 px-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)]"
              />
            </div>
            <textarea
              rows={8}
              value={editingPage.markdownContent}
              onChange={(e) => setEditingPage({ ...editingPage, markdownContent: e.target.value })}
              className="w-full p-3 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] font-mono text-xs"
            />
            <div className="flex items-center justify-between">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={editingPage.published}
                  onChange={(e) => setEditingPage({ ...editingPage, published: e.target.checked })}
                />
                <span>Publicată</span>
              </label>
              <div className="flex items-center gap-2">
                {!['terms', 'privacy', 'about', 'contact'].includes(editingPage.slug) && (
                  <button
                    type="button"
                    onClick={() => handleDeletePage(editingPage.slug)}
                    className="p-2 rounded-xl bg-red-500/15 text-red-400"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleSavePage}
                  className="px-4 py-2 rounded-xl bg-[var(--accent)] text-white font-medium"
                >
                  Salvează pagina
                </button>
              </div>
            </div>
          </div>

          <div className="p-4 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] overflow-y-auto max-h-72">
            <div className="text-[11px] text-[var(--text-secondary)] mb-2">Previzualizare sanitizată</div>
            <div
              className="prose prose-invert max-w-none text-xs"
              dangerouslySetInnerHTML={{ __html: previewHtml }}
            />
          </div>
        </div>
      </div>
    </div>
  );
};
