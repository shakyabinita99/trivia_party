import { useEffect, useRef, useState } from 'react';
import { matchAnswer } from './rules';

type Props = {
  board: string[];
  found: (number | null)[];
  disabled: boolean;
  onHit: (rank: number) => void;
  onMiss: () => void;
  autoFocus?: boolean;
};

/** The host types what the player said: on the board → that tile flips, otherwise → a wrong answer. */
export default function AnswerBox({ board, found, disabled, onHit, onMiss, autoFocus }: Props) {
  const [text, setText] = useState('');
  const [note, setNote] = useState('');
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!disabled && autoFocus) input.current?.focus();
  }, [disabled, autoFocus]);

  return (
    <form
      className="answer-box"
      onSubmit={(e) => {
        e.preventDefault();
        if (disabled || !text.trim()) return;
        const m = matchAnswer(board, found, text);
        if (!m) {
          onMiss();
          setNote(`"${text.trim()}" isn't on the board`);
        } else if (m.already) {
          setNote(`"${board[m.rank]}" is already on the board, so try another answer`);
        } else {
          onHit(m.rank);
          setNote('');
        }
        setText('');
      }}
    >
      <input
        ref={input}
        value={text}
        disabled={disabled}
        placeholder={disabled ? 'Turn over' : 'Type the answer the player gave, then Enter'}
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
        onChange={(e) => {
          setText(e.target.value);
          setNote('');
        }}
      />
      <button type="submit" disabled={disabled || !text.trim()}>
        Check
      </button>
      {note && <p className="muted small answer-note">{note}</p>}
    </form>
  );
}
