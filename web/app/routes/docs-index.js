import { redirect } from 'react-router';

export function loader({ request, params }) {
  const url = new URL(request.url);
  return redirect(`/${params.locale}/docs/api${url.search}`, 307);
}
