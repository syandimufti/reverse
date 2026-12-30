type Props = { name: string; email: string; size: number; x?: number; y?: number };

function hueOf(email: string) {
  let hash = 0;
  for (const character of email.toLowerCase()) hash = (hash * 31 + character.charCodeAt(0)) % 360;
  return hash;
}

function initialsOf(name: string) {
  const words = name.split(/\s+/).filter(Boolean);
  return words
    .slice(0, 2)
    .map((word) => Array.from(word)[0].toUpperCase())
    .join("");
}

export function Avatar({ name, email, size, x, y }: Props) {
  return (
    <svg className="avatar" viewBox="0 0 20 20" width={size} height={size} x={x} y={y} aria-hidden="true">
      <circle cx="10" cy="10" r="10" fill={`hsl(${hueOf(email)} 42% 34%)`} />
      <text x="10" y="13.2" textAnchor="middle">
        {initialsOf(name)}
      </text>
    </svg>
  );
}
