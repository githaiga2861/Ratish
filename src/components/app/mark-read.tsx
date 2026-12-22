"use client";
import { useEffect } from "react";
import { markRead } from "@/app/app/messages/actions";
export function MarkRead({ facility, resident }: { facility: string; resident: string | null }) { useEffect(() => { void markRead(facility, resident).catch(() => {}); }, [facility, resident]); return null; }
