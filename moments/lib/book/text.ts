/** Component types whose words are printed; same list as the server's generateBookHtml.ts. */
export const isBookText = (type: string): boolean => ['paragraph', 'caption', 'heading'].includes(type);
