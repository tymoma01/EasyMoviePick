const OPTIONS = [
  { value: 'movie', label: 'Film' },
  { value: 'tv', label: 'Série' },
];

export default function TypeToggle({ value, onChange }) {
  const index = OPTIONS.findIndex((o) => o.value === value);
  return (
    <div className="toggle" role="radiogroup" aria-label="Type de programme">
      <span className="toggle-thumb" style={{ transform: `translateX(${index * 100}%)` }} aria-hidden />
      {OPTIONS.map((o) => (
        <button
          key={o.value}
          role="radio"
          aria-checked={o.value === value}
          className="toggle-option"
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
