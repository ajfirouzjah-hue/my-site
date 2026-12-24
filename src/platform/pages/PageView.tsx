import { useEffect, useState } from 'react';
import { ArrowLeft, FileText } from 'lucide-react';
import { api } from '../api';
import { ErrorBox, fmtDate, Spinner } from '../ui';

interface PageData {
  id: number;
  slug: string;
  title: string;
  excerpt: string;
  body: string;
  clan_id: number | null;
  clan_name?: string;
  author_name?: string;
  updated_at: string;
}

export function PageView({ slug }: { slug: string }) {
  const [page, setPage] = useState<PageData | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError('');
    api<{ page: PageData }>(`/api/pages/${encodeURIComponent(slug)}`, { auth: false })
      .then((r) => alive && setPage(r.page))
      .catch((e) => alive && setError(e.message || 'صفحه پیدا نشد.'))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [slug]);

  return (
    <div className="pf-page pf-article-page">
      <a className="pf-back-link" href="#/">
        <ArrowLeft size={15} /> بازگشت به صفحه‌ی اصلی
      </a>
      {loading ? (
        <Spinner label="در حال دریافت صفحه…" />
      ) : error || !page ? (
        <ErrorBox message={error || 'صفحه پیدا نشد.'} />
      ) : (
        <article className="pf-article">
          <span className="pf-kicker">
            <FileText size={14} /> صفحه‌ی معرفی
          </span>
          <h1>{page.title}</h1>
          <div className="pf-article-meta">
            {page.excerpt && <p>{page.excerpt}</p>}
            <span>
              آخرین به‌روزرسانی: {fmtDate(page.updated_at)}
              {page.clan_name ? ` · ${page.clan_name}` : ''}
            </span>
          </div>
          <div className="pf-article-body">
            {page.body.split(/\n{2,}/).map((para, i) => (
              <p key={i}>{para}</p>
            ))}
          </div>
          {page.clan_id && (
            <a className="pf-btn gold" href={`#/clan/${page.clan_id}`}>
              مشاهده‌ی شجره‌نامه‌ی سه‌بعدی این طایفه
            </a>
          )}
        </article>
      )}
    </div>
  );
}
