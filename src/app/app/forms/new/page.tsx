import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { FormBuilder } from "@/components/app/form-builder";
import { PageHeader } from "@/components/ui";
import { load } from "@/server/load";
export const metadata: Metadata = { title: "Build a form" };
export default async function NewForm() { const { admin } = await load(); if (!admin) notFound(); return <><PageHeader title="Build a form" description="A form can’t be edited once it is in use. To change one, build the new version and retire the old one." /><FormBuilder /></>; }
