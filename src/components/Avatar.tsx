/** Initials avatar: first letters of the first two words. */
export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  const two = (parts[0][0] + (parts[1]?.[0] ?? '')).toUpperCase();
  // Narrow Hebrew letters (י ו ן ז) look like punctuation when paired: use the first word instead.
  if ([...two].every((ch) => 'יוןז\''.includes(ch))) return parts[0].slice(0, 2);
  return two;
}

export function Avatar({ name, size = 44 }: { name: string; size?: number }) {
  return (
    <span className="avatar" style={{ width: size, height: size, fontSize: size * 0.4 }} aria-hidden="true">
      {initials(name)}
    </span>
  );
}
