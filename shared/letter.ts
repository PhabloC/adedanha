export function firstLetter(value: string) {
  return value
    .trim()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .charAt(0)
    .toUpperCase()
}

export function startsWithRoundLetter(value: string, letter: string | null) {
  const trimmed = value.trim()
  if (!trimmed || !letter) return true
  return firstLetter(trimmed) === letter.toUpperCase()
}
