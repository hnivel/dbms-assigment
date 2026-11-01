import { Link } from 'react-router';

export function NotFoundPage() {
  return (
    <div className="mt-16 text-center">
      <h1 className="text-2xl font-semibold">Page not found</h1>
      <Link to="/" className="mt-2 inline-block text-primary underline">
        Back to the shop
      </Link>
    </div>
  );
}
