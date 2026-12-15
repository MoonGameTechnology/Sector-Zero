/** Reserved namespace minted by the host. Survives archive and restore. */
export const isPrivateMatch = (id: string): boolean => id.startsWith('private-');
