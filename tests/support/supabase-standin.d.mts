import type { Pool } from "pg";
export function totp(secret: string, at?: number): string;
export function startStandin(databaseUrl: string, port: number): Promise<{ pool: Pool; close(): Promise<void> }>;
