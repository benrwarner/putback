export const fail = (status: number, code: string, message: string, headers?: Record<string, string>) => Response.json({ error: { code, message } }, { status, headers });
