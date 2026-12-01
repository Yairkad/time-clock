import { ClipboardPaste } from 'lucide-react';
import { useRef } from 'react';
import { extractCode } from '../invite';

const LEN = 7; // 3 letters/digits + 4 digits ("ABC-1234")

/** The join code: separate boxes, auto-advance, and paste of any text that contains a code. */
export function CodeInput({ value, onChange, autoFocus }: { value: string; onChange: (code: string) => void; autoFocus?: boolean }) {
  // Positions are kept (an empty box is a space), so typing into any box works.
  const chars = value.replace('-', '').toUpperCase().slice(0, LEN).padEnd(LEN, ' ').split('');
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  const emit = (arr: string[]) => {
    const raw = arr.join('').trimEnd();
    onChange(raw.length > 3 ? `${raw.slice(0, 3)}-${raw.slice(3)}` : raw);
  };
  const fill = (text: string) => {
    const code = extractCode(text);
    const raw = (code ?? text).replace(/[^A-Z0-9]/gi, '').toUpperCase().slice(0, LEN);
    if (!raw) return false;
    emit(raw.padEnd(LEN, ' ').split(''));
    refs.current[Math.min(raw.length, LEN - 1)]?.focus();
    return true;
  };
  const set = (i: number, v: string) => {
    const c = v.replace(/[^A-Z0-9]/gi, '').toUpperCase();
    if (c.length > 1) return void fill(v); // typed fast / autofill
    const next = [...chars];
    next[i] = c || ' ';
    emit(next);
    if (c && i < LEN - 1) refs.current[i + 1]?.focus();
  };
  const pasteFromClipboard = async () => {
    try {
      const t = await navigator.clipboard.readText();
      if (!fill(t)) refs.current[0]?.focus();
    } catch {
      refs.current[0]?.focus();
    }
  };
  return (
    <div className="code-boxes-wrap">
      <div className="code-boxes" dir="ltr">
        {chars.map((ch, i) => (
          <span key={i} className="code-cell">
            {i === 3 && <span className="code-dash">-</span>}
            <input
              ref={(el) => void (refs.current[i] = el)}
              className="code-box"
              value={ch.trim()}
              inputMode={i < 3 ? 'text' : 'numeric'}
              autoCapitalize="characters"
              autoComplete="off"
              spellCheck={false}
              maxLength={LEN}
              autoFocus={autoFocus && i === 0}
              aria-label={`תו ${i + 1} בקוד`}
              onChange={(e) => set(i, e.target.value)}
              onFocus={(e) => e.target.select()}
              onPaste={(e) => {
                if (fill(e.clipboardData.getData('text'))) e.preventDefault();
              }}
              onKeyDown={(e) => {
                if (e.key === 'Backspace' && !ch.trim() && i > 0) {
                  const next = [...chars];
                  next[i - 1] = ' ';
                  emit(next);
                  refs.current[i - 1]?.focus();
                  e.preventDefault();
                } else if (e.key === 'ArrowLeft' && i < LEN - 1) refs.current[i + 1]?.focus();
                else if (e.key === 'ArrowRight' && i > 0) refs.current[i - 1]?.focus();
              }}
            />
          </span>
        ))}
      </div>
      {'clipboard' in navigator && (
        <button type="button" className="btn small-btn code-paste" onClick={pasteFromClipboard}>
          <ClipboardPaste size={16} /> הדבקה
        </button>
      )}
      <small className="muted">אפשר להעתיק את כל ההודעה מהמנהל ולהדביק — הקוד יימצא לבד.</small>
    </div>
  );
}
