import React from 'react';
import { Link, useParams } from 'react-router-dom';
import { marked } from 'marked';
import DOMPurify from 'dompurify';
import { ArrowLeft } from 'lucide-react';
import { SilTvLogo } from '@/components/SilTvLogo';
import { useAppConfig } from '@/contexts/AppConfigContext';
import { DEFAULT_CMS_PAGES } from '@/lib/defaults';

export const CmsPage: React.FC<{ fixedSlug?: string }> = ({ fixedSlug }) => {
  const { slug } = useParams<{ slug: string }>();
  const { pages } = useAppConfig();
  const targetSlug = fixedSlug || slug || 'terms';
  const page = pages[targetSlug] || DEFAULT_CMS_PAGES[targetSlug];

  const cleanHtml = page
    ? DOMPurify.sanitize(marked.parse(page.markdownContent || '', { async: false }) as string)
    : '';

  return (
    <div className="min-h-screen bg-[var(--bg-app)] text-[var(--text-primary)]">
      <header className="h-[60px] border-b border-[var(--border-subtle)] bg-[var(--bg-panel)] px-6 flex items-center justify-between">
        <Link to="/">
          <SilTvLogo size={28} showName />
        </Link>
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 text-sm text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
        >
          <ArrowLeft className="w-4 h-4" />
          Înapoi
        </Link>
      </header>

      <main className="max-w-3xl mx-auto px-6 py-10">
        {page ? (
          <article className="bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-2xl p-6 sm:p-8 space-y-4">
            <h1 className="text-2xl font-semibold">{page.title}</h1>
            <div
              className="prose prose-invert max-w-none text-sm leading-relaxed text-[var(--text-secondary)] [&_h2]:text-[var(--text-primary)] [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:mt-6 [&_h2]:mb-2 [&_strong]:text-[var(--text-primary)]"
              dangerouslySetInnerHTML={{ __html: cleanHtml }}
            />
          </article>
        ) : (
          <div className="bg-[var(--bg-panel)] border border-[var(--border-subtle)] rounded-2xl p-8 text-center">
            <h1 className="text-xl font-semibold">Pagină negăsită</h1>
            <p className="text-sm text-[var(--text-secondary)] mt-2">
              Această pagină nu există sau nu este publicată.
            </p>
          </div>
        )}
      </main>
    </div>
  );
};
