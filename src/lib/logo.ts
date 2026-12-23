export const logoUrl = (website?: string | null) => { try { return website ? `https://www.google.com/s2/favicons?sz=128&domain=${new URL(website).hostname}` : null; } catch { return null; } };
