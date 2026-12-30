/** `value` as one word of a printed command line, so it can be pasted as it is: an address may hold a quote (o'brien@…). */
export function shellWord(value: string): string {
  return /^[\w@.+%:/=-]+$/.test(value) ? value : `'${value.replaceAll("'", "'\\''")}'`;
}
