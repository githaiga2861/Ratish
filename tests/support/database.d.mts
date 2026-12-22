export const adminUrl: string;
export function createDatabase(name: string, options?: { upgrade?: boolean }): Promise<string>;
