import Link from 'next/link';
export default function NotFound() {
  return <main className="grid min-h-screen place-items-center"><div className="text-center"><h1 className="text-2xl font-bold">Not found</h1><Link className="mt-3 inline-block text-brand-600" href="/">Home</Link></div></main>;
}
