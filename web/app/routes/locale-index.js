import { redirect } from 'react-router';
import { localeCookieHeader } from '@/lib/locales';

export function loader({ request, params }) {
  const url = new URL(request.url);
  return redirect(`/${params.locale}/library${url.search}`, {
    status: 307,
    headers: { 'Set-Cookie': localeCookieHeader(params.locale) },
  });
}
