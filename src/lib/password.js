export const MIN_PASSWORD = 8

/** Returns what is wrong with a new password, or an empty string. */
export function passwordProblem(password, confirm) {
  if (password.length < MIN_PASSWORD) return `Password must be at least ${MIN_PASSWORD} characters.`
  if (password !== confirm) return 'Passwords do not match.'
  return ''
}
