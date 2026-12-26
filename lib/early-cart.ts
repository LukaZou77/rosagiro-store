export type EarlyQuote = (body: string, signal: AbortSignal) => {started: number; pending: Promise<{ok: boolean; data: unknown}>} | null;
