// Parses a comma-separated text input into trimmed, non-empty tokens.
// The Session categories field and the Browse Sessions category filter
// share this one interpretation of the format.
export function parseCsvList(input: string): string[] {
  return input
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}
