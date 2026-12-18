import { redirect } from 'react-router';
import { localeCookieHeader, localeFromRequest } from '@/lib/locales';

export function loader({ request }) {
  const url = new URL(request.url);
  const locale = localeFromRequest(request);
  return redirect(`/${locale}/library${url.search}`, {
    status: 307,
    headers: { 'Set-Cookie': localeCookieHeader(locale) },
  });
}
