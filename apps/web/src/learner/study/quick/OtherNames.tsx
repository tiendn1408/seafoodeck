/** Names in the other languages, sent by the server with a graded answer only. */
export function OtherNames({
  names,
}: {
  names: { vi?: string; en?: string; ja?: string } | undefined;
}) {
  const parts = (['vi', 'en', 'ja'] as const).flatMap((lang) =>
    names?.[lang] ? [{ lang, text: names[lang] }] : [],
  );
  if (!parts.length) return null;
  return (
    <small className="quick-names">
      {parts.map(({ lang, text }, i) => (
        <span key={lang}>
          {i > 0 && ' · '}
          <span lang={lang}>{text}</span>
        </span>
      ))}
    </small>
  );
}
