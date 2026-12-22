import Link from "next/link";
export default function NotFound() {
  return <main className="mx-auto max-w-md px-6 py-24"><h1 className="text-2xl">Page not found</h1><p className="mt-2">It may have moved, or you may not have access to it.</p><Link className="mt-6 inline-block font-semibold text-blue-600 underline" href="/">Go to the home page</Link></main>;
}
