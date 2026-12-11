import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import Button from '@mui/material/Button';
import Typography from '@mui/material/Typography';
import {
  ArticleList,
  JournalList,
  ResourceError,
  SearchForm,
  formatNumber,
} from '../components/catalog';
import { getOpen } from '../lib/api';

export const dynamic = 'force-dynamic';

export default async function Home() {
  const [overview, articles] = await Promise.allSettled([
    getOpen('/stats/overview'),
    getOpen('/articles', { pageSize: 5 }),
  ]);
  const stats = overview.value;
  return (
    <>
      <section className="hero">
        <div className="hero-copy">
          <Typography component="h1" variant="h1">
            AIS Basket
            <br />
            Research Library
          </Typography>
          <p className="hero-description">
            Explore articles and authors across the eleven journals in the AIS Senior Scholars’
            Basket.
          </p>
          <SearchForm />
          <Link className="text-link" href="/library">
            Browse the library <ArrowRight size={16} strokeWidth={1.65} />
          </Link>
        </div>
        <div className="hero-register">
          <span className="register-title">The collection</span>
          <dl>
            <div>
              <dt>Journals</dt>
              <dd>{formatNumber(stats?.journalCount)}</dd>
            </div>
            <div>
              <dt>Articles</dt>
              <dd>{formatNumber(stats?.totalItems)}</dd>
            </div>
            <div>
              <dt>Authors</dt>
              <dd>{formatNumber(stats?.totalAuthors)}</dd>
            </div>
          </dl>
          <Link href="/dashboard">
            View collection statistics <ArrowRight size={15} strokeWidth={1.65} />
          </Link>
        </div>
      </section>
      <div className="home-grid">
        <section>
          <header className="section-header">
            <Typography component="h2" variant="h2">
              From the library
            </Typography>
            <Button
              size="small"
              href="/library"
              endIcon={<ArrowRight size={15} strokeWidth={1.65} />}
            >
              All articles
            </Button>
          </header>
          {articles.status === 'fulfilled' ? (
            <ArticleList
              items={articles.value.items}
              empty="The library has no indexed articles yet."
            />
          ) : (
            <ResourceError error={articles.reason} />
          )}
        </section>
        <section>
          <header className="section-header">
            <Typography component="h2" variant="h2">
              Basket journals
            </Typography>
          </header>
          <JournalList featured />
        </section>
      </div>
    </>
  );
}
