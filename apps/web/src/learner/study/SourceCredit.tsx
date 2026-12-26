/** Photo credit carried by an answered question ("credit · rights\nsource"). */
export function SourceCredit({ source }: { source: string }) {
  const [line, link = ''] = source.split('\n');
  return (
    <div className="pilot-media-credit">
      <p>{line}</p>
      {/^https?:\/\/\S+$/.test(link) ? (
        <a href={link} target="_blank" rel="noreferrer">
          Nguồn ảnh và quyền sử dụng
        </a>
      ) : (
        link && <p>{link}</p>
      )}
    </div>
  );
}
