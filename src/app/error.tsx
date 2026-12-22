"use client";
import { Button } from "@/components/ui";
export default function ErrorPage({ reset }: { reset: () => void }) {
  return <main className="mx-auto max-w-md px-6 py-24"><h1 className="text-2xl">This page couldn’t load</h1><p className="my-4">Nothing was changed. Check your connection, then try again.</p><Button onClick={reset}>Try again</Button></main>;
}
