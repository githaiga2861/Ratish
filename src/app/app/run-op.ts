"use server";
import type { z } from "zod";
import { ops, type OpName } from "@/server/ops";
import { fieldErrors } from "@/lib/schemas";
import { requireWorkspace } from "@/lib/session";
import { friendlyError, type FormState } from "@/lib/util";

type AnyOp = { schema: z.ZodType; lists?: string[]; run(v: never, c: Awaited<ReturnType<typeof requireWorkspace>>): PromiseLike<Omit<FormState, "error"> & { error?: string | { code?: string; message: string } | null }> };

/** The one entry point for saving anything described in src/server/ops.ts. The database checks every permission. */
export async function runOp(name: OpName, data: FormData): Promise<FormState> {
  const op = (Object.hasOwn(ops, name) ? ops[name] : undefined) as AnyOp | undefined;
  if (!op) return { error: "Reload the page and try again." };
  const raw: Record<string, unknown> = {};
  for (const k of new Set(data.keys())) { const all = data.getAll(k); raw[k] = op.lists?.includes(k) ? all : all.at(-1); }
  for (const k of op.lists ?? []) raw[k] ??= [];
  const input = op.schema.safeParse(raw);
  if (!input.success) return { fields: fieldErrors(input.error) };
  const ctx = await requireWorkspace();
  const { error, ...state } = await op.run(input.data as never, ctx);
  if (error) return { error: typeof error === "string" ? error : friendlyError(error) };
  return state.fields || state.redirectTo ? state : { ok: "Saved.", ...state };
}
